'use client';

import { useState, useCallback, useRef, useEffect } from 'react';

interface UsePlayerState {
  playing: boolean;
  currentTrackId: string | null;
  currentSrc: string | null;
  progress: number;
  duration: number;
  volume: number;
  error: string | null;
  loading: boolean;
}

interface DiagnosticEvent {
  action: string;
  trackId?: string;
  trackTitle?: string;
  source?: string;
  step: string;
  message: string;
  details?: string;
  level: 'error' | 'warning' | 'info';
}

export function usePlayer() {
  const [state, setState] = useState<UsePlayerState>({
    playing: false,
    currentTrackId: null,
    currentSrc: null,
    progress: 0,
    duration: 0,
    volume: 1,
    error: null,
    loading: false,
  });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const onDiagnosticRef = useRef<(event: DiagnosticEvent) => void>(null);

  const setOnDiagnostic = useCallback((cb: (event: DiagnosticEvent) => void) => {
    onDiagnosticRef.current = cb;
  }, []);

  const emitDiagnostic = useCallback((event: DiagnosticEvent) => {
    onDiagnosticRef.current?.(event);
  }, []);

  useEffect(() => {
    const audio = new Audio();
    audioRef.current = audio;

    const onTimeUpdate = () => {
      setState((prev) => ({ ...prev, progress: audio.currentTime }));
    };
    const onLoadedMetadata = () => {
      setState((prev) => ({ ...prev, duration: audio.duration }));
    };
    const onEnded = () => {
      setState((prev) => ({ ...prev, playing: false, progress: 0 }));
    };
    const onError = () => {
      setState((prev) => ({
        ...prev,
        playing: false,
        loading: false,
        error: `Error de reproducción: ${audio.error?.message || 'Desconocido'}`,
      }));
    };
    const onWaiting = () => setState((prev) => ({ ...prev, loading: true }));
    const onCanPlay = () => setState((prev) => ({ ...prev, loading: false }));

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);

    cleanupRef.current = () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.pause();
      audio.src = '';
    };

    return () => cleanupRef.current?.();
  }, []);

  interface ProxyValidationResult {
  proxyUrl: string | null;
  rejectedHost: string | null;
  message: string | null;
}

  const validateAndBuildProxyUrl = useCallback((streamUrl: string): ProxyValidationResult => {
    try {
      // Detectar si ya es una URL de proxy (/api/proxy?url=... o https://.../api/proxy?url=...)
      let targetUrlString: string;
      const proxyParamMatch = streamUrl.match(/[?&]url=([^&]+)/);

      if (proxyParamMatch) {
        // Es una URL de proxy: extraer y decodificar el parámetro url
        targetUrlString = decodeURIComponent(proxyParamMatch[1]);
      } else {
        // URL directa: usar tal cual
        targetUrlString = streamUrl;
      }

      const targetUrl = new URL(targetUrlString);

      // Solo permitir HTTPS para la URL de destino final
      if (targetUrl.protocol !== 'https:') {
        return { proxyUrl: null, rejectedHost: null, message: 'Protocolo no HTTPS en URL de destino' };
      }

      const allowedDomains = [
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
        // Spotify
        'spotify.com',
        'spotifycdn.com',
        'scdn.co',
        // Deezer
        'deezer.com',
        'cdn.deezer.com',
        'dzcdn.net',
        'preview.deezer.com',
      ];

      const hostname = targetUrl.hostname.toLowerCase().replace(/^www\./, '');
      const allowed = allowedDomains.some((d) => hostname === d || hostname.endsWith(`.${d}`));

      if (!allowed) {
        const msg = 'URL de origen no permitida (dominio no en whitelist)';
        return { proxyUrl: null, rejectedHost: hostname, message: msg };
      }

      // Construir URL de proxy una sola vez (usando la URL original directa, no la ya proxyfiada)
      const finalProxyUrl = `/api/proxy?url=${encodeURIComponent(targetUrlString)}`;
      return { proxyUrl: finalProxyUrl, rejectedHost: null, message: null };
    } catch {
      return { proxyUrl: null, rejectedHost: null, message: 'URL inválida' };
    }
  }, []);

  const setError = useCallback((error: string | null) => {
    setState((prev) => ({ ...prev, error }));
  }, []);

  const play = useCallback(async (trackId: string, streamUrl: string) => {
    const audio = audioRef.current;
    if (!audio) return;

    const validation = validateAndBuildProxyUrl(streamUrl);
    if (!validation.proxyUrl) {
      const msg = validation.message || 'URL de origen no permitida (dominio no en whitelist)';
      const rejectedHost = validation.rejectedHost ? ` (dominio rechazado: ${validation.rejectedHost})` : '';
      setState((prev) => ({ ...prev, error: msg + rejectedHost, loading: false }));
      emitDiagnostic({
        action: 'Reproducir',
        trackId,
        step: 'validateAndBuildProxyUrl',
        message: msg + rejectedHost,
        details: `streamUrl original: ${streamUrl}\nproxyUrl generado: null (rechazado)\nDominio rechazado: ${validation.rejectedHost || 'N/A'}\nDominios permitidos: googlevideo.com, redirector.googlevideo.com, manifest.googlevideo.com, i.ytimg.com, yt3.ggpht.com, ytds.api.ahmeday, api.ahmeday, spotify.com, spotifycdn.com, scdn.co, deezer.com, cdn.deezer.com, dzcdn.net, preview.deezer.com`,
        level: 'error',
      });
      return;
    }
    const proxyUrl = validation.proxyUrl;

    setState((prev) => ({ ...prev, loading: true, error: null }));
    emitDiagnostic({
      action: 'Reproducir',
      trackId,
      step: 'proxy HEAD request',
      message: 'Verificando stream en proxy...',
      details: `proxyUrl: ${proxyUrl}`,
      level: 'info',
    });

    try {
      const response = await fetch(proxyUrl, { method: 'HEAD' });
      if (!response.ok) {
        throw new Error(`Origen: ${response.status}`);
      }
    } catch (err) {
      const msg = 'No se pudo iniciar la reproducción: falló la verificación del stream (HEAD request)';
      setState((prev) => ({ ...prev, loading: false, error: msg }));
      emitDiagnostic({
        action: 'Reproducir',
        trackId,
        step: 'proxy HEAD request',
        message: msg,
        details: `Paso: proxy HEAD request\nStatus/Error: ${err instanceof Error ? err.message : 'Error de red'}\naudio.error?.code: N/A (antes de audio.play())\naudio.readyState: ${audio.readyState}\nproxyUrl: ${proxyUrl}`,
        level: 'error',
      });
      return;
    }

    audio.src = proxyUrl;
    audio.volume = state.volume;

    try {
      await audio.play();
      setState((prev) => ({
        ...prev,
        playing: true,
        currentTrackId: trackId,
        currentSrc: proxyUrl,
        loading: false,
        progress: 0,
        error: null,
      }));
      emitDiagnostic({
        action: 'Reproducir',
        trackId,
        step: 'audio.play()',
        message: 'Reproducción iniciada',
        details: `proxyUrl: ${proxyUrl}\nvolume: ${state.volume}`,
        level: 'info',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error al reproducir';
      setState((prev) => ({
        ...prev,
        playing: false,
        loading: false,
        error: message,
      }));
      emitDiagnostic({
        action: 'Reproducir',
        trackId,
        step: 'audio.play()',
        message: 'No se pudo mantener la reproducción del audio',
        details: `Paso: audio.play()\nStatus/Error: ${message}\naudio.error?.code: ${audio.error?.code ?? 'N/A'}\naudio.readyState: ${audio.readyState}\nproxyUrl: ${proxyUrl}`,
        level: 'error',
      });
    }
  }, [state.volume, validateAndBuildProxyUrl, emitDiagnostic]);

  const pause = useCallback(() => {
    audioRef.current?.pause();
    setState((prev) => ({ ...prev, playing: false }));
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setState((prev) => ({ ...prev, playing: false, progress: 0, currentTrackId: null, currentSrc: null }));
  }, []);

  const seek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = Math.max(0, Math.min(time, audio.duration || time));
    }
  }, []);

  const setVolume = useCallback((volume: number) => {
    const audio = audioRef.current;
    const clamped = Math.max(0, Math.min(1, volume));
    if (audio) audio.volume = clamped;
    setState((prev) => ({ ...prev, volume: clamped }));
  }, []);

  const download = useCallback(async (trackId: string, streamUrl: string, filename: string): Promise<boolean> => {
    const validation = validateAndBuildProxyUrl(streamUrl);
    if (!validation.proxyUrl) {
      const msg = validation.message || 'URL de origen no permitida para descarga (dominio no en whitelist)';
      const rejectedHost = validation.rejectedHost ? ` (dominio rechazado: ${validation.rejectedHost})` : '';
      setState((prev) => ({ ...prev, error: msg + rejectedHost }));
      emitDiagnostic({
        action: 'Descargar',
        trackId,
        step: 'validateAndBuildProxyUrl',
        message: msg + rejectedHost,
        details: `streamUrl original: ${streamUrl}\nproxyUrl generado: null (rechazado)\nDominio rechazado: ${validation.rejectedHost || 'N/A'}\nDominios permitidos: googlevideo.com, redirector.googlevideo.com, manifest.googlevideo.com, i.ytimg.com, yt3.ggpht.com, ytds.api.ahmeday, api.ahmeday, spotify.com, spotifycdn.com, scdn.co, deezer.com, cdn.deezer.com, dzcdn.net, preview.deezer.com`,
        level: 'error',
      });
      return false;
    }
    const proxyUrl = validation.proxyUrl;

    // Add download parameter to trigger Content-Disposition: attachment
    const downloadUrl = `${proxyUrl}&download=1`;

    setState((prev) => ({ ...prev, loading: true, error: null }));
    emitDiagnostic({
      action: 'Descargar',
      trackId,
      step: 'fetch download',
      message: 'Iniciando descarga...',
      details: `downloadUrl: ${downloadUrl}\nfilename: ${filename}`,
      level: 'info',
    });

    try {
      const response = await fetch(downloadUrl);
      if (!response.ok) {
        throw new Error(`Descarga falló: ${response.status}`);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setState((prev) => ({ ...prev, loading: false }));
      emitDiagnostic({
        action: 'Descargar',
        trackId,
        step: 'fetch download',
        message: 'Descarga completada',
        details: `filename: ${filename}\nblob size: ${blob.size} bytes\ntype: ${blob.type}`,
        level: 'info',
      });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error en descarga';
      setState((prev) => ({
        ...prev,
        loading: false,
        error: message,
      }));
      emitDiagnostic({
        action: 'Descargar',
        trackId,
        step: 'fetch download',
        message: `Excepción en descarga: ${message}`,
        details: `downloadUrl: ${downloadUrl}\nError: ${message}`,
        level: 'error',
      });
      return false;
    }
  }, [validateAndBuildProxyUrl, emitDiagnostic]);

  return { ...state, play, pause, stop, seek, setVolume, download, setError, setOnDiagnostic };
}