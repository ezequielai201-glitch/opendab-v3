'use client';

import { SearchInput } from './SearchInput';
import { Warnings } from './Warnings';
import { ErrorDisplay } from './ErrorDisplay';

interface SearchSectionProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSearch: (value: string) => void;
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

      <Warnings warnings={warnings} />

      <ErrorDisplay error={error} onDismiss={onErrorDismiss} />
    </section>
  );
}