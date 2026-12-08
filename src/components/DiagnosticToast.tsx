'use client';

import React, { useState, useEffect } from 'react';

export type DiagnosticLevel = 'error' | 'warning' | 'info';

export interface DiagnosticToast {
  id: string;
  level: DiagnosticLevel;
  action: string;           // 'Reproducir', 'Descargar', 'Buscar', 'Proxy', 'Audio', etc.
  trackTitle?: string;
  source?: string;
  message: string;
  details?: string;         // step, status, URL, code, etc.
  timestamp: number;
  dismissible: boolean;
}

interface DiagnosticContextValue {
  toasts: DiagnosticToast[];
  addToast: (toast: Omit<DiagnosticToast, 'id' | 'timestamp'>) => void;
  dismissToast: (id: string) => void;
  clearAll: () => void;
}

const DiagnosticContext = React.createContext<DiagnosticContextValue | null>(null);

// Máximo de toasts simultáneos
const MAX_TOASTS = 2;

export function DiagnosticProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<DiagnosticToast[]>([]);

  const addToast = (toast: Omit<DiagnosticToast, 'id' | 'timestamp'>) => {
    // Evitar duplicados: misma acción + mismo mensaje
    setToasts(prev => {
      const isDuplicate = prev.some(
        t => t.action === toast.action && t.message === toast.message && t.level === toast.level
      );
      if (isDuplicate) return prev;

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const newToast = { ...toast, id, timestamp: Date.now() };
      const updated = [...prev, newToast];
      // Mantener solo los últimos MAX_TOASTS
      return updated.slice(-MAX_TOASTS);
    });
  };

  const dismissToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  const clearAll = () => setToasts([]);

  return (
    <DiagnosticContext.Provider value={{ toasts, addToast, dismissToast, clearAll }}>
      {children}
      <DiagnosticToastList toasts={toasts} onDismiss={dismissToast} />
    </DiagnosticContext.Provider>
  );
}

export function useDiagnostic() {
  const ctx = React.useContext(DiagnosticContext);
  if (!ctx) {
    throw new Error('useDiagnostic must be used within DiagnosticProvider');
  }
  return ctx;
}

function DiagnosticToastList({ toasts, onDismiss }: { toasts: DiagnosticToast[]; onDismiss: (id: string) => void }) {
  if (toasts.length === 0) return null;

  const LEVEL_STYLES: Record<DiagnosticLevel, { bg: string; border: string; icon: React.ReactNode }> = {
    error: {
      bg: 'bg-destructive/10',
      border: 'border-destructive/30',
      icon: (
        <svg className="w-5 h-5 text-destructive flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
    warning: {
      bg: 'bg-warning/10',
      border: 'border-warning/30',
      icon: (
        <svg className="w-5 h-5 text-warning flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      ),
    },
    info: {
      bg: 'bg-primary/10',
      border: 'border-primary/30',
      icon: (
        <svg className="w-5 h-5 text-primary flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
  };

  return (
    <div
      className="fixed top-4 right-4 z-[100] flex flex-col gap-2 max-w-md w-full pointer-events-none"
      role="region"
      aria-label="Notificaciones del sistema"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-start gap-3 p-4 rounded-xl border shadow-lg animate-slide-in ${LEVEL_STYLES[toast.level].bg} ${LEVEL_STYLES[toast.level].border}`}
          role="alert"
          aria-live={toast.level === 'error' ? 'assertive' : 'polite'}
        >
          <div className="flex-shrink-0 mt-0.5">{LEVEL_STYLES[toast.level].icon}</div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-foreground capitalize">{toast.level}</span>
                  <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-muted text-muted-foreground">
                    {toast.action}
                  </span>
                  {toast.source && (
                    <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-primary/20 text-primary border border-primary/30">
                      {toast.source}
                    </span>
                  )}
                </div>
                {toast.trackTitle && (
                  <p className="mt-1 font-medium text-foreground truncate" title={toast.trackTitle}>
                    {toast.trackTitle}
                  </p>
                )}
                <p className="mt-1 text-sm text-muted-foreground">{toast.message}</p>
                {toast.details && (
                  <details className="mt-2 group">
                    <summary className="cursor-pointer text-xs text-muted-foreground/80 hover:text-muted-foreground flex items-center gap-1">
                      <span>Detalles técnicos</span>
                      <svg className="w-3 h-3 transition-transform group-open:rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </summary>
                    <pre className="mt-2 p-3 bg-black/50 rounded text-xs text-green-300 overflow-x-auto whitespace-pre-wrap font-mono max-h-40 overflow-y-auto">
{toast.details}
                    </pre>
                  </details>
                )}
              </div>
              {toast.dismissible && (
                <button
                  onClick={() => onDismiss(toast.id)}
                  className="flex-shrink-0 p-1 rounded-lg text-muted-foreground/60 hover:text-foreground hover:bg-white/10 transition-colors"
                  aria-label={`Descartar notificación: ${toast.action}`}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}