/**
 * Centralized frontend environment configuration.
 * Only non-sensitive public configuration belongs here (VITE_*).
 */

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

const rawApiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
const rawAppName = import.meta.env.VITE_APP_NAME ?? 'Lienor';
const rawMatrixBaseUrl = import.meta.env.VITE_MATRIX_BASE_URL ?? '';

export const env = {
  appName: rawAppName.trim() || 'Lienor',
  apiBaseUrl: trimTrailingSlash(rawApiBaseUrl.trim()),
  matrixBaseUrl: trimTrailingSlash(rawMatrixBaseUrl.trim()),
  mode: import.meta.env.MODE,
  isDev: import.meta.env.DEV,
  isProd: import.meta.env.PROD,
  appVersion: '0.1.0',
} as const;
