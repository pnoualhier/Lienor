import type { ApiErrorPayload } from '../types/api.ts';

export class AppError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly requestId?: string;
  readonly retryable: boolean;

  constructor(options: {
    message: string;
    code: string;
    status?: number;
    requestId?: string;
    retryable?: boolean;
    cause?: unknown;
  }) {
    super(options.message, { cause: options.cause });
    this.name = 'AppError';
    this.code = options.code;
    this.status = options.status;
    this.requestId = options.requestId;
    this.retryable = options.retryable ?? false;
  }
}

export function isApiErrorPayload(value: unknown): value is ApiErrorPayload {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false;
  }
  const err = (value as { error?: unknown }).error;
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    'message' in err &&
    typeof (err as { code: unknown }).code === 'string' &&
    typeof (err as { message: unknown }).message === 'string'
  );
}

export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new AppError({
      code: 'REQUEST_TIMEOUT',
      message: 'Le serveur met trop de temps à répondre. Veuillez réessayer.',
      retryable: true,
      cause: error,
    });
  }
  if (error instanceof TypeError) {
    return new AppError({
      code: 'NETWORK_ERROR',
      message:
        'Impossible de joindre le serveur Lienor. Vérifiez votre connexion ou l’état du service backend.',
      retryable: true,
      cause: error,
    });
  }
  if (error instanceof Error) {
    return new AppError({
      code: 'UNEXPECTED_ERROR',
      message: error.message || 'Une erreur inattendue est survenue.',
      retryable: false,
      cause: error,
    });
  }
  return new AppError({
    code: 'UNKNOWN_ERROR',
    message: 'Une erreur inattendue est survenue.',
    retryable: false,
    cause: error,
  });
}

export function getUserFriendlyMessage(error: unknown): string {
  return normalizeError(error).message;
}
