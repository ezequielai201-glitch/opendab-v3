/**
 * Audio Metadata Helper for opendab-v3
 * Injects ID3 tags (MP3) with title, artist, album, cover art
 * Based on mp3-downloader-v2-main/lib/audioMetadata.ts
 * Falls back gracefully to original blob on any error
 */

import { ID3Writer } from 'browser-id3-writer'

export interface AudioMetadataInput {
  audioBlob: Blob
  format: 'mp3' | 'm4a'
  title: string
  artist: string
  album?: string
  artworkUrl?: string
  year?: string
  genre?: string
  trackNumber?: number
  totalTracks?: number
}

export interface AudioMetadataOutput {
  blob: Blob
  filename: string
  success: boolean
  error?: string
}

/**
 * Clean title by removing common metadata tags from YouTube/Deezer
 */
const TITLE_CLEANUP_PATTERNS = [
  // Leading patterns (at start of title)
  /^\s*[\[\(]\s*(official\s+(video|audio|lyric|music|visualizer)\s*[\]\)])/gi,
  /^\s*[\[\(]\s*(video\s+oficial|audio\s+oficial|letra|lyrics?|visualizer)\s*[\]\)]/gi,
  /^\s*[\[\(]\s*(official|audio|video|lyrics?|hd|hq|4k)\s*[\]\)]/gi,
  /^\s*[\[\(]\s*(en\s+vivo|live)\s*[\]\)]/gi,
  // Trailing patterns (at end of title)
  /\s*[\[\(]\s*(official\s+(video|audio|lyric|music|visualizer)\s*[\]\)])\s*$/gi,
  /\s*[\[\(]\s*(video\s+oficial|audio\s+oficial|letra|lyrics?|visualizer)\s*[\]\)]\s*$/gi,
  /\s*[\[\(]\s*(official|audio|video|lyrics?|hd|hq|4k)\s*[\]\)]\s*$/gi,
  /\s*[\[\(]\s*(en\s+vivo|live)\s*[\]\)]\s*$/gi,
  // Leading/trailing dashes
  /^\s*[-–—]\s*/,
  /\s*[-–—]\s*$/,
]

const SEPARATOR_PATTERNS = [
  /\s+-\s+/,
  /\s+–\s+/,
  /\s+—\s+/,
  /\s*\|\s+/,
  /\s*:\s+/,
]

/**
 * Clean title by removing common YouTube/Deezer metadata tags
 */
export function cleanTitle(rawTitle: string): string {
  let title = rawTitle.trim()

  // Remove common patterns
  for (const pattern of TITLE_CLEANUP_PATTERNS) {
    title = title.replace(pattern, '')
  }

  // Normalize whitespace
  title = title.replace(/\s+/g, ' ').trim()

  return title
}

/**
 * Try to split "Artist - Title" format
 * Returns { artist, title } or null if not detected
 */
export function parseArtistTitle(title: string): { artist: string; title: string } | null {
  for (const pattern of SEPARATOR_PATTERNS) {
    const parts = title.split(pattern)
    if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
      return {
        artist: parts[0].trim(),
        title: parts[1].trim(),
      }
    }
  }
  return null
}

/**
 * Download thumbnail as ArrayBuffer with fallback URLs for higher quality
 */
export async function fetchThumbnailAsArrayBuffer(thumbnailUrl: string): Promise<ArrayBuffer | null> {
  if (!thumbnailUrl) return null

  // Try to upgrade thumbnail quality
  const urlsToTry: string[] = []

  if (thumbnailUrl.includes('maxresdefault')) {
    urlsToTry.push(thumbnailUrl)
  } else {
    // Try higher quality variants
    const hqUrl = thumbnailUrl
      .replace('/default\.jpg$', '/hqdefault.jpg')
      .replace('/mqdefault\.jpg$', '/hqdefault.jpg')
      .replace('/sddefault\.jpg$', '/maxresdefault.jpg')
    urlsToTry.push(hqUrl)
    urlsToTry.push(thumbnailUrl)
  }

  // Also try maxresdefault if not already tried
  const maxresUrl = thumbnailUrl
    .replace(/\/hqdefault\.jpg$/, '/maxresdefault.jpg')
    .replace(/\/mqdefault\.jpg$/, '/maxresdefault.jpg')
    .replace(/\/sddefault\.jpg$/, '/maxresdefault.jpg')
    .replace(/\/default\.jpg$/, '/maxresdefault.jpg')
  if (!urlsToTry.includes(maxresUrl)) {
    urlsToTry.push(maxresUrl)
  }

  for (const url of urlsToTry) {
    try {
      const response = await fetch(url, {
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-cache',
      })
      if (response.ok) {
        const arrayBuffer = await response.arrayBuffer()
        if (arrayBuffer.byteLength > 1000) { // Valid image should be > 1KB
          return arrayBuffer
        }
      }
    } catch {
      // Continue to next URL
    }
  }

  return null
}

/**
 * Write ID3 tags to MP3 blob
 */
async function writeMp3Tags(
  audioBlob: Blob,
  title: string,
  artist: string,
  coverArrayBuffer: ArrayBuffer | null,
  album?: string,
  genre?: string,
  year?: string,
  trackNumber?: number,
  totalTracks?: number
): Promise<Blob> {
  const arrayBuffer = await audioBlob.arrayBuffer()
  const writer = new ID3Writer(arrayBuffer)

  ;(writer as any).setFrame('TIT2', title)
  ;(writer as any).setFrame('TPE1', [artist])
  ;(writer as any).setFrame('TPE2', [artist]) // Album artist
  ;(writer as any).setFrame('TALB', album?.toLowerCase() || 'Unknown Album')

  if (genre?.trim()) {
    ;(writer as any).setFrame('TCON', genre.trim().toLowerCase())
  }
  if (year?.trim()) {
    ;(writer as any).setFrame('TYER', year.trim())
  }
  if (trackNumber && totalTracks) {
    ;(writer as any).setFrame('TRCK', `${trackNumber}/${totalTracks}`)
  } else if (trackNumber) {
    ;(writer as any).setFrame('TRCK', String(trackNumber))
  }

  if (coverArrayBuffer) {
    writer.setFrame('APIC', {
      type: 3, // Cover front
      data: coverArrayBuffer,
      description: 'Cover',
    })
  }

  const taggedArrayBuffer = writer.addTag()
  return new Blob([taggedArrayBuffer], { type: 'audio/mpeg' })
}

/**
 * Generate clean filename
 */
export function generateFilename(artist: string, title: string, format: 'mp3' | 'm4a'): string {
  const sanitize = (str: string) =>
    str
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
      .replace(/^\.+/, '')
      .trim()

  const cleanArtist = sanitize(artist)
  const cleanTitle = sanitize(title)

  if (cleanArtist && cleanTitle) {
    return `${cleanArtist} - ${cleanTitle}.${format}`
  }
  return `${cleanTitle || cleanArtist || 'audio'}.${format}`
}

/**
 * Main function: inject metadata into audio blob
 * For MP3: writes ID3 tags with title, artist, album, cover, year, genre, track number
 * For M4A: returns original blob (M4A tagging not implemented to avoid corruption)
 */
export async function injectAudioMetadata(input: AudioMetadataInput): Promise<AudioMetadataOutput> {
  const { audioBlob, format, title, artist, album, artworkUrl, year, genre, trackNumber, totalTracks } = input

  try {
    // 1. Clean title
    const cleanedTitle = cleanTitle(title)

    // 2. Try to parse artist/title from cleaned title if not provided separately
    let finalArtist = artist
    let finalTitle = cleanedTitle

    if (!artist || artist === 'Unknown Artist') {
      const parsed = parseArtistTitle(cleanedTitle)
      if (parsed) {
        finalArtist = parsed.artist
        finalTitle = parsed.title
      }
    }

    // 3. Fetch thumbnail/cover art
    let coverArrayBuffer: ArrayBuffer | null = null
    if (artworkUrl) {
      coverArrayBuffer = await fetchThumbnailAsArrayBuffer(artworkUrl)
    }

    // 4. Write tags based on format
    if (format === 'mp3') {
      const taggedBlob = await writeMp3Tags(
        audioBlob,
        finalTitle,
        finalArtist,
        coverArrayBuffer,
        album,
        genre,
        year,
        trackNumber,
        totalTracks
      )

      return {
        blob: taggedBlob,
        filename: generateFilename(finalArtist, finalTitle, format),
        success: true,
      }
    } else if (format === 'm4a') {
      // For M4A, fallback to original to avoid corruption
      // MP4 atom manipulation is complex and error-prone in browser
      return {
        blob: audioBlob,
        filename: generateFilename(finalArtist, finalTitle, 'm4a'),
        success: false,
        error: 'M4A tagging not supported - downloaded without metadata',
      }
    } else {
      return {
        blob: audioBlob,
        filename: generateFilename(finalArtist, finalTitle, format),
        success: false,
        error: `Unsupported format: ${format}`,
      }
    }
  } catch (error) {
    // Fallback: return original blob with best-effort filename
    const cleanedTitle = cleanTitle(title)
    const parsed = parseArtistTitle(cleanedTitle)
    const finalArtist = parsed?.artist || artist || 'Unknown Artist'
    const finalTitle = parsed?.title || cleanedTitle || 'Unknown Title'

    return {
      blob: audioBlob,
      filename: generateFilename(finalArtist, finalTitle, format),
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error during metadata injection',
    }
  }
}

/**
 * Trigger download in browser
 */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // Release object URL after a delay to ensure download starts
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}