import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ExternalLink,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  ShoppingBasket,
  SwitchCamera,
  Tag,
  AlertTriangle,
  ListPlus,
  X,
  Globe,
  Store,
} from 'lucide-react';
import {
  STANDARD_UNITS,
  type ShoppingItem,
  type ShoppingList,
  type UserProfile,
} from '../types';
import {
  fetchLocalRates,
  fetchOnlinePrices,
  scanProductWithAI,
  type LocalMandiRate,
  type OnlineItemComparison,
  type ScannedProductResult,
} from '../lib/api';
import { useBackButtonLayer } from '../lib/navigation';
import { formatINR } from '../lib/units';

export interface LensProductActionPayload {
  name: string;
  brand: string;
  variant: string;
  quantity: number;
  unit: string;
  category: string;
  estimatedPrice: number;
  mrp: number;
  shelfPrice: number;
  shopName?: string;
}

export interface ProductLensModalProps {
  open: boolean;
  onClose: () => void;
  isOnline: boolean;
  profile: UserProfile | null;
  lists: ShoppingList[];
  activeTripItems: ShoppingItem[];
  onCheckDuplicate?: (name: string, brand: string, quantity: number, unit: string) => ShoppingItem | null;
  onAddToTrip: (payload: LensProductActionPayload, combineWithItemId?: string) => Promise<void> | void;
  onAddToList: (listId: string, payload: LensProductActionPayload) => Promise<void> | void;
  onSaveLocalPrice: (payload: LensProductActionPayload) => Promise<void> | void;
}

/** Normalize pack price to human-readable Indian unit rates (e.g. "₹184/kg · ₹18.40/100g") */
function formatUnitRateLine(totalPrice: number, quantity: number, unit: string): {
  primary: string;
  secondary?: string;
  perBaseUnit: number; // used to compare apples-to-apples across sources
} | null {
  if (!Number.isFinite(totalPrice) || totalPrice <= 0) return null;
  const qty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  const u = (unit || 'piece').toLowerCase();

  if (u === 'g' || u === 'gm' || u === 'gram' || u === 'grams') {
    const perKg = (totalPrice / qty) * 1000;
    const per100g = perKg / 10;
    return {
      primary: `${formatINR(perKg)}/kg`,
      secondary: `${formatINR(per100g)}/100g`,
      perBaseUnit: perKg,
    };
  }
  if (u === 'kg') {
    const perKg = totalPrice / qty;
    const per100g = perKg / 10;
    return {
      primary: `${formatINR(perKg)}/kg`,
      secondary: `${formatINR(per100g)}/100g`,
      perBaseUnit: perKg,
    };
  }
  if (u === 'ml') {
    const perL = (totalPrice / qty) * 1000;
    const per100ml = perL / 10;
    return {
      primary: `${formatINR(perL)}/L`,
      secondary: `${formatINR(per100ml)}/100ml`,
      perBaseUnit: perL,
    };
  }
  if (u === 'litre' || u === 'liter' || u === 'l' || u === 'ltr') {
    const perL = totalPrice / qty;
    const per100ml = perL / 10;
    return {
      primary: `${formatINR(perL)}/L`,
      secondary: `${formatINR(per100ml)}/100ml`,
      perBaseUnit: perL,
    };
  }
  const perEach = totalPrice / qty;
  const label = u === 'dozen' ? 'dz' : u === 'packet' ? 'pkt' : u === 'piece' ? 'pc' : u;
  return {
    primary: `${formatINR(perEach)}/${label}`,
    perBaseUnit: perEach,
  };
}

/** Compress image file/video frame to JPEG base64 (max 1280px edge) */
async function compressImageSource(
  source: HTMLVideoElement | File,
): Promise<{ dataUrl: string; base64: string; mimeType: 'image/jpeg' }> {
  let bitmapW = 0;
  let bitmapH = 0;
  let drawSource: CanvasImageSource;
  let cleanupUrl: string | null = null;

  if (source instanceof HTMLVideoElement) {
    bitmapW = source.videoWidth || 1280;
    bitmapH = source.videoHeight || 960;
    drawSource = source;
  } else {
    cleanupUrl = URL.createObjectURL(source);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = cleanupUrl!;
    });
    bitmapW = img.naturalWidth || img.width;
    bitmapH = img.naturalHeight || img.height;
    drawSource = img;
  }

  const maxEdge = 960;
  const scale = Math.min(1, maxEdge / Math.max(bitmapW, bitmapH, 1));
  const w = Math.max(1, Math.round(bitmapW * scale));
  const h = Math.max(1, Math.round(bitmapH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (cleanupUrl) URL.revokeObjectURL(cleanupUrl);
    throw new Error('Could not process image.');
  }
  ctx.drawImage(drawSource, 0, 0, w, h);
  if (cleanupUrl) URL.revokeObjectURL(cleanupUrl);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
  const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
  return { dataUrl, base64, mimeType: 'image/jpeg' };
}

type LensMode = 'camera' | 'scanning' | 'result';

export const ProductLensModal: React.FC<ProductLensModalProps> = ({
  open,
  onClose,
  isOnline,
  profile,
  lists,
  onCheckDuplicate,
  onAddToTrip,
  onAddToList,
  onSaveLocalPrice,
}) => {
  const [mode, setMode] = useState<LensMode>('camera');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const [capturedPreview, setCapturedPreview] = useState<string>('');
  const [capturedPayload, setCapturedPayload] = useState<{ base64: string; mimeType: 'image/jpeg' } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  // Editable scanned product fields
  const [scanResult, setScanResult] = useState<ScannedProductResult | null>(null);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [variant, setVariant] = useState('');
  const [quantityStr, setQuantityStr] = useState('1');
  const [unit, setUnit] = useState('piece');
  const [mrpStr, setMrpStr] = useState('');
  const [shelfPriceStr, setShelfPriceStr] = useState('');
  const [category, setCategory] = useState('Grocery & Staples');

  // Parallel live price comparison state
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineData, setOnlineData] = useState<OnlineItemComparison | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);

  const [localLoading, setLocalLoading] = useState(false);
  const [localRate, setLocalRate] = useState<LocalMandiRate | null>(null);
  const [localRegion, setLocalRegion] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  // Inline action states
  const [activeSubAction, setActiveSubAction] = useState<'none' | 'list' | 'local' | 'duplicate'>('none');
  const [selectedListId, setSelectedListId] = useState('');
  const [localShopName, setLocalShopName] = useState('');
  const [localQuotePrice, setLocalQuotePrice] = useState('');
  const [duplicateMatch, setDuplicateMatch] = useState<ShoppingItem | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const priceAbortRef = useRef<AbortController | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  const cancelInFlight = useCallback(() => {
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
    if (priceAbortRef.current) {
      priceAbortRef.current.abort();
      priceAbortRef.current = null;
    }
  }, []);

  const resetAll = useCallback(() => {
    cancelInFlight();
    setMode('camera');
    setScanError(null);
    setScanResult(null);
    setCapturedPreview('');
    setCapturedPayload(null);
    setOnlineLoading(false);
    setOnlineData(null);
    setOnlineError(null);
    setLocalLoading(false);
    setLocalRate(null);
    setLocalError(null);
    setActiveSubAction('none');
    setDuplicateMatch(null);
    setActionBusy(false);
  }, [cancelInFlight]);

  const handleClose = useCallback(() => {
    stopCamera();
    cancelInFlight();
    onClose();
  }, [stopCamera, cancelInFlight, onClose]);

  useBackButtonLayer(open, handleClose);

  // Reset when modal opens/closes
  useEffect(() => {
    if (!open) {
      stopCamera();
      cancelInFlight();
      return;
    }
    resetAll();
    setSelectedListId(lists[0]?.id || '');
    setLocalShopName(profile?.defaultShop || profile?.preferredMarket || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Manage live camera stream strictly while open in 'camera' mode
  useEffect(() => {
    if (!open || mode !== 'camera') {
      stopCamera();
      return;
    }
    let cancelled = false;

    const startStream = async () => {
      setCameraError(null);
      setCameraReady(false);
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError('Live camera is unavailable here. Upload a product photo instead.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 1280 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        const track = stream.getVideoTracks()[0];
        const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorchSupported(Boolean(caps?.torch));
        setCameraReady(true);
      } catch {
        if (!cancelled) {
          setCameraError('Camera access was blocked or unavailable. Choose or take a photo below.');
        }
      }
    };

    void startStream();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, mode, facingMode, stopCamera]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore unsupported torch errors
    }
  };

  // Run parallel Online + Local live price comparisons for the identified product
  const runPriceComparison = useCallback(
    (itemName: string, itemBrand: string, qty: number, itemUnit: string, itemCat: string) => {
      if (!isOnline) {
        setOnlineError('Offline — connect to compare live online prices.');
        setLocalError('Offline — connect to fetch local market rates.');
        return;
      }
      if (priceAbortRef.current) priceAbortRef.current.abort();
      const ctrl = new AbortController();
      priceAbortRef.current = ctrl;

      const reqItem = {
        id: 'lens_item',
        name: itemBrand ? `${itemBrand} ${itemName}`.trim() : itemName,
        brand: itemBrand,
        quantity: qty > 0 ? qty : 1,
        unit: itemUnit || 'piece',
        category: itemCat || 'Grocery & Staples',
      };
      const location = {
        state: profile?.state || '',
        district: profile?.district || '',
        locality: profile?.locality || '',
        postalCode: profile?.postalCode || '',
      };

      setOnlineLoading(true);
      setOnlineError(null);
      setOnlineData(null);
      void fetchOnlinePrices([reqItem], location, ctrl.signal)
        .then((res) => {
          if (ctrl.signal.aborted) return;
          setOnlineData(res.items?.[0] || null);
        })
        .catch((err) => {
          if (ctrl.signal.aborted) return;
          setOnlineError(err instanceof Error ? err.message : 'Could not fetch online prices.');
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setOnlineLoading(false);
        });

      setLocalLoading(true);
      setLocalError(null);
      setLocalRate(null);
      void fetchLocalRates(
        [{ id: reqItem.id, name: itemName, quantity: reqItem.quantity, unit: reqItem.unit, category: reqItem.category }],
        location,
        { includeLiveMandi: true, signal: ctrl.signal },
      )
        .then((res) => {
          if (ctrl.signal.aborted) return;
          setLocalRegion(res.regionLabel || '');
          setLocalRate(res.rates?.[0] || null);
        })
        .catch((err) => {
          if (ctrl.signal.aborted) return;
          setLocalError(err instanceof Error ? err.message : 'Could not fetch local rates.');
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLocalLoading(false);
        });
    },
    [isOnline, profile],
  );

  const identifyImage = useCallback(
    async (base64: string, mimeType: 'image/jpeg') => {
      if (!isOnline) {
        setScanError('You appear offline. Connect to the internet to scan a product.');
        setMode('result');
        return;
      }
      if (scanAbortRef.current) scanAbortRef.current.abort();
      const ctrl = new AbortController();
      scanAbortRef.current = ctrl;

      setMode('scanning');
      setScanError(null);
      setScanResult(null);

      try {
        const res = await scanProductWithAI(mimeType, base64, ctrl.signal);
        if (ctrl.signal.aborted) return;

        if (!res.readable) {
          setScanError(
            res.warnings?.[0] ||
              'Could not clearly read a product or MRP label. Retake in brighter light.',
          );
          setMode('result');
          return;
        }

        setScanResult(res);
        setName(res.name);
        setBrand(res.brand);
        setVariant(res.variant);
        setQuantityStr(String(res.quantity || 1));
        setUnit(res.unit || 'piece');
        setMrpStr(res.mrp > 0 ? String(res.mrp) : '');
        setShelfPriceStr(res.shelfPrice > 0 ? String(res.shelfPrice) : '');
        setCategory(res.category || 'Grocery & Staples');
        setLocalQuotePrice(
          res.shelfPrice > 0 ? String(res.shelfPrice) : res.mrp > 0 ? String(res.mrp) : '',
        );
        setMode('result');

        // Immediately kick off live online + local comparisons in parallel
        runPriceComparison(res.name, res.brand, res.quantity || 1, res.unit || 'piece', res.category);
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setScanError(err instanceof Error ? err.message : 'Product scan failed. Please try again.');
        setMode('result');
      }
    },
    [isOnline, runPriceComparison],
  );

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || !cameraReady) return;
    try {
      const { dataUrl, base64, mimeType } = await compressImageSource(video);
      stopCamera();
      setCapturedPreview(dataUrl);
      setCapturedPayload({ base64, mimeType });
      await identifyImage(base64, mimeType);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Could not capture frame.');
      setMode('result');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { dataUrl, base64, mimeType } = await compressImageSource(file);
      stopCamera();
      setCapturedPreview(dataUrl);
      setCapturedPayload({ base64, mimeType });
      await identifyImage(base64, mimeType);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Could not read that photo.');
      setMode('result');
    }
  };

  const parsedQty = Math.max(0.01, Number(quantityStr) || 1);
  const parsedMrp = Math.max(0, Number(mrpStr) || 0);
  const parsedShelf = Math.max(0, Number(shelfPriceStr) || 0);
  const activePackPrice = parsedShelf > 0 ? parsedShelf : parsedMrp;
  const savingsPct =
    parsedMrp > 0 && parsedShelf > 0 && parsedShelf < parsedMrp
      ? Math.round(((parsedMrp - parsedShelf) / parsedMrp) * 100)
      : 0;

  const packUnitRate = useMemo(
    () => formatUnitRateLine(activePackPrice, parsedQty, unit),
    [activePackPrice, parsedQty, unit],
  );

  const bestOnlineTotal = onlineData?.bestTotalPrice || 0;
  const onlineUnitRate = useMemo(
    () => formatUnitRateLine(bestOnlineTotal, parsedQty, unit),
    [bestOnlineTotal, parsedQty, unit],
  );

  const localTotal = useMemo(() => {
    if (!localRate) return 0;
    const unitPx = Number(localRate.unitPrice) || 0;
    return unitPx > 0 ? Math.round(unitPx * parsedQty * 100) / 100 : 0;
  }, [localRate, parsedQty]);

  const localUnitRate = useMemo(
    () => formatUnitRateLine(localTotal, parsedQty, unit),
    [localTotal, parsedQty, unit],
  );

  const lowestSource = useMemo(() => {
    const candidates: Array<{ id: 'pack' | 'online' | 'local'; total: number }> = [];
    if (activePackPrice > 0) candidates.push({ id: 'pack', total: activePackPrice });
    if (bestOnlineTotal > 0) candidates.push({ id: 'online', total: bestOnlineTotal });
    if (localTotal > 0) candidates.push({ id: 'local', total: localTotal });
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.total - b.total);
    return candidates[0].id;
  }, [activePackPrice, bestOnlineTotal, localTotal]);

  const buildPayload = (): LensProductActionPayload => ({
    name: name.trim(),
    brand: brand.trim(),
    variant: variant.trim(),
    quantity: parsedQty,
    unit,
    category,
    estimatedPrice: activePackPrice || bestOnlineTotal || localTotal || 0,
    mrp: parsedMrp,
    shelfPrice: parsedShelf,
    shopName: localShopName.trim() || profile?.defaultShop || profile?.preferredMarket || 'Local Shop',
  });

  const handleAddToTripClick = async () => {
    if (!name.trim()) return;
    if (onCheckDuplicate) {
      const dup = onCheckDuplicate(name.trim(), brand.trim(), parsedQty, unit);
      if (dup) {
        setDuplicateMatch(dup);
        setActiveSubAction('duplicate');
        return;
      }
    }
    setActionBusy(true);
    try {
      await onAddToTrip(buildPayload());
      handleClose();
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmAddToList = async () => {
    if (!name.trim() || !selectedListId) return;
    setActionBusy(true);
    try {
      await onAddToList(selectedListId, buildPayload());
      setActiveSubAction('none');
      handleClose();
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmSaveLocal = async () => {
    const px = Number(localQuotePrice) || activePackPrice;
    if (!name.trim() || px <= 0) return;
    setActionBusy(true);
    try {
      await onSaveLocalPrice({
        ...buildPayload(),
        shelfPrice: px,
        estimatedPrice: px,
      });
      setActiveSubAction('none');
      handleClose();
    } finally {
      setActionBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ShopMint Lens product scanner"
      className="fixed inset-0 z-50 bg-[#0B0F14] flex flex-col overflow-hidden"
    >
      {/* Hidden gallery / fallback file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />

      {/* Top Viewfinder Bar */}
      <div className="relative z-20 px-4 pt-3 pb-3 flex items-center justify-between gap-3 bg-gradient-to-b from-black/75 via-black/45 to-transparent text-white shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-sky-500/25 border border-sky-300/35 flex items-center justify-center shrink-0">
            <ScanSearch className="w-4.5 h-4.5 text-sky-300" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold tracking-tight leading-tight">
              ShopMint Lens
            </h2>
            <p className="text-[11px] text-white/75 truncate">
              {mode === 'camera'
                ? 'Point at product front or MRP label'
                : mode === 'scanning'
                ? 'Identifying pack, weight & MRP…'
                : 'Review details & live prices'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mode === 'camera' && torchSupported && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              aria-label={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
              className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            >
              {torchOn ? <FlashlightOff className="w-4.5 h-4.5 text-amber-300" /> : <Flashlight className="w-4.5 h-4.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close ShopMint Lens"
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Camera / Frozen Frame Stage */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-[#0B0F14]">
        {mode === 'camera' ? (
          <>
            {cameraError ? (
              <div className="mx-6 max-w-sm rounded-3xl bg-white/10 backdrop-blur-md border border-white/15 p-6 text-center text-white space-y-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/20 text-sky-300 flex items-center justify-center">
                  <Camera className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold">Camera preview unavailable</p>
                  <p className="text-xs text-white/75 leading-relaxed">{cameraError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[46px] px-5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer w-full"
                >
                  <ImagePlus className="w-4.5 h-4.5" />
                  Take or upload photo
                </button>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
                {/* Crisp Lens Framing Guide */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-8">
                  <div className="relative w-64 h-64 sm:w-80 sm:h-80 max-w-[82vw] max-h-[46vh]">
                    <span className="absolute top-0 left-0 w-9 h-9 border-t-4 border-l-4 border-sky-400 rounded-tl-2xl" />
                    <span className="absolute top-0 right-0 w-9 h-9 border-t-4 border-r-4 border-sky-400 rounded-tr-2xl" />
                    <span className="absolute bottom-0 left-0 w-9 h-9 border-b-4 border-l-4 border-emerald-400 rounded-bl-2xl" />
                    <span className="absolute bottom-0 right-0 w-9 h-9 border-b-4 border-r-4 border-emerald-400 rounded-br-2xl" />
                  </div>
                  <p className="mt-5 px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-[11px] font-medium text-white/90">
                    Keep brand, weight &amp; MRP inside the frame
                  </p>
                </div>
              </>
            )}
          </>
        ) : (
          <div className="relative w-full h-full flex items-center justify-center bg-black">
            {capturedPreview && (
              <img
                src={capturedPreview}
                alt="Scanned product preview"
                className={`w-full h-full object-contain transition-opacity ${
                  mode === 'result' ? 'opacity-45' : 'opacity-90'
                }`}
              />
            )}
            {mode === 'scanning' && (
              <div className="absolute inset-0 bg-black/35 flex flex-col items-center justify-center gap-4 px-6">
                <div className="w-56 sm:w-64 h-1 rounded-full bg-white/20 overflow-hidden">
                  <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-sky-400 via-emerald-400 to-indigo-400 animate-pulse" />
                </div>
                <div className="rounded-2xl bg-black/70 backdrop-blur-md border border-white/15 px-5 py-3 text-white flex items-center gap-2.5 text-sm font-semibold">
                  <Loader2 className="w-4.5 h-4.5 animate-spin text-sky-400" />
                  <span>Reading product details &amp; MRP…</span>
                </div>
                <button
                  type="button"
                  onClick={resetAll}
                  className="min-h-[40px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Camera Controls (only in camera mode) */}
      {mode === 'camera' && (
        <div className="relative z-20 px-6 pt-4 pb-6 bg-gradient-to-t from-black/90 via-black/70 to-transparent flex items-center justify-between max-w-md w-full mx-auto shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[48px] min-w-[48px] flex flex-col items-center justify-center gap-1 text-white/90 hover:text-white cursor-pointer"
          >
            <span className="w-11 h-11 rounded-2xl bg-white/15 hover:bg-white/25 flex items-center justify-center">
              <ImagePlus className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-semibold">Gallery</span>
          </button>

          <button
            type="button"
            disabled={!cameraReady}
            onClick={() => void handleCaptureFrame()}
            aria-label="Capture product photo"
            className="w-[72px] h-[72px] rounded-full border-4 border-white flex items-center justify-center active:scale-95 transition-transform cursor-pointer disabled:opacity-40"
          >
            <span className="w-[56px] h-[56px] rounded-full bg-white hover:bg-sky-100 flex items-center justify-center transition-colors">
              <ScanSearch className="w-6 h-6 text-[#0B0F14]" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
            className="min-h-[48px] min-w-[48px] flex flex-col items-center justify-center gap-1 text-white/90 hover:text-white cursor-pointer"
          >
            <span className="w-11 h-11 rounded-2xl bg-white/15 hover:bg-white/25 flex items-center justify-center">
              <SwitchCamera className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-semibold">Flip</span>
          </button>
        </div>
      )}

      {/* Slide-Up Product Result & Live Price Comparison Sheet */}
      {mode === 'result' && (
        <div className="fixed inset-x-0 bottom-0 sm:inset-0 sm:flex sm:items-center sm:justify-center z-30 p-0 sm:p-4 pointer-events-none">
          <div className="pointer-events-auto w-full sm:max-w-xl max-h-[82vh] bg-white dark:bg-[#121922] text-[#111827] dark:text-[#F3F6FA] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
            {/* Sheet grab handle (mobile) */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>

            {/* Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-black/6 dark:border-white/8 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                {capturedPreview && (
                  <img
                    src={capturedPreview}
                    alt="Scanned product"
                    className="w-11 h-11 rounded-xl object-cover shrink-0 border border-black/8 dark:border-white/10"
                  />
                )}
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold truncate">
                    {scanError && !scanResult ? 'Scan needs another try' : name || 'Product details'}
                  </h3>
                  <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] truncate">
                    {scanResult
                      ? [brand, variant, `${parsedQty} ${unit}`].filter(Boolean).join(' · ')
                      : 'Check lighting or upload a clearer photo'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={resetAll}
                  title="Retake photo"
                  className="min-h-[38px] px-3 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retake
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {scanError && !scanResult ? (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/30 p-4 text-xs text-amber-950 dark:text-amber-100 flex items-start gap-2.5">
                    <AlertTriangle className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">{scanError}</p>
                  </div>
                  <div className="flex gap-2">
                    {capturedPayload && (
                      <button
                        type="button"
                        onClick={() => void identifyImage(capturedPayload.base64, capturedPayload.mimeType)}
                        className="flex-1 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Retry scan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4" />
                      Upload another
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Live Unit-Rate Summary Banner */}
                  <div className="rounded-2xl bg-gradient-to-r from-indigo-600 via-sky-600 to-emerald-600 text-white p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-white/80">
                        {parsedShelf > 0 ? 'Shelf price rate' : parsedMrp > 0 ? 'Printed MRP rate' : 'Detected pack'}
                      </p>
                      <p className="text-lg sm:text-xl font-extrabold tabular-nums leading-tight mt-0.5">
                        {packUnitRate
                          ? `${packUnitRate.primary}${packUnitRate.secondary ? ` · ${packUnitRate.secondary}` : ''}`
                          : `${parsedQty} ${unit}`}
                      </p>
                    </div>
                    {savingsPct > 0 && (
                      <div className="text-right shrink-0">
                        <p className="text-[11px] font-semibold text-white/80">Below MRP</p>
                        <p className="text-base font-extrabold tabular-nums">{savingsPct}% off</p>
                      </div>
                    )}
                  </div>

                  {/* Warnings from scan */}
                  {scanResult && scanResult.warnings.length > 0 && (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200/80 dark:border-amber-400/25 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span>{scanResult.warnings[0]}</span>
                    </div>
                  )}

                  {/* Editable Detected Fields */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                    <div className="col-span-2 sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                        Product name
                      </label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm font-semibold"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                        Brand
                      </label>
                      <input
                        type="text"
                        value={brand}
                        onChange={(e) => setBrand(e.target.value)}
                        placeholder="Optional"
                        className="w-full min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                        Weight / Qty
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={quantityStr}
                        onChange={(e) => setQuantityStr(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                        Unit
                      </label>
                      <select
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        className="w-full min-h-[40px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm"
                      >
                        {STANDARD_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-1 sm:col-span-1">
                      <label className="block text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                        MRP (₹)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={mrpStr}
                        onChange={(e) => setMrpStr(e.target.value)}
                        placeholder="—"
                        className="w-full min-h-[40px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-1">
                      <label className="block text-[11px] font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                        Shelf (₹)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={shelfPriceStr}
                        onChange={(e) => setShelfPriceStr(e.target.value)}
                        placeholder="—"
                        className="w-full min-h-[40px] px-2.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Live Price Comparison Panel */}
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                        Live price comparison
                      </h4>
                      <button
                        type="button"
                        disabled={onlineLoading || localLoading || !name.trim()}
                        onClick={() => runPriceComparison(name.trim(), brand.trim(), parsedQty, unit, category)}
                        className="min-h-[32px] px-2.5 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${onlineLoading || localLoading ? 'animate-spin' : ''}`} />
                        Refresh prices
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {/* MRP / Shelf Pack */}
                      <div
                        className={`rounded-2xl p-3 border ${
                          lowestSource === 'pack'
                            ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-400/70'
                            : 'bg-[#F4F6F9] dark:bg-[#0D1218] border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Tag className="w-3 h-3 shrink-0" />
                            {parsedShelf > 0 ? 'Shelf Tag' : 'Pack MRP'}
                          </span>
                          {lowestSource === 'pack' && (
                            <span className="inline-flex items-center gap-0.5 text-[10px]">
                              <Check className="w-3 h-3" /> Low
                            </span>
                          )}
                        </div>
                        <p className="text-base font-extrabold tabular-nums mt-1">
                          {activePackPrice > 0 ? formatINR(activePackPrice) : '—'}
                        </p>
                        <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] tabular-nums truncate">
                          {packUnitRate ? packUnitRate.primary : 'Enter MRP above'}
                        </p>
                      </div>

                      {/* Online Live Quotes */}
                      <div
                        className={`rounded-2xl p-3 border ${
                          lowestSource === 'online'
                            ? 'bg-sky-50 dark:bg-sky-500/15 border-sky-400/70'
                            : 'bg-[#F4F6F9] dark:bg-[#0D1218] border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Globe className="w-3 h-3 shrink-0" />
                            {onlineData?.bestStore || 'Online'}
                          </span>
                          {lowestSource === 'online' && (
                            <span className="inline-flex items-center gap-0.5 text-[10px]">
                              <Check className="w-3 h-3" /> Low
                            </span>
                          )}
                        </div>
                        {onlineLoading ? (
                          <div className="mt-2 h-5 w-16 rounded bg-sky-200/60 dark:bg-sky-400/20 animate-pulse" />
                        ) : bestOnlineTotal > 0 ? (
                          <>
                            <p className="text-base font-extrabold tabular-nums mt-1">
                              {formatINR(bestOnlineTotal)}
                            </p>
                            <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] tabular-nums truncate">
                              {onlineUnitRate?.primary || ''}
                            </p>
                          </>
                        ) : (
                          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] mt-1.5 leading-snug">
                            {onlineError || 'No live match yet'}
                          </p>
                        )}
                      </div>

                      {/* Local / Mandi Guide */}
                      <div
                        className={`rounded-2xl p-3 border ${
                          lowestSource === 'local'
                            ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400/70'
                            : 'bg-[#F4F6F9] dark:bg-[#0D1218] border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="w-3 h-3 shrink-0" />
                            Local Guide
                          </span>
                          {lowestSource === 'local' && (
                            <span className="inline-flex items-center gap-0.5 text-[10px]">
                              <Check className="w-3 h-3" /> Low
                            </span>
                          )}
                        </div>
                        {localLoading ? (
                          <div className="mt-2 h-5 w-16 rounded bg-emerald-200/60 dark:bg-emerald-400/20 animate-pulse" />
                        ) : localTotal > 0 ? (
                          <>
                            <p className="text-base font-extrabold tabular-nums mt-1">
                              {formatINR(localTotal)}
                            </p>
                            <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] tabular-nums truncate">
                              {localUnitRate?.primary || localRegion || ''}
                            </p>
                          </>
                        ) : (
                          <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5] mt-1.5 leading-snug">
                            {localError || 'No local quote'}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Individual Online Store Links */}
                    {onlineData && onlineData.stores && onlineData.stores.length > 0 && (
                      <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] divide-y divide-black/5 dark:divide-white/5 overflow-hidden">
                        {onlineData.stores.slice(0, 4).map((st, idx) => {
                          const sRate = formatUnitRateLine(st.totalPrice, parsedQty, unit);
                          return (
                            <div
                              key={`${st.store}-${idx}`}
                              className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-[#111827] dark:text-[#F3F6FA]">
                                  {st.store}
                                </span>
                                {st.packNote && (
                                  <span className="text-[#5B6472] dark:text-[#9CA7B5] ml-1.5 text-[11px]">
                                    · {st.packNote}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0">
                                <div className="text-right tabular-nums">
                                  <p className="font-extrabold">{formatINR(st.totalPrice)}</p>
                                  {sRate && (
                                    <p className="text-[10px] text-[#5B6472] dark:text-[#9CA7B5]">
                                      {sRate.primary}
                                    </p>
                                  )}
                                </div>
                                {st.url && (
                                  <a
                                    href={st.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Open ${st.store}`}
                                    className="w-8 h-8 rounded-lg bg-sky-500/12 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Inline Sub-Action Drawers */}
                  {activeSubAction === 'duplicate' && duplicateMatch && (
                    <div className="rounded-2xl bg-indigo-50 dark:bg-indigo-500/12 border border-indigo-200 dark:border-indigo-400/30 p-3.5 space-y-2.5">
                      <p className="text-xs font-semibold text-indigo-950 dark:text-indigo-100 leading-snug">
                        <strong>{duplicateMatch.name}</strong> ({duplicateMatch.quantity} {duplicateMatch.unit}) is already on your active trip. Combine quantities or keep separate?
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={async () => {
                            setActionBusy(true);
                            try {
                              await onAddToTrip(buildPayload(), duplicateMatch.id);
                              handleClose();
                            } finally {
                              setActionBusy(false);
                            }
                          }}
                          className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Combine with existing
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={async () => {
                            setActionBusy(true);
                            try {
                              await onAddToTrip(buildPayload());
                              handleClose();
                            } finally {
                              setActionBusy(false);
                            }
                          }}
                          className="min-h-[38px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Keep separate
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSubAction('none')}
                          className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#1B2430] text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {activeSubAction === 'list' && (
                    <div className="rounded-2xl bg-indigo-50 dark:bg-indigo-500/12 border border-indigo-200 dark:border-indigo-400/30 p-3.5 space-y-2.5">
                      <label className="block text-xs font-bold text-indigo-900 dark:text-indigo-200">
                        Choose a saved list
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={selectedListId}
                          onChange={(e) => setSelectedListId(e.target.value)}
                          className="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#0D1218] text-xs font-semibold"
                        >
                          {lists.length === 0 ? (
                            <option value="">Default Shopping List</option>
                          ) : (
                            lists.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleConfirmAddToList()}
                          className="min-h-[40px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shrink-0"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}

                  {activeSubAction === 'local' && (
                    <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/30 p-3.5 space-y-2.5">
                      <p className="text-xs font-bold text-amber-900 dark:text-amber-200 inline-flex items-center gap-1.5">
                        <Store className="w-3.5 h-3.5" />
                        Save local shop price
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                        <input
                          type="text"
                          value={localShopName}
                          onChange={(e) => setLocalShopName(e.target.value)}
                          placeholder="Shop name (e.g. DMart)"
                          className="sm:col-span-3 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#0D1218] text-xs"
                        />
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={localQuotePrice}
                          onChange={(e) => setLocalQuotePrice(e.target.value)}
                          placeholder="Price ₹"
                          className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#0D1218] text-xs tabular-nums"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={actionBusy || (Number(localQuotePrice) || activePackPrice) <= 0}
                          onClick={() => void handleConfirmSaveLocal()}
                          className="min-h-[38px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Save quote
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSubAction('none')}
                          className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#1B2430] text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Pinned Primary Action Bar */}
            {scanResult && (
              <div className="px-4 sm:px-5 py-3 border-t border-black/6 dark:border-white/8 bg-white/95 dark:bg-[#121922]/95 grid grid-cols-3 gap-2 shrink-0 pb-safe">
                <button
                  type="button"
                  disabled={actionBusy || !name.trim()}
                  onClick={() => void handleAddToTripClick()}
                  className="min-h-[44px] px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {actionBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShoppingBasket className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">Add to Trip</span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy || !name.trim()}
                  onClick={() => setActiveSubAction((s) => (s === 'list' ? 'none' : 'list'))}
                  className="min-h-[44px] px-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <ListPlus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Add to List</span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy || !name.trim()}
                  onClick={() => {
                    if (!localQuotePrice && activePackPrice > 0) {
                      setLocalQuotePrice(String(activePackPrice));
                    }
                    setActiveSubAction((s) => (s === 'local' ? 'none' : 'local'));
                  }}
                  className="min-h-[44px] px-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Local Price</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
