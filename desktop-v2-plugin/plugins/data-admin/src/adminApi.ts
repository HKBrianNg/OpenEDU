import type { DataAdminApi } from '../../../shared/pluginTypes';
import type { AdminNamespace } from './adminTypes';

export type AdminParams = Record<string, unknown>;

/** The platform API returns the data body and rejects on HTTP/backend errors.
 *  Older endpoints may still answer {ok,data,error}; accept both shapes. */
export async function adminCall<T>(
  api: DataAdminApi,
  namespace: AdminNamespace,
  action: string,
  params?: AdminParams,
): Promise<T> {
  const raw = await api.adminRequest<unknown>(namespace, action, params);
  if (raw && typeof raw === 'object') {
    const wrapped = raw as { ok?: unknown; data?: unknown; error?: unknown };
    // Only unwrap a real envelope. Payloads such as {ok,file,lines} are data, not envelopes.
    if ('data' in raw && 'ok' in raw) {
      if (wrapped.ok === false) {
        throw new Error(typeof wrapped.error === 'string' ? wrapped.error : `${namespace}.${action} failed`);
      }
      return (wrapped.data ?? {}) as T;
    }
  }
  return raw as T;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value === undefined || value === null ? fallback : String(value);
}

export function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function asBool(value: unknown): boolean {
  return value === true || value === 1 || value === 'true';
}

/** Loaders may return a bare array, a rows array, or a {data:{rows}} envelope. */
export function pickRows<T>(value: unknown, ...keys: string[]): T[] {
  const record = asRecord(value);
  for (const key of keys) {
    if (Array.isArray(record[key])) return record[key] as T[];
  }
  if (Array.isArray(value)) return value as T[];
  const nested = asRecord(record.data);
  for (const key of keys) {
    if (Array.isArray(nested[key])) return nested[key] as T[];
  }
  if (Array.isArray(nested.rows)) return nested.rows as T[];
  return [];
}

export function pickText(value: unknown, ...keys: string[]): string {
  const record = asRecord(value);
  const nested = asRecord(record.data);
  for (const key of keys) {
    if (typeof record[key] === 'string') return record[key] as string;
    if (typeof nested[key] === 'string') return nested[key] as string;
  }
  return '';
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return asString(error, 'Unknown error');
}

export function courseLang(courseId: string): 'zh' | 'en' {
  return courseId === 'EnglishSongs' ? 'en' : 'zh';
}

/** Browser-side FileReader helper: platform dialogs/IPC are deliberately not used. */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(asString(reader.result));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}
