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

  const validateAndBuildProxyUrl = useCallback((streamUrl: string): string | null => {
    try {
      const url = new URL(streamUrl);
      if (url.protocol !== 'https:') return null;
      const allowedDomains = [
        'googlevideo.com',
        'i.ytimg.com',
        'yt3.ggpht.com',
        'ytds.api.ahmeday',
        'api.ahmeday',
        'spotify.com',
        'spotifycdn.com',
        'scdn.co',
        'deezer.com',
        'cdn.deezer.com',
        'dzcdn.net',
        'preview.deezer.com',
      ];
      const hostname = url.hostname.toLowerCase().replace(/^www\./, '');
      const allowed = allowedDomains.some((d) => hostname === d || hostname.endsWith(`.${d}`));
      if (!allowed) return null;
      return `/api/proxy?url=${encodeURIComponent(streamUrl)}`;
    } catch {
      return null;
    }
  }, []);

  const setError = useCallback((error: string | null) => {
    setState((prev) => ({ ...prev, error }));
  }, []);

  const play = useCallback(async (trackId: string, streamUrl: string) => {
    const audio = audioRef.current;
    if (!audio) return;

    const proxyUrl = validateAndBuildProxyUrl(streamUrl);
    if (!proxyUrl) {
      setState((prev) => ({ ...prev, error: 'URL de origen no permitida', loading: false }));
      return;
    }

    setState((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const response = await fetch(proxyUrl, { method: 'HEAD' });
      if (!response.ok) {
        throw new Error(`Origen: ${response.status}`);
      }
    } catch {
      setState((prev) => ({ ...prev, loading: false, error: 'No se pudo verificar el stream' }));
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
    }
  }, [state.volume, validateAndBuildProxyUrl]);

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
    const proxyUrl = validateAndBuildProxyUrl(streamUrl);
    if (!proxyUrl) {
      setState((prev) => ({ ...prev, error: 'URL de origen no permitida para descarga' }));
      return false;
    }

    // Add download parameter to trigger Content-Disposition: attachment
    const downloadUrl = `${proxyUrl}&download=1`;

    setState((prev) => ({ ...prev, loading: true, error: null }));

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
      return true;
    } catch (error) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Error en descarga',
      }));
      return false;
    }
  }, [validateAndBuildProxyUrl]);

  return { ...state, play, pause, stop, seek, setVolume, download, setError };
}