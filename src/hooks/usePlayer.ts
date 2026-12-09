'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { injectAudioMetadata, AudioMetadataInput } from '@/lib/audioMetadata';

export interface QueueTrack {
  id: string;
  title: string;
  artist: string;
  artistId?: number;
  album?: string;
  albumId?: number;
  duration?: number;
  artworkUrl?: string;
  source: 'deezer' | 'youtube';
  sourceId: string;
  trackPosition?: number;
  streamUrl?: string; // resolved stream URL for immediate playback
}

interface UsePlayerState {
  playing: boolean;
  currentTrackId: string | null;
  currentSrc: string | null;
  progress: number;
  duration: number;
  volume: number;
  error: string | null;
  loading: boolean;
  queue: QueueTrack[];
  currentIndex: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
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
    queue: [],
    currentIndex: -1,
    shuffle: false,
    repeat: 'off',
  });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const onDiagnosticRef = useRef<(event: DiagnosticEvent) => void>(null);
  const isTransitioningRef = useRef(false);
  const recentlyPlayedRef = useRef<Set<string>>(new Set());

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
      // Only auto-advance if not manually transitioning
      if (!isTransitioningRef.current) {
        playNext();
      }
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
      let targetUrlString: string;
      const proxyParamMatch = streamUrl.match(/[?&]url=([^&]+)/);

      if (proxyParamMatch) {
        targetUrlString = decodeURIComponent(proxyParamMatch[1]);
      } else {
        targetUrlString = streamUrl;
      }

      const targetUrl = new URL(targetUrlString);

      if (targetUrl.protocol !== 'https:') {
        return { proxyUrl: null, rejectedHost: null, message: 'Protocolo no HTTPS en URL de destino' };
      }

      const allowedDomains = [
        'googlevideo.com',
        'redirector.googlevideo.com',
        'manifest.googlevideo.com',
        'i.ytimg.com',
        'yt3.ggpht.com',
        'ytds.api.ahmeday',
        'api.ahmeday',
        'ytds.api.ahmedayyad.dev',
        'spotify.com',
        'spotifycdn.com',
        'scdn.co',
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

      const finalProxyUrl = `/api/proxy?url=${encodeURIComponent(targetUrlString)}`;
      return { proxyUrl: finalProxyUrl, rejectedHost: null, message: null };
    } catch {
      return { proxyUrl: null, rejectedHost: null, message: 'URL inválida' };
    }
  }, []);

  const setError = useCallback((error: string | null) => {
    setState((prev) => ({ ...prev, error }));
  }, []);

  // Core internal function to play a specific track by index
  const playTrackAtIndex = useCallback(async (index: number, streamUrl?: string) => {
    const { queue } = state;
    if (index < 0 || index >= queue.length) return false;

    const track = queue[index];
    const audio = audioRef.current;
    if (!audio) return false;

    isTransitioningRef.current = true;

    // Use pre-resolved streamUrl from queue if available, otherwise resolve on-demand
    let proxyUrl = streamUrl ?? track.streamUrl ?? '';
    if (!proxyUrl) {
      try {
        const response = await fetch('/api/resolve-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trackId: track.id }),
        });

        const data = await response.json();

        if (!data.ok || !data.streamUrl) {
          throw new Error(data.error || 'No se pudo obtener la URL de reproducción');
        }
        proxyUrl = data.streamUrl;
        // Cache the resolved stream URL back into the queue track
        setState((prev) => ({
          ...prev,
          queue: prev.queue.map((t, i) => i === index ? { ...t, streamUrl: proxyUrl } : t),
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error al resolver audio';
        setState((prev) => ({ ...prev, loading: false, error: message }));
        isTransitioningRef.current = false;
        // Try next track on error
        playNext();
        return false;
      }
    }

    const validation = validateAndBuildProxyUrl(proxyUrl);
    if (!validation.proxyUrl) {
      const msg = validation.message || 'URL de origen no permitida (dominio no en whitelist)';
      setState((prev) => ({ ...prev, loading: false, error: msg }));
      isTransitioningRef.current = false;
      playNext();
      return false;
    }

    const finalProxyUrl = validation.proxyUrl;

    setState((prev) => ({ ...prev, loading: true, error: null, currentIndex: index }));

    // Usar Range: bytes=0-0 en lugar de HEAD - más compatible con googlevideo.com
    try {
      const response = await fetch(finalProxyUrl, {
        method: 'GET',
        headers: { 'Range': 'bytes=0-0' },
      });
      if (!response.ok && response.status !== 206) {
        throw new Error(`Origen: ${response.status}`);
      }
    } catch (err) {
      const msg = 'No se pudo iniciar la reproducción: falló la verificación del stream';
      setState((prev) => ({ ...prev, loading: false, error: msg }));
      isTransitioningRef.current = false;
      playNext();
      return false;
    }

    audio.src = finalProxyUrl;
    audio.volume = state.volume;

    try {
      await audio.play();
      recentlyPlayedRef.current.add(track.id);
      // Keep recently played set reasonable size
      if (recentlyPlayedRef.current.size > 50) {
        const first = recentlyPlayedRef.current.values().next().value;
        if (first) recentlyPlayedRef.current.delete(first);
      }

      setState((prev) => ({
        ...prev,
        playing: true,
        currentTrackId: track.id,
        currentSrc: finalProxyUrl,
        loading: false,
        progress: 0,
        error: null,
        currentIndex: index,
      }));
      isTransitioningRef.current = false;
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error al reproducir';
      setState((prev) => ({
        ...prev,
        playing: false,
        loading: false,
        error: message,
      }));
      isTransitioningRef.current = false;
      playNext();
      return false;
    }
  }, [state.queue, state.volume, validateAndBuildProxyUrl]);

  // Public play function - starts playback with optional queue
  const play = useCallback(async (trackId: string, streamUrl: string, queue?: QueueTrack[], startIndex?: number) => {
    if (queue && queue.length > 0) {
      // Find the track in the provided queue
      const idx = startIndex ?? queue.findIndex(t => t.id === trackId);
      if (idx >= 0) {
        // Pre-resolve streams for all tracks in queue that don't have streamUrl yet
        // Start with the first track (current) using the already-resolved streamUrl
        const queueWithStreams = await Promise.all(queue.map(async (t, i) => {
          if (t.streamUrl) return t;
          if (i === idx) return { ...t, streamUrl }; // Current track already has resolved URL
          // Resolve other tracks in background
          try {
            const response = await fetch('/api/resolve-audio', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ trackId: t.id }),
            });
            const data = await response.json();
            if (data.ok && data.streamUrl) {
              return { ...t, streamUrl: data.streamUrl };
            }
          } catch {
            // Silently fail, will resolve on-demand when played
          }
          return t;
        }));

        setState((prev) => ({
          ...prev,
          queue: queueWithStreams,
          currentIndex: idx,
        }));
        await playTrackAtIndex(idx, streamUrl);
        return;
      }
    }

    // Fallback: single track playback (no queue)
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
        details: `streamUrl original: ${streamUrl}\nproxyUrl generado: null (rechazado)\nDominio rechazado: ${validation.rejectedHost || 'N/A'}`,
        level: 'error',
      });
      return;
    }
    const proxyUrl = validation.proxyUrl;

    setState((prev) => ({ ...prev, loading: true, error: null, queue: [], currentIndex: -1 }));

    // Usar Range: bytes=0-0 en lugar de HEAD - más compatible con googlevideo.com
    try {
      const response = await fetch(proxyUrl, {
        method: 'GET',
        headers: { 'Range': 'bytes=0-0' },
      });
      if (!response.ok && response.status !== 206) {
        throw new Error(`Origen: ${response.status}`);
      }
    } catch (err) {
      const msg = 'No se pudo iniciar la reproducción: falló la verificación del stream';
      setState((prev) => ({ ...prev, loading: false, error: msg }));
      emitDiagnostic({
        action: 'Reproducir',
        trackId,
        step: 'proxy Range request',
        message: msg,
        details: `Paso: proxy Range request\nStatus/Error: ${err instanceof Error ? err.message : 'Error de red'}\naudio.readyState: ${audio.readyState}\nproxyUrl: ${proxyUrl}`,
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
  }, [state.volume, validateAndBuildProxyUrl, emitDiagnostic, playTrackAtIndex]);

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
    setState((prev) => ({
      ...prev,
      playing: false,
      progress: 0,
      currentTrackId: null,
      currentSrc: null,
      queue: [],
      currentIndex: -1,
    }));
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

  const playNext = useCallback(() => {
    const { queue, currentIndex, repeat, shuffle } = state;
    if (queue.length === 0) return;

    let nextIndex = currentIndex;

    if (repeat === 'one') {
      // Repeat current track
      nextIndex = currentIndex;
    } else if (shuffle) {
      // Shuffle: pick random non-recently-played track
      const available = queue
        .map((_, i) => i)
        .filter(i => i !== currentIndex && !recentlyPlayedRef.current.has(queue[i].id));
      if (available.length > 0) {
        nextIndex = available[Math.floor(Math.random() * available.length)];
      } else {
        // All tracks recently played, pick any except current
        const others = queue.map((_, i) => i).filter(i => i !== currentIndex);
        nextIndex = others.length > 0 ? others[Math.floor(Math.random() * others.length)] : currentIndex;
      }
    } else {
      // Sequential
      nextIndex = currentIndex + 1;
      if (nextIndex >= queue.length) {
        if (repeat === 'all') {
          nextIndex = 0;
        } else {
          // End of queue - trigger autoplay fallback
          triggerAutoplayFallback();
          return;
        }
      }
    }

    playTrackAtIndex(nextIndex);
  }, [state.queue, state.currentIndex, state.repeat, state.shuffle, playTrackAtIndex]);

  const playPrev = useCallback(() => {
    const { queue, currentIndex, progress } = state;
    if (queue.length === 0) return;

    // If more than 3 seconds into track, restart current
    if (progress > 3) {
      seek(0);
      return;
    }

    let prevIndex = currentIndex - 1;
    if (prevIndex < 0) {
      prevIndex = queue.length - 1;
    }
    playTrackAtIndex(prevIndex);
  }, [state.queue, state.currentIndex, state.progress, playTrackAtIndex, seek]);

  const triggerAutoplayFallback = useCallback(async () => {
    const { currentTrackId, queue } = state;
    if (!currentTrackId) return;

    // Find current track to get artistId
    const currentTrack = queue.find(t => t.id === currentTrackId);
    const artistId = currentTrack?.artistId;

    if (!artistId) {
      // No artist info, just stop
      setState((prev) => ({ ...prev, playing: false, queue: [], currentIndex: -1 }));
      return;
    }

    try {
      // Fetch artist's top tracks from Deezer
      const response = await fetch(`/api/deezer/artist/${artistId}/top?limit=20`);
      const data = await response.json();

      if (!data.ok || !data.tracks?.length) {
        setState((prev) => ({ ...prev, playing: false, queue: [], currentIndex: -1 }));
        return;
      }

      // Filter out recently played tracks
      const newTracks = data.tracks.filter((t: QueueTrack) => !recentlyPlayedRef.current.has(t.id));
      if (newTracks.length === 0) {
        setState((prev) => ({ ...prev, playing: false, queue: [], currentIndex: -1 }));
        return;
      }

      // Pre-resolve streams for new autoplay tracks
      const newTracksWithStreams = await Promise.all(newTracks.map(async (t: QueueTrack) => {
        try {
          const response = await fetch('/api/resolve-audio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ trackId: t.id }),
          });
          const data = await response.json();
          if (data.ok && data.streamUrl) {
            return { ...t, streamUrl: data.streamUrl };
          }
        } catch {
          // Silently fail, will resolve on-demand when played
        }
        return t;
      }));

      // Append to queue and play first new track
      setState((prev) => ({
        ...prev,
        queue: [...prev.queue, ...newTracksWithStreams],
      }));

      // Play first new track (index = old queue length)
      const nextIndex = queue.length;
      setTimeout(() => playTrackAtIndex(nextIndex), 100);
    } catch {
      setState((prev) => ({ ...prev, playing: false, queue: [], currentIndex: -1 }));
    }
  }, [state.currentTrackId, state.queue, playTrackAtIndex]);

  const setQueue = useCallback((queue: QueueTrack[], startIndex = 0) => {
    setState((prev) => ({
      ...prev,
      queue,
      currentIndex: Math.max(0, Math.min(startIndex, queue.length - 1)),
    }));
  }, []);

  const setShuffle = useCallback((shuffle: boolean) => {
    setState((prev) => ({ ...prev, shuffle }));
  }, []);

  const setRepeat = useCallback((repeat: 'off' | 'all' | 'one') => {
    setState((prev) => ({ ...prev, repeat }));
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setState((prev) => {
      const newQueue = prev.queue.filter((_, i) => i !== index);
      let newIndex = prev.currentIndex;
      if (index < prev.currentIndex) {
        newIndex = Math.max(0, prev.currentIndex - 1);
      } else if (index === prev.currentIndex && newQueue.length > 0) {
        newIndex = Math.min(prev.currentIndex, newQueue.length - 1);
      } else if (newQueue.length === 0) {
        newIndex = -1;
      }
      return { ...prev, queue: newQueue, currentIndex: newIndex };
    });
  }, []);

  const clearQueue = useCallback(() => {
    setState((prev) => ({ ...prev, queue: [], currentIndex: -1 }));
  }, []);

  const download = useCallback(async (trackId: string, streamUrl: string, filename: string, trackMeta?: Partial<QueueTrack>): Promise<boolean> => {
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
        details: `streamUrl original: ${streamUrl}\nproxyUrl generado: null (rechazado)\nDominio rechazado: ${validation.rejectedHost || 'N/A'}`,
        level: 'error',
      });
      return false;
    }
    const proxyUrl = validation.proxyUrl;

    // Add format parameter to proxy for proper extension detection
    const downloadUrl = `${proxyUrl}&download=1&format=mp3`;

    setState((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const response = await fetch(downloadUrl);
      if (!response.ok) {
        throw new Error(`Descarga falló: ${response.status}`);
      }

      const blob = await response.blob();

      // Inject metadata (ID3 tags) for MP3 files
      const metadataInput: AudioMetadataInput = {
        audioBlob: blob,
        format: 'mp3',
        title: trackMeta?.title || filename.replace(/\.mp3$/i, ''),
        artist: trackMeta?.artist || 'Unknown Artist',
        album: trackMeta?.album,
        artworkUrl: trackMeta?.artworkUrl,
        year: trackMeta?.album ? new Date().getFullYear().toString() : undefined,
        genre: undefined,
        trackNumber: trackMeta?.trackPosition,
      };

      const metadataResult = await injectAudioMetadata(metadataInput);

      // Trigger download with tagged blob and clean filename
      const url = URL.createObjectURL(metadataResult.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = metadataResult.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      if (!metadataResult.success && metadataResult.error) {
        console.warn('Metadata injection warning:', metadataResult.error);
      }

      setState((prev) => ({ ...prev, loading: false }));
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

  return {
    ...state,
    play,
    pause,
    stop,
    seek,
    setVolume,
    download,
    setError,
    setOnDiagnostic,
    playNext,
    playPrev,
    setQueue,
    setShuffle,
    setRepeat,
    removeFromQueue,
    clearQueue,
  };
}