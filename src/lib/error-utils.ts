/**
 * Utilidades para serialización segura de errores
 * Evita que aparezcan "[object Object]" en la UI
 */

/**
 * Extrae un mensaje legible de cualquier valor de error
 * Maneja: Error, string, objetos con .message/.error, objetos anidados (YouTube API), null/undefined
 */
export function getErrorMessage(error: unknown): string {
  if (!error) return 'Error desconocido';

  // Error nativo
  if (error instanceof Error) return error.message;

  // String directo
  if (typeof error === 'string') return error;

  // Objeto plano - intentar extraer mensaje
  if (typeof error === 'object') {
    const obj = error as Record<string, unknown>;

    // Campos directos comunes
    if (typeof obj.message === 'string') return obj.message;
    if (typeof obj.error === 'string') return obj.error;
    if (typeof obj.msg === 'string') return obj.msg;
    if (typeof obj.detail === 'string') return obj.detail;

    // Error anidado estilo YouTube API: { error: { message: "...", code: ..., errors: [...] } }
    if (obj.error && typeof obj.error === 'object') {
      const nested = obj.error as Record<string, unknown>;
      if (typeof nested.message === 'string') return nested.message;
      if (typeof nested.error === 'string') return nested.error;
      // Array de errores (YouTube API errors array)
      if (Array.isArray(nested.errors) && nested.errors.length > 0) {
        const firstErr = nested.errors[0];
        if (firstErr && typeof firstErr === 'object') {
          const errObj = firstErr as Record<string, unknown>;
          if (typeof errObj.message === 'string') return errObj.message;
          if (typeof errObj.reason === 'string') return errObj.reason;
        }
      }
    }

    // Fallback: serializar con JSON si es un objeto simple
    try {
      const json = JSON.stringify(error);
      // Evitar "[object Object]" y strings muy largos
      if (json !== '{}' && json.length < 500) return json;
    } catch {
      // Ignorar errores de serialización
    }
  }

  // Fallback final
  return String(error);
}

/**
 * Serializa un error de forma segura para logging/debugging
 * Incluye stack trace si está disponible
 */
export function serializeError(error: unknown): string {
  const message = getErrorMessage(error);
  if (error instanceof Error && error.stack) {
    return `${message}\n${error.stack}`;
  }
  return message;
}

/**
 * Crea un Error a partir de cualquier valor, garantizando un mensaje legible
 */
export function toError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(getErrorMessage(error));
}

/**
 * Tipo para respuestas de error de APIs conocidas
 */
export interface ApiErrorResponse {
  error?: string | { message?: string; code?: number; errors?: Array<{ reason?: string; message?: string }> };
  message?: string;
  msg?: string;
  detail?: string;
  [key: string]: unknown;
}

/**
 * Extrae mensaje de respuesta de API (para uso en fetch responses)
 */
export function extractApiErrorMessage(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const obj = data as ApiErrorResponse;

  // Direct string fields
  if (typeof obj.error === 'string') return obj.error;
  if (typeof obj.message === 'string') return obj.message;
  if (typeof obj.msg === 'string') return obj.msg;
  if (typeof obj.detail === 'string') return obj.detail;

  // Nested error object (YouTube API, etc.)
  if (obj.error && typeof obj.error === 'object') {
    const nested = obj.error as Record<string, unknown>;
    if (typeof nested.message === 'string') return nested.message;
    if (typeof nested.error === 'string') return nested.error;
    // Array of errors (YouTube API errors array)
    if (Array.isArray(nested.errors) && nested.errors.length > 0) {
      const firstErr = nested.errors[0];
      if (firstErr && typeof firstErr === 'object') {
        const errObj = firstErr as Record<string, unknown>;
        if (typeof errObj.message === 'string') return errObj.message;
        if (typeof errObj.reason === 'string') return errObj.reason;
      }
    }
  }

  return undefined;
}