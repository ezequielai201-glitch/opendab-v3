'use client';

interface WarningsProps {
  warnings: string[];
}

export function Warnings({ warnings }: WarningsProps) {
  if (!warnings || warnings.length === 0) {
    return null;
  }

  return (
    <div
      role="alert"
      className="mb-6 p-4 bg-warning/10 border border-warning/30 rounded-xl"
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        <svg
          className="w-5 h-5 text-warning flex-shrink-0 mt-0.5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
          />
        </svg>
        <div className="flex-1 min-w-0">
          <p className="font-medium text-warning-foreground">Avisos de los proveedores</p>
          <ul className="list-disc list-inside mt-2 space-y-1 text-sm text-warning-foreground/90">
            {warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}