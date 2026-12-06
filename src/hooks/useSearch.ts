'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import type { SearchResponse, Track, SearchSource } from '@/types/media';

interface UseSearchState {
  tracks: Track[];
  warnings: string[];
  loading: boolean;
  error: string | null;
}

export function useSearch() {
  const [state, setState] = useState<UseSearchState>({
    tracks: [],
    warnings: [],
    loading: false,
    error: null,
  });
  const abortRef = useRef<AbortController | null>(null);
  const queryRef = useRef<string>('');

  const search = useCallback(async (query: string, source: SearchSource = 'all') => {
    queryRef.current = query.trim();
    if (!queryRef.current) {
      setState({ tracks: [], warnings: [], loading: false, error: null });
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setState((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const params = new URLSearchParams({ q: queryRef.current, source });
      const response = await fetch(`/api/search?${params.toString()}`, {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data: SearchResponse = await response.json();

      if (controller.signal.aborted) return;
      if (queryRef.current !== query.trim()) return;

      setState({
        tracks: data.tracks,
        warnings: data.warnings || [],
        loading: false,
        error: null,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (queryRef.current !== query.trim()) return;

      setState((prev) => ({
        ...prev,
        loading: false,
        error: error instanceof Error ? error.message : 'Error de búsqueda',
      }));
    }
  }, []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    queryRef.current = '';
    setState({ tracks: [], warnings: [], loading: false, error: null });
  }, []);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  return { ...state, search, clear };
}