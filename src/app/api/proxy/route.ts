import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_DOMAINS = [
  // YouTube / Google Video
  'googlevideo.com',
  'redirector.googlevideo.com',
  'manifest.googlevideo.com',
  // YouTube thumbnails (not audio, but safe to allow)
  'i.ytimg.com',
  'yt3.ggpht.com',
  // Ahmed API (legacy)
  'ytds.api.ahmeday',
  'api.ahmeday',
  // Ahmed API (nuevo - streamMedia)
  'ytds.api.ahmedayyad.dev',
  // Deezer
  'deezer.com',
  'cdn.deezer.com',
  'dzcdn.net',
  'preview.deezer.com',
];

const PRIVATE_IP_RANGES = [
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
  /^192\.168\./,
  /^127\./,
  /^169\.254\./,
  /^::1$/,
  /^fe80::/,
  /^fc00::/,
  /^fd00::/,
];

function isAllowedDomain(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^www\./, '');
  return ALLOWED_DOMAINS.some((domain) => normalized === domain || normalized.endsWith(`.${domain}`));
}

function isPrivateIp(hostname: string): boolean {
  try {
    const url = new URL(`http://${hostname}`);
    const host = url.hostname;
    return PRIVATE_IP_RANGES.some((range) => range.test(host));
  } catch {
    return true;
  }
}

async function resolveHostname(hostname: string): Promise<string[]> {
  try {
    const response = await fetch(`https://dns.google/resolve?name=${hostname}&type=A`);
    const data = await response.json();
    return data.Answer?.map((a: { data: string }) => a.data) || [];
  } catch {
    return [];
  }
}

/**
 * Determine file extension from format param or content-type
 * Based on mp3-downloader-v2-main/app/api/download/route.ts
 */
function getExtension(formatParam: string | null, contentType: string | null): string {
  const fmt = (formatParam || '').toLowerCase();
  if (fmt === 'mp3' || fmt === 'm4a' || fmt === 'mp4') return fmt;
  if (contentType?.includes('mpeg')) return 'mp3';
  if (contentType?.includes('mp4') && contentType?.includes('audio')) return 'm4a';
  if (contentType?.includes('video/mp4')) return 'mp4';
  if (contentType?.includes('audio/mp4') || contentType?.includes('audio/aac')) return 'm4a';
  return 'mp3'; // default
}

/**
 * Sanitize filename for safe filesystem usage
 * Based on mp3-downloader-v2-main/app/api/download/route.ts
 */
function sanitizeFilename(input: string, fallback: string): string {
  const cleaned = input
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return cleaned || fallback;
}

/**
 * Get filename from URL or generate a fallback
 */
function getFilenameFromUrl(url: string, formatParam: string | null, contentType: string | null): string {
  try {
    const pathname = new URL(url).pathname;
    const filename = pathname.split('/').pop() || 'audio';
    const ext = getExtension(formatParam, contentType);
    // If filename already has extension, use it; otherwise add detected extension
    if (filename.includes('.') && !filename.endsWith('.mp3') && !filename.endsWith('.m4a') && !filename.endsWith('.mp4')) {
      // Has some extension, keep it but ensure it's valid
      return filename;
    }
    return filename.includes('.') ? filename : `${filename}.${ext}`;
  } catch {
    const ext = getExtension(formatParam, contentType);
    return `audio.${ext}`;
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const urlParam = request.nextUrl.searchParams.get('url');
  const download = request.nextUrl.searchParams.get('download') === '1';
  const format = request.nextUrl.searchParams.get('format'); // mp3, m4a, mp4
  const title = request.nextUrl.searchParams.get('title') || '';

  if (!urlParam) {
    return NextResponse.json({ ok: false, error: 'Parámetro "url" requerido', code: 'MISSING_URL' }, { status: 400 });
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(urlParam);
  } catch {
    return NextResponse.json({ ok: false, error: 'URL inválida', code: 'INVALID_URL' }, { status: 400 });
  }

  if (targetUrl.protocol !== 'https:') {
    return NextResponse.json({ ok: false, error: 'Solo se permite HTTPS', code: 'INVALID_PROTOCOL' }, { status: 400 });
  }

  const hostname = targetUrl.hostname;

  if (isPrivateIp(hostname)) {
    return NextResponse.json({ ok: false, error: 'Dominio no permitido (IP privada)', code: 'SSRF_BLOCKED' }, { status: 403 });
  }

  if (!isAllowedDomain(hostname)) {
    return NextResponse.json({ ok: false, error: 'Dominio no permitido', code: 'DOMAIN_NOT_ALLOWED' }, { status: 403 });
  }

  const ips = await resolveHostname(hostname);
  for (const ip of ips) {
    if (PRIVATE_IP_RANGES.some((range) => range.test(ip))) {
      return NextResponse.json({ ok: false, error: 'Dominio resuelve a IP privada', code: 'SSRF_BLOCKED' }, { status: 403 });
    }
  }

  const rangeHeader = request.headers.get('range');
  const method = request.method; // Preservar HEAD/GET original
  const headers: HeadersInit = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Accept: '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'identity', // Evita compresión que rompe streams
    'Referer': 'https://www.youtube.com/',
    'Origin': 'https://www.youtube.com',
    'Sec-Fetch-Dest': 'audio',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'cross-site',
  };

  if (rangeHeader) {
    headers['Range'] = rangeHeader;
  }

  try {
    const response = await fetch(targetUrl.toString(), {
      method, // Reenviar HEAD o GET original
      headers,
      redirect: 'follow',
    });

    if (response.status === 403 || response.status === 401) {
      return NextResponse.json(
        { ok: false, error: `Origen devolvió ${response.status}`, code: `UPSTREAM_${response.status}` },
        { status: response.status }
      );
    }

    if (!response.ok && response.status !== 206) {
      return NextResponse.json(
        { ok: false, error: `Origen devolvió ${response.status}`, code: `UPSTREAM_${response.status}` },
        { status: 502 }
      );
    }

    const contentType = response.headers.get('Content-Type') || 'application/octet-stream';
    const proxyHeaders = new Headers();
    proxyHeaders.set('Content-Type', contentType);
    proxyHeaders.set('Accept-Ranges', 'bytes');
    proxyHeaders.set('Cache-Control', 'public, max-age=3600');

    if (download) {
      const filename = getFilenameFromUrl(targetUrl.toString(), format, contentType);
      // Use sanitized title if provided, otherwise use URL-derived filename
      const finalFilename = title ? sanitizeFilename(title, filename) : filename;
      proxyHeaders.set('Content-Disposition', `attachment; filename="${finalFilename}"`);
    }

    const contentLength = response.headers.get('Content-Length');
    if (contentLength) proxyHeaders.set('Content-Length', contentLength);

    const contentRange = response.headers.get('Content-Range');
    if (contentRange) proxyHeaders.set('Content-Range', contentRange);

    const etag = response.headers.get('ETag');
    if (etag) proxyHeaders.set('ETag', etag);

    const lastModified = response.headers.get('Last-Modified');
    if (lastModified) proxyHeaders.set('Last-Modified', lastModified);

    return new NextResponse(response.body, {
      status: response.status,
      headers: proxyHeaders,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: 'Error conectando con el origen', code: 'UPSTREAM_ERROR' },
      { status: 502 }
    );
  }
}