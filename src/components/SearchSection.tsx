'use client';

import { SearchInput } from './SearchInput';
import { SourceTabs } from './SourceTabs';
import { Warnings } from './Warnings';
import { ErrorDisplay } from './ErrorDisplay';
import type { SearchSource } from '@/types/media';

interface SearchSectionProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSearch: (value: string) => void;
  source: SearchSource;
  onSourceChange: (source: SearchSource) => void;
  warnings: string[];
  error: string | null;
  loading: boolean;
  onErrorDismiss?: () => void;
  disabled?: boolean;
}

export function SearchSection({
  query,
  onQueryChange,
  onSearch,
  source,
  onSourceChange,
  warnings,
  error,
  loading,
  onErrorDismiss,
  disabled = false,
}: SearchSectionProps) {
  return (
    <section className="space-y-4" aria-label="Búsqueda">
      <SearchInput
        value={query}
        onChange={onQueryChange}
        onSubmit={onSearch}
        loading={loading}
        disabled={disabled}
      />

      <SourceTabs
        activeSource={source}
        onChange={onSourceChange}
        disabled={disabled}
      />

      <Warnings warnings={warnings} />

      <ErrorDisplay error={error} onDismiss={onErrorDismiss} />
    </section>
  );
}