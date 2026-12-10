import type { WebAdminApi } from '../../../shared/pluginTypes';
import type { Translate } from './i18n';

export interface WebAdminPageProps {
  webApi: WebAdminApi;
  t: Translate;
}

export interface DbTestResult {
  ok?: boolean;
  status?: string;
  message?: string;
  latency?: number;
  [key: string]: unknown;
}

export interface ApiLog {
  id: string;
  time: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  ip?: string;
  requestHeaders?: unknown;
  requestBody?: unknown;
  responseBody?: unknown;
}

export interface UserRow {
  id: string;
  email: string;
  nickname: string;
  role: string;
  status: string;
  created_at: string;
}

export type UserRole = 'admin' | 'user';
export type UserStatus = 'active' | 'disabled' | 'pending';

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return fallback;
  return String(value);
}

export function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Accept bare arrays, {logs:[...]}, {users:[...]}, {data:[...]} and {data:{rows:[...]}}. */
export function pickRows<T = unknown>(value: unknown, ...keys: string[]): T[] {
  if (Array.isArray(value)) return value as T[];
  const root = asRecord(value);
  for (const key of keys) {
    if (Array.isArray(root[key])) return root[key] as T[];
  }
  if (Array.isArray(root.data)) return root.data as T[];
  const nested = asRecord(root.data);
  for (const key of keys) {
    if (Array.isArray(nested[key])) return nested[key] as T[];
  }
  if (Array.isArray(nested.rows)) return nested.rows as T[];
  return [];
}

export function pickMessage(value: unknown): string {
  const root = asRecord(value);
  const nested = asRecord(root.data);
  for (const source of [root, nested]) {
    if (typeof source.message === 'string' && source.message) return source.message;
    if (typeof source.error === 'string' && source.error) return source.error;
  }
  return '';
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message || fallback;
  return asString(error, fallback) || fallback;
}

export function formatTime(value: string): string {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
