import type {
  CitationSource,
  LocalMandiRate,
  NearbyPlace,
  OnlineItemComparison,
} from './api';
import { makeItemKey } from './units';

export const ONLINE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const LOCAL_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const ONLINE_PREFIX = 'shopmint_online_v1:';
const LOCAL_PREFIX = 'shopmint_local_v1:';

export interface CachedOnlinePayload {
  checkedAt: number;
  regionLabel: string;
  itemsByKey: Record<string, OnlineItemComparison>;
  sources: CitationSource[];
}

export interface CachedLocalPayload {
  checkedAt: number;
  regionLabel: string;
  marketSummary: string;
  places: NearbyPlace[];
  ratesByKey: Record<string, LocalMandiRate>;
  sources: CitationSource[];
  warnings: string[];
}

export function buildLocationCacheKey(loc: {
  postalCode?: string;
  locality?: string;
  district?: string;
  state?: string;
  latitude?: number;
  longitude?: number;
}): string {
  const pin = (loc.postalCode || '').replace(/\D/g, '').slice(0, 6);
  if (pin.length === 6) return `pin:${pin}`;
  if (
    typeof loc.latitude === 'number' &&
    Number.isFinite(loc.latitude) &&
    typeof loc.longitude === 'number' &&
    Number.isFinite(loc.longitude)
  ) {
    return `geo:${loc.latitude.toFixed(2)},${loc.longitude.toFixed(2)}`;
  }
  const slug = [loc.locality, loc.district, loc.state]
    .filter(Boolean)
    .join('|')
    .toLowerCase()
    .trim();
  return slug ? `area:${slug}` : 'india';
}

export function buildItemSigKey(name: string, unit: string, qty: number): string {
  return `${makeItemKey(name)}::${unit.trim().toLowerCase()}::${Number(qty) || 0}`;
}

export function readOnlineCache(locKey: string): CachedOnlinePayload | null {
  try {
    const raw = window.localStorage.getItem(`${ONLINE_PREFIX}${locKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedOnlinePayload;
    if (!parsed || typeof parsed.checkedAt !== 'number') return null;
    if (Date.now() - parsed.checkedAt > ONLINE_CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeOnlineCache(locKey: string, payload: CachedOnlinePayload): void {
  try {
    window.localStorage.setItem(`${ONLINE_PREFIX}${locKey}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function readLocalCache(locKey: string): CachedLocalPayload | null {
  try {
    const raw = window.localStorage.getItem(`${LOCAL_PREFIX}${locKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedLocalPayload;
    if (!parsed || typeof parsed.checkedAt !== 'number') return null;
    if (Date.now() - parsed.checkedAt > LOCAL_CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalCache(locKey: string, payload: CachedLocalPayload): void {
  try {
    window.localStorage.setItem(`${LOCAL_PREFIX}${locKey}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearLocalCache(locKey: string): void {
  try {
    window.localStorage.removeItem(`${LOCAL_PREFIX}${locKey}`);
  } catch {
    // Ignore storage errors
  }
}

export function formatRelativeAge(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}
