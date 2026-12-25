import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { WifiOff, Loader2, HardDrive, RotateCcw, ChevronDown, ChevronUp, AlertCircle } from 'lucide-react';
import {
  type ActualPurchase,
  type Bill,
  type EstimateVersion,
  type ItemStatus,
  type LocalQuote,
  type NavTab,
  type PantryQueueItem,
  type PriceHistoryEntry,
  type ShoppingItem,
  type ShoppingList,
  type ShoppingSession,
  type UserProfile,
  type WhatsAppContact,
} from './types';
import { auth, googleProvider, hasFirestoreBackend, probeLegacyFirestoreUser } from './lib/firebase';
import {
  type DeletedTripSnapshot,
  fetchBills,
  fetchEstimateVersions,
  fetchItems,
  fetchLegacyUserProfile,
  fetchLists,
  fetchLocalQuotes,
  fetchPriceHistory,
  fetchSessionPurchases,
  fetchSessions,
} from './lib/db';
import {
  clearDriveToken,
  connectGoogleDrive,
  deleteDriveReceiptFile,
  DriveAuthError,
  ensureShoppingHisabFolder,
  fetchDriveReceiptObjectUrl,
  getCachedDriveToken,
  loadWorkspaceSnapshotFromDrive,
  saveWorkspaceSnapshotToDrive,
  setDriveTokenFromCredential,
  uploadReceiptToDrive,
} from './lib/drive';
import {
  buildWorkspaceSnapshot,
  clearWorkspaceFromIDB,
  computeCompletedTripLocal,
  createDefaultGuestProfile,
  createLocalEntityId,
  type DriveWorkspaceSnapshot,
  GUEST_USER_UID,
  isWorkspaceNonEmpty,
  loadWorkspaceFromIDB,
  mergeWorkspaceSnapshots,
  saveWorkspaceToIDB,
  setGuestModeSelected,
} from './lib/localWorkspace';
import { clearAllLocalDrafts, deleteLocalReceiptImage } from './lib/storage';
import { makeItemKey, makeSafeId, normalizePrice, todayISO } from './lib/units';
import { isProfileSetupComplete, isBillExcluded } from './lib/validation';
import {
  pushTabHistory,
  registerTabNavigation,
  replaceTabHistory,
  useBackButtonLayer,
} from './lib/navigation';
import { AuthScreen } from './components/AuthScreen';
import { BottomNav } from './components/BottomNav';
import { HomeView } from './components/HomeView';
import { ShoppingView } from './components/ShoppingView';
import { HistoryView } from './components/HistoryView';
import { ReportsView } from './components/ReportsView';
import { ProfileView } from './components/ProfileView';
import { ProfileSetupView } from './components/ProfileSetupView';
import { AiEntrySheet } from './components/AiEntrySheet';
import { BillScannerModal, type SaveBillPayload } from './components/BillScannerModal';
import { BillCrossCheckSheet } from './components/BillCrossCheckSheet';
import { DeleteTripModal } from './components/DeleteTripModal';
import { PrivacyTermsModal } from './components/PrivacyTermsModal';
import { HelpChatAgent } from './components/HelpChatAgent';
import { ProductLensModal, type LensProductActionPayload } from './components/ProductLensModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { BrandLogo, BrandWordmark } from './components/BrandLogo';
import { validateSavedBillMath } from './lib/billMath';
import {
  buildBillCrossCheck,
  convertQuantityBetweenUnits,
  findRepeatedTripItem,
  matchBillLineToItem,
  previewCombinedQuantity,
  type CrossCheckDecision,
} from './lib/billCrossCheck';
import {
  DEFAULT_APP_PREFERENCES,
  loadAppPreferences,
  saveAppPreferences,
  type AppPreferences,
} from './lib/appPreferences';
import {
  loadTrashedTrips,
  saveTrashedTrips,
  wrapDeletedTripForTrash,
  type TrashedTripSnapshot,
} from './lib/tripTrash';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isGuestMode, setIsGuestMode] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authLoadingLabel, setAuthLoadingLabel] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [dataLoading, setDataLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [sessions, setSessions] = useState<ShoppingSession[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [localQuotes, setLocalQuotes] = useState<LocalQuote[]>([]);
  const [estimateVersions, setEstimateVersions] = useState<EstimateVersion[]>([]);
  const [pantryQueue, setPantryQueue] = useState<PantryQueueItem[]>([]);
  const [whatsappContacts, setWhatsappContacts] = useState<WhatsAppContact[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');

  const [driveConnected, setDriveConnected] = useState(false);
  const [driveTokenExpired, setDriveTokenExpired] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveSyncBusy, setDriveSyncBusy] = useState(false);
  const [driveLastSyncMs, setDriveLastSyncMs] = useState(0);
  const [pendingDriveSync, setPendingDriveSync] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [showDriveDiagnostics, setShowDriveDiagnostics] = useState(false);
  const [reconnectBannerDismissed, setReconnectBannerDismissed] = useState(false);
  const lastResumeSyncRef = useRef<number>(0);

  const [legalModalTab, setLegalModalTab] = useState<'privacy' | 'terms' | null>(() => {
    if (typeof window === 'undefined') return null;
    if (window.location.pathname === '/privacy') return 'privacy';
    if (window.location.pathname === '/terms') return 'terms';
    return null;
  });

  const [aiSheetOpen, setAiSheetOpen] = useState(false);
  const [aiSheetMode, setAiSheetMode] = useState<'bulk' | 'voice' | 'scan'>('bulk');
  const [aiSheetListId, setAiSheetListId] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [productLensOpen, setProductLensOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [crossCheckBill, setCrossCheckBill] = useState<Bill | null>(null);
  const [crossCheckQueue, setCrossCheckQueue] = useState<Bill[]>([]);
  const [historySelectedSession, setHistorySelectedSession] = useState<ShoppingSession | null>(null);
  const [deleteTripTarget, setDeleteTripTarget] = useState<ShoppingSession | null>(null);
  const [recentlyDeletedTrips, setRecentlyDeletedTrips] = useState<TrashedTripSnapshot[]>([]);
  const [undoDeleteSnapshot, setUndoDeleteSnapshot] = useState<TrashedTripSnapshot | null>(null);
  const [appPreferences, setAppPreferences] = useState<AppPreferences>(() => ({
    ...DEFAULT_APP_PREFERENCES,
  }));
  const appPrefsRef = useRef<AppPreferences>(appPreferences);
  appPrefsRef.current = appPreferences;
  const [authSwitching, setAuthSwitching] = useState(false);
  const COACH_TIPS_KEY = 'bachatbasket_coach_tips_done';
  const [coachTipStep, setCoachTipStep] = useState<number | null>(() => {
    try {
      if (typeof window === 'undefined') return null;
      return window.localStorage.getItem('bachatbasket_coach_tips_done') === '1' ? null : 1;
    } catch {
      return null;
    }
  });

  const activeUidRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const driveSyncTimerRef = useRef<number | null>(null);
  const driveDataFileIdRef = useRef<string>('');
  const purchasesBySessionRef = useRef<Record<string, ActualPurchase[]>>({});
  const stateRef = useRef({
    profile: null as UserProfile | null,
    lists: [] as ShoppingList[],
    items: [] as ShoppingItem[],
    sessions: [] as ShoppingSession[],
    bills: [] as Bill[],
    priceHistory: [] as PriceHistoryEntry[],
    localQuotes: [] as LocalQuote[],
    estimateVersions: [] as EstimateVersion[],
    pantryQueue: [] as PantryQueueItem[],
    whatsappContacts: [] as WhatsAppContact[],
  });

  stateRef.current = {
    profile,
    lists,
    items,
    sessions,
    bills,
    priceHistory,
    localQuotes,
    estimateVersions,
    pantryQueue,
    whatsappContacts,
  };

  const activeUid = user?.uid || (isGuestMode ? GUEST_USER_UID : null);

  const showToast = useCallback((msg: string, undoSnapshot?: TrashedTripSnapshot) => {
    if (!undoSnapshot && !appPrefsRef.current.showToastAlerts) return;
    setToast(msg);
    setUndoDeleteSnapshot(undoSnapshot || null);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast((cur) => (cur === msg ? null : cur));
        if (undoSnapshot) {
          setUndoDeleteSnapshot((cur) => (cur?.session.id === undoSnapshot.session.id ? null : cur));
        }
      },
      undoSnapshot ? 8000 : 3500,
    );
  }, []);

  const clearWorkspaceState = useCallback((alsoClearDrafts = false) => {
    if (driveSyncTimerRef.current) {
      window.clearTimeout(driveSyncTimerRef.current);
      driveSyncTimerRef.current = null;
    }
    activeUidRef.current = null;
    driveDataFileIdRef.current = '';
    purchasesBySessionRef.current = {};
    clearDriveToken();
    setDriveConnected(false);
    setDriveTokenExpired(false);
    setDriveSyncBusy(false);
    setDriveLastSyncMs(0);
    setPendingDriveSync(false);
    setDriveError(null);
    setProfile(null);
    setLists([]);
    setItems([]);
    setSessions([]);
    setBills([]);
    setPriceHistory([]);
    setLocalQuotes([]);
    setEstimateVersions([]);
    setPantryQueue([]);
    setWhatsappContacts([]);
    setSelectedSessionId('');
    setHistorySelectedSession(null);
    setEditingBill(null);
    setCrossCheckBill(null);
    setCrossCheckQueue([]);
    setScannerOpen(false);
    setAiSheetOpen(false);
    setDeleteTripTarget(null);
    setRecentlyDeletedTrips([]);
    setUndoDeleteSnapshot(null);
    setGlobalError(null);
    if (alsoClearDrafts) clearAllLocalDrafts();
  }, []);

  // Open queued bills for cross-check & auto-update cleanly after BillScannerModal closes
  useEffect(() => {
    if (!scannerOpen && !crossCheckBill && crossCheckQueue.length > 0) {
      const [next, ...rest] = crossCheckQueue;
      setCrossCheckBill(next);
      setCrossCheckQueue(rest);
    }
  }, [scannerOpen, crossCheckBill, crossCheckQueue]);

  // Online/offline network listener (primary persistence is IndexedDB + Google Drive)
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Theme sync with @custom-variant dark
  useEffect(() => {
    const pref = profile?.theme || 'light';
    const root = document.documentElement;
    const apply = () => {
      const dark =
        pref === 'dark' ||
        (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', dark);
    };
    apply();
    if (pref === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [profile?.theme]);

  // Coordinated Android / TWA & browser Back-navigation (tabs + LIFO overlay stack)
  useEffect(() => {
    return registerTabNavigation(activeTab, (tab) => {
      setActiveTab(tab);
    });
  }, [activeTab]);

  useBackButtonLayer(aiSheetOpen, () => setAiSheetOpen(false), 'ai-entry');
  useBackButtonLayer(
    scannerOpen,
    () => {
      setScannerOpen(false);
      setEditingBill(null);
    },
    'scanner',
  );
  useBackButtonLayer(Boolean(legalModalTab), () => setLegalModalTab(null), 'legal');
  useBackButtonLayer(Boolean(deleteTripTarget), () => setDeleteTripTarget(null), 'delete-trip');
  useBackButtonLayer(Boolean(crossCheckBill), () => setCrossCheckBill(null), 'cross-check');

  // Guard TWA / tab resume from triggering repeated external sync/auth loops
  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastResumeSyncRef.current < 60_000) return;
      lastResumeSyncRef.current = now;
      if (getCachedDriveToken()) {
        setDriveConnected(true);
        setDriveTokenExpired(false);
        setReconnectBannerDismissed(false);
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    return () => document.removeEventListener('visibilitychange', handleResume);
  }, []);

  const navigateTab = (tab: NavTab) => {
    if (tab !== activeTab) {
      pushTabHistory(tab);
      setActiveTab(tab);
    }
  };

  // Push current workspace snapshot directly into the user's own Google Drive
  const flushDriveSyncNow = useCallback(
    async (explicitUid?: string, explicitSnapshot?: DriveWorkspaceSnapshot): Promise<boolean> => {
      const uid = explicitUid || activeUidRef.current;
      if (!uid || uid === GUEST_USER_UID) return false;
      const token = getCachedDriveToken();
      if (!token) {
        if (stateRef.current.profile?.driveAccountEmail) {
          setDriveConnected(false);
          setDriveTokenExpired(true);
        }
        return false;
      }

      const snap =
        explicitSnapshot ||
        buildWorkspaceSnapshot({
          userEmail: stateRef.current.profile?.email || '',
          profile: stateRef.current.profile,
          lists: stateRef.current.lists,
          items: stateRef.current.items,
          sessions: stateRef.current.sessions,
          bills: stateRef.current.bills,
          priceHistory: stateRef.current.priceHistory,
          localQuotes: stateRef.current.localQuotes,
          estimateVersions: stateRef.current.estimateVersions,
          purchasesBySession: purchasesBySessionRef.current,
          pantryQueue: stateRef.current.pantryQueue,
          whatsappContacts: stateRef.current.whatsappContacts,
        });

      setDriveSyncBusy(true);
      try {
        const folderId = await ensureShoppingHisabFolder(
          token,
          snap.profile?.driveFolderId || undefined,
        );
        if (snap.profile && snap.profile.driveFolderId !== folderId) {
          snap.profile = { ...snap.profile, driveFolderId: folderId };
          setProfile((prev) => (prev ? { ...prev, driveFolderId: folderId } : prev));
        }
        const { fileId, syncedAtMs } = await saveWorkspaceSnapshotToDrive({
          accessToken: token,
          folderId,
          snapshot: snap,
          knownFileId: driveDataFileIdRef.current || undefined,
        });
        driveDataFileIdRef.current = fileId;
        setDriveLastSyncMs(syncedAtMs);
        setPendingDriveSync(false);
        setDriveConnected(true);
        setDriveTokenExpired(false);
        await saveWorkspaceToIDB({
          uid,
          snapshot: snap,
          pendingDriveSync: false,
          lastDriveSyncMs: syncedAtMs,
          driveDataFileId: fileId,
        });
        return true;
      } catch (err) {
        if (err instanceof DriveAuthError) {
          setDriveConnected(false);
          setDriveTokenExpired(true);
        }
        return false;
      } finally {
        setDriveSyncBusy(false);
      }
    },
    [],
  );

  // Immediately write mutations to local IndexedDB (0 Firestore quota), then schedule Drive sync
  const commitWorkspaceMutation = useCallback(
    (patch: {
      profile?: UserProfile | null;
      lists?: ShoppingList[];
      items?: ShoppingItem[];
      sessions?: ShoppingSession[];
      bills?: Bill[];
      priceHistory?: PriceHistoryEntry[];
      localQuotes?: LocalQuote[];
      estimateVersions?: EstimateVersion[];
      purchasesBySession?: Record<string, ActualPurchase[]>;
      pantryQueue?: PantryQueueItem[];
      whatsappContacts?: WhatsAppContact[];
    }) => {
      const uid = activeUidRef.current;
      const cur = stateRef.current;
      const nextProfile = patch.profile !== undefined ? patch.profile : cur.profile;
      const nextLists = patch.lists !== undefined ? patch.lists : cur.lists;
      const nextItems = patch.items !== undefined ? patch.items : cur.items;
      const nextSessions = patch.sessions !== undefined ? patch.sessions : cur.sessions;
      const nextBills = patch.bills !== undefined ? patch.bills : cur.bills;
      const nextPriceHistory = patch.priceHistory !== undefined ? patch.priceHistory : cur.priceHistory;
      const nextLocalQuotes = patch.localQuotes !== undefined ? patch.localQuotes : cur.localQuotes;
      const nextEstimateVersions =
        patch.estimateVersions !== undefined ? patch.estimateVersions : cur.estimateVersions;
      const nextPantryQueue =
        patch.pantryQueue !== undefined ? patch.pantryQueue : cur.pantryQueue;
      const nextWhatsappContacts =
        patch.whatsappContacts !== undefined ? patch.whatsappContacts : cur.whatsappContacts;
      if (patch.purchasesBySession !== undefined) {
        purchasesBySessionRef.current = patch.purchasesBySession;
      }
      stateRef.current = {
        profile: nextProfile,
        lists: nextLists,
        items: nextItems,
        sessions: nextSessions,
        bills: nextBills,
        priceHistory: nextPriceHistory,
        localQuotes: nextLocalQuotes,
        estimateVersions: nextEstimateVersions,
        pantryQueue: nextPantryQueue,
        whatsappContacts: nextWhatsappContacts,
      };

      if (patch.profile !== undefined) setProfile(nextProfile);
      if (patch.lists !== undefined) setLists(nextLists);
      if (patch.items !== undefined) setItems(nextItems);
      if (patch.sessions !== undefined) setSessions(nextSessions);
      if (patch.bills !== undefined) setBills(nextBills);
      if (patch.priceHistory !== undefined) setPriceHistory(nextPriceHistory);
      if (patch.localQuotes !== undefined) setLocalQuotes(nextLocalQuotes);
      if (patch.estimateVersions !== undefined) setEstimateVersions(nextEstimateVersions);
      if (patch.pantryQueue !== undefined) setPantryQueue(nextPantryQueue);
      if (patch.whatsappContacts !== undefined) setWhatsappContacts(nextWhatsappContacts);

      if (!uid) return;
      const snapshot = buildWorkspaceSnapshot({
        userEmail: nextProfile?.email || '',
        updatedAtMs: Date.now(),
        profile: nextProfile,
        lists: nextLists,
        items: nextItems,
        sessions: nextSessions,
        bills: nextBills,
        priceHistory: nextPriceHistory,
        localQuotes: nextLocalQuotes,
        estimateVersions: nextEstimateVersions,
        purchasesBySession: purchasesBySessionRef.current,
        pantryQueue: nextPantryQueue,
        whatsappContacts: nextWhatsappContacts,
      });

      const needsDrive = uid !== GUEST_USER_UID;
      if (needsDrive) setPendingDriveSync(true);

      void saveWorkspaceToIDB({
        uid,
        snapshot,
        pendingDriveSync: needsDrive,
        lastDriveSyncMs: driveLastSyncMs,
        driveDataFileId: driveDataFileIdRef.current,
      });

      if (needsDrive && navigator.onLine && getCachedDriveToken()) {
        if (driveSyncTimerRef.current) window.clearTimeout(driveSyncTimerRef.current);
        driveSyncTimerRef.current = window.setTimeout(() => {
          void flushDriveSyncNow(uid);
        }, 1200);
      }
    },
    [driveLastSyncMs, flushDriveSyncNow],
  );

  // Flush pending offline Drive sync whenever connectivity comes back
  useEffect(() => {
    if (isOnline && pendingDriveSync && activeUid && activeUid !== GUEST_USER_UID && getCachedDriveToken()) {
      void flushDriveSyncNow(activeUid);
    }
  }, [isOnline, pendingDriveSync, activeUid, flushDriveSyncNow]);

  // Auth listener — Google Drive is compulsory; never auto-enter guest mode
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      const prevUid = activeUidRef.current;
      setGuestModeSelected(false);
      setIsGuestMode(false);
      if (nextUser) {
        if (prevUid && prevUid !== nextUser.uid && prevUid !== GUEST_USER_UID) {
          clearWorkspaceState(true);
        }
        activeUidRef.current = nextUser.uid;
        if (!getCachedDriveToken()) {
          setDriveConnected(false);
          setDriveTokenExpired(true);
        }
      } else {
        clearDriveToken();
        setDriveConnected(false);
        setDriveTokenExpired(false);
        clearWorkspaceState(true);
      }
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, [clearWorkspaceState]);

  const applyWorkspaceSnapshot = useCallback((snap: DriveWorkspaceSnapshot) => {
    purchasesBySessionRef.current = snap.purchasesBySession || {};
    stateRef.current = {
      profile: snap.profile || null,
      lists: snap.lists || [],
      items: snap.items || [],
      sessions: snap.sessions || [],
      bills: snap.bills || [],
      priceHistory: snap.priceHistory || [],
      localQuotes: snap.localQuotes || [],
      estimateVersions: snap.estimateVersions || [],
      pantryQueue: snap.pantryQueue || [],
      whatsappContacts: snap.whatsappContacts || [],
    };
    setProfile(snap.profile || null);
    setLists(snap.lists || []);
    setItems(snap.items || []);
    setSessions(snap.sessions || []);
    setBills(snap.bills || []);
    setPriceHistory(snap.priceHistory || []);
    setLocalQuotes(snap.localQuotes || []);
    setEstimateVersions(snap.estimateVersions || []);
    setPantryQueue(snap.pantryQueue || []);
    setWhatsappContacts(snap.whatsappContacts || []);
  }, []);

  // Load workspace: IndexedDB instant boot -> merge User's Google Drive JSON -> one-time legacy Firestore check only if empty
  const loadWorkspace = useCallback(
    async (u: User | null, guest = false) => {
      const requestUid = u ? u.uid : GUEST_USER_UID;
      activeUidRef.current = requestUid;
      setGlobalError(null);

      const cachedRecord = await loadWorkspaceFromIDB(requestUid);
      if (activeUidRef.current !== requestUid) return;

      if (cachedRecord?.snapshot) {
        driveDataFileIdRef.current = cachedRecord.driveDataFileId || '';
        setDriveLastSyncMs(cachedRecord.lastDriveSyncMs || 0);
        setPendingDriveSync(Boolean(cachedRecord.pendingDriveSync));
        applyWorkspaceSnapshot(cachedRecord.snapshot);
        setDataLoading(false);
      } else {
        setDataLoading(true);
      }

      if (guest || !u) {
        if (!cachedRecord?.snapshot) {
          const guestProf = createDefaultGuestProfile();
          const guestSnap = buildWorkspaceSnapshot({
            profile: guestProf,
            lists: [],
            items: [],
            sessions: [],
            bills: [],
            priceHistory: [],
            localQuotes: [],
            estimateVersions: [],
            purchasesBySession: {},
          });
          applyWorkspaceSnapshot(guestSnap);
          await saveWorkspaceToIDB({
            uid: GUEST_USER_UID,
            snapshot: guestSnap,
            pendingDriveSync: false,
            lastDriveSyncMs: 0,
            driveDataFileId: '',
          });
        }
        setDriveConnected(false);
        setDriveTokenExpired(false);
        setDataLoading(false);
        return;
      }

      try {
        let currentSnap = cachedRecord?.snapshot || null;
        let driveSnap: DriveWorkspaceSnapshot | null = null;
        let driveFileId = cachedRecord?.driveDataFileId || '';
        let syncedMs = cachedRecord?.lastDriveSyncMs || 0;

        // 1. Check User's Personal Google Drive backup if Drive token is in memory
        const token = getCachedDriveToken();
        if (token && navigator.onLine) {
          try {
            const folderId = await ensureShoppingHisabFolder(
              token,
              currentSnap?.profile?.driveFolderId,
            );
            const loadedDrive = await loadWorkspaceSnapshotFromDrive<DriveWorkspaceSnapshot>(
              token,
              folderId,
            );
            if (activeUidRef.current !== requestUid) return;
            if (loadedDrive?.snapshot) {
              driveSnap = loadedDrive.snapshot;
              driveFileId = loadedDrive.fileId;
              syncedMs = driveSnap.updatedAtMs || Date.now();
            }
          } catch (driveErr) {
            if (driveErr instanceof DriveAuthError) {
              setDriveConnected(false);
              setDriveTokenExpired(true);
            }
          }
        }

        // Merge local IndexedDB + Google Drive snapshot
        let merged = mergeWorkspaceSnapshots(currentSnap, driveSnap);

        // 2. One-time optional import from legacy Firestore ONLY when both IDB & Drive have no data yet.
        // Probe with a single HTTPS REST request first so we never open a Firestore SDK streaming
        // channel (which logs `[code=unavailable]` errors when unreachable behind mobile proxies/iframes).
        const legacyFlagKey = `hisab_legacy_checked_${requestUid}`;
        const hasLegacyFlagKey = `hisab_has_legacy_${requestUid}`;
        const alreadyCheckedLegacy =
          typeof localStorage !== 'undefined' && localStorage.getItem(legacyFlagKey) === '1';

        if (
          hasFirestoreBackend &&
          !isWorkspaceNonEmpty(merged) &&
          !merged?.profile?.postalCode &&
          navigator.onLine &&
          !alreadyCheckedLegacy
        ) {
          try {
            const idToken = await u.getIdToken();
            const probeStatus = await probeLegacyFirestoreUser(requestUid, idToken);
            if (activeUidRef.current !== requestUid) return;

            if (probeStatus === 'exists') {
              if (typeof localStorage !== 'undefined') {
                localStorage.setItem(hasLegacyFlagKey, '1');
              }
              const [legacyProfDoc, legacyLists] = await Promise.all([
                fetchLegacyUserProfile(requestUid),
                fetchLists(requestUid),
              ]);
              if (activeUidRef.current !== requestUid) return;

              if (legacyProfDoc || legacyLists.length > 0) {
                const [
                  legacyItems,
                  legacySessions,
                  legacyBills,
                  legacyPriceHistory,
                  legacyLocalQuotes,
                  legacyEstimateVersions,
                ] = await Promise.all([
                  fetchItems(requestUid),
                  fetchSessions(requestUid),
                  fetchBills(requestUid),
                  fetchPriceHistory(requestUid),
                  fetchLocalQuotes(requestUid),
                  fetchEstimateVersions(requestUid),
                ]);
                if (activeUidRef.current !== requestUid) return;

                const legacyProf: UserProfile = legacyProfDoc || {
                  ownerId: u.uid,
                  displayName: u.displayName || u.email?.split('@')[0] || 'Household',
                  email: u.email || '',
                  photoURL: u.photoURL || '',
                  currency: 'INR',
                  preferredUnits: 'metric',
                  language: 'en',
                  theme: 'light',
                  monthlyBudget: 12000,
                  defaultShop: '',
                };

                const legacySnap = buildWorkspaceSnapshot({
                  userEmail: u.email || '',
                  profile: legacyProf,
                  lists: legacyLists,
                  items: legacyItems,
                  sessions: legacySessions,
                  bills: legacyBills,
                  priceHistory: legacyPriceHistory,
                  localQuotes: legacyLocalQuotes,
                  estimateVersions: legacyEstimateVersions,
                  purchasesBySession: {},
                });
                merged = mergeWorkspaceSnapshots(merged, legacySnap);
              }
            }
            if (
              probeStatus !== 'unavailable' &&
              typeof localStorage !== 'undefined' &&
              activeUidRef.current === requestUid
            ) {
              localStorage.setItem(legacyFlagKey, '1');
            }
          } catch {
            // Optional legacy Firestore migration failed or offline; proceed cleanly with IDB + Drive
          }
        }

        if (!merged) {
          merged = buildWorkspaceSnapshot({
            userEmail: u.email || '',
            profile: {
              ownerId: u.uid,
              displayName: u.displayName || u.email?.split('@')[0] || 'Household',
              email: u.email || '',
              photoURL: u.photoURL || '',
              currency: 'INR',
              preferredUnits: 'metric',
              language: 'en',
              theme: 'light',
              monthlyBudget: 12000,
              defaultShop: '',
            },
            lists: [],
            items: [],
            sessions: [],
            bills: [],
            priceHistory: [],
            localQuotes: [],
            estimateVersions: [],
            purchasesBySession: {},
          });
        }

        if (activeUidRef.current !== requestUid) return;
        driveDataFileIdRef.current = driveFileId;
        applyWorkspaceSnapshot(merged);
        setDriveLastSyncMs(syncedMs);

        await saveWorkspaceToIDB({
          uid: requestUid,
          snapshot: merged,
          pendingDriveSync: Boolean(cachedRecord?.pendingDriveSync),
          lastDriveSyncMs: syncedMs,
          driveDataFileId: driveFileId,
        });

        const hasTokenNow = Boolean(getCachedDriveToken());
        const hasAccount = Boolean(merged.profile?.driveAccountEmail || u.email);
        setDriveConnected(hasAccount && hasTokenNow);
        setDriveTokenExpired(Boolean(merged.profile?.driveAccountEmail) && !hasTokenNow);

        // Push initial or pending local data straight to Google Drive if token is ready
        if (hasTokenNow && navigator.onLine && (!driveSnap || cachedRecord?.pendingDriveSync)) {
          void flushDriveSyncNow(requestUid, merged);
        }
      } finally {
        if (activeUidRef.current === requestUid) {
          setDataLoading(false);
        }
      }
    },
    [applyWorkspaceSnapshot, flushDriveSyncNow],
  );

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      void loadWorkspace(user, false);
    } else if (isGuestMode) {
      void loadWorkspace(null, true);
    } else {
      clearWorkspaceState(false);
    }
  }, [authReady, user, isGuestMode, loadWorkspace, clearWorkspaceState]);

  // Load persistent per-user App Preferences & 30-day Trash bin
  const appliedLandingUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeUid) {
      appliedLandingUidRef.current = null;
      return;
    }
    const loadedPrefs = loadAppPreferences(activeUid);
    setAppPreferences(loadedPrefs);
    appPrefsRef.current = loadedPrefs;
    setRecentlyDeletedTrips(loadTrashedTrips(activeUid));
    if (appliedLandingUidRef.current !== activeUid) {
      appliedLandingUidRef.current = activeUid;
      if (loadedPrefs.defaultLandingTab && loadedPrefs.defaultLandingTab !== 'home') {
        setActiveTab(loadedPrefs.defaultLandingTab);
      }
    }
  }, [activeUid]);

  const handleUpdateAppPreferences = useCallback(
    (next: AppPreferences) => {
      setAppPreferences(next);
      appPrefsRef.current = next;
      saveAppPreferences(activeUid, next);
    },
    [activeUid],
  );

  // Keep Drive connection status synced with in-memory token expiry
  useEffect(() => {
    if (!user) {
      setDriveConnected(false);
      setDriveTokenExpired(false);
      return;
    }
    const hasToken = Boolean(getCachedDriveToken());
    setDriveConnected(hasToken);
    setDriveTokenExpired(!hasToken);
  }, [user, profile?.driveAccountEmail]);

  const activeSession = useMemo(() => {
    const openSessions = sessions.filter((s) => s.status !== 'completed');
    if (selectedSessionId) {
      const found = openSessions.find((s) => s.id === selectedSessionId);
      if (found) return found;
    }
    return openSessions[0] || null;
  }, [sessions, selectedSessionId]);
  const completedSessions = useMemo(
    () => sessions.filter((s) => s.status === 'completed'),
    [sessions],
  );
  const pendingCount = useMemo(() => {
    if (!activeSession) return 0;
    const activeIds =
      activeSession.selectedListIds.length > 0 ? new Set(activeSession.selectedListIds) : null;
    return items.filter(
      (i) => i.status === 'pending' && (!activeIds || activeIds.has(i.listId)),
    ).length;
  }, [activeSession, items]);

  const handleCoachNext = useCallback(() => {
    setCoachTipStep((prev) => {
      if (prev === null) return null;
      if (prev === 1) {
        replaceTabHistory('shopping');
        setActiveTab('shopping');
        return 2;
      }
      if (prev >= 4) {
        try {
          window.localStorage.setItem(COACH_TIPS_KEY, '1');
        } catch {
          // ignore storage quota errors
        }
        return null;
      }
      return prev + 1;
    });
  }, []);

  const handleCoachSkip = useCallback(() => {
    try {
      window.localStorage.setItem(COACH_TIPS_KEY, '1');
    } catch {
      // ignore storage quota errors
    }
    setCoachTipStep(null);
  }, []);

  const handleReplayCoachTips = useCallback(() => {
    try {
      window.localStorage.removeItem(COACH_TIPS_KEY);
    } catch {
      // ignore storage errors
    }
    setCoachTipStep(1);
    replaceTabHistory('home');
    setActiveTab('home');
  }, []);

  // Friendly error formatting for Firebase Auth + mandatory Drive consent
  const formatSignInError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err || 'Sign-in failed.');
    if (msg.includes('popup-closed')) {
      return 'Sign-in cancelled. Tap Continue with Google & Drive and allow Google Drive access to continue.';
    }
    if (msg.includes('popup-blocked')) {
      return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
    }
    if (msg.includes('DB_TIMEOUT') || msg.includes('auth/internal-error')) {
      return 'Browser storage timed out during sign-in. Please close extra tabs or reload and try again.';
    }
    return msg;
  };

  // Sign in with Google & strictly require Google Drive (drive.file) permission before entering
  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthLoadingLabel('Connecting Google & Drive…');
    setAuthError(null);
    setDriveError(null);
    try {
      googleProvider.setCustomParameters({ prompt: 'consent select_account' });
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const accessToken = credential?.accessToken || null;
      const u = result.user;

      if (!u || !accessToken) {
        clearDriveToken();
        setDriveConnected(false);
        await signOut(auth).catch(() => {});
        setAuthError(
          'Google Drive permission is required to use ShopMint. Please sign in again and check the Google Drive permission box.',
        );
        return;
      }

      setAuthLoadingLabel('Verifying Google Drive folder…');
      let folderId = '';
      try {
        folderId = await ensureShoppingHisabFolder(accessToken);
      } catch {
        clearDriveToken();
        setDriveConnected(false);
        await signOut(auth).catch(() => {});
        setAuthError(
          'Could not verify Google Drive access. Please tap Continue with Google & Drive and allow the Google Drive permission box.',
        );
        return;
      }

      const accountEmail = u.email || '';

      // Seamlessly migrate any legacy local guest workspace into the newly connected Drive account
      try {
        const guestRecord = await loadWorkspaceFromIDB(GUEST_USER_UID);
        if (guestRecord?.snapshot && isWorkspaceNonEmpty(guestRecord.snapshot)) {
          const rebasedGuest: DriveWorkspaceSnapshot = {
            ...guestRecord.snapshot,
            userEmail: accountEmail,
            profile: {
              ...(guestRecord.snapshot.profile || createDefaultGuestProfile()),
              ownerId: u.uid,
              displayName:
                guestRecord.snapshot.profile?.displayName !== 'Household'
                  ? guestRecord.snapshot.profile?.displayName || u.displayName || 'Household'
                  : u.displayName || 'Household',
              email: accountEmail,
              photoURL: u.photoURL || '',
              driveFolderId: folderId,
              driveAccountEmail: accountEmail,
            },
            lists: guestRecord.snapshot.lists.map((l) => ({ ...l, ownerId: u.uid })),
            items: guestRecord.snapshot.items.map((i) => ({ ...i, ownerId: u.uid })),
            sessions: guestRecord.snapshot.sessions.map((s) => ({ ...s, ownerId: u.uid })),
            bills: guestRecord.snapshot.bills.map((b) => ({ ...b, ownerId: u.uid })),
            priceHistory: guestRecord.snapshot.priceHistory.map((p) => ({ ...p, ownerId: u.uid })),
            localQuotes: guestRecord.snapshot.localQuotes.map((q) => ({ ...q, ownerId: u.uid })),
            estimateVersions: guestRecord.snapshot.estimateVersions.map((ev) => ({ ...ev, ownerId: u.uid })),
          };
          const existingAccount = await loadWorkspaceFromIDB(u.uid);
          const merged = mergeWorkspaceSnapshots(rebasedGuest, existingAccount?.snapshot || null);
          if (merged) {
            await saveWorkspaceToIDB({
              uid: u.uid,
              snapshot: merged,
              pendingDriveSync: true,
              lastDriveSyncMs: existingAccount?.lastDriveSyncMs || 0,
              driveDataFileId: existingAccount?.driveDataFileId || '',
            });
          }
          await clearWorkspaceFromIDB(GUEST_USER_UID);
        }
      } catch {
        // Non-fatal migration error; proceed cleanly with Drive-backed sign-in
      }

      setGuestModeSelected(false);
      setIsGuestMode(false);
      setDriveTokenFromCredential(accessToken, accountEmail);
      setDriveConnected(true);
      setDriveTokenExpired(false);

      const nextProfile: UserProfile = stateRef.current.profile
        ? { ...stateRef.current.profile, driveFolderId: folderId, driveAccountEmail: accountEmail }
        : {
            ownerId: u.uid,
            displayName: u.displayName || accountEmail.split('@')[0] || 'Household',
            email: accountEmail,
            photoURL: u.photoURL || '',
            currency: 'INR',
            preferredUnits: 'metric',
            language: 'en',
            theme: 'light',
            monthlyBudget: 12000,
            defaultShop: '',
            driveFolderId: folderId,
            driveAccountEmail: accountEmail,
          };
      activeUidRef.current = u.uid;
      commitWorkspaceMutation({ profile: nextProfile });
      showToast('Signed in & Google Drive connected');
    } catch (err) {
      clearDriveToken();
      setDriveConnected(false);
      setAuthError(formatSignInError(err));
    } finally {
      setAuthLoading(false);
      setAuthLoadingLabel('');
    }
  };

  // Upgrade free guest data into signed-in Google Drive backup seamlessly
  const handleUpgradeGuestToGoogle = async () => {
    setDriveBusy(true);
    setAuthError(null);
    setDriveError(null);
    try {
      const guestRecord = await loadWorkspaceFromIDB(GUEST_USER_UID);
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const accessToken = credential?.accessToken || null;
      const u = result.user;

      setGuestModeSelected(false);
      setIsGuestMode(false);

      if (guestRecord?.snapshot && u) {
        const rebasedGuest: DriveWorkspaceSnapshot = {
          ...guestRecord.snapshot,
          userEmail: u.email || '',
          profile: {
            ...(guestRecord.snapshot.profile || createDefaultGuestProfile()),
            ownerId: u.uid,
            displayName:
              guestRecord.snapshot.profile?.displayName !== 'Household'
                ? guestRecord.snapshot.profile?.displayName || u.displayName || 'Household'
                : u.displayName || 'Household',
            email: u.email || '',
            photoURL: u.photoURL || '',
            driveAccountEmail: u.email || '',
          },
          lists: guestRecord.snapshot.lists.map((l) => ({ ...l, ownerId: u.uid })),
          items: guestRecord.snapshot.items.map((i) => ({ ...i, ownerId: u.uid })),
          sessions: guestRecord.snapshot.sessions.map((s) => ({ ...s, ownerId: u.uid })),
          bills: guestRecord.snapshot.bills.map((b) => ({ ...b, ownerId: u.uid })),
          priceHistory: guestRecord.snapshot.priceHistory.map((p) => ({ ...p, ownerId: u.uid })),
          localQuotes: guestRecord.snapshot.localQuotes.map((q) => ({ ...q, ownerId: u.uid })),
          estimateVersions: guestRecord.snapshot.estimateVersions.map((ev) => ({ ...ev, ownerId: u.uid })),
        };
        const existingAccount = await loadWorkspaceFromIDB(u.uid);
        const merged = mergeWorkspaceSnapshots(rebasedGuest, existingAccount?.snapshot || null);
        if (merged) {
          await saveWorkspaceToIDB({
            uid: u.uid,
            snapshot: merged,
            pendingDriveSync: true,
            lastDriveSyncMs: existingAccount?.lastDriveSyncMs || 0,
            driveDataFileId: existingAccount?.driveDataFileId || '',
          });
        }
        await clearWorkspaceFromIDB(GUEST_USER_UID);
      }

      if (accessToken && u) {
        setDriveTokenFromCredential(accessToken, u.email || '');
        setDriveConnected(true);
        setDriveTokenExpired(false);
      }
      showToast('Connected Google Account & synced local trips');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setDriveError(msg.includes('popup-closed') ? 'Google connection cancelled.' : msg);
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (isGuestMode && !user) {
      setGuestModeSelected(false);
      setIsGuestMode(false);
      clearWorkspaceState(false);
      replaceTabHistory('home');
      setActiveTab('home');
      return;
    }
    clearWorkspaceState(true);
    setAuthError(null);
    await signOut(auth);
    replaceTabHistory('home');
    setActiveTab('home');
  };

  // Clears current session completely and immediately opens Google account chooser (prompt=select_account)
  const handleSwitchAccount = async () => {
    setAuthSwitching(true);
    setAuthError(null);
    try {
      clearWorkspaceState(true);
      await signOut(auth);
      replaceTabHistory('home');
      setActiveTab('home');
      googleProvider.setCustomParameters({ prompt: 'consent select_account' });
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const accessToken = credential?.accessToken || null;
      if (!accessToken || !result.user) {
        clearDriveToken();
        setDriveConnected(false);
        await signOut(auth).catch(() => {});
        setAuthError(
          'Google Drive permission is required. Please select an account and check the Google Drive permission box.',
        );
        return;
      }
      const accountEmail = result.user.email || '';
      const folderId = await ensureShoppingHisabFolder(accessToken);
      setDriveTokenFromCredential(accessToken, accountEmail);
      setDriveConnected(true);
      setDriveTokenExpired(false);
      activeUidRef.current = result.user.uid;
      if (stateRef.current.profile) {
        commitWorkspaceMutation({
          profile: {
            ...stateRef.current.profile,
            driveFolderId: folderId,
            driveAccountEmail: accountEmail,
          },
        });
      }
      showToast(`Switched to ${accountEmail}`);
    } catch (err) {
      clearDriveToken();
      setDriveConnected(false);
      setAuthError(formatSignInError(err));
    } finally {
      setAuthSwitching(false);
    }
  };

  // Google Drive personal backup & sync actions (access token stays strictly in memory)
  const handleConnectDrive = async () => {
    if (!user) return;
    setDriveBusy(true);
    setDriveError(null);
    try {
      const loginHint = user.email || stateRef.current.profile?.driveAccountEmail || undefined;
      const { accessToken, email } = await connectGoogleDrive(loginHint);
      const folderId = await ensureShoppingHisabFolder(accessToken, profile?.driveFolderId);
      const accountEmail = email || user.email || '';
      const nextProfile: UserProfile | null = stateRef.current.profile
        ? { ...stateRef.current.profile, driveFolderId: folderId, driveAccountEmail: accountEmail }
        : null;

      // Check for existing Drive snapshot and merge cleanly so nothing gets overwritten
      let mergedSnap: DriveWorkspaceSnapshot | undefined;
      try {
        const existingDrive = await loadWorkspaceSnapshotFromDrive<DriveWorkspaceSnapshot>(
          accessToken,
          folderId,
        );
        const currentLocal = buildWorkspaceSnapshot({
          userEmail: accountEmail,
          profile: nextProfile,
          lists: stateRef.current.lists,
          items: stateRef.current.items,
          sessions: stateRef.current.sessions,
          bills: stateRef.current.bills,
          priceHistory: stateRef.current.priceHistory,
          localQuotes: stateRef.current.localQuotes,
          estimateVersions: stateRef.current.estimateVersions,
          purchasesBySession: purchasesBySessionRef.current,
          pantryQueue: stateRef.current.pantryQueue,
          whatsappContacts: stateRef.current.whatsappContacts,
        });
        if (existingDrive?.snapshot) {
          driveDataFileIdRef.current = existingDrive.fileId;
          const combined = mergeWorkspaceSnapshots(currentLocal, existingDrive.snapshot);
          if (combined) {
            mergedSnap = { ...combined, profile: nextProfile || combined.profile };
            applyWorkspaceSnapshot(mergedSnap);
          }
        } else {
          mergedSnap = currentLocal;
        }
      } catch {
        // Non-fatal; push current workspace next
      }

      if (mergedSnap) {
        commitWorkspaceMutation({ profile: mergedSnap.profile });
      } else if (nextProfile) {
        commitWorkspaceMutation({ profile: nextProfile });
      }
      setDriveConnected(true);
      setDriveTokenExpired(false);
      setReconnectBannerDismissed(false);
      setShowDriveDiagnostics(false);
      await flushDriveSyncNow(user.uid, mergedSnap);
      showToast('Google Drive connected & synced');
    } catch (err) {
      setDriveConnected(false);
      setDriveTokenExpired(true);
      setDriveError(formatSignInError(err));
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDisconnectDrive = async () => {
    if (!user) return;
    setDriveBusy(true);
    setDriveError(null);
    try {
      clearDriveToken();
      setDriveConnected(false);
      setDriveTokenExpired(true);
      showToast('Google Drive paused — reconnect to continue');
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Could not disconnect Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSyncDriveNow = async () => {
    if (!activeUid || activeUid === GUEST_USER_UID) return;
    const ok = await flushDriveSyncNow(activeUid);
    if (ok) {
      showToast('Synced backup to Google Drive');
    } else {
      showToast('Reconnect Google Drive to upload your latest backup');
    }
  };

  const handleRestoreFromDrive = async () => {
    if (!user) return;
    const token = getCachedDriveToken();
    if (!token) {
      showToast('Reconnect Google Drive first to restore');
      return;
    }
    setDriveSyncBusy(true);
    setDriveError(null);
    try {
      const folderId = await ensureShoppingHisabFolder(token, profile?.driveFolderId);
      const res = await loadWorkspaceSnapshotFromDrive<DriveWorkspaceSnapshot>(token, folderId);
      if (!res?.snapshot) {
        showToast('No backup file found in Google Drive yet');
        return;
      }
      driveDataFileIdRef.current = res.fileId;
      const localSnap = buildWorkspaceSnapshot({
        userEmail: user.email || '',
        profile: stateRef.current.profile,
        lists: stateRef.current.lists,
        items: stateRef.current.items,
        sessions: stateRef.current.sessions,
        bills: stateRef.current.bills,
        priceHistory: stateRef.current.priceHistory,
        localQuotes: stateRef.current.localQuotes,
        estimateVersions: stateRef.current.estimateVersions,
        purchasesBySession: purchasesBySessionRef.current,
        pantryQueue: stateRef.current.pantryQueue,
        whatsappContacts: stateRef.current.whatsappContacts,
      });
      const merged = mergeWorkspaceSnapshots(res.snapshot, localSnap) || res.snapshot;
      applyWorkspaceSnapshot(merged);
      const now = Date.now();
      setDriveLastSyncMs(now);
      setPendingDriveSync(false);
      await saveWorkspaceToIDB({
        uid: user.uid,
        snapshot: merged,
        pendingDriveSync: false,
        lastDriveSyncMs: now,
        driveDataFileId: res.fileId,
      });
      showToast('Restored & merged data from Google Drive');
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setDriveSyncBusy(false);
    }
  };

  const handleUploadToDrive = async (params: {
    blob: Blob;
    fileName: string;
    mimeType: string;
    sha256Hash: string;
  }) => {
    const token = getCachedDriveToken();
    if (!token) {
      setDriveConnected(false);
      setDriveTokenExpired(Boolean(profile?.driveAccountEmail));
      throw new DriveAuthError(
        profile?.driveAccountEmail ? 'DRIVE_AUTH_EXPIRED' : 'DRIVE_DISCONNECTED',
        'Reconnect Google Drive in Profile to back up this receipt.',
      );
    }
    try {
      const folderId = await ensureShoppingHisabFolder(token, profile?.driveFolderId);
      if (activeUid && folderId !== profile?.driveFolderId && stateRef.current.profile) {
        commitWorkspaceMutation({
          profile: { ...stateRef.current.profile, driveFolderId: folderId },
        });
      }
      const res = await uploadReceiptToDrive({
        accessToken: token,
        folderId,
        blob: params.blob,
        fileName: params.fileName,
        mimeType: params.mimeType,
        sha256Hash: params.sha256Hash,
      });
      return { ...res, folderId };
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveConnected(false);
        setDriveTokenExpired(true);
      }
      throw err;
    }
  };

  const handleFetchDriveReceipt = async (fileId: string): Promise<string> => {
    const token = getCachedDriveToken();
    if (!token) {
      setDriveConnected(false);
      setDriveTokenExpired(Boolean(profile?.driveAccountEmail));
      throw new DriveAuthError(
        profile?.driveAccountEmail ? 'DRIVE_AUTH_EXPIRED' : 'DRIVE_DISCONNECTED',
        'Reconnect Google Drive in Profile to view this backed-up receipt.',
      );
    }
    try {
      return await fetchDriveReceiptObjectUrl(token, fileId);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveConnected(false);
        setDriveTokenExpired(true);
      }
      throw err;
    }
  };

  // List & Item actions (offline-first IndexedDB + personal Drive sync)
  const handleCreateList = async (name: string, category?: string, notes?: string) => {
    if (!activeUid) throw new Error('Not signed in');
    const now = Date.now();
    const created: ShoppingList = {
      id: createLocalEntityId('list'),
      ownerId: activeUid,
      name: name.trim().slice(0, 80) || 'Shopping List',
      category: (category || 'Grocery & Staples').trim().slice(0, 60),
      notes: (notes || '').trim().slice(0, 300),
      sortOrder: stateRef.current.lists.length + 1,
      createdAt: now,
      updatedAt: now,
    };
    commitWorkspaceMutation({ lists: [...stateRef.current.lists, created] });
    showToast(`Created “${created.name}”`);
    return created;
  };

  const handleRenameList = async (listId: string, name: string) => {
    if (!activeUid) return;
    const now = Date.now();
    commitWorkspaceMutation({
      lists: stateRef.current.lists.map((l) =>
        l.id === listId ? { ...l, name: name.trim().slice(0, 80) || l.name, updatedAt: now } : l,
      ),
    });
  };

  const handleDeleteList = async (listId: string) => {
    if (!activeUid) return;
    const now = Date.now();
    const nextLists = stateRef.current.lists.filter((l) => l.id !== listId);
    const nextItems = stateRef.current.items.filter((i) => i.listId !== listId);
    const nextSessions = stateRef.current.sessions.map((s) =>
      s.status !== 'completed' && (s.selectedListIds || []).includes(listId)
        ? {
            ...s,
            selectedListIds: s.selectedListIds.filter((id) => id !== listId),
            updatedAt: now,
          }
        : s,
    );
    commitWorkspaceMutation({ lists: nextLists, items: nextItems, sessions: nextSessions });
    showToast('List deleted');
  };

  const resolveValidListId = async (
    preferredIds: string[],
    sessionToHeal?: ShoppingSession | null,
  ): Promise<string> => {
    if (!activeUid) throw new Error('Not signed in');
    const currentLists = stateRef.current.lists;
    const validSet = new Set(currentLists.map((l) => l.id));
    const uniqueCandidates = Array.from(new Set(preferredIds.filter(Boolean)));
    const found = uniqueCandidates.find((id) => validSet.has(id));

    if (found) return found;
    if (currentLists.length > 0) {
      const fallbackId = currentLists[0].id;
      if (sessionToHeal && sessionToHeal.status !== 'completed') {
        const cleaned = (sessionToHeal.selectedListIds || []).filter((id) => validSet.has(id));
        const nextSelected = cleaned.length > 0 ? cleaned : [fallbackId];
        commitWorkspaceMutation({
          sessions: stateRef.current.sessions.map((s) =>
            s.id === sessionToHeal.id ? { ...s, selectedListIds: nextSelected, updatedAt: Date.now() } : s,
          ),
        });
      }
      return fallbackId;
    }

    const now = Date.now();
    const createdList: ShoppingList = {
      id: createLocalEntityId('list'),
      ownerId: activeUid,
      name: 'General Grocery',
      category: 'Grocery & Staples',
      notes: 'Auto-created for shopping items',
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    };
    const nextSessions =
      sessionToHeal && sessionToHeal.status !== 'completed'
        ? stateRef.current.sessions.map((s) =>
            s.id === sessionToHeal.id ? { ...s, selectedListIds: [createdList.id], updatedAt: now } : s,
          )
        : stateRef.current.sessions;
    commitWorkspaceMutation({ lists: [createdList], sessions: nextSessions });
    return createdList.id;
  };

  const handleClearList = async (listId: string) => {
    if (!activeUid) return;
    const count = stateRef.current.items.filter((i) => i.listId === listId).length;
    if (count === 0) return;
    commitWorkspaceMutation({
      items: stateRef.current.items.filter((i) => i.listId !== listId),
    });
    showToast(`Cleared ${count} item${count === 1 ? '' : 's'}`);
  };

  const withEstimateOutdatedIfNeeded = (
    curSessions: ShoppingSession[],
    listId?: string,
  ): ShoppingSession[] => {
    if (!activeSession) return curSessions;
    if (!activeSession.estimateReviewed && !activeSession.estimateSkipped) return curSessions;
    if (activeSession.estimateOutdated) return curSessions;
    if (listId && activeSession.selectedListIds.length > 0 && !activeSession.selectedListIds.includes(listId)) {
      return curSessions;
    }
    const now = Date.now();
    return curSessions.map((s) =>
      s.id === activeSession.id ? { ...s, estimateOutdated: true, updatedAt: now } : s,
    );
  };

  const handleAddItem = async (input: {
    listId: string;
    name: string;
    quantity: number;
    unit: string;
    brand?: string;
    category: string;
    notes?: string;
    estimatedUnitPrice?: number;
    initialPurchase?: {
      status: ItemStatus;
      actualQuantity: number;
      actualUnitPrice: number;
      actualTotal: number;
      shopName: string;
      sessionId: string;
    };
  }) => {
    if (!activeUid) return;
    const { initialPurchase, ...itemInput } = input;
    const targetListId = await resolveValidListId(
      [itemInput.listId, ...(activeSession?.selectedListIds || []), ...stateRef.current.lists.map((l) => l.id)],
      activeSession,
    );
    const now = Date.now();
    const qty = Math.max(0, Number(itemInput.quantity) || 0);
    const estUnit = Math.max(0, Number(itemInput.estimatedUnitPrice ?? 0) || 0);
    const created: ShoppingItem = {
      id: createLocalEntityId('item'),
      ownerId: activeUid,
      listId: targetListId,
      name: itemInput.name.trim().slice(0, 100) || 'Item',
      quantity: qty,
      unit: (itemInput.unit ?? '').trim().slice(0, 32),
      brand: (itemInput.brand || '').trim().slice(0, 80),
      category: (itemInput.category || 'Grocery & Staples').trim().slice(0, 60),
      notes: (itemInput.notes || '').trim().slice(0, 300),
      status: initialPurchase?.status || 'pending',
      excludedFromEstimate: Boolean(initialPurchase),
      priceUnavailable: false,
      estimatedUnitPrice: estUnit,
      estimatedTotal: Number((qty * estUnit).toFixed(2)),
      priceSource: estUnit > 0 ? 'history' : 'none',
      priceConfidence: estUnit > 0 ? 'high' : 'none',
      actualQuantity: initialPurchase ? Math.max(0, Number(initialPurchase.actualQuantity) || 0) : 0,
      actualUnitPrice: initialPurchase ? Math.max(0, Number(initialPurchase.actualUnitPrice) || 0) : 0,
      actualTotal: initialPurchase ? Math.max(0, Number(initialPurchase.actualTotal) || 0) : 0,
      shopName: initialPurchase ? initialPurchase.shopName.trim().slice(0, 100) : '',
      substituteName: '',
      sessionId: initialPurchase?.sessionId || '',
      createdAt: now,
      updatedAt: now,
    };

    const nextItems = [...stateRef.current.items, created];
    const nextSessions = initialPurchase
      ? stateRef.current.sessions
      : withEstimateOutdatedIfNeeded(stateRef.current.sessions, targetListId);
    commitWorkspaceMutation({ items: nextItems, sessions: nextSessions });
    if (initialPurchase) {
      showToast(`Added extra item “${created.name}”`);
    }
    return created;
  };

  const handleSaveBatchItems = async (
    listId: string,
    drafts: Array<{
      name: string;
      quantity: number;
      unit: string;
      brand?: string;
      category: string;
      notes?: string;
    }>,
  ) => {
    if (!activeUid) return;
    const targetListId = await resolveValidListId(
      [listId, ...(activeSession?.selectedListIds || []), ...stateRef.current.lists.map((l) => l.id)],
      activeSession,
    );
    const now = Date.now();
    const created: ShoppingItem[] = drafts.slice(0, 100).map((d) => ({
      id: createLocalEntityId('item'),
      ownerId: activeUid,
      listId: targetListId,
      name: d.name.trim().slice(0, 100) || 'Item',
      quantity: Math.max(0, Number(d.quantity) || 0),
      unit: (d.unit ?? '').trim().slice(0, 32),
      brand: (d.brand || '').trim().slice(0, 80),
      category: (d.category || 'Grocery & Staples').trim().slice(0, 60),
      notes: (d.notes || '').trim().slice(0, 300),
      status: 'pending',
      excludedFromEstimate: false,
      priceUnavailable: false,
      estimatedUnitPrice: 0,
      estimatedTotal: 0,
      priceSource: 'none',
      priceConfidence: 'none',
      actualQuantity: 0,
      actualUnitPrice: 0,
      actualTotal: 0,
      shopName: '',
      substituteName: '',
      sessionId: '',
      createdAt: now,
      updatedAt: now,
    }));
    const nextSessions = withEstimateOutdatedIfNeeded(stateRef.current.sessions, targetListId);
    commitWorkspaceMutation({
      items: [...stateRef.current.items, ...created],
      sessions: nextSessions,
    });
    showToast(`Saved ${created.length} item${created.length === 1 ? '' : 's'}`);
  };

  const handleUpdateItemDetails = async (
    itemId: string,
    patch: Partial<
      Pick<ShoppingItem, 'name' | 'quantity' | 'unit' | 'brand' | 'category' | 'notes' | 'listId' | 'excludedFromEstimate'>
    >,
  ) => {
    if (!activeUid) return;
    const now = Date.now();
    const current = stateRef.current.items.find((i) => i.id === itemId);
    const nextItems = stateRef.current.items.map((i) => {
      if (i.id !== itemId) return i;
      const nextEstTotal =
        patch.quantity !== undefined && i.estimatedUnitPrice > 0
          ? Number((patch.quantity * i.estimatedUnitPrice).toFixed(2))
          : i.estimatedTotal;
      return { ...i, ...patch, estimatedTotal: nextEstTotal, updatedAt: now };
    });
    const shouldOutdate =
      patch.name !== undefined ||
      patch.quantity !== undefined ||
      patch.unit !== undefined ||
      patch.excludedFromEstimate !== undefined;
    const nextSessions = shouldOutdate
      ? withEstimateOutdatedIfNeeded(stateRef.current.sessions, current?.listId)
      : stateRef.current.sessions;
    commitWorkspaceMutation({ items: nextItems, sessions: nextSessions });
  };

  const handleUpdateItemEstimate = async (
    itemId: string,
    patch: {
      estimatedUnitPrice: number;
      estimatedTotal: number;
      priceSource: ShoppingItem['priceSource'];
      priceConfidence: ShoppingItem['priceConfidence'];
      excludedFromEstimate?: boolean;
      priceUnavailable?: boolean;
    },
  ) => {
    if (!activeUid) return;
    const now = Date.now();
    commitWorkspaceMutation({
      items: stateRef.current.items.map((i) => (i.id === itemId ? { ...i, ...patch, updatedAt: now } : i)),
    });
  };

  const handleUpdateItemPurchase = async (
    itemId: string,
    patch: {
      status: ItemStatus;
      actualQuantity: number;
      actualUnitPrice: number;
      actualTotal: number;
      shopName: string;
      substituteName?: string;
      notes?: string;
      sessionId?: string;
    },
  ) => {
    if (!activeUid) return;
    const now = Date.now();
    commitWorkspaceMutation({
      items: stateRef.current.items.map((i) => (i.id === itemId ? { ...i, ...patch, updatedAt: now } : i)),
    });
  };

  const handleDeleteItem = async (itemId: string) => {
    if (!activeUid) return;
    const target = stateRef.current.items.find((i) => i.id === itemId);
    const nextItems = stateRef.current.items.filter((i) => i.id !== itemId);
    const nextSessions = withEstimateOutdatedIfNeeded(stateRef.current.sessions, target?.listId);
    commitWorkspaceMutation({ items: nextItems, sessions: nextSessions });
  };

  // Session actions
  const handleStartOrUpdateSession = async (patch: {
    title?: string;
    tripDate?: string;
    notes?: string;
    stage?: number;
    status?: ShoppingSession['status'];
    selectedListIds?: string[];
    estimatedTotal?: number;
    estimateReviewed?: boolean;
    estimateSkipped?: boolean;
    estimateOutdated?: boolean;
    estimateItemsSignature?: string;
  }): Promise<ShoppingSession> => {
    if (!activeUid) throw new Error('Not signed in');
    const now = Date.now();
    if (activeSession) {
      const updated = { ...activeSession, ...patch, updatedAt: now };
      commitWorkspaceMutation({
        sessions: stateRef.current.sessions.map((s) => (s.id === activeSession.id ? updated : s)),
      });
      return updated;
    }
    const created: ShoppingSession = {
      id: createLocalEntityId('trip'),
      ownerId: activeUid,
      title: (patch.title || `Shopping — ${todayISO()}`).slice(0, 100),
      status: (patch.status && patch.status !== 'completed' ? patch.status : patch.stage && patch.stage > 1 ? 'estimating' : 'planning'),
      stage: patch.stage ? Math.min(4, Math.max(1, patch.stage)) : 1,
      selectedListIds: patch.selectedListIds || stateRef.current.lists.map((l) => l.id),
      shopNames: [],
      estimatedTotal: patch.estimatedTotal ?? 0,
      calculatedActualTotal: 0,
      finalActualTotal: 0,
      finalAdjustmentNote: '',
      purchasedCount: 0,
      pendingCount: 0,
      billCount: 0,
      unverifiedBillCount: 0,
      savingsOrOverspend: 0,
      notes: (patch.notes || '').slice(0, 400),
      completedAtMs: 0,
      tripDate: patch.tripDate || todayISO(),
      estimateReviewed: patch.estimateReviewed,
      estimateSkipped: patch.estimateSkipped,
      estimateOutdated: patch.estimateOutdated,
      estimateItemsSignature: patch.estimateItemsSignature,
      createdAt: now,
      updatedAt: now,
    };
    commitWorkspaceMutation({ sessions: [created, ...stateRef.current.sessions] });
    return created;
  };

  const handleCreateNewTrip = async (input: {
    title: string;
    tripDate: string;
    notes?: string;
    selectedListIds: string[];
  }): Promise<ShoppingSession> => {
    if (!activeUid) throw new Error('Not signed in');
    const now = Date.now();
    const created: ShoppingSession = {
      id: createLocalEntityId('trip'),
      ownerId: activeUid,
      title: input.title.trim().slice(0, 100) || 'Grocery Trip',
      status: 'planning',
      stage: 1,
      selectedListIds: input.selectedListIds,
      shopNames: [],
      estimatedTotal: 0,
      calculatedActualTotal: 0,
      finalActualTotal: 0,
      finalAdjustmentNote: '',
      purchasedCount: 0,
      pendingCount: 0,
      billCount: 0,
      unverifiedBillCount: 0,
      savingsOrOverspend: 0,
      notes: (input.notes || '').trim().slice(0, 400),
      completedAtMs: 0,
      tripDate: input.tripDate || todayISO(),
      createdAt: now,
      updatedAt: now,
    };
    commitWorkspaceMutation({ sessions: [created, ...stateRef.current.sessions] });
    setSelectedSessionId(created.id);
    showToast(`Started “${created.title}”`);
    return created;
  };

  const handleReuseCompletedTrip = async (sourceSession: ShoppingSession) => {
    if (!activeUid) return;
    const purchases = await handleLoadPurchases(sourceSession.id);
    const usable = purchases.filter((p) => (p.itemName || '').trim().length > 0);
    const now = Date.now();
    const listTitle = `${sourceSession.title.trim().slice(0, 62) || 'Grocery'} (Repeat)`;
    const createdList: ShoppingList = {
      id: createLocalEntityId('list'),
      ownerId: activeUid,
      name: listTitle,
      category: 'Grocery & Staples',
      notes: `Cloned from ${sourceSession.title} (${sourceSession.tripDate})`,
      sortOrder: stateRef.current.lists.length + 1,
      createdAt: now,
      updatedAt: now,
    };

    const clonedItems: ShoppingItem[] = usable.map((p, idx) => {
      const qty = Math.max(0.01, Number(p.plannedQuantity || p.quantityPurchased || 1));
      const unit = (p.unit || 'piece').trim().slice(0, 32) || 'piece';
      const estUnit = Math.max(
        0,
        Number(
          p.unitPrice ||
            (p.quantityPurchased > 0 && p.totalPrice > 0 ? p.totalPrice / p.quantityPurchased : 0) ||
            p.estimatedUnitPrice ||
            0,
        ),
      );
      const estTotal = Number((qty * estUnit).toFixed(2));
      return {
        id: createLocalEntityId('item'),
        ownerId: activeUid,
        listId: createdList.id,
        name: (p.itemName || 'Item').trim().slice(0, 100),
        quantity: qty,
        unit,
        brand: '',
        category: (p.category || 'Grocery & Staples').trim().slice(0, 60),
        notes: '',
        status: 'pending',
        excludedFromEstimate: false,
        priceUnavailable: false,
        estimatedUnitPrice: Number(estUnit.toFixed(2)),
        estimatedTotal: estTotal,
        priceSource: estUnit > 0 ? 'history' : 'none',
        priceConfidence: estUnit > 0 ? 'high' : 'none',
        actualQuantity: 0,
        actualUnitPrice: 0,
        actualTotal: 0,
        shopName: '',
        substituteName: '',
        sessionId: '',
        createdAt: now + idx,
        updatedAt: now + idx,
      };
    });

    const totalEst = Number(
      clonedItems.reduce((sum, i) => sum + (i.estimatedTotal || 0), 0).toFixed(2),
    );
    const createdTrip: ShoppingSession = {
      id: createLocalEntityId('trip'),
      ownerId: activeUid,
      title: listTitle.slice(0, 100),
      status: 'planning',
      stage: 1,
      selectedListIds: [createdList.id],
      shopNames: [],
      estimatedTotal: totalEst,
      calculatedActualTotal: 0,
      finalActualTotal: 0,
      finalAdjustmentNote: '',
      purchasedCount: 0,
      pendingCount: clonedItems.length,
      billCount: 0,
      unverifiedBillCount: 0,
      savingsOrOverspend: 0,
      notes: `Reused from ${sourceSession.tripDate}`,
      completedAtMs: 0,
      tripDate: todayISO(),
      createdAt: now,
      updatedAt: now,
    };

    commitWorkspaceMutation({
      lists: [...stateRef.current.lists, createdList],
      items: [...stateRef.current.items, ...clonedItems],
      sessions: [createdTrip, ...stateRef.current.sessions],
    });
    setSelectedSessionId(createdTrip.id);
    setHistorySelectedSession(null);
    navigateTab('shopping');
    showToast(`Reused “${sourceSession.title}” (${clonedItems.length} item${clonedItems.length === 1 ? '' : 's'})`);
  };

  const handleDeleteEmptySession = async (sessionId: string) => {
    if (!activeUid) return;
    const hasBills = stateRef.current.bills.some((b) => b.sessionId === sessionId);
    if (hasBills) {
      showToast('Remove attached bills before deleting this trip');
      return;
    }
    commitWorkspaceMutation({
      sessions: stateRef.current.sessions.filter((s) => s.id !== sessionId),
    });
    if (selectedSessionId === sessionId) {
      setSelectedSessionId('');
    }
    showToast('Empty trip removed');
  };

  const handleAddLocalQuote = async (input: {
    itemName: string;
    quantity: number;
    unit: string;
    priceTotal: number;
    shopName: string;
    locality?: string;
    sourceUrl?: string;
    checkedDate?: string;
  }) => {
    if (!activeUid) return;
    const now = Date.now();
    const qty = Math.max(0.001, Number(input.quantity) || 1);
    const priceTotal = Math.max(0, Number(input.priceTotal) || 0);
    const norm = normalizePrice(priceTotal, qty, input.unit || 'piece');
    const created: LocalQuote = {
      id: createLocalEntityId('quote'),
      ownerId: activeUid,
      itemKey: makeItemKey(input.itemName),
      itemName: input.itemName.trim().slice(0, 100) || 'Item',
      quantity: qty,
      unit: (input.unit || 'piece').trim().slice(0, 32),
      baseUnit: norm.baseUnit,
      priceTotal,
      pricePerBaseUnit: norm.pricePerBaseUnit,
      shopName: input.shopName.trim().slice(0, 100) || 'Local Shop',
      locality: (input.locality || '').trim().slice(0, 120),
      sourceUrl: (input.sourceUrl || '').trim().slice(0, 500),
      checkedDate: (input.checkedDate || todayISO()).trim().slice(0, 32),
      createdAt: now,
    };
    commitWorkspaceMutation({ localQuotes: [created, ...stateRef.current.localQuotes] });
    showToast(`Saved quote from ${created.shopName}`);
  };

  const handleDeleteLocalQuote = async (quoteId: string) => {
    if (!activeUid) return;
    commitWorkspaceMutation({
      localQuotes: stateRef.current.localQuotes.filter((q) => q.id !== quoteId),
    });
    showToast('Local quote removed');
  };

  const handleSaveEstimateVersion = async (input: {
    sessionId: string;
    label: string;
    totalEstimated: number;
    itemCount: number;
    sourceSummary: string;
  }) => {
    if (!activeUid) return;
    const created: EstimateVersion = {
      id: createLocalEntityId('est'),
      ownerId: activeUid,
      sessionId: input.sessionId,
      label: input.label.trim().slice(0, 100) || 'Estimate snapshot',
      totalEstimated: Math.max(0, Number(input.totalEstimated) || 0),
      itemCount: Math.max(0, Math.floor(Number(input.itemCount) || 0)),
      sourceSummary: input.sourceSummary.trim().slice(0, 240),
      createdAt: Date.now(),
    };
    commitWorkspaceMutation({
      estimateVersions: [created, ...stateRef.current.estimateVersions],
    });
    showToast(`Saved estimate snapshot “${created.label}”`);
  };

  const handleLoadPurchases = async (sessionId: string): Promise<ActualPurchase[]> => {
    const cached = purchasesBySessionRef.current[sessionId];
    if (cached) return cached;
    const hasLegacyFirestore =
      typeof localStorage !== 'undefined' &&
      user &&
      localStorage.getItem(`hisab_has_legacy_${user.uid}`) === '1';
    if (hasFirestoreBackend && hasLegacyFirestore && user && navigator.onLine) {
      try {
        const fetched = await fetchSessionPurchases(user.uid, sessionId);
        if (fetched.length > 0) {
          purchasesBySessionRef.current = {
            ...purchasesBySessionRef.current,
            [sessionId]: fetched,
          };
        }
        return fetched;
      } catch {
        return [];
      }
    }
    return [];
  };

  const handleLogAudit = async (_kind: string, _summary: string) => {
    // Audit metadata stays private in local/Drive state without burning central Firestore quota
  };

  const handleCompleteTrip = async (opts: {
    session: ShoppingSession;
    tripItems: ShoppingItem[];
    finalActualTotal: number;
    finalAdjustmentNote: string;
    billCount: number;
    unverifiedBillCount: number;
    sessionBills: Bill[];
  }): Promise<ShoppingSession> => {
    if (!activeUid) throw new Error('Not signed in');
    const { completedSession, purchases, newPriceHistory, resetItemIds } = computeCompletedTripLocal(
      activeUid,
      opts.session,
      opts.tripItems,
      {
        finalActualTotal: opts.finalActualTotal,
        finalAdjustmentNote: opts.finalAdjustmentNote,
        billCount: opts.billCount,
        unverifiedBillCount: opts.unverifiedBillCount,
        sessionBills: opts.sessionBills,
        resetPurchasedItems: true,
      },
    );

    const resetSet = new Set(resetItemIds);
    const now = Date.now();
    const nextItems = stateRef.current.items.map((it) =>
      resetSet.has(it.id)
        ? {
            ...it,
            status: 'pending' as ItemStatus,
            actualQuantity: 0,
            actualUnitPrice: 0,
            actualTotal: 0,
            shopName: '',
            substituteName: '',
            sessionId: '',
            updatedAt: now,
          }
        : it,
    );
    const nextSessions = stateRef.current.sessions.map((s) =>
      s.id === completedSession.id ? completedSession : s,
    );
    const nextPurchasesMap = {
      ...purchasesBySessionRef.current,
      [completedSession.id]: purchases,
    };
    const existingPhIds = new Set(stateRef.current.priceHistory.map((p) => p.id));
    const nextPriceHistory = [
      ...newPriceHistory,
      ...stateRef.current.priceHistory.filter((p) => !existingPhIds.has(p.id) || !newPriceHistory.some((n) => n.id === p.id)),
    ];

    commitWorkspaceMutation({
      items: nextItems,
      sessions: nextSessions,
      priceHistory: nextPriceHistory,
      purchasesBySession: nextPurchasesMap,
    });
    setSelectedSessionId('');
    showToast('Trip completed and saved');
    return completedSession;
  };

  // Bills actions
  const handleSaveBill = async (payload: SaveBillPayload): Promise<string> => {
    if (!activeUid) throw new Error('Not signed in');
    const now = Date.now();
    const billId = makeSafeId('bill');
    const receiptId = payload.receiptFile ? makeSafeId('rcpt') : '';
    const itemsSum = Number(
      payload.lineItems.reduce((sum, li) => sum + Math.max(0, Number(li.totalPrice) || 0), 0).toFixed(2),
    );
    const isExcludedStatus =
      payload.status === 'duplicate' || payload.status === 'void' || payload.status === 'excluded';
    const includedInActual =
      payload.includedInActual !== undefined ? Boolean(payload.includedInActual && !isExcludedStatus) : !isExcludedStatus;

    const bill: Bill = {
      id: billId,
      ownerId: activeUid,
      sessionId: payload.sessionId,
      shopName: payload.shopName.trim().slice(0, 120),
      receiptNumber: (payload.receiptNumber || '').trim().slice(0, 80),
      purchaseDate: payload.purchaseDate || todayISO(),
      subtotal: Math.max(0, Number(payload.subtotal) || 0),
      tax: Math.max(0, Number(payload.tax) || 0),
      discount: Math.max(0, Number(payload.discount) || 0),
      otherCharges: Math.max(0, Number(payload.otherCharges ?? 0) || 0),
      roundOff: Number(payload.roundOff ?? 0) || 0,
      adjustments: Number(payload.adjustments ?? 0) || 0,
      taxInclusive: Boolean(payload.taxInclusive),
      totalAmount: Math.max(0, Number(payload.totalAmount) || 0),
      itemsSum,
      status: payload.status,
      includedInActual,
      duplicateOfBillId: payload.duplicateOfBillId || '',
      driveFileId: payload.driveFileId || '',
      driveWebViewLink: payload.driveWebViewLink || '',
      imageHash: payload.imageHash,
      receiptId,
      lineItems: payload.lineItems.slice(0, 120),
      notes: payload.notes.trim().slice(0, 300),
      discrepancyFlag: Boolean(payload.discrepancyFlag),
      mathStatus: payload.mathStatus,
      mathDifference: payload.mathDifference,
      ocrSnapshotJson: payload.ocrSnapshotJson,
      verificationHistory: payload.verificationHistory,
      createdAt: now,
      updatedAt: now,
    };

    let nextItems = stateRef.current.items;
    let applied = 0;

    if (!payload.openCrossCheckAfterSave && payload.applyMatches) {
      const updatesById = new Map<string, Partial<ShoppingItem>>();
      for (const li of payload.lineItems) {
        if (!li.matchedItemId) continue;
        const target = nextItems.find((i) => i.id === li.matchedItemId);
        if (!target) continue;
        const qty = li.quantity > 0 ? li.quantity : target.quantity;
        const total = li.totalPrice > 0 ? li.totalPrice : li.unitPrice * qty;
        const unitPrice = qty > 0 ? Number((total / qty).toFixed(2)) : total;
        updatesById.set(target.id, {
          status: 'purchased',
          actualQuantity: qty,
          actualUnitPrice: unitPrice,
          actualTotal: Number(total.toFixed(2)),
          shopName: payload.shopName,
          sessionId: payload.sessionId,
          updatedAt: now,
        });
        applied += 1;
      }
      if (updatesById.size > 0) {
        nextItems = nextItems.map((i) => (updatesById.has(i.id) ? { ...i, ...updatesById.get(i.id)! } : i));
      }
    }

    commitWorkspaceMutation({
      bills: [bill, ...stateRef.current.bills],
      items: nextItems,
    });

    if (payload.openCrossCheckAfterSave) {
      setCrossCheckQueue((prev) => [...prev, bill]);
      showToast(payload.driveFileId ? 'Bill saved & backed up to Drive — cross-check next' : 'Bill saved — ready to cross-check items');
      return receiptId;
    }

    if (applied > 0) {
      showToast(`Bill saved & synced ${applied} shopping item${applied === 1 ? '' : 's'}`);
      return receiptId;
    }
    showToast(payload.driveFileId ? 'Bill saved & backed up to Drive' : 'Bill saved');
    return receiptId;
  };

  /**
   * Deterministic cumulative sync from all active (non-excluded) bills on a session
   * into ShoppingItem purchase totals. Prevents double-counting across repeated bill edits
   * and uses the subtype-safe matcher so Refined Oil never collides with Mustard Oil.
   */
  const reconcileSessionBills = (params: {
    sessionId: string;
    allBills: Bill[];
    allItems: ShoppingItem[];
    autoLinkUnlinkedForBillId?: string;
  }): { bills: Bill[]; items: ShoppingItem[]; updatedItemCount: number } => {
    const { sessionId, allBills, allItems, autoLinkUnlinkedForBillId } = params;
    const now = Date.now();
    const session = stateRef.current.sessions.find((s) => s.id === sessionId);
    const listIds = session?.selectedListIds?.length
      ? new Set(session.selectedListIds)
      : null;
    const tripItems = allItems.filter((i) => !listIds || listIds.has(i.listId));

    // Optionally auto-link high-confidence exact/alias lines on the edited bill
    const nextBills = allBills.map((b) => {
      if (b.id !== autoLinkUnlinkedForBillId || isBillExcluded(b)) return b;
      const pendingSet = new Set(tripItems.filter((i) => i.status === 'pending').map((i) => i.id));
      let changed = false;
      const nextLines = (b.lineItems || []).map((li) => {
        if (li.matchedItemId || !(li.name || '').trim()) return li;
        const m = matchBillLineToItem(li, tripItems, pendingSet, {
          brandAwareMatching: appPrefsRef.current.brandAwareMatching,
        });
        if (m.item && (m.confidence === 'exact' || m.confidence === 'alias')) {
          changed = true;
          return { ...li, matchedItemId: m.item.id };
        }
        return li;
      });
      return changed ? { ...b, lineItems: nextLines, updatedAt: now } : b;
    });

    const activeBills = nextBills.filter((b) => b.sessionId === sessionId && !isBillExcluded(b));
    const aggByItemId = new Map<string, { qty: number; total: number; shops: Set<string>; billMatched: boolean }>();

    for (const b of activeBills) {
      for (const li of b.lineItems || []) {
        if (!li.matchedItemId) continue;
        const target = allItems.find((i) => i.id === li.matchedItemId);
        if (!target) continue;
        const rawQty = Math.max(0, Number(li.quantity) || 0);
        const conv = convertQuantityBetweenUnits(rawQty, li.unit || 'piece', target.unit || 'piece');
        const qtyToAdd = conv !== null ? conv : rawQty;
        const lineTotal = Math.max(0, Number(li.totalPrice) || (Number(li.unitPrice) || 0) * rawQty);
        const cur = aggByItemId.get(target.id) || {
          qty: 0,
          total: 0,
          shops: new Set<string>(),
          billMatched: true,
        };
        cur.qty += qtyToAdd;
        cur.total += lineTotal;
        if (b.shopName) cur.shops.add(b.shopName);
        aggByItemId.set(target.id, cur);
      }
    }

    let updatedItemCount = 0;
    const nextItems = allItems.map((it) => {
      const agg = aggByItemId.get(it.id);
      if (!agg) return it;
      const finalQty = Number(agg.qty.toFixed(3));
      const finalTotal = Number(agg.total.toFixed(2));
      const unitPrice = finalQty > 0 ? Number((finalTotal / finalQty).toFixed(2)) : finalTotal;
      const plannedQty = Number(it.quantity) || 0;
      const finalStatus: ItemStatus =
        finalQty <= 0
          ? it.status
          : plannedQty > 0 && finalQty < plannedQty - 0.01 && !it.excludedFromEstimate
          ? 'partial'
          : 'purchased';
      const nextShop = Array.from(agg.shops).join(', ') || it.shopName;
      if (
        it.status === finalStatus &&
        Math.abs(it.actualQuantity - finalQty) < 0.001 &&
        Math.abs(it.actualTotal - finalTotal) < 0.01 &&
        it.shopName === nextShop
      ) {
        return it;
      }
      updatedItemCount += 1;
      return {
        ...it,
        status: finalStatus,
        actualQuantity: finalQty,
        actualUnitPrice: unitPrice,
        actualTotal: finalTotal,
        shopName: nextShop,
        sessionId,
        updatedAt: now,
      };
    });

    return { bills: nextBills, items: nextItems, updatedItemCount };
  };

  const handleUpdateExistingBill = async (
    bill: Bill,
    patch: Partial<Bill>,
    applyMatches = false,
  ) => {
    if (!activeUid) return;
    const updatedBill: Bill = { ...bill, ...patch, updatedAt: Date.now() };
    const candidateBills = stateRef.current.bills.map((b) => (b.id === bill.id ? updatedBill : b));
    const reconciled = reconcileSessionBills({
      sessionId: updatedBill.sessionId,
      allBills: candidateBills,
      allItems: stateRef.current.items,
      autoLinkUnlinkedForBillId: isBillExcluded(updatedBill) ? undefined : updatedBill.id,
    });
    commitWorkspaceMutation({
      bills: reconciled.bills,
      items: reconciled.items,
    });

    const latestBill = reconciled.bills.find((b) => b.id === bill.id) || updatedBill;
    if (applyMatches && latestBill.lineItems && latestBill.lineItems.length > 0 && !isBillExcluded(latestBill)) {
      const session = stateRef.current.sessions.find((s) => s.id === latestBill.sessionId);
      const listIds = session?.selectedListIds?.length ? new Set(session.selectedListIds) : null;
      const tripItems = reconciled.items.filter((i) => !listIds || listIds.has(i.listId));
      const otherBills = reconciled.bills.filter(
        (b) => b.sessionId === latestBill.sessionId && b.id !== latestBill.id && !isBillExcluded(b),
      );
      const check = buildBillCrossCheck({ bill: latestBill, tripItems, otherSessionBills: otherBills });
      if (check.needsAttentionCount > 0) {
        setCrossCheckBill(latestBill);
        showToast(
          reconciled.updatedItemCount > 0
            ? `Synced ${reconciled.updatedItemCount} item${reconciled.updatedItemCount === 1 ? '' : 's'} — review ${check.needsAttentionCount} remaining`
            : `Bill updated — review ${check.needsAttentionCount} item${check.needsAttentionCount === 1 ? '' : 's'}`,
        );
        return;
      }
    }
    showToast(
      reconciled.updatedItemCount > 0
        ? `Bill updated & synced ${reconciled.updatedItemCount} purchase${reconciled.updatedItemCount === 1 ? '' : 's'}`
        : patch.status === 'verified'
        ? 'Bill verified — Total OK'
        : 'Bill updated',
    );
  };

  const handleApplyBillCrossCheck = async (params: {
    bill: Bill;
    decisions: CrossCheckDecision[];
    summary: ReturnType<typeof buildBillCrossCheck>;
  }) => {
    if (!activeUid) return;
    const { bill, decisions } = params;
    const now = Date.now();
    const nextLineItems = (bill.lineItems || []).map((li) => ({ ...li }));
    const currentItems = stateRef.current.items;

    const billSession = stateRef.current.sessions.find((s) => s.id === bill.sessionId);
    const needsExtraList = decisions.some((d) => d.action === 'add_extra');
    const defaultListId = needsExtraList
      ? await resolveValidListId(
          [...(billSession?.selectedListIds || []), ...stateRef.current.lists.map((l) => l.id)],
          billSession,
        )
      : '';

    const otherBills = stateRef.current.bills.filter(
      (b) => b.sessionId === bill.sessionId && b.id !== bill.id && !isBillExcluded(b),
    );
    const priorByItem = new Map<string, { qty: number; total: number; shops: Set<string> }>();
    for (const ob of otherBills) {
      for (const li of ob.lineItems || []) {
        if (!li.matchedItemId) continue;
        const target = currentItems.find((i) => i.id === li.matchedItemId);
        if (!target) continue;
        const conv = convertQuantityBetweenUnits(Number(li.quantity) || 0, li.unit || 'piece', target.unit || 'piece');
        const cur = priorByItem.get(target.id) || { qty: 0, total: 0, shops: new Set<string>() };
        cur.qty += conv !== null ? conv : Number(li.quantity) || 0;
        cur.total += Number(li.totalPrice) || 0;
        if (ob.shopName) cur.shops.add(ob.shopName);
        priorByItem.set(target.id, cur);
      }
    }

    const aggByItem = new Map<
      string,
      {
        qty: number;
        total: number;
        hasPartial: boolean;
        overrideQty?: number;
        overrideTotal?: number;
        shops: Set<string>;
      }
    >();
    const newExtraItems: ShoppingItem[] = [];
    let addedExtraCount = 0;

    for (const d of decisions) {
      const line = nextLineItems[d.lineIndex];
      if (!line) continue;

      if (d.action === 'skip') {
        line.matchedItemId = '';
        continue;
      }

      if (
        (d.action === 'update_purchased' || d.action === 'update_partial' || d.action === 'link_existing') &&
        d.targetItemId
      ) {
        const target = currentItems.find((i) => i.id === d.targetItemId);
        if (!target) continue;
        line.matchedItemId = target.id;
        const entry = aggByItem.get(target.id) || {
          qty: priorByItem.get(target.id)?.qty || 0,
          total: priorByItem.get(target.id)?.total || 0,
          hasPartial: false,
          shops: new Set<string>(priorByItem.get(target.id)?.shops || []),
        };
        if (d.overrideTotalQty !== undefined) {
          entry.overrideQty = Math.max(0, Number(d.overrideTotalQty) || 0);
          if (d.overrideTotalAmount !== undefined) {
            entry.overrideTotal = Math.max(0, Number(d.overrideTotalAmount) || 0);
          }
        } else {
          entry.qty += Math.max(0, Number(d.quantity) || 0);
          entry.total += Math.max(0, Number(d.totalPrice) || 0);
        }
        if (d.action === 'update_partial') entry.hasPartial = true;
        if (bill.shopName) entry.shops.add(bill.shopName);
        aggByItem.set(target.id, entry);
      } else if (d.action === 'add_extra' && defaultListId) {
        const name = (d.name || line.name || '').trim();
        const qty = Math.max(0.001, Number(d.quantity) || 1);
        const total = Math.max(0, Number(d.totalPrice) || 0);
        if (!name) continue;

        const unitPrice = qty > 0 ? Number((total / qty).toFixed(2)) : total;
        const created: ShoppingItem = {
          id: createLocalEntityId('item'),
          ownerId: activeUid,
          listId: defaultListId,
          name: name.slice(0, 100),
          quantity: qty,
          unit: (d.unit || line.unit || 'piece').slice(0, 32),
          brand: '',
          category: (d.category || line.category || 'Grocery & Staples').slice(0, 60),
          notes: `Additional purchase (${bill.shopName || 'Bill'})`,
          status: 'purchased',
          excludedFromEstimate: true,
          priceUnavailable: false,
          estimatedUnitPrice: 0,
          estimatedTotal: 0,
          priceSource: 'none',
          priceConfidence: 'low',
          actualQuantity: qty,
          actualUnitPrice: unitPrice,
          actualTotal: Number(total.toFixed(2)),
          shopName: bill.shopName || '',
          substituteName: '',
          sessionId: bill.sessionId,
          createdAt: now,
          updatedAt: now,
        };
        newExtraItems.push(created);
        line.matchedItemId = created.id;
        addedExtraCount += 1;
      }
    }

    const updatedItemPatches = new Map<
      string,
      {
        status: ItemStatus;
        actualQuantity: number;
        actualUnitPrice: number;
        actualTotal: number;
        shopName: string;
        sessionId: string;
        updatedAt: number;
      }
    >();
    let partialCount = 0;

    for (const [itemId, agg] of aggByItem.entries()) {
      const target = currentItems.find((i) => i.id === itemId);
      if (!target) continue;
      const finalQty = Number((agg.overrideQty !== undefined ? agg.overrideQty : agg.qty).toFixed(3));
      const finalTotal = Number((agg.overrideTotal !== undefined ? agg.overrideTotal : agg.total).toFixed(2));
      const unitPrice = finalQty > 0 ? Number((finalTotal / finalQty).toFixed(2)) : finalTotal;
      const finalStatus: ItemStatus =
        agg.hasPartial && finalQty < (Number(target.quantity) || 0) - 0.01 ? 'partial' : 'purchased';
      if (finalStatus === 'partial') partialCount += 1;
      updatedItemPatches.set(itemId, {
        status: finalStatus,
        actualQuantity: finalQty,
        actualUnitPrice: unitPrice,
        actualTotal: finalTotal,
        shopName: Array.from(agg.shops).join(', ') || bill.shopName || target.shopName,
        sessionId: bill.sessionId,
        updatedAt: now,
      });
    }

    const mappedItems = currentItems.map((it) => {
      const patch = updatedItemPatches.get(it.id);
      return patch ? { ...it, ...patch } : it;
    });

    commitWorkspaceMutation({
      bills: stateRef.current.bills.map((b) =>
        b.id === bill.id ? { ...b, lineItems: nextLineItems, updatedAt: now } : b,
      ),
      items: newExtraItems.length > 0 ? [...mappedItems, ...newExtraItems] : mappedItems,
    });

    const parts: string[] = [];
    if (updatedItemPatches.size > 0) {
      parts.push(`Updated ${updatedItemPatches.size} item${updatedItemPatches.size === 1 ? '' : 's'}`);
    }
    if (addedExtraCount > 0) {
      parts.push(`added ${addedExtraCount} extra`);
    }
    if (partialCount > 0) {
      parts.push(`${partialCount} marked Partial`);
    }
    showToast(parts.length > 0 ? parts.join(' · ') : 'Cross-check saved');
  };

  const handleVerifyBill = async (bill: Bill) => {
    if (!activeUid) return;
    const math = validateSavedBillMath(bill);
    if (math.varianceLevel === 'major') {
      setEditingBill(bill);
      setScannerOpen(true);
      showToast(`Check bill total (${math.difference > 0 ? '+' : ''}₹${math.difference.toFixed(2)}) before verifying`);
      return;
    }
    const patch = {
      status: 'verified' as const,
      includedInActual: true,
      discrepancyFlag: false,
      mathStatus: math.status,
      mathDifference: math.difference,
      updatedAt: Date.now(),
    };
    const candidateBills = stateRef.current.bills.map((b) => (b.id === bill.id ? { ...b, ...patch } : b));
    const reconciled = reconcileSessionBills({
      sessionId: bill.sessionId,
      allBills: candidateBills,
      allItems: stateRef.current.items,
      autoLinkUnlinkedForBillId: bill.id,
    });
    commitWorkspaceMutation({
      bills: reconciled.bills,
      items: reconciled.items,
    });
    showToast(
      reconciled.updatedItemCount > 0
        ? `Bill verified & synced ${reconciled.updatedItemCount} purchase${reconciled.updatedItemCount === 1 ? '' : 's'}`
        : math.varianceLevel === 'minor'
        ? `Bill verified (small diff ${math.difference > 0 ? '+' : ''}₹${math.difference.toFixed(2)} noted)`
        : 'Bill verified — Total OK',
    );
  };

  const handleUpdateBill = async (
    bill: Bill,
    patch: Partial<Pick<Bill, 'status' | 'includedInActual'>>,
  ) => {
    if (!activeUid) return;
    if (patch.status === 'verified') {
      const math = validateSavedBillMath(bill);
      if (math.varianceLevel === 'major') {
        setEditingBill(bill);
        setScannerOpen(true);
        showToast(`Check bill total (${math.difference > 0 ? '+' : ''}₹${math.difference.toFixed(2)}) before verifying`);
        return;
      }
    }
    const updatedBill = { ...bill, ...patch, updatedAt: Date.now() };
    const candidateBills = stateRef.current.bills.map((b) => (b.id === bill.id ? updatedBill : b));
    const reconciled = reconcileSessionBills({
      sessionId: bill.sessionId,
      allBills: candidateBills,
      allItems: stateRef.current.items,
      autoLinkUnlinkedForBillId: isBillExcluded(updatedBill) ? undefined : bill.id,
    });
    commitWorkspaceMutation({
      bills: reconciled.bills,
      items: reconciled.items,
    });
    if (reconciled.updatedItemCount > 0) {
      showToast(`Bill updated & synced ${reconciled.updatedItemCount} purchase${reconciled.updatedItemCount === 1 ? '' : 's'}`);
    } else if (patch.status) {
      showToast(`Bill updated to ${patch.status.replace('_', ' ')}`);
    } else {
      showToast('Bill inclusion updated');
    }
  };

  const handleSaveBillEdits = async (
    bill: Bill,
    patch: Partial<
      Pick<
        Bill,
        | 'shopName'
        | 'receiptNumber'
        | 'purchaseDate'
        | 'tax'
        | 'discount'
        | 'otherCharges'
        | 'totalAmount'
        | 'itemsSum'
        | 'lineItems'
        | 'discrepancyFlag'
      >
    >,
  ) => {
    if (!activeUid) return;
    const candidateBills = stateRef.current.bills.map((b) =>
      b.id === bill.id ? { ...b, ...patch, updatedAt: Date.now() } : b,
    );
    const reconciled = reconcileSessionBills({
      sessionId: bill.sessionId,
      allBills: candidateBills,
      allItems: stateRef.current.items,
      autoLinkUnlinkedForBillId: bill.id,
    });
    commitWorkspaceMutation({
      bills: reconciled.bills,
      items: reconciled.items,
    });
    showToast(
      reconciled.updatedItemCount > 0
        ? `Bill updated & synced ${reconciled.updatedItemCount} purchase${reconciled.updatedItemCount === 1 ? '' : 's'}`
        : 'Bill updated',
    );
  };

  const handleDeleteBill = async (bill: Bill) => {
    if (!activeUid) return;
    if (bill.receiptId) void deleteLocalReceiptImage(bill.receiptId);
    commitWorkspaceMutation({
      bills: stateRef.current.bills.filter((b) => b.id !== bill.id),
    });
    showToast('Bill deleted (Google Drive file kept safe)');
  };

  const handleConfirmDeleteTrip = async (opts: { deleteDriveFiles: boolean }) => {
    if (!activeUid || !deleteTripTarget) return;
    const target = deleteTripTarget;
    const tripBills = stateRef.current.bills.filter((b) => b.sessionId === target.id);
    const tripEstimates = stateRef.current.estimateVersions.filter((ev) => ev.sessionId === target.id);
    const tripPrices = stateRef.current.priceHistory.filter((ph) => ph.sessionId === target.id);
    const tripPurchases = await handleLoadPurchases(target.id);
    const receiptIds = tripBills.map((b) => b.receiptId).filter(Boolean);

    const snapshot: DeletedTripSnapshot = {
      session: target,
      purchases: tripPurchases,
      bills: tripBills,
      estimateVersions: tripEstimates,
      priceHistory: tripPrices,
      receiptIds,
      deletedAtMs: Date.now(),
    };

    let driveDeleteErrors = 0;
    if (opts.deleteDriveFiles) {
      const token = getCachedDriveToken();
      if (token) {
        for (const b of tripBills) {
          if (b.driveFileId) {
            try {
              await deleteDriveReceiptFile(token, b.driveFileId);
            } catch {
              driveDeleteErrors += 1;
            }
          }
        }
      }
    }

    // Only delete local receipt photos immediately if user explicitly asked to delete Drive files too.
    // Otherwise keep local photos intact so restoring from the 30-day Trash restores everything cleanly.
    if (opts.deleteDriveFiles) {
      for (const rid of receiptIds) {
        void deleteLocalReceiptImage(rid);
      }
    }

    const nextPurchasesMap = { ...purchasesBySessionRef.current };
    delete nextPurchasesMap[target.id];

    commitWorkspaceMutation({
      sessions: stateRef.current.sessions.filter((s) => s.id !== target.id),
      bills: stateRef.current.bills.filter((b) => b.sessionId !== target.id),
      estimateVersions: stateRef.current.estimateVersions.filter((ev) => ev.sessionId !== target.id),
      priceHistory: stateRef.current.priceHistory.filter((ph) => ph.sessionId !== target.id),
      purchasesBySession: nextPurchasesMap,
    });

    if (selectedSessionId === target.id) setSelectedSessionId('');
    if (historySelectedSession?.id === target.id) setHistorySelectedSession(null);

    const trashedSnapshot = wrapDeletedTripForTrash(snapshot);
    setRecentlyDeletedTrips((prev) => {
      const next = [trashedSnapshot, ...prev.filter((x) => x.session.id !== trashedSnapshot.session.id)].slice(0, 40);
      saveTrashedTrips(activeUid, next);
      return next;
    });

    const driveNote = opts.deleteDriveFiles
      ? driveDeleteErrors > 0
        ? ` (${driveDeleteErrors} Drive file(s) could not be deleted)`
        : ' and opted-in Drive files removed'
      : tripBills.some((b) => Boolean(b.driveFileId))
      ? ' · Drive receipts kept safe'
      : ' · Moved to 30-day Trash';

    showToast(
      `Deleted "${target.title}"${driveNote}`,
      opts.deleteDriveFiles ? undefined : trashedSnapshot,
    );
  };

  const handleRestoreDeletedTrip = async (snapshot: DeletedTripSnapshot | TrashedTripSnapshot) => {
    if (!activeUid) return;
    // Preserve current open session so restoring never jumps the active trip
    const currentOpenId =
      selectedSessionId ||
      stateRef.current.sessions.find((s) => s.status !== 'completed')?.id ||
      '';
    if (snapshot.session.status !== 'completed' && currentOpenId) {
      setSelectedSessionId(currentOpenId);
    }

    const nextPurchasesMap = {
      ...purchasesBySessionRef.current,
      ...(snapshot.purchases.length > 0 ? { [snapshot.session.id]: snapshot.purchases } : {}),
    };
    const existingSessions = stateRef.current.sessions.filter((s) => s.id !== snapshot.session.id);
    commitWorkspaceMutation({
      sessions: [...existingSessions, snapshot.session],
      bills: [
        ...stateRef.current.bills.filter((b) => !snapshot.bills.some((sb) => sb.id === b.id)),
        ...snapshot.bills,
      ],
      estimateVersions: [
        ...stateRef.current.estimateVersions.filter(
          (ev) => !snapshot.estimateVersions.some((sev) => sev.id === ev.id),
        ),
        ...snapshot.estimateVersions,
      ],
      priceHistory: [
        ...stateRef.current.priceHistory.filter(
          (ph) => !snapshot.priceHistory.some((sph) => sph.id === ph.id),
        ),
        ...snapshot.priceHistory,
      ],
      purchasesBySession: nextPurchasesMap,
    });
    setRecentlyDeletedTrips((prev) => {
      const next = prev.filter((x) => x.session.id !== snapshot.session.id);
      saveTrashedTrips(activeUid, next);
      return next;
    });
    setUndoDeleteSnapshot((cur) => (cur?.session.id === snapshot.session.id ? null : cur));
    showToast(`Restored "${snapshot.session.title}"`);
  };

  const handlePermanentDeleteTrip = async (sessionId: string) => {
    if (!activeUid) return;
    const target = recentlyDeletedTrips.find((x) => x.session.id === sessionId);
    if (target) {
      for (const rid of target.receiptIds || []) {
        void deleteLocalReceiptImage(rid);
      }
    }
    setRecentlyDeletedTrips((prev) => {
      const next = prev.filter((x) => x.session.id !== sessionId);
      saveTrashedTrips(activeUid, next);
      return next;
    });
    showToast(target ? `Permanently deleted "${target.session.title}"` : 'Deleted forever');
  };

  const handleEmptyTrash = async () => {
    if (!activeUid) return;
    for (const entry of recentlyDeletedTrips) {
      for (const rid of entry.receiptIds || []) {
        void deleteLocalReceiptImage(rid);
      }
    }
    setRecentlyDeletedTrips([]);
    saveTrashedTrips(activeUid, []);
    showToast('Trash emptied');
  };

  const handleSaveSettings = async (
    patch: Partial<
      Pick<
        UserProfile,
        | 'displayName'
        | 'phone'
        | 'profileNote'
        | 'monthlyBudget'
        | 'defaultShop'
        | 'preferredUnits'
        | 'language'
        | 'theme'
        | 'state'
        | 'district'
        | 'locality'
        | 'postalCode'
        | 'preferredMarket'
      >
    >,
  ) => {
    if (!activeUid || !stateRef.current.profile) return;
    commitWorkspaceMutation({
      profile: { ...stateRef.current.profile, ...patch, updatedAt: Date.now() },
    });
    showToast('Preferences saved');
  };

  const handleCompleteProfileSetup = async (patch: {
    displayName: string;
    postalCode: string;
    locality: string;
    state: string;
    district: string;
    phone?: string;
    profileNote?: string;
  }) => {
    if (!activeUid) return;
    const base = stateRef.current.profile || createDefaultGuestProfile();
    commitWorkspaceMutation({
      profile: { ...base, ...patch, updatedAt: Date.now() },
    });
    showToast('Profile saved. Welcome to ShopMint!');
  };

  useEffect(() => {
    if (authReady && typeof window !== 'undefined') {
      const dismiss = (window as unknown as { __dismissShopMintSplash?: () => void }).__dismissShopMintSplash;
      dismiss?.();
    }
  }, [authReady]);

  // Loading auth gate
  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-b from-[#063B2F] via-[#03281F] to-[#01221B] flex flex-col items-center justify-center gap-4">
        <BrandLogo animated className="w-16 h-16" />
        <BrandWordmark tone="dark" size="lg" animatedSparkle showSlogan />
      </div>
    );
  }

  // Mandatory Google Sign-In & Drive permission gate (no guest bypass)
  if (!user || (authLoading && !driveConnected)) {
    return (
      <>
        <AuthScreen
          mode="signin"
          onSignIn={handleSignIn}
          onOpenLegal={(tab) => setLegalModalTab(tab)}
          loading={authLoading}
          loadingLabel={authLoadingLabel}
          error={authError}
        />
        <PrivacyTermsModal
          open={Boolean(legalModalTab)}
          initialTab={legalModalTab || 'privacy'}
          onClose={() => setLegalModalTab(null)}
        />
      </>
    );
  }

  // Only block with full-screen reconnect gate when user has no local workspace cached yet.
  // Returning users with cached IDB data stay inside the app and see the glowing non-blocking reconnect banner.
  const hasCachedWorkspace =
    Boolean(profile?.postalCode) || lists.length > 0 || sessions.length > 0 || bills.length > 0;
  if ((!driveConnected || driveTokenExpired) && !dataLoading && !hasCachedWorkspace) {
    return (
      <>
        <AuthScreen
          mode="reconnect"
          reconnectEmail={user.email || profile?.driveAccountEmail || ''}
          onSignIn={() => void handleConnectDrive()}
          onSignOut={() => void handleSignOut()}
          onOpenLegal={(tab) => setLegalModalTab(tab)}
          loading={driveBusy}
          loadingLabel="Reconnecting Google Drive…"
          error={driveError || authError}
        />
        <PrivacyTermsModal
          open={Boolean(legalModalTab)}
          initialTab={legalModalTab || 'privacy'}
          onClose={() => setLegalModalTab(null)}
        />
      </>
    );
  }

  // First-login profile setup gate (requires 6-digit PIN code + locality/nearest market)
  if (!dataLoading && !globalError && profile && !isProfileSetupComplete(profile)) {
    return (
      <>
        <ProfileSetupView
          profile={profile}
          email={user?.email || 'Local device storage (Offline)'}
          driveConnected={driveConnected}
          driveBusy={driveBusy}
          onConnectDrive={isGuestMode ? handleUpgradeGuestToGoogle : handleConnectDrive}
          onCompleteSetup={handleCompleteProfileSetup}
        />
        {toast && (
          <div
            role="status"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-xl bg-[#1A2421] dark:bg-[#F4F1EA] text-white dark:text-[#1A2421] text-xs font-semibold shadow-lg whitespace-nowrap"
          >
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#F3F6FA] overflow-x-hidden">
      <BottomNav
        activeTab={activeTab}
        onChange={navigateTab}
        pendingCount={pendingCount}
        hasActiveTrip={Boolean(activeSession)}
        onOpenProductLens={() => setProductLensOpen(true)}
      />

      {/* Mobile compact header */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between bg-white/94 dark:bg-[#111720]/94 backdrop-blur-md border-b border-[#111827]/7 dark:border-white/8 pt-safe">
        <div className="flex items-center gap-2">
          <BrandLogo animated className="w-8 h-8 shrink-0" />
          <BrandWordmark tone="auto" size="sm" />
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton variant="compact" />
          {!isOnline && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B94B12] dark:text-[#FFB48C]">
              <WifiOff className="w-3.5 h-3.5" />
              Offline
            </span>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 pb-24 lg:pb-12">
        {!isOnline && (
          <div className="hidden lg:flex items-center gap-2 mb-4 px-4 py-2.5 rounded-xl bg-[#D95D1A]/10 text-[#9B3E0E] dark:text-[#FFB48C] text-xs font-semibold">
            <WifiOff className="w-4 h-4" />
            You are offline. Changes save instantly on this device and sync to Google Drive when back online.
          </div>
        )}

        {globalError && (
          <div role="alert" className="mb-4 px-4 py-3 rounded-2xl bg-[#D95D1A]/12 text-[#9B3E0E] dark:text-[#FFB48C] text-sm">
            {globalError}
          </div>
        )}

        {driveTokenExpired && !dataLoading && !isGuestMode && !reconnectBannerDismissed && (
          <div
            role="status"
            className="relative overflow-hidden mb-4 rounded-2xl bg-gradient-to-r from-[#FFF7ED] via-[#FFFFFF] to-[#FEF3C7] dark:from-[#261B12] dark:via-[#192028] dark:to-[#241E11] border-2 border-[#E05A16]/60 sm-reconnect-glow"
          >
            {/* Subtle animated flash sweep across banner */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-[#F2A93B]/35 to-transparent sm-reconnect-flash"
            />
            <div className="relative px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <div className="w-9 h-9 rounded-xl bg-[#E05A16] text-white flex items-center justify-center shrink-0 shadow-sm">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#111827] dark:text-[#F3F6FA] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-[#E05A16] shrink-0" />
                    Reconnect Google Drive
                  </p>
                  <p className="text-[11px] text-[#5B6472] dark:text-[#C5CFD9] mt-0.5 leading-snug">
                    Cloud sync is paused. Your changes stay safe on this device until you reconnect.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowDriveDiagnostics((v) => !v)}
                  aria-expanded={showDriveDiagnostics}
                  className="min-h-[36px] px-2.5 rounded-xl bg-white/80 dark:bg-[#0D1218]/80 border border-[#111827]/10 dark:border-white/12 text-[11px] font-bold text-[#5B6472] dark:text-[#C5CFD9] inline-flex items-center gap-1 cursor-pointer"
                >
                  Details
                  {showDriveDiagnostics ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleConnectDrive()}
                  disabled={driveBusy}
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 shadow-sm whitespace-nowrap"
                >
                  {driveBusy ? 'Connecting…' : 'Reconnect'}
                </button>
              </div>
            </div>
            {showDriveDiagnostics && (
              <div className="relative px-4 pb-3 pt-2 border-t border-[#E05A16]/20 text-[11px] text-[#5B6472] dark:text-[#C5CFD9] flex flex-wrap items-center justify-between gap-2 bg-white/55 dark:bg-[#0D1218]/40">
                <div className="space-y-0.5">
                  <p>
                    <strong>Account:</strong> {profile?.driveAccountEmail || user.email || 'Not linked'}
                  </p>
                  <p>
                    <strong>Status:</strong> Access token expired or paused · Local backup active
                    {driveLastSyncMs > 0 ? ` · Last synced ${new Date(driveLastSyncMs).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''}
                  </p>
                  {driveError && (
                    <p className="text-[#C24A0E] dark:text-[#FFB48C] font-semibold">{driveError}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setReconnectBannerDismissed(true)}
                  className="text-[11px] font-bold underline hover:text-[#111827] dark:hover:text-white cursor-pointer"
                >
                  Dismiss for now
                </button>
              </div>
            )}
          </div>
        )}

        {dataLoading ? (
          <div className="py-20 flex flex-col items-center gap-3 text-[#5C6B66]">
            <Loader2 className="w-7 h-7 animate-spin text-[#0F5C4C]" />
            <p className="text-sm font-medium">Loading your household groceries…</p>
          </div>
        ) : (
          <>
            {activeTab === 'home' && (
              <HomeView
                profile={profile}
                lists={lists}
                items={items}
                bills={bills}
                activeSession={activeSession}
                completedSessions={completedSessions}
                onStartOrContinueTrip={() => navigateTab('shopping')}
                onOpenHistory={() => navigateTab('history')}
                onOpenProductLens={() => setProductLensOpen(true)}
                onOpenSession={(session) => {
                  setHistorySelectedSession(session);
                  navigateTab('history');
                }}
                coachTipStep={coachTipStep}
                onCoachNext={handleCoachNext}
                onCoachSkip={handleCoachSkip}
                pantryQueue={pantryQueue}
                onAddPantryItem={(input) => {
                  const key = makeItemKey(input.name);
                  const exists = stateRef.current.pantryQueue.some(
                    (q) => makeItemKey(q.name) === key,
                  );
                  if (exists) {
                    showToast(`“${input.name}” is already in your queue`);
                    return;
                  }
                  const now = Date.now();
                  const nextItem: PantryQueueItem = {
                    id: createLocalEntityId('pantry'),
                    name: input.name.trim().slice(0, 80),
                    quantity: Math.max(0.1, Number(input.quantity) || 1),
                    unit: input.unit.trim() || 'piece',
                    category: input.category || 'Grocery & Staples',
                    urgency: input.urgency === 'urgent' ? 'urgent' : 'normal',
                    createdAt: now,
                    updatedAt: now,
                  };
                  commitWorkspaceMutation({
                    pantryQueue: [nextItem, ...stateRef.current.pantryQueue],
                  });
                }}
                onTogglePantryUrgency={(id) => {
                  commitWorkspaceMutation({
                    pantryQueue: stateRef.current.pantryQueue.map((q) =>
                      q.id === id
                        ? {
                            ...q,
                            urgency: q.urgency === 'urgent' ? 'normal' : 'urgent',
                            updatedAt: Date.now(),
                          }
                        : q,
                    ),
                  });
                }}
                onUpdateNextShopDate={(isoDate) => {
                  const currentProfile = stateRef.current.profile;
                  if (!currentProfile) return;
                  commitWorkspaceMutation({
                    profile: {
                      ...currentProfile,
                      nextShopTargetDate: isoDate || undefined,
                      updatedAt: Date.now(),
                    },
                  });
                }}
                onRemovePantryItem={(id) => {
                  commitWorkspaceMutation({
                    pantryQueue: stateRef.current.pantryQueue.filter((q) => q.id !== id),
                  });
                }}
                onClearPantryQueue={() => {
                  commitWorkspaceMutation({ pantryQueue: [] });
                  showToast('Running low note cleared');
                }}
                onMovePantryQueueToTrip={async () => {
                  const queued = [...stateRef.current.pantryQueue];
                  if (queued.length === 0) return;
                  let targetListId =
                    (activeSession?.selectedListIds || []).find((id) =>
                      stateRef.current.lists.some((l) => l.id === id),
                    ) || stateRef.current.lists[0]?.id;
                  if (!targetListId) {
                    const createdList = await handleCreateList('Monthly Grocery');
                    targetListId = createdList.id;
                  }
                  if (!activeSession) {
                    await handleCreateNewTrip({
                      title: 'Grocery Trip',
                      tripDate: todayISO(),
                      selectedListIds: [targetListId],
                    });
                  }
                  const existingKeys = new Set(
                    stateRef.current.items
                      .filter((i) => i.listId === targetListId)
                      .map((i) => makeItemKey(i.name)),
                  );
                  let added = 0;
                  for (const q of queued) {
                    const k = makeItemKey(q.name);
                    if (existingKeys.has(k)) continue;
                    await handleAddItem({
                      listId: targetListId,
                      name: q.name,
                      quantity: q.quantity,
                      unit: q.unit,
                      category: q.category,
                      notes: 'From running-low queue',
                    });
                    existingKeys.add(k);
                    added += 1;
                  }
                  commitWorkspaceMutation({ pantryQueue: [] });
                  navigateTab('shopping');
                  showToast(
                    added > 0
                      ? `Moved ${added} item${added === 1 ? '' : 's'} to your trip`
                      : 'All queued items were already in your list',
                  );
                }}
                whatsappContacts={whatsappContacts}
                onAddWhatsAppContact={(input) => {
                  const now = Date.now();
                  const nextContact: WhatsAppContact = {
                    id: createLocalEntityId('wa'),
                    name: input.name.trim().slice(0, 40),
                    phone: input.phone,
                    createdAt: now,
                    updatedAt: now,
                  };
                  commitWorkspaceMutation({
                    whatsappContacts: [nextContact, ...stateRef.current.whatsappContacts],
                  });
                }}
                onDeleteWhatsAppContact={(id) => {
                  commitWorkspaceMutation({
                    whatsappContacts: stateRef.current.whatsappContacts.filter((c) => c.id !== id),
                  });
                }}
                onNotify={showToast}
              />
            )}

            {activeTab === 'shopping' && (
              <ShoppingView
                lists={lists}
                items={items}
                bills={bills}
                sessions={sessions}
                priceHistory={priceHistory}
                localQuotes={localQuotes}
                estimateVersions={estimateVersions}
                profile={profile}
                activeSession={activeSession}
                defaultShop={profile?.defaultShop || ''}
                isOnline={isOnline}
                onSelectActiveSession={setSelectedSessionId}
                onCreateNewTrip={handleCreateNewTrip}
                onAddLocalQuote={handleAddLocalQuote}
                onDeleteLocalQuote={handleDeleteLocalQuote}
                onSaveEstimateVersion={handleSaveEstimateVersion}
                onCreateList={handleCreateList}
                onRenameList={handleRenameList}
                onDeleteList={handleDeleteList}
                onClearList={handleClearList}
                onDeleteEmptySession={handleDeleteEmptySession}
                onAddItem={handleAddItem}
                onUpdateItemDetails={handleUpdateItemDetails}
                onUpdateItemEstimate={handleUpdateItemEstimate}
                onUpdateItemPurchase={handleUpdateItemPurchase}
                onDeleteItem={handleDeleteItem}
                onStartOrUpdateSession={handleStartOrUpdateSession}
                onUpdateBill={handleUpdateBill}
                onDeleteBill={handleDeleteBill}
                onCompleteTrip={handleCompleteTrip}
                onOpenAiEntry={(mode, listId) => {
                  setAiSheetMode(mode);
                  setAiSheetListId(listId);
                  setAiSheetOpen(true);
                }}
                onOpenScanner={() => {
                  setEditingBill(null);
                  setScannerOpen(true);
                }}
                onOpenProductLens={() => setProductLensOpen(true)}
                onInspectBill={(b) => {
                  setEditingBill(b);
                  setScannerOpen(true);
                }}
                onCrossCheckBill={(b) => setCrossCheckBill(b)}
                onRequestDeleteTrip={(trip) => setDeleteTripTarget(trip)}
                onOpenCompletedTrip={(session) => {
                  setHistorySelectedSession(session);
                  navigateTab('history');
                }}
                onLoadPurchases={handleLoadPurchases}
                onLogExport={handleLogAudit}
                coachTipStep={coachTipStep}
                onCoachNext={handleCoachNext}
                onCoachSkip={handleCoachSkip}
                pantryQueue={pantryQueue}
                onRemovePantryItems={(ids) => {
                  const removeSet = new Set(ids);
                  commitWorkspaceMutation({
                    pantryQueue: stateRef.current.pantryQueue.filter((q) => !removeSet.has(q.id)),
                  });
                }}
                whatsappContacts={whatsappContacts}
                onAddWhatsAppContact={(input) => {
                  const now = Date.now();
                  const nextContact: WhatsAppContact = {
                    id: createLocalEntityId('wa'),
                    name: input.name.trim().slice(0, 40),
                    phone: input.phone,
                    createdAt: now,
                    updatedAt: now,
                  };
                  commitWorkspaceMutation({
                    whatsappContacts: [nextContact, ...stateRef.current.whatsappContacts],
                  });
                }}
                onDeleteWhatsAppContact={(id) => {
                  commitWorkspaceMutation({
                    whatsappContacts: stateRef.current.whatsappContacts.filter((c) => c.id !== id),
                  });
                }}
                onSaveLocation={handleSaveSettings}
                onNotify={showToast}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                completedSessions={completedSessions}
                bills={bills}
                priceHistory={priceHistory}
                driveConnected={driveConnected}
                driveTokenExpired={driveTokenExpired}
                onFetchDriveReceipt={handleFetchDriveReceipt}
                onReconnectDrive={handleConnectDrive}
                onLoadPurchases={handleLoadPurchases}
                onVerifyBill={handleVerifyBill}
                onUpdateBill={handleUpdateBill}
                onSaveBillEdits={handleSaveBillEdits}
                onDeleteBill={handleDeleteBill}
                onRequestDeleteTrip={(trip) => setDeleteTripTarget(trip)}
                recentlyDeletedTrips={recentlyDeletedTrips}
                onRestoreTrip={handleRestoreDeletedTrip}
                onPermanentDeleteTrip={handlePermanentDeleteTrip}
                onEmptyTrash={handleEmptyTrash}
                onReuseTrip={handleReuseCompletedTrip}
                onOpenScanner={() => setScannerOpen(true)}
                onLogExport={handleLogAudit}
                initialSelectedSession={historySelectedSession}
                onClearSelectedSession={() => setHistorySelectedSession(null)}
                whatsappContacts={whatsappContacts}
                onAddWhatsAppContact={(input) => {
                  const now = Date.now();
                  const nextContact: WhatsAppContact = {
                    id: createLocalEntityId('wa'),
                    name: input.name.trim().slice(0, 40),
                    phone: input.phone,
                    createdAt: now,
                    updatedAt: now,
                  };
                  commitWorkspaceMutation({
                    whatsappContacts: [nextContact, ...stateRef.current.whatsappContacts],
                  });
                }}
                onDeleteWhatsAppContact={(id) => {
                  commitWorkspaceMutation({
                    whatsappContacts: stateRef.current.whatsappContacts.filter((c) => c.id !== id),
                  });
                }}
                onNotify={showToast}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsView
                completedSessions={completedSessions}
                bills={bills}
                priceHistory={priceHistory}
                onLoadPurchases={handleLoadPurchases}
                onLogExport={handleLogAudit}
                whatsappContacts={whatsappContacts}
                onAddWhatsAppContact={(input) => {
                  const now = Date.now();
                  const nextContact: WhatsAppContact = {
                    id: createLocalEntityId('wa'),
                    name: input.name.trim().slice(0, 40),
                    phone: input.phone,
                    createdAt: now,
                    updatedAt: now,
                  };
                  commitWorkspaceMutation({
                    whatsappContacts: [nextContact, ...stateRef.current.whatsappContacts],
                  });
                }}
                onDeleteWhatsAppContact={(id) => {
                  commitWorkspaceMutation({
                    whatsappContacts: stateRef.current.whatsappContacts.filter((c) => c.id !== id),
                  });
                }}
                onNotify={showToast}
              />
            )}

            {activeTab === 'profile' && (
              <ProfileView
                profile={profile}
                email={user?.email || 'Local device mode'}
                isGuestMode={isGuestMode && !user}
                driveConnected={driveConnected}
                driveTokenExpired={driveTokenExpired}
                driveBusy={driveBusy}
                driveSyncBusy={driveSyncBusy}
                driveLastSyncMs={driveLastSyncMs}
                pendingDriveSync={pendingDriveSync}
                driveError={driveError}
                onConnectDrive={handleConnectDrive}
                onDisconnectDrive={handleDisconnectDrive}
                onSyncDriveNow={handleSyncDriveNow}
                onRestoreFromDrive={handleRestoreFromDrive}
                onUpgradeGuestToGoogle={handleUpgradeGuestToGoogle}
                onOpenLegal={(tab) => setLegalModalTab(tab)}
                onSaveSettings={handleSaveSettings}
                onSignOut={() => void handleSignOut()}
                onSwitchAccount={() => void handleSwitchAccount()}
                onReplayCoachTips={handleReplayCoachTips}
                authSwitching={authSwitching}
                appPreferences={appPreferences}
                onUpdateAppPreferences={handleUpdateAppPreferences}
              />
            )}
          </>
        )}
      </main>

      {/* Modals & Sheets */}
      <AiEntrySheet
        key={aiSheetMode}
        open={aiSheetOpen}
        onClose={() => setAiSheetOpen(false)}
        lists={lists}
        existingItems={items}
        defaultListId={aiSheetListId || lists[0]?.id || ''}
        initialMode={aiSheetMode}
        isOnline={isOnline}
        onSaveItems={handleSaveBatchItems}
      />

      <BillScannerModal
        open={scannerOpen}
        onClose={() => {
          setScannerOpen(false);
          setEditingBill(null);
        }}
        sessionId={editingBill?.sessionId || activeSession?.id || ''}
        shoppingItems={items}
        existingBills={bills}
        initialBill={editingBill}
        isOnline={isOnline}
        driveConnected={driveConnected}
        driveTokenExpired={driveTokenExpired}
        driveBusy={driveBusy}
        onConnectDrive={isGuestMode ? handleUpgradeGuestToGoogle : handleConnectDrive}
        onUploadToDrive={handleUploadToDrive}
        onSaveBill={handleSaveBill}
        onUpdateExistingBill={handleUpdateExistingBill}
        autoCollapseBillBasics={appPreferences.autoCollapseBillBasics}
      />

      <BillCrossCheckSheet
        open={Boolean(crossCheckBill)}
        bill={crossCheckBill}
        tripItems={
          crossCheckBill
            ? (() => {
                const sess = sessions.find((s) => s.id === crossCheckBill.sessionId);
                if (sess?.selectedListIds && sess.selectedListIds.length > 0) {
                  return items.filter((i) => sess.selectedListIds.includes(i.listId));
                }
                return items;
              })()
            : items
        }
        otherSessionBills={
          crossCheckBill
            ? bills.filter(
                (b) => b.sessionId === crossCheckBill.sessionId && b.id !== crossCheckBill.id,
              )
            : []
        }
        onClose={() => setCrossCheckBill(null)}
        onEditBillMath={(b) => {
          setCrossCheckBill(null);
          setEditingBill(b);
          setScannerOpen(true);
        }}
        onScanAnotherBill={() => {
          setCrossCheckBill(null);
          setEditingBill(null);
          setScannerOpen(true);
        }}
        onApply={handleApplyBillCrossCheck}
      />

      <DeleteTripModal
        open={Boolean(deleteTripTarget)}
        trip={deleteTripTarget}
        billCount={deleteTripTarget ? bills.filter((b) => b.sessionId === deleteTripTarget.id).length : 0}
        driveBillCount={
          deleteTripTarget
            ? bills.filter((b) => b.sessionId === deleteTripTarget.id && Boolean(b.driveFileId)).length
            : 0
        }
        driveConnected={driveConnected && !driveTokenExpired}
        itemCount={deleteTripTarget ? deleteTripTarget.purchasedCount : undefined}
        onClose={() => setDeleteTripTarget(null)}
        onConfirm={handleConfirmDeleteTrip}
      />

      <PrivacyTermsModal
        open={Boolean(legalModalTab)}
        initialTab={legalModalTab || 'privacy'}
        onClose={() => setLegalModalTab(null)}
      />

      <ProductLensModal
        open={productLensOpen}
        onClose={() => setProductLensOpen(false)}
        isOnline={isOnline}
        profile={profile}
        lists={lists}
        activeTripItems={
          activeSession?.selectedListIds?.length
            ? items.filter((i) => activeSession.selectedListIds.includes(i.listId))
            : items
        }
        onCheckDuplicate={(pName, pBrand) => {
          const tripPool = activeSession?.selectedListIds?.length
            ? items.filter((i) => activeSession.selectedListIds.includes(i.listId))
            : items;
          return findRepeatedTripItem(pBrand ? `${pBrand} ${pName}` : pName, tripPool);
        }}
        onAddToTrip={async (payload: LensProductActionPayload, combineWithItemId?: string) => {
          if (combineWithItemId) {
            const existing = stateRef.current.items.find((i) => i.id === combineWithItemId);
            if (existing) {
              const combined = previewCombinedQuantity(
                existing.quantity,
                existing.unit,
                payload.quantity,
                payload.unit,
              );
              const nextQty = combined ? combined.quantity : Number((existing.quantity + payload.quantity).toFixed(3));
              const nextUnit = combined ? combined.unit : existing.unit;
              await handleUpdateItemDetails(existing.id, {
                quantity: nextQty,
                unit: nextUnit,
                ...(payload.brand && !existing.brand ? { brand: payload.brand } : {}),
              });
              showToast(`Updated “${existing.name}” to ${nextQty} ${nextUnit}`);
              return;
            }
          }
          const destListId =
            activeSession?.selectedListIds?.[0] || lists[0]?.id || '';
          const perUnitEst =
            payload.estimatedPrice > 0 && payload.quantity > 0
              ? Number((payload.estimatedPrice / payload.quantity).toFixed(2))
              : 0;
          await handleAddItem({
            listId: destListId,
            name: payload.name,
            brand: payload.brand,
            quantity: payload.quantity,
            unit: payload.unit,
            category: payload.category,
            notes: payload.variant || '',
            estimatedUnitPrice: perUnitEst,
          });
          showToast(`Added “${payload.brand ? `${payload.brand} ${payload.name}` : payload.name}” to trip`);
        }}
        onAddToList={async (listId: string, payload: LensProductActionPayload) => {
          const perUnitEst =
            payload.estimatedPrice > 0 && payload.quantity > 0
              ? Number((payload.estimatedPrice / payload.quantity).toFixed(2))
              : 0;
          await handleAddItem({
            listId,
            name: payload.name,
            brand: payload.brand,
            quantity: payload.quantity,
            unit: payload.unit,
            category: payload.category,
            notes: payload.variant || '',
            estimatedUnitPrice: perUnitEst,
          });
          const listName = lists.find((l) => l.id === listId)?.name || 'list';
          showToast(`Saved “${payload.name}” to ${listName}`);
        }}
        onSaveLocalPrice={async (payload: LensProductActionPayload) => {
          const priceTotal = payload.shelfPrice > 0 ? payload.shelfPrice : payload.mrp || payload.estimatedPrice;
          await handleAddLocalQuote({
            itemName: payload.brand ? `${payload.brand} ${payload.name}` : payload.name,
            quantity: payload.quantity,
            unit: payload.unit,
            priceTotal,
            shopName: payload.shopName || profile?.defaultShop || 'Local Shop',
            locality: profile?.locality || profile?.district || '',
          });
        }}
      />

      {/* Floating AI Help Chat Agent over the app */}
      <HelpChatAgent
        isOnline={isOnline}
        context={{
          tab: activeTab,
          stage: activeTab === 'shopping' ? activeSession?.stage || 1 : undefined,
          itemCount: activeSession?.selectedListIds?.length
            ? items.filter((i) => activeSession.selectedListIds.includes(i.listId)).length
            : items.length,
          billCount: activeSession
            ? bills.filter((b) => b.sessionId === activeSession.id).length
            : bills.length,
          pendingCount: activeSession?.selectedListIds?.length
            ? items.filter(
                (i) => activeSession.selectedListIds.includes(i.listId) && i.status === 'pending',
              ).length
            : items.filter((i) => i.status === 'pending').length,
        }}
      />

      {/* Quiet Toast Feedback (with optional Undo for deleted trips) */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#1A2421] dark:bg-[#F4F1EA] text-white dark:text-[#1A2421] text-xs font-semibold shadow-lg flex items-center gap-3 max-w-[92vw]"
        >
          <span className="truncate">{toast}</span>
          {undoDeleteSnapshot && (
            <button
              type="button"
              onClick={() => void handleRestoreDeletedTrip(undoDeleteSnapshot)}
              className="px-2.5 py-1 rounded-lg bg-amber-400 text-[#111827] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
