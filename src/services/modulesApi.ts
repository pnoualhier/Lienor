import { env } from '../config/env.ts';
import { notifyUnauthorized } from './apiClient.ts';

function apiUrl(path: string): string {
  const base = env.apiBaseUrl ? env.apiBaseUrl.replace(/\/$/, '') : '';
  return `${base}/api/v1${path}`;
}

export async function moduleFetch<T>(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const response = await fetch(apiUrl(path), {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    if (response.status === 401) {
      await notifyUnauthorized();
    }
    const body = (await response.json().catch(() => null)) as {
      error?: { message?: string };
      detail?: string;
    } | null;
    throw new Error(body?.error?.message ?? body?.detail ?? `Erreur serveur (${response.status})`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export async function moduleFetchBlob(path: string, accessToken: string): Promise<ArrayBuffer> {
  const response = await fetch(apiUrl(path), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error(`Impossible de récupérer le fichier (${response.status}).`);
  }
  return response.arrayBuffer();
}
