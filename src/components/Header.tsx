'use client';

import Link from 'next/link';

export function Header() {
  return (
    <header className="mb-10">
      <div className="flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3" aria-label="OpenDAB v3 - Inicio">
          <svg
            className="w-10 h-10 text-primary"
            fill="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M12 3C16.97 3 21 7.03 21 12S16.97 21 12 21 3 16.97 3 12 7.03 3 12 3zm0 1.5c-3.03 0-5.5 2.47-5.5 5.5S8.97 17.5 12 17.5 17.5 15.03 17.5 12 15.03 4.5 12 4.5z" />
            <path d="M12 5c2.48 0 4.5 2.02 4.5 4.5S14.48 14 12 14 7.5 11.98 7.5 9.5 9.52 5 12 5zm0 7c1.38 0 2.5-1.12 2.5-2.5S13.38 7 12 7 9.5 8.12 9.5 9.5 10.62 12 12 12z" />
          </svg>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">OpenDAB</h1>
            <p className="text-xs text-muted-foreground">v3 — Multi-source music search &amp; player</p>
          </div>
        </Link>
        <nav className="flex items-center gap-2" aria-label="Navegación principal">
          <Link
            href="/"
            className="px-4 py-2 text-sm font-medium text-primary-foreground bg-primary rounded-lg hover:opacity-90 transition-opacity"
            aria-current="page"
          >
            Buscar
          </Link>
        </nav>
      </div>
    </header>
  );
}