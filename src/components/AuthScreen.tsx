import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ReceiptText,
  TrendingDown,
  Mic,
  ShieldCheck,
  Loader2,
  HardDrive,
  LogOut,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Share2,
  Store,
} from 'lucide-react';
import heroGroceries from '../assets/images/hero_indian_groceries_1797657752894.jpg';
import { BrandLogo, BrandWordmark } from './BrandLogo';

interface AuthScreenProps {
  onSignIn: () => void;
  onSignOut?: () => void;
  onOpenLegal: (tab: 'privacy' | 'terms') => void;
  loading: boolean;
  loadingLabel?: string;
  error: string | null;
  mode?: 'signin' | 'reconnect';
  reconnectEmail?: string;
}

const FEATURES = [
  {
    icon: HardDrive,
    title: 'Your own Google Drive storage',
    desc: 'Every list, trip, bill, price history, and receipt photo saves privately in your own 15 GB Google Drive.',
  },
  {
    icon: Mic,
    title: 'Voice, bulk & photo list scanning',
    desc: 'Speak or paste “atta 5kg, chini 2 kilo, aloo 3kg” — instant offline parsing with zero wait.',
  },
  {
    icon: ReceiptText,
    title: 'Bill scanning & smart cross-check',
    desc: 'Photograph kirana or supermarket bills, catch ±₹1 math issues, and auto-update items in one tap.',
  },
  {
    icon: TrendingDown,
    title: 'Normalized ₹ price history',
    desc: 'Compare ₹50 per 500 g against ₹95 per kg across shops so you always spot real savings.',
  },
];

const ONLINE_MARKETPLACES = [
  'BigBasket',
  'Blinkit',
  'Zepto',
  'JioMart',
  'Swiggy Instamart',
  'Amazon Fresh',
  'Flipkart Minutes',
  'DMart Ready',
];

const SAVING_CATEGORIES = ['Staples & Dal', 'Cooking Oil', 'Fresh Produce', 'Dairy & Bread'];

const VOICE_PHRASES = [
  { metric: '“Atta 5kg, milk 2L”', sub: 'Parsed in 1 tap offline' },
  { metric: '“Chini 2 kilo, aloo 3kg”', sub: 'Hinglish units understood' },
  { metric: '“Dal 1kg, dahi 500g”', sub: 'Auto-grouped by aisle' },
  { metric: '“Pyaaz 2kg, tel 1L”', sub: 'Paste, speak, or scan photo' },
];

function randInt(min: number, max: number, step = 1): number {
  const steps = Math.floor((max - min) / step);
  return min + Math.floor(Math.random() * (steps + 1)) * step;
}

function formatINRShort(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function pickOther<T>(pool: T[], avoid?: T): T {
  if (pool.length <= 1) return pool[0];
  let pick = pool[Math.floor(Math.random() * pool.length)];
  if (pick === avoid) {
    pick = pool[(pool.indexOf(pick) + 1) % pool.length];
  }
  return pick;
}

interface BillboardSlideData {
  metric: string;
  sub: string;
  barPct: number;
  barLabel: string;
  tipIndex: number;
  tipCount: number;
}

interface CardMeta {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  category: string;
  accentClass: string;
  iconBgClass: string;
  tipCount: number;
  staggerMs: number;
}

const CARD_META: CardMeta[] = [
  {
    id: 'savings',
    icon: TrendingDown,
    category: 'Monthly savings',
    accentClass: 'text-[#A8F0DC]',
    iconBgClass: 'bg-[#19B58C]/22 text-[#A8F0DC]',
    tipCount: 4,
    staggerMs: 0,
  },
  {
    id: 'local',
    icon: Store,
    category: 'Best local basket',
    accentClass: 'text-[#FFD166]',
    iconBgClass: 'bg-[#F2A93B]/22 text-[#FFD166]',
    tipCount: 4,
    staggerMs: 1150,
  },
  {
    id: 'verify',
    icon: CheckCircle2,
    category: 'Bill cross-check',
    accentClass: 'text-[#A8F0DC]',
    iconBgClass: 'bg-[#19B58C]/22 text-[#A8F0DC]',
    tipCount: 4,
    staggerMs: 2300,
  },
  {
    id: 'voice',
    icon: Mic,
    category: 'Voice & Hinglish',
    accentClass: 'text-[#FFD166]',
    iconBgClass: 'bg-[#F2A93B]/22 text-[#FFD166]',
    tipCount: 4,
    staggerMs: 3450,
  },
  {
    id: 'share',
    icon: Share2,
    category: 'Share & export',
    accentClass: 'text-[#A8F0DC]',
    iconBgClass: 'bg-[#19B58C]/22 text-[#A8F0DC]',
    tipCount: 4,
    staggerMs: 4600,
  },
];

function generateCardData(
  cardId: string,
  nextTip: number,
  prevSub?: string,
): BillboardSlideData {
  switch (cardId) {
    case 'savings': {
      if (nextTip === 0) {
        const saved = randInt(480, 2840, 20);
        const pct = randInt(56, 88);
        return {
          metric: `${formatINRShort(saved)} saved`,
          sub: 'vs planned household estimate',
          barPct: pct,
          barLabel: `${pct}% of monthly budget used`,
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      if (nextTip === 1) {
        const left = randInt(1200, 5600, 50);
        const pct = randInt(42, 79);
        return {
          metric: `${formatINRShort(left)} left`,
          sub: 'Remaining in monthly budget',
          barPct: pct,
          barLabel: 'Before vs after tracking live',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      if (nextTip === 2) {
        const saved = randInt(180, 940, 10);
        const cat = pickOther(SAVING_CATEGORIES, prevSub?.split(' · ')[0]);
        return {
          metric: `${formatINRShort(saved)} lower`,
          sub: `${cat} · best this month`,
          barPct: randInt(65, 92),
          barLabel: 'Category-wise savings insights',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      const trips = randInt(3, 8);
      const avg = randInt(1450, 3250, 25);
      return {
        metric: `${formatINRShort(avg)} avg/trip`,
        sub: `Across ${trips} completed runs`,
        barPct: randInt(58, 86),
        barLabel: 'Monthly history trends saved',
        tipIndex: nextTip,
        tipCount: 4,
      };
    }

    case 'local': {
      const store = pickOther(
        ONLINE_MARKETPLACES,
        ONLINE_MARKETPLACES.find((m) => prevSub?.includes(m)),
      );
      if (nextTip === 0) {
        const basket = randInt(1280, 4680, 20);
        const items = randInt(9, 24);
        return {
          metric: `${formatINRShort(basket)} total`,
          sub: `${store} · ${items} items matched`,
          barPct: randInt(62, 92),
          barLabel: 'Live marketplace comparison',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      if (nextTip === 1) {
        const perKgLow = randInt(82, 138, 2);
        const perKgHigh = perKgLow + randInt(6, 22, 2);
        return {
          metric: `₹${perKgLow}/kg vs ₹${perKgHigh}`,
          sub: `${store} · unit rate normalized`,
          barPct: randInt(68, 95),
          barLabel: 'Compare 500 g vs 1 kg accurately',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      if (nextTip === 2) {
        const diff = randInt(90, 420, 10);
        return {
          metric: `${formatINRShort(diff)} cheaper`,
          sub: `${store} vs local kirana quotes`,
          barPct: randInt(55, 88),
          barLabel: 'Before you step out to shop',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      const items = randInt(11, 22);
      const quoteTotal = randInt(1520, 3980, 20);
      return {
        metric: `${formatINRShort(quoteTotal)} est.`,
        sub: `Lowest rate · ${store} (${items})`,
        barPct: randInt(64, 94),
        barLabel: 'Track rates across your shops',
        tipIndex: nextTip,
        tipCount: 4,
      };
    }

    case 'verify': {
      if (nextTip === 0) {
        const checked = randInt(10, 28);
        return {
          metric: `${checked} items checked`,
          sub: '±₹0 math mismatch · Drive saved',
          barPct: 100,
          barLabel: 'Verified & receipt attached',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      if (nextTip === 1) {
        const billAmt = randInt(860, 4240, 10);
        return {
          metric: `${formatINRShort(billAmt)} verified`,
          sub: 'Multi-bill totals auto-reconciled',
          barPct: randInt(88, 100),
          barLabel: 'Catch overcharges automatically',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      if (nextTip === 2) {
        const bills = randInt(2, 5);
        return {
          metric: `${bills} bills matched`,
          sub: '±₹1 rounding tolerance built in',
          barPct: 95,
          barLabel: 'Kirana & supermarket receipts',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      const mb = randInt(12, 84);
      return {
        metric: 'Private Drive sync',
        sub: `${mb} MB receipts backed up safely`,
        barPct: 100,
        barLabel: 'Stored only in your Google Drive',
        tipIndex: nextTip,
        tipCount: 4,
      };
    }

    case 'voice': {
      const phrase = VOICE_PHRASES[nextTip % VOICE_PHRASES.length];
      return {
        metric: phrase.metric,
        sub: phrase.sub,
        barPct: randInt(78, 96),
        barLabel: 'Voice, bulk paste & photo scan',
        tipIndex: nextTip,
        tipCount: 4,
      };
    }

    case 'share':
    default: {
      if (nextTip === 0) {
        return {
          metric: '1-tap send',
          sub: 'Clean white WhatsApp receipt card',
          barPct: 90,
          barLabel: 'Consistent card & text preview',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      if (nextTip === 1) {
        const items = randInt(10, 26);
        return {
          metric: 'PDF report ready',
          sub: `${items} itemized lines · print sharp`,
          barPct: 96,
          barLabel: 'Share checklists & trip totals',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      if (nextTip === 2) {
        const sheets = randInt(2, 4);
        return {
          metric: 'Excel (.xlsx)',
          sub: `${sheets} structured sheets · ₹ ready`,
          barPct: 84,
          barLabel: 'Download full grocery workbook',
          tipIndex: nextTip,
          tipCount: 4,
        };
      }
      return {
        metric: 'UTF-8 CSV export',
        sub: 'Opens cleanly in Sheets & Excel',
        barPct: 80,
        barLabel: 'Zero duplicate export buttons',
        tipIndex: nextTip,
        tipCount: 4,
      };
    }
  }
}

const CAROUSEL_INTERVAL_MS = 5200;
const BILLBOARD_CARD_CYCLE_MS = 5800;

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSignIn,
  onSignOut,
  onOpenLegal,
  loading,
  loadingLabel,
  error,
  mode = 'signin',
  reconnectEmail,
}) => {
  const isReconnect = mode === 'reconnect';
  const [activeSlide, setActiveSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [prefersReduced, setPrefersReduced] = useState(false);
  const [showFeatures, setShowFeatures] = useState(false);
  const [tickKey, setTickKey] = useState(0);

  // Per-card live digital billboard content (cycles independently on staggered timers)
  const [billboard, setBillboard] = useState<BillboardSlideData[]>(() =>
    CARD_META.map((meta) => generateCardData(meta.id, 0)),
  );
  const [flipKeys, setFlipKeys] = useState<number[]>(() => CARD_META.map(() => 0));

  const mobileTrackRef = useRef<HTMLDivElement | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const scrollClearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setPrefersReduced(event.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const pauseTemporarily = useCallback(
    (delayMs = 2800) => {
      clearResumeTimer();
      setIsPaused(true);
      resumeTimerRef.current = window.setTimeout(() => {
        setIsPaused(false);
        resumeTimerRef.current = null;
      }, delayMs);
    },
    [clearResumeTimer],
  );

  useEffect(() => {
    return () => {
      clearResumeTimer();
      if (scrollClearTimerRef.current !== null) {
        window.clearTimeout(scrollClearTimerRef.current);
      }
    };
  }, [clearResumeTimer]);

  // Independent staggered digital-billboard flipping inside each of the 5 cards
  useEffect(() => {
    if (prefersReduced || isPaused) return;
    const timeouts: number[] = [];
    const intervals: number[] = [];

    const flipCard = (cardIdx: number) => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const meta = CARD_META[cardIdx];
      setBillboard((prev) => {
        const nextArr = [...prev];
        const current = prev[cardIdx];
        const nextTip = (current.tipIndex + 1) % meta.tipCount;
        nextArr[cardIdx] = generateCardData(meta.id, nextTip, current.sub);
        return nextArr;
      });
      setFlipKeys((prev) => {
        const next = [...prev];
        next[cardIdx] = (next[cardIdx] || 0) + 1;
        return next;
      });
    };

    CARD_META.forEach((meta, idx) => {
      const startDelay = 1200 + meta.staggerMs;
      const t = window.setTimeout(() => {
        flipCard(idx);
        const iv = window.setInterval(() => flipCard(idx), BILLBOARD_CARD_CYCLE_MS);
        intervals.push(iv);
      }, startDelay);
      timeouts.push(t);
    });

    return () => {
      timeouts.forEach((t) => window.clearTimeout(t));
      intervals.forEach((iv) => window.clearInterval(iv));
    };
  }, [isPaused, prefersReduced]);

  const scrollMobileToSlide = useCallback(
    (idx: number) => {
      const track = mobileTrackRef.current;
      if (!track || track.offsetParent === null) return;
      const target = track.children.item(idx) as HTMLElement | null;
      if (!target) return;
      programmaticScrollRef.current = true;
      track.scrollTo({
        left: target.offsetLeft - track.offsetLeft,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
      if (scrollClearTimerRef.current !== null) {
        window.clearTimeout(scrollClearTimerRef.current);
      }
      scrollClearTimerRef.current = window.setTimeout(() => {
        programmaticScrollRef.current = false;
      }, 420);
    },
    [prefersReduced],
  );

  const goToSlide = useCallback(
    (idx: number, userTriggered = false) => {
      const total = CARD_META.length;
      const next = ((idx % total) + total) % total;
      setActiveSlide(next);
      setTickKey((k) => k + 1);
      scrollMobileToSlide(next);
      if (userTriggered) {
        pauseTemporarily(4200);
      }
    },
    [pauseTemporarily, scrollMobileToSlide],
  );

  // Guarded carousel window rotation
  useEffect(() => {
    if (prefersReduced || isPaused) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setActiveSlide((prev) => {
        const next = (prev + 1) % CARD_META.length;
        scrollMobileToSlide(next);
        return next;
      });
      setTickKey((k) => k + 1);
    }, CAROUSEL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isPaused, prefersReduced, scrollMobileToSlide, tickKey]);

  const handleMobileScroll = () => {
    if (programmaticScrollRef.current) return;
    const track = mobileTrackRef.current;
    if (!track) return;
    const children = Array.from(track.children) as HTMLElement[];
    if (children.length === 0) return;
    const scrollLeft = track.scrollLeft;
    let closestIdx = 0;
    let closestDist = Infinity;
    children.forEach((child, i) => {
      const dist = Math.abs(child.offsetLeft - track.offsetLeft - scrollLeft);
      if (dist < closestDist) {
        closestDist = dist;
        closestIdx = i;
      }
    });
    if (closestIdx !== activeSlide) {
      setActiveSlide(closestIdx);
    }
  };

  // Ordered 3-card window for desktop editorial rail
  const desktopWindow = [0, 1, 2].map((offset) => {
    const idx = (activeSlide + offset) % CARD_META.length;
    return { meta: CARD_META[idx], data: billboard[idx], flipKey: flipKeys[idx], idx, offset };
  });

  return (
    <div className="min-h-[100dvh] bg-[#F4F6F9] dark:bg-[#0D1218] flex flex-col lg:grid lg:grid-cols-12 overflow-x-hidden">
      {/* Left / Top Editorial Brand & Rotating Showcase Hero */}
      <section className="relative lg:col-span-7 flex flex-col justify-between overflow-hidden min-h-[348px] sm:min-h-[430px] lg:min-h-[100dvh] bg-[#074335] pt-safe">
        {/* Background: breathing fresh Indian groceries photograph */}
        <img
          src={heroGroceries}
          alt="Fresh Indian household groceries including basmati rice, toor dal, onions, tomatoes, and coriander"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover sm-ken-burns"
        />

        {/* Soft emerald-mint & warm-gold drifting ambient light */}
        <div
          aria-hidden="true"
          className="absolute -top-24 -right-16 w-[300px] sm:w-[440px] h-[300px] sm:h-[440px] rounded-full bg-[radial-gradient(circle,rgba(25,181,140,0.58)_0%,rgba(10,92,72,0)_70%)] blur-2xl sm-ambient-a pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-24 -left-16 w-[280px] sm:w-[420px] h-[280px] sm:h-[420px] rounded-full bg-[radial-gradient(circle,rgba(242,169,59,0.44)_0%,rgba(10,92,72,0)_70%)] blur-2xl sm-ambient-b pointer-events-none"
        />

        {/* Measured readability scrim */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#04241C]/95 via-[#063A2E]/68 to-[#052E24]/56" />

        {/* Flush-left Brand Header */}
        <header className="relative z-10 px-5 pt-5 pb-2 sm:px-10 sm:pt-9 flex items-center gap-3 sm-stagger-1">
          <BrandLogo animated className="w-11 h-11 sm:w-14 sm:h-14" />
          <BrandWordmark tone="dark" size="lg" animatedSparkle showSlogan />
        </header>

        {/* Editorial Headline & Value Statement */}
        <div className="relative z-10 px-5 pt-4 pb-3 sm:px-10 sm:pt-8 lg:my-auto max-w-2xl sm-stagger-2">
          <p className="text-xs font-semibold text-[#A8F0DC] mb-1.5 tracking-wide">
            Smart Grocery Planner &amp; Receipt Tracker
          </p>
          <h1 className="text-[2rem] sm:text-5xl lg:text-[3.35rem] font-extrabold text-white leading-[1.06] tracking-tight mb-2 [text-wrap:balance]">
            Shop fast, shop smart.
          </h1>
          <p className="text-[13px] sm:text-base text-white/88 leading-relaxed max-w-lg">
            Plan lists in seconds, verify every bill, and back up privately in your own Google Drive.
          </p>
        </div>

        {/* Synchronized Rotating Hero Showcase Deck — Exact Design with Live Digital Billboard Content */}
        <div
          className="relative z-10 pb-4 sm:pb-8 pt-1 sm-stagger-3"
          aria-roledescription="carousel"
          aria-label="ShopMint feature highlights"
          onMouseEnter={() => {
            clearResumeTimer();
            setIsPaused(true);
          }}
          onMouseLeave={() => setIsPaused(false)}
          onFocusCapture={() => {
            clearResumeTimer();
            setIsPaused(true);
          }}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsPaused(false);
            }
          }}
        >
          {/* Mobile & small tablet horizontal snap-scroll carousel with adjacent peek */}
          <div
            ref={mobileTrackRef}
            onScroll={handleMobileScroll}
            onTouchStart={() => {
              clearResumeTimer();
              setIsPaused(true);
            }}
            onTouchEnd={() => pauseTemporarily(3200)}
            className="lg:hidden flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar px-5 sm:px-10 pb-1"
          >
            {CARD_META.map((meta, idx) => {
              const Icon = meta.icon;
              const data = billboard[idx];
              const isActive = idx === activeSlide;
              return (
                <button
                  key={meta.id}
                  type="button"
                  onClick={() => goToSlide(idx, true)}
                  aria-label={`${meta.category}: ${data.metric}`}
                  className={`snap-start shrink-0 w-[78%] sm:w-[46%] text-left rounded-2xl backdrop-blur-md border px-4 py-3.5 min-h-[114px] flex flex-col justify-between transition-all duration-300 cursor-pointer ${
                    isActive
                      ? 'bg-white/18 border-[#FFD166]/70 shadow-lg shadow-black/25'
                      : 'bg-white/10 border-white/18 opacity-85 hover:bg-white/14'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${meta.accentClass}`}>
                      <span className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${meta.iconBgClass}`}>
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span className="truncate">{meta.category}</span>
                    </span>
                    <span className="text-[10px] font-semibold tabular-nums text-white/60">
                      0{data.tipIndex + 1}/0{data.tipCount}
                    </span>
                  </div>
                  <div key={`${meta.id}-m-${flipKeys[idx]}`} className="mt-2.5 sm-feature-pop">
                    <p className="text-[17px] font-extrabold text-white tabular-nums leading-tight truncate">
                      {data.metric}
                    </p>
                    <p className="text-[11px] text-white/80 mt-0.5 truncate">{data.sub}</p>
                  </div>
                  <div className="mt-2.5 h-1 rounded-full bg-white/15 overflow-hidden" aria-hidden="true">
                    <div
                      className={`h-full rounded-full transition-transform duration-500 origin-left ${
                        isActive ? 'bg-[#FFD166]' : 'bg-[#A8F0DC]/75'
                      }`}
                      style={{ transform: `scaleX(${data.barPct / 100})` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Desktop aligned 3-card rotating editorial window */}
          <div className="hidden lg:grid lg:grid-cols-3 gap-3.5 px-10">
            {desktopWindow.map(({ meta, data, flipKey, idx, offset }) => {
              const Icon = meta.icon;
              const isPrimary = offset === 0;
              return (
                <button
                  key={`${meta.id}-${activeSlide}`}
                  type="button"
                  onClick={() => goToSlide(idx, true)}
                  aria-label={`${meta.category}: ${data.metric}`}
                  style={{ animationDelay: `${offset * 55}ms` }}
                  className={`sm-showcase-in text-left rounded-2xl backdrop-blur-md border px-4 py-4 min-h-[132px] flex flex-col justify-between transition-all duration-300 cursor-pointer ${
                    isPrimary
                      ? 'bg-white/20 border-[#FFD166]/75 shadow-xl shadow-black/28 -translate-y-0.5'
                      : 'bg-white/11 border-white/18 hover:bg-white/16 hover:border-white/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-2 text-[11px] font-semibold ${meta.accentClass}`}>
                      <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${meta.iconBgClass}`}>
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span className="truncate">{meta.category}</span>
                    </span>
                    <span className="text-[10px] font-semibold tabular-nums text-white/60">
                      0{data.tipIndex + 1}/0{data.tipCount}
                    </span>
                  </div>
                  <div key={`${meta.id}-d-${flipKey}`} className="mt-3 sm-feature-pop">
                    <p className="text-lg font-extrabold text-white tabular-nums leading-tight truncate">
                      {data.metric}
                    </p>
                    <p className="text-[11px] text-white/80 mt-0.5 truncate">{data.sub}</p>
                  </div>
                  <div className="mt-3 space-y-1">
                    <div className="h-1 rounded-full bg-white/15 overflow-hidden" aria-hidden="true">
                      <div
                        className={`h-full rounded-full transition-transform duration-500 origin-left ${
                          isPrimary ? 'bg-[#FFD166]' : 'bg-[#A8F0DC]/75'
                        }`}
                        style={{ transform: `scaleX(${data.barPct / 100})` }}
                      />
                    </div>
                    <p className="text-[10px] text-white/65 truncate">{data.barLabel}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Showcase Indicator Dots & Subtle Prev/Next Controls */}
          <div className="mt-2.5 px-5 sm:px-10 flex items-center justify-between gap-3">
            <div className="flex items-center" role="tablist" aria-label="Choose highlight slide">
              {CARD_META.map((meta, idx) => {
                const isActive = idx === activeSlide;
                return (
                  <button
                    key={meta.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`Show ${meta.category}`}
                    onClick={() => goToSlide(idx, true)}
                    className="min-h-[36px] px-1.5 flex items-center justify-center cursor-pointer group"
                  >
                    <span
                      className={`block h-1.5 rounded-full transition-all duration-300 ${
                        isActive
                          ? 'w-6 bg-[#FFD166]'
                          : 'w-2 bg-white/38 group-hover:bg-white/68'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => goToSlide(activeSlide - 1, true)}
                aria-label="Previous highlight"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 border border-white/18 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => goToSlide(activeSlide + 1, true)}
                aria-label="Next highlight"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 border border-white/18 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Right / Bottom Focused Sign-In & Drive Reconnect Panel */}
      <main className="lg:col-span-5 flex flex-col justify-center px-5 py-6 sm:p-10 lg:p-14 pb-safe sm-stagger-2">
        <div className="max-w-md w-full mx-auto">
          <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#111827] dark:text-[#F3F6FA] mb-1.5">
            {isReconnect ? 'Reconnect Google Drive' : 'Welcome to ShopMint'}
          </h2>
          <p className="text-sm text-[#5B6472] dark:text-[#9CA7B5] mb-5 leading-relaxed">
            {isReconnect ? (
              <>
                Your Google Drive session for{' '}
                <strong className="text-[#111827] dark:text-[#F3F6FA]">
                  {reconnectEmail || 'your account'}
                </strong>{' '}
                needs permission again to keep your lists, bills, and receipts backed up safely.
              </>
            ) : (
              'Sign in with Google and allow Google Drive access so every list, bill, and receipt is saved securely in your own private Drive folder.'
            )}
          </p>

          <div className="space-y-3">
            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="w-full min-h-[52px] px-6 py-3 rounded-2xl bg-[#0A5C48] hover:bg-[#074335] active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-3 shadow-md shadow-[#0A5C48]/22 transition-all disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {loadingLabel || (isReconnect ? 'Reconnecting Drive…' : 'Connecting Google & Drive…')}
                </>
              ) : (
                <>
                  {isReconnect ? (
                    <HardDrive className="w-5 h-5" />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-white text-[#0A5C48] font-extrabold text-sm flex items-center justify-center">
                      G
                    </span>
                  )}
                  {isReconnect ? 'Reconnect Google Drive' : 'Continue with Google & Drive'}
                </>
              )}
            </button>

            {isReconnect && onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                disabled={loading}
                className="w-full min-h-[46px] px-5 py-2.5 rounded-2xl bg-white dark:bg-[#151C25] hover:bg-[#F4F6F9] dark:hover:bg-[#1C2632] text-[#111827] dark:text-[#F3F6FA] border border-[#111827]/12 dark:border-white/12 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-[#5B6472] dark:text-[#9CA7B5]" />
                Sign out / Switch account
              </button>
            )}
          </div>

          <p className="mt-3 text-xs text-[#5B6472] dark:text-[#9CA7B5] leading-relaxed">
            Google Drive permission is required to use ShopMint. Check the Google Drive box when prompted.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl bg-red-50 border border-red-200 dark:bg-red-500/15 dark:border-red-400/30 text-red-900 dark:text-red-200 p-3.5 text-sm leading-snug space-y-1.5"
            >
              {error.includes('access_denied') || error.includes('403') ? (
                <>
                  <p className="font-bold">Google Drive approval needed (Error 403)</p>
                  <p className="text-xs leading-relaxed">
                    Please tap <strong>Continue with Google &amp; Drive</strong> again and allow the Google Drive permission checkbox to continue.
                  </p>
                </>
              ) : (
                <p>{error}</p>
              )}
            </div>
          )}

          {/* Secondary feature highlights — collapsed by default */}
          <div className="mt-5 pt-4 border-t border-[#111827]/10 dark:border-white/10">
            <button
              type="button"
              onClick={() => setShowFeatures((v) => !v)}
              aria-expanded={showFeatures}
              className="w-full min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#151C25] border border-[#111827]/8 dark:border-white/10 flex items-center justify-between text-xs font-bold text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F9FAFB] dark:hover:bg-[#1C2632] transition-colors cursor-pointer"
            >
              <span>See what ShopMint includes</span>
              {showFeatures ? (
                <ChevronUp className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" />
              )}
            </button>

            {showFeatures && (
              <div className="mt-4 space-y-3.5 sm-fade-up">
                {FEATURES.map(({ icon: Icon, title, desc }) => (
                  <div key={title} className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#151C25] text-[#0A5C48] dark:text-[#5FD1B6] flex items-center justify-center shrink-0 shadow-sm border border-[#111827]/5 dark:border-white/5">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-[#111827] dark:text-[#F3F6FA]">
                        {title}
                      </h3>
                      <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] leading-relaxed mt-0.5">
                        {desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <footer className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6472] dark:text-[#9CA7B5]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6] shrink-0" />
              Only accesses files created by this app
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="underline hover:text-[#0A5C48] dark:hover:text-[#5FD1B6] min-h-[32px] cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="underline hover:text-[#0A5C48] dark:hover:text-[#5FD1B6] min-h-[32px] cursor-pointer"
              >
                Terms
              </button>
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
};
