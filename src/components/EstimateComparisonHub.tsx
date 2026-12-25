import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MapPin,
  Navigation,
  RefreshCw,
  Share2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Check,
  Store,
  Plus,
  Trash2,
  AlertTriangle,
  Loader2,
  Sparkles,
  Globe,
  X,
} from 'lucide-react';
import {
  PRICE_SOURCE_LABELS,
  STANDARD_UNITS,
  type LocalQuote,
  type PriceHistoryEntry,
  type ShoppingItem,
  type UserProfile,
} from '../types';
import { convertUnitPrice, formatINR, makeItemKey, todayISO } from '../lib/units';
import {
  estimatePricesWithAI,
  fetchLocalRates,
  fetchOnlinePrices,
  type CitationSource,
  type LocalMandiRate,
  type NearbyPlace,
  type OnlineItemComparison,
  type OnlineStoreName,
} from '../lib/api';
import { requestCurrentLocation } from '../lib/location';
import { lookupIndianPincode } from '../lib/pincode';
import {
  buildItemSigKey,
  buildLocationCacheKey,
  clearLocalCache,
  formatRelativeAge,
  readLocalCache,
  readOnlineCache,
  writeLocalCache,
  writeOnlineCache,
} from '../lib/priceCache';
import { lookupFreeIndiaPriceGuide } from '../lib/indiaPriceGuide';
import { formatDistanceLabel } from '../lib/freePlaces';

const ONLINE_STORE_ORDER: OnlineStoreName[] = [
  'BigBasket',
  'Blinkit',
  'Zepto',
  'JioMart',
  'Amazon Fresh',
];

const STORE_SEARCH_URLS: Record<OnlineStoreName, (q: string) => string> = {
  BigBasket: (q) => `https://www.bigbasket.com/ps/?q=${encodeURIComponent(q)}`,
  Blinkit: (q) => `https://blinkit.com/s/?q=${encodeURIComponent(q)}`,
  Zepto: (q) => `https://www.zeptonow.com/search?query=${encodeURIComponent(q)}`,
  JioMart: (q) => `https://www.jiomart.com/search/${encodeURIComponent(q)}`,
  'Amazon Fresh': (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}&i=nowstore`,
};

const FRESHNESS_DAYS = 7;

function isQuoteFresh(checkedDate: string): boolean {
  if (!checkedDate) return false;
  const ts = Date.parse(checkedDate);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts <= FRESHNESS_DAYS * 24 * 60 * 60 * 1000;
}

function renderSummaryLines(text: string): React.ReactNode {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim())
    .filter(Boolean)
    .slice(0, 12);

  return (
    <div className="space-y-1 text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
      {lines.map((line, i) => (
        <p key={i} className={line.startsWith('-') || line.startsWith('•') ? 'pl-2' : 'font-medium text-[#1E293B] dark:text-[#E2E8F0]'}>
          {line.replace(/^[-*]\s+/, '· ')}
        </p>
      ))}
    </div>
  );
}

interface ActiveLocation {
  state: string;
  district: string;
  locality: string;
  postalCode: string;
  latitude?: number;
  longitude?: number;
}

interface EstimateComparisonHubProps {
  items: ShoppingItem[];
  localQuotes: LocalQuote[];
  priceHistory: PriceHistoryEntry[];
  profile: UserProfile | null;
  isOnline: boolean;
  totalEstimated: number;
  estimateCheckSummary: {
    pricedCount: number;
    unpricedCount: number;
    excludedCount: number;
  };
  onUpdateItemEstimate: (
    itemId: string,
    patch: {
      estimatedUnitPrice: number;
      estimatedTotal: number;
      priceSource: ShoppingItem['priceSource'];
      priceConfidence: ShoppingItem['priceConfidence'];
      excludedFromEstimate?: boolean;
      priceUnavailable?: boolean;
    },
  ) => Promise<void>;
  onUpdateItemDetails: (
    itemId: string,
    patch: Partial<Pick<ShoppingItem, 'excludedFromEstimate'>>,
  ) => Promise<void>;
  onAddLocalQuote: (input: {
    itemName: string;
    quantity: number;
    unit: string;
    priceTotal: number;
    shopName: string;
    locality?: string;
    sourceUrl?: string;
    checkedDate?: string;
  }) => Promise<void>;
  onDeleteLocalQuote: (quoteId: string) => Promise<void>;
  onSaveLocation?: (patch: {
    state?: string;
    district?: string;
    locality?: string;
    postalCode?: string;
  }) => void;
  onApplyHistoryPrices: () => Promise<void>;
  onShare?: () => void;
  onNotify?: (msg: string) => void;
}

export const EstimateComparisonHub: React.FC<EstimateComparisonHubProps> = ({
  items,
  localQuotes,
  priceHistory,
  profile,
  isOnline,
  totalEstimated,
  estimateCheckSummary,
  onUpdateItemEstimate,
  onUpdateItemDetails,
  onAddLocalQuote,
  onDeleteLocalQuote,
  onSaveLocation,
  onApplyHistoryPrices,
  onShare,
  onNotify,
}) => {
  // Inline location state (syncs with profile while supporting immediate GPS coordinates)
  const [activeLoc, setActiveLoc] = useState<ActiveLocation>(() => ({
    state: profile?.state || '',
    district: profile?.district || '',
    locality: profile?.locality || '',
    postalCode: profile?.postalCode || '',
  }));
  const [pinInput, setPinInput] = useState(profile?.postalCode || '');
  const [showPinEditor, setShowPinEditor] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [lookingUpPin, setLookingUpPin] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  useEffect(() => {
    setActiveLoc((prev) => {
      if (
        prev.postalCode === (profile?.postalCode || '') &&
        prev.locality === (profile?.locality || '') &&
        prev.district === (profile?.district || '') &&
        prev.state === (profile?.state || '')
      ) {
        return prev;
      }
      return {
        ...prev,
        state: profile?.state || '',
        district: profile?.district || '',
        locality: profile?.locality || '',
        postalCode: profile?.postalCode || '',
      };
    });
    if (!showPinEditor && profile?.postalCode) {
      setPinInput(profile.postalCode);
    }
  }, [profile?.state, profile?.district, profile?.locality, profile?.postalCode, showPinEditor]);

  const locLabel = useMemo(() => {
    const parts = [activeLoc.locality, activeLoc.district, activeLoc.state].filter(Boolean);
    const pinPart = activeLoc.postalCode ? `${activeLoc.postalCode}` : '';
    if (parts.length > 0 && pinPart) return `${parts.slice(0, 2).join(', ')} · ${pinPart}`;
    if (parts.length > 0) return parts.slice(0, 2).join(', ');
    if (pinPart) return `PIN ${pinPart}`;
    if (typeof activeLoc.latitude === 'number' && typeof activeLoc.longitude === 'number') {
      return `GPS ${activeLoc.latitude.toFixed(3)}, ${activeLoc.longitude.toFixed(3)}`;
    }
    return '';
  }, [activeLoc]);

  const hasLocation = Boolean(
    activeLoc.postalCode ||
      activeLoc.locality ||
      activeLoc.district ||
      activeLoc.state ||
      (typeof activeLoc.latitude === 'number' && typeof activeLoc.longitude === 'number'),
  );

  const locCacheKey = useMemo(() => buildLocationCacheKey(activeLoc), [activeLoc]);

  // Column data states
  const [aiById, setAiById] = useState<Record<string, { unitPrice: number; confidence: ShoppingItem['priceConfidence']; note: string }>>({});
  const [onlineBySig, setOnlineBySig] = useState<Record<string, OnlineItemComparison>>({});
  const [onlineSources, setOnlineSources] = useState<CitationSource[]>([]);
  const [onlineCheckedAt, setOnlineCheckedAt] = useState<number | null>(null);

  const [places, setPlaces] = useState<NearbyPlace[]>([]);
  const [marketSummary, setMarketSummary] = useState('');
  const [mandiRatesBySig, setMandiRatesBySig] = useState<Record<string, LocalMandiRate>>({});
  const [localSources, setLocalSources] = useState<CitationSource[]>([]);
  const [localWarnings, setLocalWarnings] = useState<string[]>([]);
  const [localCheckedAt, setLocalCheckedAt] = useState<number | null>(null);

  // Loading & error states (independent per channel)
  const [loadingAi, setLoadingAi] = useState(false);
  const [loadingOnline, setLoadingOnline] = useState(false);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [refreshingItemId, setRefreshingItemId] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // UI expansion states (secondary sections & Nearby Shops collapsed by default)
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editPriceVal, setEditPriceVal] = useState('');
  const [showNearbyShops, setShowNearbyShops] = useState(false);
  const [showAddQuote, setShowAddQuote] = useState(false);
  const [showSavedQuotes, setShowSavedQuotes] = useState(false);
  const [showCitations, setShowCitations] = useState(false);

  // Add quote form
  const [qItemName, setQItemName] = useState('');
  const [qQty, setQQty] = useState('1');
  const [qUnit, setQUnit] = useState('kg');
  const [qPrice, setQPrice] = useState('');
  const [qShop, setQShop] = useState(profile?.defaultShop || '');
  const [qUrl, setQUrl] = useState('');
  const [savingQuote, setSavingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Abort controllers so rapid tab/location switches never leak stale writes
  const onlineAbortRef = useRef<AbortController | null>(null);
  const localAbortRef = useRef<AbortController | null>(null);
  const onlineBySigRef = useRef<Record<string, OnlineItemComparison>>({});
  const onlineSourcesRef = useRef<CitationSource[]>([]);
  const autoRanKeyRef = useRef<string>('');
  const autoLocalKeyRef = useRef<string>('');
  const onlineCooldownUntilRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  const includedItems = useMemo(
    () => items.filter((i) => !i.excludedFromEstimate && Number(i.quantity) > 0 && Boolean(i.unit?.trim())),
    [items],
  );

  // Run fast AI baseline estimate (free India Price Guide first, Gemini only for unrecognized items)
  const runAiFetch = useCallback(
    async (opts: { forceAll?: boolean } = {}) => {
      if (includedItems.length === 0) return;
      const targets = opts.forceAll
        ? includedItems
        : includedItems.filter((i) => !i.priceUnavailable && i.priceSource === 'none');
      if (targets.length === 0) return;

      setAiError(null);

      // 1. Resolve everyday household groceries instantly & for free from local India Price Guide
      const guideMap: Record<string, { unitPrice: number; confidence: ShoppingItem['priceConfidence']; note: string }> = {};
      const guideAppliedItems: Array<{ item: ShoppingItem; unitPrice: number }> = [];
      const needAiTargets: ShoppingItem[] = [];

      for (const item of targets) {
        const guide = lookupFreeIndiaPriceGuide(item.name, item.unit);
        if (guide && guide.aiUnitPrice > 0) {
          const rounded = Number(guide.aiUnitPrice.toFixed(2));
          guideMap[item.id] = {
            unitPrice: rounded,
            confidence: 'medium',
            note: `${guide.note} · India Price Guide`,
          };
          if (item.priceSource === 'none' && !item.priceUnavailable) {
            guideAppliedItems.push({ item, unitPrice: rounded });
          }
        } else {
          needAiTargets.push(item);
        }
      }

      if (Object.keys(guideMap).length > 0) {
        setAiById((prev) => ({ ...prev, ...guideMap }));
        for (const { item, unitPrice } of guideAppliedItems) {
          await onUpdateItemEstimate(item.id, {
            estimatedUnitPrice: unitPrice,
            estimatedTotal: Number((unitPrice * item.quantity).toFixed(2)),
            priceSource: 'ai',
            priceConfidence: 'medium',
            priceUnavailable: false,
          });
        }
      }

      if (needAiTargets.length === 0 || !isOnline) return;

      // 2. Only call Gemini AI for items not covered by the free local guide
      setLoadingAi(true);
      try {
        const region = locLabel || 'India';
        const results = await estimatePricesWithAI(
          needAiTargets.map((i) => ({
            id: i.id,
            name: i.name,
            quantity: Number(i.quantity),
            unit: i.unit.trim(),
            category: i.category || 'Grocery & Staples',
          })),
          region,
        );
        const nextMap: Record<string, { unitPrice: number; confidence: ShoppingItem['priceConfidence']; note: string }> = {};
        for (const r of results) {
          if (r.estimatedUnitPrice > 0) {
            nextMap[r.id] = {
              unitPrice: Number(r.estimatedUnitPrice.toFixed(2)),
              confidence: r.confidence,
              note: r.note,
            };
          }
        }
        setAiById((prev) => ({ ...prev, ...nextMap }));

        for (const r of results) {
          const item = needAiTargets.find((t) => t.id === r.id);
          if (!item || !(r.estimatedUnitPrice > 0)) continue;
          if (item.priceSource === 'none' && !item.priceUnavailable) {
            await onUpdateItemEstimate(item.id, {
              estimatedUnitPrice: Number(r.estimatedUnitPrice.toFixed(2)),
              estimatedTotal: Number((r.estimatedUnitPrice * item.quantity).toFixed(2)),
              priceSource: 'ai',
              priceConfidence: r.confidence,
              priceUnavailable: false,
            });
          }
        }
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'AI estimate unavailable.');
      } finally {
        setLoadingAi(false);
      }
    },
    [includedItems, isOnline, locLabel, onUpdateItemEstimate],
  );

  // Run grounded live online price search (BigBasket, Blinkit, Zepto, JioMart, Amazon Fresh)
  const runOnlineFetch = useCallback(
    async (opts: { force?: boolean; singleItem?: ShoppingItem } = {}) => {
      if (!isOnline) return;
      const list = opts.singleItem ? [opts.singleItem] : includedItems;
      if (list.length === 0) return;

      const cached = readOnlineCache(locCacheKey);
      let itemsToFetch = list;

      if (!opts.force && !opts.singleItem && cached) {
        onlineBySigRef.current = cached.itemsByKey;
        onlineSourcesRef.current = cached.sources || [];
        setOnlineBySig(cached.itemsByKey);
        setOnlineSources(cached.sources || []);
        setOnlineCheckedAt(cached.checkedAt);
        itemsToFetch = list.filter((it) => !cached.itemsByKey[buildItemSigKey(it.name, it.unit, it.quantity)]);
        if (itemsToFetch.length === 0) return;
      }

      if (!opts.force && !opts.singleItem && Date.now() < onlineCooldownUntilRef.current) {
        setOnlineError(
          'Online search reached API limit — tap any Online cell to open BigBasket, Blinkit, Zepto, JioMart, or Amazon Fresh directly.',
        );
        return;
      }

      if (opts.singleItem) {
        setRefreshingItemId(opts.singleItem.id);
      } else {
        onlineAbortRef.current?.abort();
        onlineAbortRef.current = new AbortController();
        setLoadingOnline(true);
      }
      setOnlineError(null);

      try {
        const res = await fetchOnlinePrices(
          itemsToFetch.map((i) => ({
            id: i.id,
            name: i.name,
            brand: i.brand || '',
            quantity: Number(i.quantity),
            unit: i.unit.trim(),
            category: i.category || 'Grocery & Staples',
          })),
          {
            state: activeLoc.state,
            district: activeLoc.district,
            locality: activeLoc.locality,
            postalCode: activeLoc.postalCode,
          },
          opts.singleItem ? undefined : onlineAbortRef.current?.signal,
        );

        const nextEntries: Record<string, OnlineItemComparison> = {};
        for (const r of res.items) {
          const matchedItem = itemsToFetch.find((it) => it.id === r.id);
          if (!matchedItem) continue;
          const sig = buildItemSigKey(matchedItem.name, matchedItem.unit, matchedItem.quantity);
          nextEntries[sig] = r;
        }

        const merged: Record<string, OnlineItemComparison> = {
          ...(cached?.itemsByKey || {}),
          ...onlineBySigRef.current,
          ...nextEntries,
        };
        const mergedSources = Array.from(
          new Map(
            [...onlineSourcesRef.current, ...(cached?.sources || []), ...(res.sources || [])].map((s) => [
              s.url,
              s,
            ]),
          ).values(),
        ).slice(0, 20);

        onlineBySigRef.current = merged;
        onlineSourcesRef.current = mergedSources;
        setOnlineBySig(merged);
        setOnlineSources(mergedSources);
        setOnlineCheckedAt(res.checkedAt);
        onlineCooldownUntilRef.current = 0;

        writeOnlineCache(locCacheKey, {
          checkedAt: res.checkedAt,
          regionLabel: res.regionLabel,
          itemsByKey: merged,
          sources: mergedSources,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Live online prices could not be fetched.';
        if (/limit|429|quota|exhausted|rate/i.test(msg)) {
          onlineCooldownUntilRef.current = Date.now() + 5 * 60 * 1000;
          setOnlineError(
            'Online search reached API limit — tap any Online cell to check BigBasket, Blinkit, Zepto, JioMart, or Amazon Fresh directly.',
          );
        } else {
          setOnlineError(msg);
        }
      } finally {
        if (opts.singleItem) {
          setRefreshingItemId(null);
        } else {
          setLoadingOnline(false);
        }
      }
    },
    [activeLoc, includedItems, isOnline, locCacheKey],
  );

  // Run 100% free OpenStreetMap nearby shops + optional on-demand live mandi rates
  const runLocalFetch = useCallback(
    async (opts: { force?: boolean; includeLiveMandi?: boolean; locOverride?: ActiveLocation } = {}) => {
      if (!isOnline) return;
      const targetLoc = opts.locOverride || activeLoc;
      const targetKey = buildLocationCacheKey(targetLoc);
      const targetHasLoc = Boolean(
        targetLoc.postalCode ||
          targetLoc.locality ||
          targetLoc.district ||
          targetLoc.state ||
          (typeof targetLoc.latitude === 'number' && typeof targetLoc.longitude === 'number'),
      );
      if (!targetHasLoc) return;

      const cached = readLocalCache(targetKey);
      if (!opts.force && !opts.includeLiveMandi && cached) {
        setPlaces(
          (cached.places || []).filter(
            (p) => !/^kirana & grocery stores near|^supermarkets & dmart near|^vegetable market \/ mandi near/i.test(p.name),
          ),
        );
        setMarketSummary('');
        setMandiRatesBySig(cached.ratesByKey || {});
        setLocalSources(cached.sources || []);
        setLocalWarnings(cached.warnings || []);
        setLocalCheckedAt(cached.checkedAt);
        if ((cached.places?.length || 0) > 0 && !cached.places.some((p) => /^kirana & grocery stores near/i.test(p.name))) {
          return;
        }
      }

      localAbortRef.current?.abort();
      localAbortRef.current = new AbortController();
      setLoadingLocal(true);
      setLocalError(null);

      try {
        const res = await fetchLocalRates(
          includedItems.slice(0, 20).map((i) => ({
            id: i.id,
            name: i.name,
            quantity: Number(i.quantity),
            unit: i.unit.trim(),
            category: i.category || 'Grocery & Staples',
          })),
          targetLoc,
          {
            includeLiveMandi: Boolean(opts.includeLiveMandi),
            signal: localAbortRef.current.signal,
          },
        );

        const ratesByKey: Record<string, LocalMandiRate> = {};
        for (const r of res.rates) {
          const matchedItem = includedItems.find((it) => it.id === r.id);
          if (!matchedItem) continue;
          ratesByKey[buildItemSigKey(matchedItem.name, matchedItem.unit, matchedItem.quantity)] = r;
        }

        const mergedRates = { ...(opts.force && opts.includeLiveMandi ? {} : cached?.ratesByKey || {}), ...ratesByKey };
        const cleanPlaces = (res.places || []).filter(
          (p) => !/^kirana & grocery stores near|^supermarkets & dmart near|^vegetable market \/ mandi near/i.test(p.name),
        );
        const finalPlaces = cleanPlaces.length > 0 ? cleanPlaces : [];
        const finalSources = res.sources.length > 0 ? res.sources : cached?.sources || [];

        setPlaces(finalPlaces);
        setMarketSummary('');
        setMandiRatesBySig(mergedRates);
        setLocalSources(finalSources);
        setLocalWarnings(res.warnings || []);
        setLocalCheckedAt(res.checkedAt);

        writeLocalCache(targetKey, {
          checkedAt: res.checkedAt,
          regionLabel: res.regionLabel,
          marketSummary: '',
          places: finalPlaces,
          ratesByKey: mergedRates,
          sources: finalSources,
          warnings: res.warnings || [],
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLocalError(err instanceof Error ? err.message : 'Nearby shops & local rates could not be loaded.');
      } finally {
        setLoadingLocal(false);
      }
    },
    [activeLoc, includedItems, isOnline],
  );

  // Auto-fetch on opening Stage 2 (serialized AI -> Online to avoid bursting quota; OSM shops run immediately & free)
  const itemsKey = useMemo(
    () => includedItems.map((i) => buildItemSigKey(i.name, i.unit, i.quantity)).sort().join(','),
    [includedItems],
  );

  useEffect(() => {
    if (includedItems.length === 0) return;
    const runKey = `${locCacheKey}::${itemsKey}`;
    if (autoRanKeyRef.current === runKey) return;
    autoRanKeyRef.current = runKey;

    void (async () => {
      await runAiFetch({ forceAll: false });
      if (isMountedRef.current && isOnline) {
        await runOnlineFetch({ force: false });
      }
    })();
  }, [isOnline, includedItems.length, locCacheKey, itemsKey, runAiFetch, runOnlineFetch]);

  useEffect(() => {
    if (!isOnline || !hasLocation) return;
    const runKey = `${locCacheKey}::${itemsKey}`;
    if (autoLocalKeyRef.current === runKey) return;
    autoLocalKeyRef.current = runKey;

    void runLocalFetch({ force: false });
  }, [isOnline, hasLocation, locCacheKey, itemsKey, runLocalFetch]);

  // Cancel in-flight grounded requests on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      onlineAbortRef.current?.abort();
      localAbortRef.current?.abort();
    };
  }, []);

  const handleRefreshAll = () => {
    if (!isOnline) {
      onNotify?.('You are offline. Showing saved quotes and cached prices.');
      return;
    }
    clearLocalCache(locCacheKey);
    autoRanKeyRef.current = '';
    autoLocalKeyRef.current = '';
    void runAiFetch({ forceAll: true });
    void runOnlineFetch({ force: true });
    if (hasLocation) void runLocalFetch({ force: true });
  };

  const handleDetectGps = async () => {
    setLocError(null);
    setDetectingGps(true);
    try {
      const res = await requestCurrentLocation();
      if (!res.ok) {
        setLocError(`${res.error.message} ${res.error.guidance}`);
        return;
      }
      const nextLoc: ActiveLocation = {
        state: res.data.state || activeLoc.state,
        district: res.data.district || activeLoc.district,
        locality: res.data.locality || activeLoc.locality,
        postalCode: res.data.postalCode || activeLoc.postalCode,
        latitude: res.data.latitude,
        longitude: res.data.longitude,
      };
      setActiveLoc(nextLoc);
      if (res.data.postalCode) setPinInput(res.data.postalCode);
      onSaveLocation?.({
        state: nextLoc.state,
        district: nextLoc.district,
        locality: nextLoc.locality,
        postalCode: nextLoc.postalCode,
      });
      autoLocalKeyRef.current = '';
      onNotify?.(
        res.data.locality || res.data.postalCode
          ? `Location set: ${[res.data.locality, res.data.postalCode].filter(Boolean).join(', ')}`
          : 'GPS location detected. Finding nearby shops…',
      );
      void runLocalFetch({ force: true, locOverride: nextLoc });
    } finally {
      setDetectingGps(false);
    }
  };

  const handleApplyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocError(null);
    const cleanPin = pinInput.replace(/\D/g, '').slice(0, 6);
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setLocError('Enter a valid 6-digit Indian PIN code.');
      return;
    }
    setLookingUpPin(true);
    try {
      const info = await lookupIndianPincode(cleanPin);
      const nextLoc: ActiveLocation = {
        postalCode: cleanPin,
        state: info?.state || activeLoc.state,
        district: info?.district || activeLoc.district,
        locality: info?.postOffices?.[0] || '',
      };
      setActiveLoc(nextLoc);
      setShowPinEditor(false);
      onSaveLocation?.({
        postalCode: nextLoc.postalCode,
        state: nextLoc.state,
        district: nextLoc.district,
        locality: nextLoc.locality,
      });
      autoLocalKeyRef.current = '';
      autoRanKeyRef.current = '';
      onNotify?.(
        info
          ? `Area updated: ${info.district}, ${info.state} (${cleanPin})`
          : `PIN ${cleanPin} saved. Finding nearby shops…`,
      );
      void runLocalFetch({ force: true, locOverride: nextLoc });
    } finally {
      setLookingUpPin(false);
    }
  };

  // Build unified comparison rows combining AI + Online Live + Local (saved quote > mandi > free guide > history)
  const comparisonRows = useMemo(() => {
    return items.map((item) => {
      const sig = buildItemSigKey(item.name, item.unit, item.quantity);
      const itemKey = makeItemKey(item.name);
      const guide = lookupFreeIndiaPriceGuide(item.name, item.unit);

      // 1. AI Estimate value (from fresh fetch, existing item.priceSource === 'ai', or free guide)
      const freshAi = aiById[item.id];
      const aiUnitPrice =
        freshAi?.unitPrice ||
        (item.priceSource === 'ai' && item.estimatedUnitPrice > 0 ? item.estimatedUnitPrice : null) ||
        (guide?.aiUnitPrice ? Number(guide.aiUnitPrice.toFixed(2)) : null);
      const aiTotal = aiUnitPrice !== null ? Number((aiUnitPrice * item.quantity).toFixed(2)) : null;

      // 2. Online Live value (BigBasket, Blinkit, Zepto, JioMart, Amazon Fresh)
      const online = onlineBySig[sig] || null;
      const onlineUnitPrice = online?.bestUnitPrice || null;
      const onlineTotal =
        onlineUnitPrice !== null ? Number((onlineUnitPrice * item.quantity).toFixed(2)) : null;

      // 3. Local Rate value (Saved LocalQuote > Live Mandi Rate > Free India Mandi Guide > Past Purchase History)
      const quoteMatches = localQuotes
        .filter((q) => q.itemKey === itemKey)
        .map((q) => {
          const conv = convertUnitPrice(q.pricePerBaseUnit, q.baseUnit, item.unit);
          return conv !== null && conv > 0
            ? {
                unitPrice: Number(conv.toFixed(2)),
                totalPrice: Number((conv * item.quantity).toFixed(2)),
                shopName: q.shopName,
                checkedDate: q.checkedDate,
                fresh: isQuoteFresh(q.checkedDate),
              }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => a.unitPrice - b.unitPrice);

      const bestQuote = quoteMatches[0] || null;
      const mandi = mandiRatesBySig[sig] || null;

      const historyMatches = priceHistory
        .filter((h) => h.itemKey === itemKey)
        .map((h) => {
          const conv = convertUnitPrice(h.pricePerBaseUnit, h.baseUnit, item.unit);
          return conv !== null && conv > 0
            ? {
                unitPrice: Number(conv.toFixed(2)),
                totalPrice: Number((conv * item.quantity).toFixed(2)),
                shopName: h.shopName || 'Past trip',
                date: h.purchasedDate,
              }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => b.date.localeCompare(a.date));

      const latestHistory = historyMatches[0] || null;

      let localUnitPrice: number | null = null;
      let localTotal: number | null = null;
      let localLabel = '';
      let localApplySource: ShoppingItem['priceSource'] = 'verified';

      if (bestQuote) {
        localUnitPrice = bestQuote.unitPrice;
        localTotal = bestQuote.totalPrice;
        localLabel = bestQuote.shopName;
        localApplySource = 'verified';
      } else if (mandi) {
        localUnitPrice = mandi.unitPrice;
        localTotal = Number((mandi.unitPrice * item.quantity).toFixed(2));
        localLabel = mandi.sourceLabel || 'Market avg';
        localApplySource = 'ai';
      } else if (guide && guide.localUnitPrice > 0) {
        localUnitPrice = Number(guide.localUnitPrice.toFixed(2));
        localTotal = Number((localUnitPrice * item.quantity).toFixed(2));
        localLabel = 'Mandi guide';
        localApplySource = 'ai';
      } else if (latestHistory) {
        localUnitPrice = latestHistory.unitPrice;
        localTotal = latestHistory.totalPrice;
        localLabel = 'Past trip';
        localApplySource = 'history';
      }

      // Determine lowest channel across available options
      const candidates: Array<{ channel: 'ai' | 'online' | 'local'; total: number }> = [];
      if (aiTotal !== null && aiTotal > 0) candidates.push({ channel: 'ai', total: aiTotal });
      if (onlineTotal !== null && onlineTotal > 0) candidates.push({ channel: 'online', total: onlineTotal });
      if (localTotal !== null && localTotal > 0) candidates.push({ channel: 'local', total: localTotal });
      candidates.sort((a, b) => a.total - b.total);
      const lowestChannel = candidates.length >= 2 && candidates[0].total < candidates[1].total
        ? candidates[0].channel
        : candidates.length === 1
        ? null
        : candidates[0]?.channel || null;

      return {
        item,
        guide,
        aiUnitPrice,
        aiTotal,
        aiNote: freshAi?.note || (guide ? `${guide.note} · India Price Guide` : ''),
        online,
        onlineUnitPrice,
        onlineTotal,
        localUnitPrice,
        localTotal,
        localLabel,
        localApplySource,
        bestQuote,
        mandi,
        latestHistory,
        lowestChannel,
        bestMixTotal: candidates[0]?.total || (item.estimatedTotal > 0 ? item.estimatedTotal : 0),
      };
    });
  }, [items, aiById, onlineBySig, localQuotes, mandiRatesBySig, priceHistory]);

  // Summary KPIs across included items
  const summary = useMemo(() => {
    const activeRows = comparisonRows.filter((r) => !r.item.excludedFromEstimate);
    let aiSum = 0;
    let aiCount = 0;
    let onlineSum = 0;
    let onlineCount = 0;
    let localSum = 0;
    let localCount = 0;
    let bestMixSum = 0;
    let bestMixCount = 0;

    for (const r of activeRows) {
      if (r.aiTotal !== null && r.aiTotal > 0) {
        aiSum += r.aiTotal;
        aiCount += 1;
      }
      if (r.onlineTotal !== null && r.onlineTotal > 0) {
        onlineSum += r.onlineTotal;
        onlineCount += 1;
      }
      if (r.localTotal !== null && r.localTotal > 0) {
        localSum += r.localTotal;
        localCount += 1;
      }
      if (r.bestMixTotal > 0) {
        bestMixSum += r.bestMixTotal;
        bestMixCount += 1;
      }
    }

    const totalItems = activeRows.length;
    const comparableChannels: Array<{ key: 'ai' | 'online' | 'local'; sum: number }> = [];
    if (aiCount > 0 && aiCount === totalItems) comparableChannels.push({ key: 'ai', sum: aiSum });
    if (onlineCount > 0 && onlineCount === totalItems) comparableChannels.push({ key: 'online', sum: onlineSum });
    if (localCount > 0 && localCount === totalItems) comparableChannels.push({ key: 'local', sum: localSum });
    comparableChannels.sort((a, b) => a.sum - b.sum);
    const cheapestKey =
      comparableChannels.length >= 2 && comparableChannels[0].sum < comparableChannels[1].sum
        ? comparableChannels[0].key
        : null;

    const savingsVsAi =
      aiCount > 0 && bestMixCount === aiCount && aiSum - bestMixSum > 1
        ? Number((aiSum - bestMixSum).toFixed(2))
        : 0;

    return {
      totalItems,
      aiSum: Number(aiSum.toFixed(2)),
      aiCount,
      onlineSum: Number(onlineSum.toFixed(2)),
      onlineCount,
      localSum: Number(localSum.toFixed(2)),
      localCount,
      bestMixSum: Number(bestMixSum.toFixed(2)),
      cheapestKey,
      savingsVsAi,
    };
  }, [comparisonRows]);

  const handleApplyCell = async (
    item: ShoppingItem,
    unitPrice: number,
    source: ShoppingItem['priceSource'],
    label: string,
  ) => {
    if (item.excludedFromEstimate || !(unitPrice > 0)) return;
    await onUpdateItemEstimate(item.id, {
      estimatedUnitPrice: Number(unitPrice.toFixed(2)),
      estimatedTotal: Number((unitPrice * item.quantity).toFixed(2)),
      priceSource: source,
      priceConfidence: source === 'verified' || source === 'history' ? 'high' : 'medium',
      priceUnavailable: false,
    });
    onNotify?.(`${item.name} set to ${formatINR(unitPrice)}/${item.unit} (${label})`);
  };

  const handleAddQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteError(null);
    const qty = Number(qQty);
    const price = Number(qPrice);
    if (!qItemName.trim()) {
      setQuoteError('Enter an item name.');
      return;
    }
    if (!qShop.trim()) {
      setQuoteError('Enter the shop name (e.g. Local Kirana, DMart).');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
      setQuoteError('Enter positive quantity and total price.');
      return;
    }
    setSavingQuote(true);
    try {
      await onAddLocalQuote({
        itemName: qItemName.trim(),
        quantity: qty,
        unit: qUnit,
        priceTotal: price,
        shopName: qShop.trim(),
        locality: activeLoc.locality || activeLoc.district || '',
        sourceUrl: qUrl.trim(),
        checkedDate: todayISO(),
      });
      setQItemName('');
      setQQty('1');
      setQPrice('');
      setQUrl('');
      setShowAddQuote(false);
      onNotify?.('Local quote saved.');
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Could not save quote.');
    } finally {
      setSavingQuote(false);
    }
  };

  const latestCheckedTs = Math.max(onlineCheckedAt || 0, localCheckedAt || 0) || null;
  const anyLoading = loadingAi || loadingOnline || loadingLocal;
  const allSources = useMemo(() => {
    const map = new Map<string, CitationSource>();
    for (const s of [...onlineSources, ...localSources]) {
      if (!map.has(s.url)) map.set(s.url, s);
    }
    return Array.from(map.values());
  }, [onlineSources, localSources]);

  return (
    <div className="space-y-4">
      {/* Unified Header + Location Bar */}
      <section className="super-card rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A5C48] dark:text-[#5FD1B6]">
              Step 1 · Before Shopping
            </p>
            <h2 className="text-base sm:text-lg font-extrabold text-[#111827] dark:text-[#F3F6FA] mt-0.5">
              Compare AI, online &amp; local rates
            </h2>
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 tabular-nums">
              Trip estimate: <strong className="text-[#111827] dark:text-[#F3F6FA]">{formatINR(totalEstimated)}</strong>
              <span className="mx-1.5" aria-hidden="true">·</span>
              {estimateCheckSummary.pricedCount} priced
              {estimateCheckSummary.unpricedCount > 0 ? ` · ${estimateCheckSummary.unpricedCount} unpriced` : ''}
              {latestCheckedTs ? (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  Updated {formatRelativeAge(latestCheckedTs)}
                </>
              ) : null}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={anyLoading || !isOnline || includedItems.length === 0}
              onClick={handleRefreshAll}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors"
            >
              {anyLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <RefreshCw className="w-3.5 h-3.5 shrink-0" />}
              <span>{anyLoading ? 'Checking…' : 'Refresh all'}</span>
            </button>
            {onShare && items.length > 0 && (
              <button
                type="button"
                onClick={onShare}
                aria-label="Share or download estimate"
                title="Share & download estimate"
                className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] border border-[#111827]/8 dark:border-white/10 text-[#111827] dark:text-[#F3F6FA] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Share2 className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline Location Bar (GPS + PIN) */}
        <div className="pt-3 border-t border-[#111827]/6 dark:border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0 text-xs text-[#475569] dark:text-[#CBD5E1]">
            <MapPin className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
            <span className="truncate font-medium">
              {locLabel || 'Set your location or PIN to find nearby shops & local rates'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              disabled={detectingGps || !isOnline}
              onClick={() => void handleDetectGps()}
              className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors"
            >
              {detectingGps ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Navigation className="w-3.5 h-3.5 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />}
              <span>{detectingGps ? 'Locating…' : 'Use GPS'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPinEditor((v) => !v)}
              className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <span>{activeLoc.postalCode ? `PIN ${activeLoc.postalCode}` : 'Enter PIN'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onApplyHistoryPrices()}
              className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#111827] dark:hover:text-[#F3F6FA] cursor-pointer whitespace-nowrap transition-colors"
            >
              Use past prices
            </button>
          </div>
        </div>

        {showPinEditor && (
          <form onSubmit={handleApplyPin} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit Indian PIN code"
              className="w-44 min-h-[42px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0A5C48]/35"
            />
            <button
              type="submit"
              disabled={lookingUpPin}
              className="min-h-[42px] px-4 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {lookingUpPin ? 'Finding…' : 'Apply PIN'}
            </button>
            <button
              type="button"
              onClick={() => setShowPinEditor(false)}
              className="min-h-[42px] px-3 rounded-xl text-xs font-semibold text-[#5B6472] cursor-pointer"
            >
              Cancel
            </button>
          </form>
        )}

        {locError && (
          <p role="alert" className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] bg-[#E05A16]/10 rounded-xl p-3 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="flex-1">{locError}</span>
            <button type="button" onClick={() => setLocError(null)} aria-label="Dismiss location notice" className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </p>
        )}

        {/* 3-Column Color-Coded Basket Summary Strip */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div
            className={`rounded-2xl p-3 sm:p-3.5 border transition-colors ${
              summary.cheapestKey === 'ai'
                ? 'bg-indigo-100/90 dark:bg-indigo-950/60 border-indigo-400/70 dark:border-indigo-500/60'
                : 'bg-indigo-50/75 dark:bg-indigo-950/30 border-indigo-200/70 dark:border-indigo-800/40'
            }`}
          >
            <p className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center justify-between gap-1">
              <span>AI Est.</span>
              {summary.cheapestKey === 'ai' && (
                <span className="text-[10px] font-extrabold text-indigo-800 dark:text-indigo-200">Low</span>
              )}
            </p>
            {loadingAi && summary.aiCount === 0 ? (
              <div className="h-7 w-20 mt-1 rounded-lg bg-indigo-200/60 dark:bg-indigo-900/50 animate-pulse" />
            ) : (
              <p className="text-base sm:text-xl font-extrabold tabular-nums mt-0.5 text-indigo-950 dark:text-indigo-100 truncate">
                {summary.aiCount > 0 ? formatINR(summary.aiSum) : '—'}
              </p>
            )}
            <p className="text-[10px] sm:text-[11px] text-indigo-700/80 dark:text-indigo-300/80 mt-0.5 tabular-nums truncate">
              {summary.aiCount}/{summary.totalItems} items
            </p>
          </div>

          <div
            className={`rounded-2xl p-3 sm:p-3.5 border transition-colors ${
              summary.cheapestKey === 'online'
                ? 'bg-sky-100/90 dark:bg-sky-950/60 border-sky-400/70 dark:border-sky-500/60'
                : 'bg-sky-50/80 dark:bg-sky-950/30 border-sky-200/70 dark:border-sky-800/40'
            }`}
          >
            <p className="text-[11px] font-bold text-sky-700 dark:text-sky-300 flex items-center justify-between gap-1">
              <span>Online</span>
              {summary.cheapestKey === 'online' && (
                <span className="text-[10px] font-extrabold text-sky-800 dark:text-sky-200">Low</span>
              )}
            </p>
            {loadingOnline && summary.onlineCount === 0 ? (
              <div className="h-7 w-20 mt-1 rounded-lg bg-sky-200/60 dark:bg-sky-900/50 animate-pulse" />
            ) : (
              <p className="text-base sm:text-xl font-extrabold tabular-nums mt-0.5 text-sky-950 dark:text-sky-100 truncate">
                {summary.onlineCount > 0 ? formatINR(summary.onlineSum) : '—'}
              </p>
            )}
            <p className="text-[10px] sm:text-[11px] text-sky-700/80 dark:text-sky-300/80 mt-0.5 tabular-nums truncate">
              {summary.onlineCount}/{summary.totalItems} items
            </p>
          </div>

          <div
            className={`rounded-2xl p-3 sm:p-3.5 border transition-colors ${
              summary.cheapestKey === 'local'
                ? 'bg-emerald-100/90 dark:bg-emerald-950/60 border-emerald-400/70 dark:border-emerald-500/60'
                : 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-800/40'
            }`}
          >
            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-1">
              <span>Local</span>
              {summary.cheapestKey === 'local' && (
                <span className="text-[10px] font-extrabold text-emerald-800 dark:text-emerald-200">Low</span>
              )}
            </p>
            {loadingLocal && summary.localCount === 0 ? (
              <div className="h-7 w-20 mt-1 rounded-lg bg-emerald-200/60 dark:bg-emerald-900/50 animate-pulse" />
            ) : (
              <p className="text-base sm:text-xl font-extrabold tabular-nums mt-0.5 text-emerald-950 dark:text-emerald-100 truncate">
                {summary.localCount > 0 ? formatINR(summary.localSum) : '—'}
              </p>
            )}
            <p className="text-[10px] sm:text-[11px] text-emerald-700/80 dark:text-emerald-300/80 mt-0.5 tabular-nums truncate">
              {summary.localCount}/{summary.totalItems} local
            </p>
          </div>
        </div>

        {/* Store-split savings insight */}
        {summary.savingsVsAi > 0 && (
          <p className="text-xs text-[#0A5C48] dark:text-[#5FD1B6] font-medium">
            Mixing the lowest rate per item brings your basket to{' '}
            <strong className="tabular-nums">{formatINR(summary.bestMixSum)}</strong> —{' '}
            <strong className="tabular-nums">{formatINR(summary.savingsVsAi)}</strong> below the AI baseline.
          </p>
        )}

        {/* Independent channel error notices with retry */}
        {!isOnline && (
          <p className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] bg-[#E05A16]/10 rounded-xl p-3">
            You are offline — showing cached rates, saved local quotes, and past purchases.
          </p>
        )}
        {(aiError || onlineError || localError) && isOnline && (
          <div className="space-y-1.5">
            {aiError && (
              <div role="alert" className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] bg-[#E05A16]/10 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <span>AI estimate: {aiError}</span>
                <button type="button" onClick={() => void runAiFetch({ forceAll: true })} className="font-bold underline cursor-pointer shrink-0">
                  Retry
                </button>
              </div>
            )}
            {onlineError && (
              <div role="alert" className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] bg-[#E05A16]/10 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <span>Online prices: {onlineError}</span>
                <button type="button" onClick={() => void runOnlineFetch({ force: true })} className="font-bold underline cursor-pointer shrink-0">
                  Retry
                </button>
              </div>
            )}
            {localError && (
              <div role="alert" className="text-xs text-[#9B3E0E] dark:text-[#FFB48C] bg-[#E05A16]/10 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <span>Local rates: {localError}</span>
                <button type="button" onClick={() => void runLocalFetch({ force: true })} className="font-bold underline cursor-pointer shrink-0">
                  Retry
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Unified Comparison Table: Item | AI | Online | Local */}
      <section className="super-card rounded-3xl overflow-hidden">
        {/* Desktop Table Header with distinct color coding */}
        <div className="hidden sm:grid sm:grid-cols-[minmax(0,1.5fr)_116px_132px_132px_68px] gap-2 px-5 py-3 bg-[#F4F6F9] dark:bg-[#0D1218] border-b border-[#111827]/6 dark:border-white/8 text-[11px] font-bold">
          <span className="text-[#5B6472] dark:text-[#9CA7B5]">Item</span>
          <span className="text-right text-indigo-700 dark:text-indigo-300">AI Est.</span>
          <span className="text-right text-sky-700 dark:text-sky-300">Online</span>
          <span className="text-right text-emerald-700 dark:text-emerald-300">Local</span>
          <span className="sr-only">Actions</span>
        </div>

        <div className="divide-y divide-[#111827]/6 dark:divide-white/8">
          {comparisonRows.map((row) => {
            const {
              item,
              guide,
              aiUnitPrice,
              aiTotal,
              online,
              onlineUnitPrice,
              onlineTotal,
              localUnitPrice,
              localTotal,
              localLabel,
              localApplySource,
              bestQuote,
              mandi,
              latestHistory,
              lowestChannel,
            } = row;
            const expanded = expandedItemId === item.id;
            const editing = editingPriceId === item.id;
            const rowRefreshing = refreshingItemId === item.id;

            const isAiSelected =
              !item.excludedFromEstimate &&
              item.priceSource === 'ai' &&
              aiUnitPrice !== null &&
              Math.abs(item.estimatedUnitPrice - aiUnitPrice) < 0.05;
            const isOnlineSelected =
              !item.excludedFromEstimate &&
              onlineUnitPrice !== null &&
              item.priceSource === 'verified' &&
              Math.abs(item.estimatedUnitPrice - onlineUnitPrice) < 0.05;
            const isLocalSelected =
              !item.excludedFromEstimate &&
              localUnitPrice !== null &&
              item.priceSource === localApplySource &&
              Math.abs(item.estimatedUnitPrice - localUnitPrice) < 0.05;

            const renderCellContent = (opts: {
              channel: 'ai' | 'online' | 'local';
              label: string;
              sourceTop: string;
              total: number | null;
              unitPrice: number | null;
              loading: boolean;
              isLowest: boolean;
              isSelected: boolean;
              allowEmptyClick?: boolean;
              onClick: () => void;
            }) => {
              const palette =
                opts.channel === 'ai'
                  ? {
                      base: 'bg-indigo-50/75 dark:bg-indigo-950/30 border-indigo-200/60 dark:border-indigo-800/40 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/50',
                      lowest: 'bg-indigo-100/85 dark:bg-indigo-950/50 border-indigo-400/70 dark:border-indigo-500/60',
                      selected: 'bg-indigo-100 dark:bg-indigo-900/50 border-indigo-600 dark:border-indigo-400 ring-1 ring-indigo-500/35',
                      label: 'text-indigo-700 dark:text-indigo-300',
                      value: 'text-indigo-950 dark:text-indigo-50',
                      sub: 'text-indigo-700/85 dark:text-indigo-300/85',
                      pulse: 'bg-indigo-200/60 dark:bg-indigo-900/50',
                    }
                  : opts.channel === 'online'
                  ? {
                      base: 'bg-sky-50/80 dark:bg-sky-950/30 border-sky-200/60 dark:border-sky-800/40 hover:bg-sky-100/80 dark:hover:bg-sky-950/50',
                      lowest: 'bg-sky-100/85 dark:bg-sky-950/50 border-sky-400/70 dark:border-sky-500/60',
                      selected: 'bg-sky-100 dark:bg-sky-900/50 border-sky-600 dark:border-sky-400 ring-1 ring-sky-500/35',
                      label: 'text-sky-700 dark:text-sky-300',
                      value: 'text-sky-950 dark:text-sky-50',
                      sub: 'text-sky-700/85 dark:text-sky-300/85',
                      pulse: 'bg-sky-200/60 dark:bg-sky-900/50',
                    }
                  : {
                      base: 'bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-200/60 dark:border-emerald-800/40 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/50',
                      lowest: 'bg-emerald-100/85 dark:bg-emerald-950/50 border-emerald-400/70 dark:border-emerald-500/60',
                      selected: 'bg-emerald-100 dark:bg-emerald-900/50 border-emerald-600 dark:border-emerald-400 ring-1 ring-emerald-500/35',
                      label: 'text-emerald-700 dark:text-emerald-300',
                      value: 'text-emerald-950 dark:text-emerald-50',
                      sub: 'text-emerald-700/85 dark:text-emerald-300/85',
                      pulse: 'bg-emerald-200/60 dark:bg-emerald-900/50',
                    };

              if (opts.loading && opts.total === null) {
                return (
                  <div className={`h-[76px] w-full rounded-xl border px-2.5 py-2 flex flex-col justify-between ${palette.base}`}>
                    <span className={`text-[10px] font-bold truncate leading-tight ${palette.label}`}>
                      {opts.sourceTop || opts.label}
                    </span>
                    <div className={`h-4 w-14 sm:self-end rounded animate-pulse ${palette.pulse}`} />
                    <div className={`h-2.5 w-11 sm:self-end rounded animate-pulse opacity-70 ${palette.pulse}`} />
                  </div>
                );
              }
              const disabled = item.excludedFromEstimate || (opts.unitPrice === null && !opts.allowEmptyClick);
              const perUnitText =
                opts.unitPrice !== null
                  ? `${formatINR(opts.unitPrice)}/${item.unit}`
                  : opts.label === 'Online'
                  ? '5 stores'
                  : 'No quote';

              return (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={opts.onClick}
                  className={`h-[76px] w-full rounded-xl px-2.5 py-2 text-left sm:text-right flex flex-col justify-between border transition-colors overflow-hidden ${
                    disabled
                      ? 'bg-[#F4F6F9]/60 dark:bg-[#0D1218]/60 border-transparent text-[#9CA7B5] cursor-default'
                      : opts.unitPrice === null && opts.allowEmptyClick
                      ? `${palette.base} border-dashed cursor-pointer`
                      : opts.isSelected
                      ? `${palette.selected} cursor-pointer`
                      : opts.isLowest
                      ? `${palette.lowest} cursor-pointer`
                      : `${palette.base} cursor-pointer`
                  }`}
                >
                  {/* Row 1: Platform / Source / Guide ABOVE price */}
                  <span className={`w-full h-[14px] text-[10px] font-bold leading-none flex items-center justify-between gap-1 ${disabled ? 'text-[#9CA7B5]' : palette.label}`}>
                    <span className="truncate">{opts.sourceTop || opts.label}</span>
                    {opts.isLowest && !opts.isSelected ? (
                      <span className="text-[9px] font-extrabold shrink-0">Low</span>
                    ) : opts.isSelected ? (
                      <Check className={`w-3 h-3 shrink-0 ${palette.label}`} />
                    ) : (
                      <span className="w-3 shrink-0" aria-hidden="true" />
                    )}
                  </span>

                  {/* Row 2: Total price */}
                  <span className={`w-full h-[22px] text-sm font-extrabold tabular-nums leading-none flex items-center sm:justify-end ${disabled ? 'text-[#9CA7B5]' : palette.value}`}>
                    <span className="truncate">{opts.total !== null ? formatINR(opts.total) : '—'}</span>
                  </span>

                  {/* Row 3: Price per unit ALWAYS BELOW price */}
                  <span className={`w-full h-[14px] text-[10px] font-medium truncate tabular-nums leading-none ${disabled ? 'text-[#9CA7B5]' : palette.sub}`}>
                    {perUnitText}
                  </span>
                </button>
              );
            };

            return (
              <div
                key={item.id}
                className={`px-4 py-3.5 sm:px-5 transition-colors ${item.excludedFromEstimate ? 'opacity-55' : ''}`}
              >
                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.5fr)_116px_132px_132px_68px] gap-2.5 sm:gap-2 items-center">
                  {/* Item Info + Mobile Quick Actions */}
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] truncate">
                        {item.name}
                      </p>
                      <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] tabular-nums mt-0.5 truncate">
                        {item.quantity} {item.unit}
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        {item.excludedFromEstimate
                          ? 'Excluded'
                          : item.priceUnavailable
                          ? 'Unavailable'
                          : item.estimatedTotal > 0
                          ? `Set ${formatINR(item.estimatedTotal)} (${PRICE_SOURCE_LABELS[item.priceSource]})`
                          : 'Tap a price'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 sm:hidden shrink-0">
                      <button
                        type="button"
                        disabled={rowRefreshing || !isOnline || item.excludedFromEstimate}
                        onClick={() => void runOnlineFetch({ singleItem: item })}
                        aria-label={`Refresh online prices for ${item.name}`}
                        className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#5B6472] hover:bg-[#F4F6F9] dark:hover:bg-[#0D1218] disabled:opacity-40 cursor-pointer"
                      >
                        {rowRefreshing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedItemId(expanded ? null : item.id)}
                        aria-label={expanded ? `Collapse details for ${item.name}` : `View all store prices for ${item.name}`}
                        aria-expanded={expanded}
                        className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#5B6472] hover:bg-[#F4F6F9] dark:hover:bg-[#0D1218] cursor-pointer"
                      >
                        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* 3 Color-Coded Price Columns (side by side on both mobile & desktop!) */}
                  <div className="grid grid-cols-3 gap-2 sm:contents">
                    {renderCellContent({
                      channel: 'ai',
                      label: 'AI Est.',
                      sourceTop: 'AI Estimate',
                      total: aiTotal,
                      unitPrice: aiUnitPrice,
                      loading: loadingAi,
                      isLowest: lowestChannel === 'ai',
                      isSelected: isAiSelected,
                      onClick: () =>
                        aiUnitPrice !== null &&
                        void handleApplyCell(item, aiUnitPrice, 'ai', 'AI estimate'),
                    })}
                    {renderCellContent({
                      channel: 'online',
                      label: 'Online',
                      sourceTop: online?.bestStore || 'Online',
                      total: onlineTotal,
                      unitPrice: onlineUnitPrice,
                      loading: loadingOnline || rowRefreshing,
                      isLowest: lowestChannel === 'online',
                      isSelected: isOnlineSelected,
                      allowEmptyClick: true,
                      onClick: () => {
                        if (onlineUnitPrice !== null) {
                          void handleApplyCell(
                            item,
                            onlineUnitPrice,
                            'verified',
                            online?.bestStore || 'Online live',
                          );
                        } else {
                          setExpandedItemId(expanded ? null : item.id);
                        }
                      },
                    })}
                    {renderCellContent({
                      channel: 'local',
                      label: 'Local',
                      sourceTop: localLabel || 'Local / Mandi',
                      total: localTotal,
                      unitPrice: localUnitPrice,
                      loading: loadingLocal,
                      isLowest: lowestChannel === 'local',
                      isSelected: isLocalSelected,
                      onClick: () =>
                        localUnitPrice !== null &&
                        void handleApplyCell(item, localUnitPrice, localApplySource, localLabel || 'Local rate'),
                    })}
                  </div>

                  {/* Desktop Row Controls */}
                  <div className="hidden sm:flex items-center justify-end gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={rowRefreshing || !isOnline || item.excludedFromEstimate}
                      onClick={() => void runOnlineFetch({ singleItem: item })}
                      aria-label={`Refresh online prices for ${item.name}`}
                      title="Refresh live online prices"
                      className="min-h-[34px] min-w-[32px] rounded-lg flex items-center justify-center text-[#5B6472] hover:text-[#0A5C48] dark:hover:text-[#5FD1B6] hover:bg-[#F4F6F9] dark:hover:bg-[#0D1218] disabled:opacity-40 cursor-pointer"
                    >
                      {rowRefreshing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedItemId(expanded ? null : item.id)}
                      aria-label={expanded ? `Collapse details for ${item.name}` : `View details for ${item.name}`}
                      aria-expanded={expanded}
                      className="min-h-[34px] min-w-[32px] rounded-lg flex items-center justify-center text-[#5B6472] hover:bg-[#F4F6F9] dark:hover:bg-[#0D1218] cursor-pointer"
                    >
                      {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Expandable Row Detail Tray */}
                {expanded && (
                  <div className="mt-3 pt-3 border-t border-dashed border-[#CBD5E1] dark:border-white/15 space-y-3.5">
                    {/* All 5 Online Marketplaces */}
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold text-[#5B6472] dark:text-[#9CA7B5] flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-[#0A5C48] dark:text-[#5FD1B6]" />
                        Online marketplaces (BigBasket, Blinkit, Zepto, JioMart, Amazon Fresh)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                        {ONLINE_STORE_ORDER.map((storeName) => {
                          const quote = online?.stores.find((s) => s.store === storeName) || null;
                          const searchUrl = STORE_SEARCH_URLS[storeName](
                            `${item.brand ? `${item.brand} ` : ''}${item.name}`,
                          );
                          return (
                            <div
                              key={storeName}
                              className={`rounded-xl p-2.5 text-xs flex flex-col justify-between gap-1.5 ${
                                quote && online?.bestStore === storeName
                                  ? 'bg-[#0A5C48]/8 dark:bg-[#5FD1B6]/12'
                                  : 'bg-[#F4F6F9] dark:bg-[#0D1218]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-bold text-[#111827] dark:text-[#F3F6FA] truncate">
                                  {storeName}
                                </span>
                                <a
                                  href={quote?.url || searchUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Open ${item.name} on ${storeName}`}
                                  className="text-[#0A5C48] dark:text-[#5FD1B6] shrink-0"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </div>
                              {quote ? (
                                <button
                                  type="button"
                                  onClick={() => void handleApplyCell(item, quote.unitPrice, 'verified', storeName)}
                                  className="text-left cursor-pointer"
                                >
                                  <p className="font-extrabold tabular-nums text-[#0A5C48] dark:text-[#5FD1B6]">
                                    {formatINR(quote.totalPrice)}
                                  </p>
                                  <p className="text-[10px] text-[#5B6472] dark:text-[#9CA7B5] truncate tabular-nums">
                                    {quote.packNote || `${formatINR(quote.unitPrice)}/${item.unit}`} · Tap to use
                                  </p>
                                </button>
                              ) : (
                                <a
                                  href={searchUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#0A5C48] dark:hover:text-[#5FD1B6]"
                                >
                                  Check on site →
                                </a>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {online?.note && (
                        <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">{online.note}</p>
                      )}
                    </div>

                    {/* Local & History Sources */}
                    <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      {bestQuote && (
                        <button
                          type="button"
                          onClick={() => void handleApplyCell(item, bestQuote.unitPrice, 'verified', bestQuote.shopName)}
                          className="inline-flex items-center gap-1.5 text-left cursor-pointer hover:text-[#0A5C48] dark:hover:text-[#5FD1B6]"
                        >
                          <span className="font-bold text-[#0A5C48] dark:text-[#5FD1B6]">Saved quote:</span>
                          <span className="tabular-nums">
                            {formatINR(bestQuote.unitPrice)}/{item.unit} @ {bestQuote.shopName}
                            {!bestQuote.fresh ? ' (older)' : ''}
                          </span>
                        </button>
                      )}
                      {mandi && (
                        <button
                          type="button"
                          onClick={() => void handleApplyCell(item, mandi.unitPrice, 'ai', mandi.sourceLabel || 'Market avg')}
                          className="inline-flex items-center gap-1.5 text-left cursor-pointer hover:text-[#0A5C48] dark:hover:text-[#5FD1B6]"
                        >
                          <span className="font-bold">Market avg:</span>
                          <span className="tabular-nums">
                            {formatINR(mandi.lowUnitPrice)}–{formatINR(mandi.highUnitPrice)}/{item.unit} ({mandi.sourceLabel})
                          </span>
                        </button>
                      )}
                      {!mandi && guide && guide.localUnitPrice > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleApplyCell(item, guide.localUnitPrice, 'ai', 'Mandi guide')}
                          className="inline-flex items-center gap-1.5 text-left cursor-pointer hover:text-[#0A5C48] dark:hover:text-[#5FD1B6]"
                        >
                          <span className="font-bold">Mandi guide:</span>
                          <span className="tabular-nums">
                            {formatINR(guide.localLow)}–{formatINR(guide.localHigh)}/{item.unit}
                          </span>
                        </button>
                      )}
                      {latestHistory && (
                        <button
                          type="button"
                          onClick={() => void handleApplyCell(item, latestHistory.unitPrice, 'history', 'Past trip')}
                          className="inline-flex items-center gap-1.5 text-left cursor-pointer hover:text-[#0A5C48] dark:hover:text-[#5FD1B6]"
                        >
                          <span className="font-bold">Past purchase:</span>
                          <span className="tabular-nums">
                            {formatINR(latestHistory.unitPrice)}/{item.unit} @ {latestHistory.shopName}
                          </span>
                        </button>
                      )}
                      {row.aiNote && (
                        <span className="inline-flex items-center gap-1 text-[#5B6472] dark:text-[#9CA7B5]">
                          <Sparkles className="w-3 h-3 shrink-0" />
                          {row.aiNote}
                        </span>
                      )}
                    </div>

                    {/* Row Actions: Edit Price, Log Local Quote, Unavailable, Exclude */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (editing) {
                            setEditingPriceId(null);
                          } else {
                            setEditingPriceId(item.id);
                            setEditPriceVal(item.estimatedUnitPrice > 0 ? String(item.estimatedUnitPrice) : '');
                          }
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold cursor-pointer"
                      >
                        {editing ? 'Close editor' : 'Edit rate manually'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQItemName(item.name);
                          setQQty(String(item.quantity));
                          setQUnit(item.unit);
                          setShowNearbyShops(true);
                          setShowAddQuote(true);
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Log local quote
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateItemEstimate(item.id, {
                            estimatedUnitPrice: 0,
                            estimatedTotal: 0,
                            priceSource: 'none',
                            priceConfidence: 'none',
                            priceUnavailable: !item.priceUnavailable,
                          })
                        }
                        className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold cursor-pointer"
                      >
                        {item.priceUnavailable ? 'Undo N/A' : 'Unavailable'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateItemDetails(item.id, {
                            excludedFromEstimate: !item.excludedFromEstimate,
                          })
                        }
                        className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold cursor-pointer"
                      >
                        {item.excludedFromEstimate ? 'Include' : 'Exclude'}
                      </button>
                    </div>

                    {editing && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const rate = Math.max(0, Number(editPriceVal) || 0);
                          void onUpdateItemEstimate(item.id, {
                            estimatedUnitPrice: rate,
                            estimatedTotal: Number((rate * item.quantity).toFixed(2)),
                            priceSource: rate > 0 ? 'user' : 'none',
                            priceConfidence: rate > 0 ? 'high' : 'none',
                            priceUnavailable: false,
                          });
                          setEditingPriceId(null);
                          onNotify?.(`Updated ${item.name} rate.`);
                        }}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <span className="text-xs text-[#5B6472]">₹</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          autoFocus
                          value={editPriceVal}
                          onChange={(e) => setEditPriceVal(e.target.value)}
                          placeholder={`Rate per ${item.unit}`}
                          className="w-32 min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-semibold tabular-nums"
                        />
                        <span className="text-xs text-[#5B6472]">/ {item.unit}</span>
                        <button
                          type="submit"
                          className="min-h-[40px] px-4 rounded-xl bg-[#0A5C48] text-white text-xs font-bold cursor-pointer"
                        >
                          Save
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Nearby Local Shops & Markets (Collapsed by Default, Genuine Named Places Only) */}
      <section className="super-card rounded-3xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowNearbyShops((v) => !v)}
          aria-expanded={showNearbyShops}
          className="w-full p-4 sm:px-5 sm:py-4 flex items-center justify-between gap-3 text-left hover:bg-[#F4F6F9]/70 dark:hover:bg-[#0D1218]/60 transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-[#111827] dark:text-[#F3F6FA] truncate">
                Nearby shops &amp; local markets
              </h3>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate tabular-nums">
                {loadingLocal
                  ? 'Finding named shops nearby…'
                  : places.length > 0
                  ? `${places.length} shop${places.length === 1 ? '' : 's'} found${locLabel ? ` · ${locLabel}` : ''}`
                  : localQuotes.length > 0
                  ? `${localQuotes.length} saved quote${localQuotes.length === 1 ? '' : 's'} · Tap to view`
                  : 'Tap to view nearby shops & log local quotes'}
              </p>
            </div>
          </div>
          <span className="text-[#5B6472] dark:text-[#9CA7B5] shrink-0">
            {showNearbyShops ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {showNearbyShops && (
          <div className="px-4 pb-4 sm:px-5 sm:pb-5 pt-2 border-t border-[#111827]/6 dark:border-white/8 space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                {hasLocation && isOnline && includedItems.length > 0 && (
                  <button
                    type="button"
                    disabled={loadingLocal}
                    onClick={() => void runLocalFetch({ force: true, includeLiveMandi: true })}
                    className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] hover:bg-[#E7ECF2] dark:hover:bg-[#1B2430] text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    {loadingLocal ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Globe className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" />}
                    <span>Check live mandi rates</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddQuote((v) => !v)}
                  className="min-h-[38px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add local quote</span>
                </button>
              </div>
              {hasLocation && (
                <a
                  href={`https://www.google.com/maps/search/${encodeURIComponent(`grocery kirana store supermarket near ${locLabel || activeLoc.postalCode || 'India'}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1"
                >
                  <span>Search Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {/* Pre-fillable Local Quote Form */}
            {showAddQuote && (
              <form onSubmit={handleAddQuoteSubmit} className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-4 space-y-3">
                <p className="text-xs font-bold text-[#111827] dark:text-[#F3F6FA]">
                  Save a verified rate from a local shop
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    list="est-quote-items"
                    value={qItemName}
                    onChange={(e) => setQItemName(e.target.value)}
                    placeholder="Item name"
                    className="sm:col-span-4 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm"
                  />
                  <datalist id="est-quote-items">
                    {items.map((it) => (
                      <option key={it.id} value={it.name} />
                    ))}
                  </datalist>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={qQty}
                    onChange={(e) => setQQty(e.target.value)}
                    placeholder="Qty"
                    className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm tabular-nums"
                  />
                  <select
                    value={qUnit}
                    onChange={(e) => setQUnit(e.target.value)}
                    className="sm:col-span-2 min-h-[42px] px-2 rounded-xl bg-white dark:bg-[#151C25] text-xs"
                  >
                    {STANDARD_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={qPrice}
                    onChange={(e) => setQPrice(e.target.value)}
                    placeholder="Total ₹"
                    className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm font-semibold tabular-nums"
                  />
                  <input
                    type="text"
                    value={qShop}
                    onChange={(e) => setQShop(e.target.value)}
                    placeholder="Shop name"
                    className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-sm"
                  />
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={qUrl}
                    onChange={(e) => setQUrl(e.target.value)}
                    placeholder="Optional link (https://...)"
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#151C25] text-xs"
                  />
                  <button
                    type="submit"
                    disabled={savingQuote}
                    className="min-h-[40px] px-5 rounded-xl bg-[#0A5C48] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingQuote ? 'Saving…' : 'Save quote'}
                  </button>
                </div>
                {quoteError && <p className="text-xs text-[#C24A0E] dark:text-[#FFB48C]">{quoteError}</p>}
              </form>
            )}

            {loadingLocal && places.length === 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-20 rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] animate-pulse" />
                ))}
              </div>
            )}

            {places.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {places.map((place) => {
                  const dist = formatDistanceLabel(place.distanceMeters);
                  const subline = place.address || place.reviewSnippets[0] || '';
                  return (
                    <div
                      key={place.url}
                      className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3.5 flex flex-col justify-between gap-2"
                    >
                      <div className="space-y-1">
                        {(place.category || dist) && (
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
                            <span className="truncate">{place.category || 'Grocery'}</span>
                            {dist && <span className="tabular-nums shrink-0">{dist}</span>}
                          </p>
                        )}
                        <a
                          href={place.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA] hover:text-emerald-700 dark:hover:text-emerald-300 inline-flex items-start gap-1.5"
                        >
                          <span className="leading-snug">{place.name}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 opacity-70" />
                        </a>
                        {subline && (
                          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] line-clamp-2">
                            {subline}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                        <div className="flex items-center gap-2.5">
                          <a
                            href={place.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-emerald-700 dark:text-emerald-300"
                          >
                            Maps →
                          </a>
                          {place.osmUrl && (
                            <a
                              href={place.osmUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium text-[#5B6472] dark:text-[#9CA7B5] hover:text-emerald-700 dark:hover:text-emerald-300"
                            >
                              OSM
                            </a>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setQShop(place.name);
                            setShowAddQuote(true);
                          }}
                          className="font-semibold text-[#475569] dark:text-[#CBD5E1] hover:text-emerald-700 dark:hover:text-emerald-300 cursor-pointer"
                        >
                          + Log quote
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {!loadingLocal && hasLocation && places.length === 0 && (
              <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                <span>No named grocery shops listed yet for {locLabel || 'this PIN'}. Open Google Maps directly to browse shops nearby.</span>
                <a
                  href={`https://www.google.com/maps/search/${encodeURIComponent(`grocery kirana store near ${locLabel || activeLoc.postalCode || 'India'}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>Open Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {!loadingLocal && !hasLocation && (
              <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                <span>Share your area once so ShopMint can find real named grocery stores and markets nearby.</span>
                <button
                  type="button"
                  onClick={() => void handleDetectGps()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#0A5C48] text-white font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  Detect location
                </button>
              </div>
            )}

            {localWarnings.length > 0 && (
              <p className="text-[11px] text-[#9B3E0E] dark:text-[#FFB48C]">{localWarnings[0]}</p>
            )}

            {/* Saved Quotes Collapsible */}
            {localQuotes.length > 0 && (
              <div className="pt-2 border-t border-[#111827]/6 dark:border-white/8">
                <button
                  type="button"
                  onClick={() => setShowSavedQuotes((v) => !v)}
                  className="text-xs font-bold text-[#475569] dark:text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Saved local quotes ({localQuotes.length})</span>
                  {showSavedQuotes ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {showSavedQuotes && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {localQuotes.slice(0, 20).map((q) => (
                      <div
                        key={q.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-[11px]"
                      >
                        <span className="font-semibold text-[#111827] dark:text-[#F3F6FA]">{q.itemName}</span>
                        <span className="text-[#5B6472] dark:text-[#9CA7B5] tabular-nums">
                          {q.quantity} {q.unit} · {formatINR(q.priceTotal)} @ {q.shopName}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onDeleteLocalQuote(q.id)}
                          aria-label={`Delete quote for ${q.itemName}`}
                          className="text-[#5B6472] hover:text-[#E05A16] ml-0.5 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Grounded Web Source Citations */}
            {allSources.length > 0 && (
              <div className="pt-2 border-t border-[#111827]/6 dark:border-white/8">
                <button
                  type="button"
                  onClick={() => setShowCitations((v) => !v)}
                  className="text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] hover:text-[#111827] dark:hover:text-[#F3F6FA] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Price sources ({allSources.length})</span>
                  {showCitations ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {showCitations && (
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px]">
                    {allSources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#0A5C48] dark:text-[#5FD1B6] hover:underline inline-flex items-center gap-1 max-w-[260px] truncate"
                      >
                        <span className="truncate">{src.title || src.url.replace(/^https?:\/\//, '').split('/')[0]}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
