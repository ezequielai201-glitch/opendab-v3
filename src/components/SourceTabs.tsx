'use client';

import type { SearchSource } from '@/types/media';

interface SourceTabsProps {
  activeSource: SearchSource;
  onChange: (source: SearchSource) => void;
  disabled?: boolean;
}

const SOURCES: { value: SearchSource; label: string; icon: React.ReactNode }[] = [
  {
    value: 'all',
    label: 'Todas',
    icon: (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
      </svg>
    ),
  },
  {
    value: 'deezer',
    label: 'Deezer',
    icon: (
      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm3-13h-2v2h-2v2h2v2h2v-2h2v-2h-2v-2z" />
      </svg>
    ),
  },
  {
    value: 'youtube',
    label: 'YouTube',
    icon: (
      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
      </svg>
    ),
  },
  {
    value: 'spotify',
    label: 'Spotify',
    icon: (
      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 0C5.374 0 0 5.373 0 12s5.374 12 12 12 12-5.373 12-12S18.626 0 12 0zm5.523 17.33c-.67.67-1.646.672-2.318 0-.668-.668-.67-1.645 0-2.313l3.83-3.83c.67-.67 1.645-.67 2.315 0 .67.67.67 1.645 0 2.315l-3.828 3.828zm1.062-3.968c-.67.67-1.646.672-2.318 0-.668-.668-.67-1.645 0-2.313l4.592-4.592c.67-.67 1.645-.67 2.315 0 .67.67.67 1.645 0 2.315l-4.59 4.59zm-5.65-1.92c.67.67.67 1.645 0 2.315-.67.67-1.646.672-2.318 0-.67-.67-.67-1.645 0-2.315l3.068-3.068c.668-.668 1.645-.67 2.314 0 .67.67.67 1.645 0 2.314l-3.064 3.068zM8.35 12.282l3.475 3.475c.67.67.67 1.645 0 2.315-.67.67-1.646.672-2.318 0l-4.302-4.302c-.67-.668-.67-1.645 0-2.313.67-.67 1.645-.67 2.315 0l3.145 3.144z" />
      </svg>
    ),
  },
];

export function SourceTabs({ activeSource, onChange, disabled = false }: SourceTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Fuentes de búsqueda"
      className="flex flex-wrap gap-2"
    >
      {SOURCES.map((source) => (
        <button
          key={source.value}
          role="tab"
          aria-selected={activeSource === source.value}
          aria-controls={`panel-${source.value}`}
          id={`tab-${source.value}`}
          onClick={() => !disabled && onChange(source.value)}
          disabled={disabled}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
            activeSource === source.value
              ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/25'
              : 'bg-card text-foreground border border-border hover:bg-secondary hover:border-primary/50'
          } disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background`}
        >
          <span aria-hidden="true">{source.icon}</span>
          {source.label}
        </button>
      ))}
    </div>
  );
}