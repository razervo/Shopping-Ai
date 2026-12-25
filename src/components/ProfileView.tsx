import React, { useEffect, useState } from 'react';
import {
  LogOut,
  ShieldCheck,
  Check,
  Loader2,
  HardDrive,
  RefreshCw,
  Unlink,
  MapPin,
  Crosshair,
  AlertTriangle,
  Users,
  CloudUpload,
  CloudDownload,
  Lightbulb,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  X,
  RotateCcw,
  Sun,
  Moon,
  Monitor,
  Sparkles,
  Bell,
  Home,
  ShoppingBag,
  History,
  BarChart3,
  UserCog,
} from 'lucide-react';
import type { ThemePreference, UserProfile } from '../types';
import {
  DEFAULT_APP_PREFERENCES,
  type AppPreferences,
} from '../lib/appPreferences';
import { lookupIndianPincode } from '../lib/pincode';
import { validateProfileLocation } from '../lib/validation';
import {
  queryGeolocationPermission,
  requestCurrentLocation,
  type GeoPermissionStatus,
} from '../lib/location';
import { StatusBadge } from './StatusBadge';
import { PWAInstallButton } from './PWAInstallButton';
import { useBackButtonLayer } from '../lib/navigation';

const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

interface ProfileViewProps {
  profile: UserProfile | null;
  email: string;
  isGuestMode?: boolean;
  driveConnected: boolean;
  driveTokenExpired: boolean;
  driveBusy: boolean;
  driveSyncBusy?: boolean;
  driveLastSyncMs?: number;
  pendingDriveSync?: boolean;
  driveError: string | null;
  onConnectDrive: () => Promise<void>;
  onDisconnectDrive: () => Promise<void>;
  onSyncDriveNow?: () => Promise<void>;
  onRestoreFromDrive?: () => Promise<void>;
  onUpgradeGuestToGoogle?: () => Promise<void>;
  onOpenLegal?: (tab: 'privacy' | 'terms') => void;
  onSaveSettings: (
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
  ) => Promise<void>;
  onSignOut: () => void;
  onSwitchAccount?: () => void;
  onReplayCoachTips?: () => void;
  authSwitching?: boolean;
  appPreferences?: AppPreferences;
  onUpdateAppPreferences?: (next: AppPreferences) => void;
}

const ToggleRow: React.FC<{
  title: string;
  description: string;
  checked: boolean;
  onChange: (val: boolean) => void;
  accentClass?: string;
}> = ({
  title,
  description,
  checked,
  onChange,
  accentClass = 'bg-indigo-600',
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="w-full flex items-center justify-between gap-3 py-2.5 text-left cursor-pointer"
  >
    <div className="min-w-0">
      <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
        {title}
      </p>
      <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 leading-snug">
        {description}
      </p>
    </div>
    <span
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        checked ? accentClass : 'bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[22px]' : 'translate-x-1'
        }`}
      />
    </span>
  </button>
);

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  email,
  isGuestMode = false,
  driveConnected,
  driveTokenExpired,
  driveBusy,
  driveSyncBusy = false,
  driveLastSyncMs = 0,
  pendingDriveSync = false,
  driveError,
  onConnectDrive,
  onDisconnectDrive,
  onSyncDriveNow,
  onRestoreFromDrive,
  onUpgradeGuestToGoogle,
  onOpenLegal,
  onSaveSettings,
  onSignOut,
  onSwitchAccount,
  onReplayCoachTips,
  authSwitching = false,
  appPreferences,
  onUpdateAppPreferences,
}) => {
  const prefs = appPreferences || DEFAULT_APP_PREFERENCES;

  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [profileNote, setProfileNote] = useState(profile?.profileNote || '');
  const [monthlyBudget, setMonthlyBudget] = useState(
    String(profile?.monthlyBudget ?? 12000),
  );
  const [defaultShop, setDefaultShop] = useState(profile?.defaultShop || '');
  const [preferredUnits, setPreferredUnits] = useState<'metric' | 'household'>(
    profile?.preferredUnits || 'metric',
  );
  const [language, setLanguage] = useState<'en' | 'hi-en'>(
    profile?.language || 'en',
  );
  const [theme, setTheme] = useState<ThemePreference>(profile?.theme || 'light');

  // Location fields
  const [stateName, setStateName] = useState(profile?.state || '');
  const [district, setDistrict] = useState(profile?.district || '');
  const [locality, setLocality] = useState(profile?.locality || '');
  const [postalCode, setPostalCode] = useState(profile?.postalCode || '');
  const [preferredMarket, setPreferredMarket] = useState(
    profile?.preferredMarket || '',
  );
  const [pinBusy, setPinBusy] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [locGuidance, setLocGuidance] = useState<string | null>(null);
  const [locNotice, setLocNotice] = useState<string | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [geoPerm, setGeoPerm] = useState<GeoPermissionStatus | null>(null);

  // Collapsible section states (compact by default; expand Drive if urgent)
  const [showDriveSection, setShowDriveSection] = useState(
    Boolean(driveTokenExpired || driveError),
  );
  const [showLocationSection, setShowLocationSection] = useState(false);
  const [showPrefsSection, setShowPrefsSection] = useState(false);
  const [showAccountSection, setShowAccountSection] = useState(false);

  // App Settings Drawer / Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmResetPrefs, setConfirmResetPrefs] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  useBackButtonLayer(settingsOpen, () => {
    setSettingsOpen(false);
    setConfirmResetPrefs(false);
  });

  useEffect(() => {
    if (driveError || driveTokenExpired) {
      setShowDriveSection(true);
    }
  }, [driveError, driveTokenExpired]);

  useEffect(() => {
    void queryGeolocationPermission().then(setGeoPerm);
  }, []);

  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [savingLoc, setSavingLoc] = useState(false);

  useEffect(() => {
    setDisplayName(profile?.displayName || '');
    setPhone(profile?.phone || '');
    setProfileNote(profile?.profileNote || '');
    setMonthlyBudget(String(profile?.monthlyBudget ?? 12000));
    setDefaultShop(profile?.defaultShop || '');
    setPreferredUnits(profile?.preferredUnits || 'metric');
    setLanguage(profile?.language || 'en');
    setTheme(profile?.theme || 'light');
    setStateName(profile?.state || '');
    setDistrict(profile?.district || '');
    setLocality(profile?.locality || '');
    setPostalCode(profile?.postalCode || '');
    setPreferredMarket(profile?.preferredMarket || '');
  }, [profile]);

  const updatePrefs = (patch: Partial<AppPreferences>) => {
    if (!onUpdateAppPreferences) return;
    onUpdateAppPreferences({ ...prefs, ...patch });
    setSettingsNotice('Saved');
    window.setTimeout(() => setSettingsNotice(null), 1800);
  };

  const handlePinChange = (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    setPostalCode(clean);
    setLocError(null);
    if (clean.length === 6) {
      setPinBusy(true);
      void lookupIndianPincode(clean).then((res) => {
        setPinBusy(false);
        if (res) {
          if (res.state) setStateName(res.state);
          if (res.district) setDistrict(res.district);
          setLocNotice(`Resolved ${res.district}, ${res.state}`);
        }
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSaveSettings({
        displayName: displayName.trim() || 'Household',
        phone: phone.trim(),
        profileNote: profileNote.trim(),
        monthlyBudget: Math.max(0, Number(monthlyBudget) || 0),
        defaultShop: defaultShop.trim(),
        preferredUnits,
        language,
        theme,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocError(null);
    setLocNotice(null);
    const v = validateProfileLocation({ postalCode, locality, phone });
    if (!v.valid) {
      setLocError(
        v.errors.postalCode ||
          v.errors.locality ||
          v.errors.phone ||
          'Please check location fields.',
      );
      return;
    }
    const cleanedPin = postalCode.replace(/\D/g, '');
    setSavingLoc(true);
    try {
      await onSaveSettings({
        state: stateName.trim(),
        district: district.trim(),
        locality: locality.trim(),
        postalCode: cleanedPin,
        preferredMarket: preferredMarket.trim(),
      });
      setPostalCode(cleanedPin);
      setLocNotice('Location saved for local price comparisons.');
      setTimeout(() => setLocNotice(null), 3500);
    } catch (err) {
      setLocError(
        err instanceof Error ? err.message : 'Could not save location.',
      );
    } finally {
      setSavingLoc(false);
    }
  };

  const handleDetectLocation = async () => {
    setLocError(null);
    setLocGuidance(null);
    setLocNotice(null);
    setGpsBusy(true);
    try {
      const result = await requestCurrentLocation();
      void queryGeolocationPermission().then(setGeoPerm);
      if (!result.ok) {
        setLocError(result.error.message);
        setLocGuidance(result.error.guidance);
        return;
      }
      const d = result.data;
      if (d.state) setStateName(d.state);
      if (d.district) setDistrict(d.district);
      if (d.locality) setLocality(d.locality);
      if (d.postalCode) setPostalCode(d.postalCode);
      if (d.lookupFailed) {
        setLocError('Location permission granted, but area lookup failed.');
        setLocGuidance(
          'Please enter your city, locality, and 6-digit PIN code manually below.',
        );
      } else {
        setLocNotice(
          `Detected approximate area (±${d.accuracyMeters} m). Review and tap Save location.`,
        );
      }
    } finally {
      setGpsBusy(false);
    }
  };

  const linkedEmail = profile?.driveAccountEmail || '';
  const driveSummary = isGuestMode
    ? 'Offline device only'
    : driveConnected && !driveTokenExpired
    ? `Active${driveLastSyncMs > 0 ? ` · ${new Date(driveLastSyncMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`
    : driveTokenExpired || linkedEmail
    ? 'Reconnect needed'
    : 'Not connected yet';

  const locationSummary =
    [locality || profile?.locality, district || profile?.district]
      .filter(Boolean)
      .join(', ') +
    (postalCode || profile?.postalCode
      ? ` · ${postalCode || profile?.postalCode}`
      : '');

  const prefsSummary = `₹${(Number(monthlyBudget) || profile?.monthlyBudget || 0).toLocaleString('en-IN')}/mo · ${preferredUnits === 'metric' ? 'Metric' : 'Household'} · ${theme.charAt(0).toUpperCase() + theme.slice(1)}`;

  const budgetValue = Number(monthlyBudget) || profile?.monthlyBudget || 0;

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-20 lg:pb-6 sm-fade-up">
      {/* Summary Hero Card (matches Finish Review visual concept) */}
      <div className="rounded-3xl p-5 bg-gradient-to-br from-emerald-600 via-teal-600 to-indigo-600 text-white shadow-lg shadow-emerald-900/15 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {profile?.photoURL ? (
              <img
                src={profile.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-2xl object-cover shrink-0 ring-2 ring-white/40"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur text-white text-xl font-extrabold flex items-center justify-center shrink-0 ring-2 ring-white/30">
                {(profile?.displayName || 'H').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                {profile?.displayName || 'Household Member'}
              </h1>
              <p className="text-xs text-white/85 truncate">{email}</p>
              <p className="text-[11px] text-white/80 mt-0.5 truncate">
                {locationSummary || 'Set location for local prices'} · ₹ INR
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setConfirmResetPrefs(false);
              setSettingsOpen(true);
            }}
            className="min-h-[40px] px-3.5 rounded-xl bg-white/20 hover:bg-white/30 border border-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            title="Customize App Settings"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>App Settings</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5 pt-1">
          <div className="rounded-2xl bg-white/15 backdrop-blur px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-white/75 font-semibold">
              Budget / mo
            </p>
            <p className="text-sm sm:text-base font-extrabold tabular-nums mt-0.5">
              ₹{budgetValue.toLocaleString('en-IN')}
            </p>
          </div>
          <div className="rounded-2xl bg-white/15 backdrop-blur px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-white/75 font-semibold">
              Drive Sync
            </p>
            <p className="text-xs sm:text-sm font-bold mt-1 truncate">
              {isGuestMode
                ? 'Offline'
                : driveConnected && !driveTokenExpired
                ? 'Active'
                : 'Paused'}
            </p>
          </div>
          <div className="rounded-2xl bg-white/15 backdrop-blur px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-white/75 font-semibold">
              Theme
            </p>
            <p className="text-xs sm:text-sm font-bold mt-1 capitalize truncate">
              {theme}
            </p>
          </div>
        </div>
      </div>

      {/* Install App PWA Card (auto-hidden inside installed PWA / APK) */}
      <PWAInstallButton variant="card" />

      {/* 1. Google Drive Storage & Sync (Collapsible) */}
      <section className="super-card rounded-3xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDriveSection((v) => !v)}
          className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/12 dark:bg-sky-400/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#111827] dark:text-[#F3F6FA]">
                Google Drive storage &amp; sync
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate">
                {driveSummary}
                {linkedEmail ? ` · ${linkedEmail}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {(driveTokenExpired || driveError) && !isGuestMode && (
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            )}
            {showDriveSection ? (
              <ChevronUp className="w-5 h-5 text-[#5B6472]" />
            ) : (
              <ChevronDown className="w-5 h-5 text-[#5B6472]" />
            )}
          </div>
        </button>

        {showDriveSection && (
          <div className="px-4 sm:px-5 pb-5 pt-1 space-y-4 border-t border-black/5 dark:border-white/5">
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] leading-relaxed">
              All your lists, trips, bills, price history, and receipt photos
              stay privately in your own 15 GB{' '}
              <strong>Google Drive &rarr; &ldquo;Shopping Hisab&rdquo;</strong>{' '}
              folder using <code>drive.file</code> access only, paired with
              instant offline storage on this phone.
            </p>

            <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5]">
                  Storage status
                </p>
                {isGuestMode ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone="pending"
                      label="Device only (Free Offline)"
                    />
                    <span className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                      Connect Google Drive anytime to back up &amp; sync
                    </span>
                  </div>
                ) : driveConnected && !driveTokenExpired ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone="completed" label="Drive Sync Active" />
                    {linkedEmail && (
                      <span className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate">
                        {linkedEmail}
                      </span>
                    )}
                  </div>
                ) : driveTokenExpired || linkedEmail ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone="pending"
                      label="Reconnect Drive needed"
                      iconVariant="alert"
                    />
                    {linkedEmail && (
                      <span className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate">
                        {linkedEmail}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone="not_started"
                      label="Saved on this device"
                    />
                    <span className="text-xs text-[#5B6472] dark:text-[#9CA7B5]">
                      Connect Drive to enable cloud backup
                    </span>
                  </div>
                )}
                {!isGuestMode && (
                  <p className="text-[11px] text-[#5B6472] dark:text-[#9CA7B5]">
                    {driveSyncBusy
                      ? 'Syncing shopping-hisab-data.json to your Google Drive…'
                      : driveLastSyncMs > 0
                      ? `Last synced: ${new Date(driveLastSyncMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${pendingDriveSync ? ' · Saving latest changes…' : ''}`
                      : profile?.driveFolderId
                      ? 'Private folder ready inside your Google Drive (shopping-hisab-data.json)'
                      : 'Connect Google Drive to start syncing across phones'}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2 shrink-0">
                {isGuestMode && onUpgradeGuestToGoogle ? (
                  <button
                    type="button"
                    disabled={driveBusy}
                    onClick={() => void onUpgradeGuestToGoogle()}
                    className="min-h-[42px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {driveBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <HardDrive className="w-4 h-4" />
                    )}
                    Sign in &amp; Sync to Drive
                  </button>
                ) : driveConnected && !driveTokenExpired ? (
                  <>
                    {onSyncDriveNow && (
                      <button
                        type="button"
                        disabled={driveBusy || driveSyncBusy}
                        onClick={() => void onSyncDriveNow()}
                        className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {driveSyncBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CloudUpload className="w-3.5 h-3.5" />
                        )}
                        Sync now
                      </button>
                    )}
                    {onRestoreFromDrive && (
                      <button
                        type="button"
                        disabled={driveBusy || driveSyncBusy}
                        onClick={() => void onRestoreFromDrive()}
                        className="min-h-[40px] px-3.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CloudDownload className="w-3.5 h-3.5" />
                        Restore
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={() => void onConnectDrive()}
                      className="min-h-[40px] px-3.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {driveBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      Reconnect
                    </button>
                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={() => setConfirmDisconnect(true)}
                      className="min-h-[40px] px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={driveBusy}
                    onClick={() => void onConnectDrive()}
                    className="min-h-[42px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {driveBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <HardDrive className="w-4 h-4" />
                    )}
                    {driveTokenExpired || linkedEmail
                      ? 'Reconnect Google Drive'
                      : 'Connect Google Drive'}
                  </button>
                )}
              </div>
            </div>

            {driveError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-200 p-3 text-xs flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{driveError}</span>
              </div>
            )}

            {confirmDisconnect && (
              <div className="rounded-2xl border border-rose-300/60 bg-rose-50/70 dark:bg-rose-500/10 p-4 space-y-3">
                <p className="text-xs text-[#111827] dark:text-[#F3F6FA] leading-relaxed">
                  Disconnect Google Drive from ShopMint? Existing bills and data
                  already saved inside your personal Drive will{' '}
                  <strong>not</strong> be deleted. New edits will be stored on
                  this device until you reconnect.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setConfirmDisconnect(false);
                      await onDisconnectDrive();
                    }}
                    className="min-h-[38px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Yes, disconnect
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(false)}
                    className="min-h-[38px] px-4 rounded-xl bg-white dark:bg-[#1B2430] text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Location & Local Market (Collapsible) */}
      <form
        onSubmit={handleSaveLocation}
        className="super-card rounded-3xl overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setShowLocationSection((v) => !v)}
          className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/12 dark:bg-amber-400/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#111827] dark:text-[#F3F6FA]">
                Location &amp; local market
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate">
                {locationSummary || 'Set PIN code for local price comparisons'}
              </p>
            </div>
          </div>
          {showLocationSection ? (
            <ChevronUp className="w-5 h-5 text-[#5B6472] shrink-0" />
          ) : (
            <ChevronDown className="w-5 h-5 text-[#5B6472] shrink-0" />
          )}
        </button>

        {showLocationSection && (
          <div className="px-4 sm:px-5 pb-5 pt-2 space-y-4 border-t border-black/5 dark:border-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {geoPerm === 'granted' && (
                  <StatusBadge tone="completed" label="Location allowed" />
                )}
                {geoPerm === 'denied' && (
                  <StatusBadge tone="error" label="Permission blocked" />
                )}
                {geoPerm === 'insecure' && (
                  <StatusBadge tone="error" label="HTTPS required" />
                )}
                {geoPerm === 'unsupported' && (
                  <StatusBadge tone="not_started" label="Manual only" />
                )}
              </div>
              <button
                type="button"
                disabled={gpsBusy}
                onClick={() => void handleDetectLocation()}
                className="min-h-[38px] px-3.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-xs font-semibold text-amber-800 dark:text-amber-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {gpsBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Crosshair className="w-3.5 h-3.5" />
                )}
                {geoPerm === 'denied'
                  ? 'Retry permission'
                  : 'Use current area'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  State / UT
                </label>
                <select
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                >
                  <option value="">Select state</option>
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  District / City
                </label>
                <input
                  type="text"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  placeholder="e.g. Bengaluru Urban / Pune"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Locality or nearest market{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  placeholder="e.g. Indiranagar / Kothrud"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  PIN code (6 digits) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={postalCode}
                    onChange={(e) => handlePinChange(e.target.value)}
                    placeholder="e.g. 560038"
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums text-[#111827] dark:text-[#F3F6FA]"
                  />
                  {pinBusy && (
                    <Loader2 className="w-4 h-4 animate-spin text-amber-600 absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Preferred nearby market / supermarket
                </label>
                <input
                  type="text"
                  value={preferredMarket}
                  onChange={(e) => setPreferredMarket(e.target.value)}
                  placeholder="e.g. DMart Ready, Reliance Smart, Local Subzi Mandi"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
            </div>

            {(locError || locGuidance) && (
              <div
                role="alert"
                className="text-xs text-amber-950 dark:text-amber-100 bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/30 rounded-xl p-3 space-y-1"
              >
                {locError && <p className="font-bold">{locError}</p>}
                {locGuidance && (
                  <p className="leading-relaxed">{locGuidance}</p>
                )}
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={savingLoc}
                className="min-h-[42px] px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {savingLoc ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <MapPin className="w-4 h-4" />
                )}
                Save location
              </button>
              {locNotice && (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                  <Check className="w-4 h-4" />
                  {locNotice}
                </span>
              )}
            </div>
          </div>
        )}
      </form>

      {/* 3. Household Preferences (Collapsible) */}
      <form
        onSubmit={handleSave}
        className="super-card rounded-3xl overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setShowPrefsSection((v) => !v)}
          className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/12 dark:bg-indigo-400/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <UserCog className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#111827] dark:text-[#F3F6FA]">
                Household preferences
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate">
                {prefsSummary}
              </p>
            </div>
          </div>
          {showPrefsSection ? (
            <ChevronUp className="w-5 h-5 text-[#5B6472] shrink-0" />
          ) : (
            <ChevronDown className="w-5 h-5 text-[#5B6472] shrink-0" />
          )}
        </button>

        {showPrefsSection && (
          <div className="px-4 sm:px-5 pb-5 pt-2 space-y-4 border-t border-black/5 dark:border-white/5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Display name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Monthly budget (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={monthlyBudget}
                  onChange={(e) => setMonthlyBudget(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Default shop{' '}
                  <span className="font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={defaultShop}
                  onChange={(e) => setDefaultShop(e.target.value)}
                  placeholder="e.g. Local Kirana / DMart"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Phone number{' '}
                  <span className="font-normal">(Optional)</span>
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Additional profile note{' '}
                  <span className="font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={profileNote}
                  onChange={(e) => setProfileNote(e.target.value)}
                  placeholder="e.g. Family of 4, monthly bulk shopper"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Unit preference
                </label>
                <select
                  value={preferredUnits}
                  onChange={(e) =>
                    setPreferredUnits(e.target.value as 'metric' | 'household')
                  }
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                >
                  <option value="metric">Metric (kg, g, litre, ml)</option>
                  <option value="household">
                    Household (packet, dozen, bundle)
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Language
                </label>
                <select
                  value={language}
                  onChange={(e) =>
                    setLanguage(e.target.value as 'en' | 'hi-en')
                  }
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                >
                  <option value="en">English</option>
                  <option value="hi-en">English + Hinglish item hints</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Theme
                </label>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as ThemePreference)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                >
                  <option value="light">Light (warm cream)</option>
                  <option value="dark">Dark</option>
                  <option value="system">System default</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                Save preferences
              </button>
              {savedNotice && (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                  <Check className="w-4 h-4" />
                  Saved
                </span>
              )}
            </div>
          </div>
        )}
      </form>

      {/* 4. Privacy & Account (Collapsible) */}
      <section className="super-card rounded-3xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAccountSection((v) => !v)}
          className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-rose-500/12 dark:bg-rose-400/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#111827] dark:text-[#F3F6FA]">
                Privacy &amp; account
              </h2>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate">
                Replay tips, switch account, policies &amp; sign out
              </p>
            </div>
          </div>
          {showAccountSection ? (
            <ChevronUp className="w-5 h-5 text-[#5B6472] shrink-0" />
          ) : (
            <ChevronDown className="w-5 h-5 text-[#5B6472] shrink-0" />
          )}
        </button>

        {showAccountSection && (
          <div className="px-4 sm:px-5 pb-5 pt-2 space-y-4 border-t border-black/5 dark:border-white/5">
            <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] leading-relaxed">
              Every list, shopping trip, bill, local quote, and price history
              entry belongs strictly to you inside your device and your private
              Google Drive (<code>drive.file</code> access only).
            </p>
            {onOpenLegal && (
              <div className="flex flex-wrap gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="font-semibold text-indigo-600 dark:text-indigo-400 underline cursor-pointer"
                >
                  Read Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  className="font-semibold text-indigo-600 dark:text-indigo-400 underline cursor-pointer"
                >
                  Terms of Use
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 pt-1">
              {onReplayCoachTips && (
                <button
                  type="button"
                  onClick={onReplayCoachTips}
                  className="min-h-[42px] px-4 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 border border-amber-200 dark:border-amber-400/30 text-amber-800 dark:text-amber-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Lightbulb className="w-4 h-4" />
                  Replay quick tips
                </button>
              )}
              {!isGuestMode && onSwitchAccount && (
                <button
                  type="button"
                  disabled={authSwitching}
                  onClick={onSwitchAccount}
                  className="min-h-[42px] px-4 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 border border-sky-200 dark:border-sky-400/30 text-sky-800 dark:text-sky-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {authSwitching ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Users className="w-4 h-4" />
                  )}
                  Switch Google Account
                </button>
              )}
              <button
                type="button"
                disabled={authSwitching}
                onClick={onSignOut}
                className="min-h-[42px] px-4 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-400/30 text-rose-700 dark:text-rose-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                {isGuestMode ? 'Back to welcome screen' : 'Sign out'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* App Settings Customization Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="App Settings"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[88vh] bg-white dark:bg-[#121922] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  <SlidersHorizontal className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold leading-tight">
                    App Settings
                  </h2>
                  <p className="text-[11px] text-white/80">
                    Customize look, smart features &amp; defaults
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {settingsNotice && (
                  <span className="text-[11px] font-bold bg-white/20 px-2 py-1 rounded-lg">
                    {settingsNotice}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close App Settings"
                  className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>
            </div>

            {/* Scrollable body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Appearance */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  <Sun className="w-3.5 h-3.5" />
                  <span>Appearance</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'System', icon: Monitor },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const active = theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setTheme(id);
                          void onSaveSettings({ theme: id });
                        }}
                        className={`min-h-[44px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 border cursor-pointer transition-all ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#374151] dark:text-[#D1D5DB] border-transparent hover:border-indigo-300'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1.5">
                    List density
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'comfortable', label: 'Comfortable' },
                        { id: 'compact', label: 'Compact (less scroll)' },
                      ] as const
                    ).map(({ id, label }) => {
                      const active = prefs.density === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updatePrefs({ density: id })}
                          className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                            active
                              ? 'bg-sky-600 text-white border-sky-600'
                              : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#374151] dark:text-[#D1D5DB] border-transparent'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Defaults */}
              <div className="space-y-3 pt-2 border-t border-black/5 dark:border-white/5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                  <Home className="w-3.5 h-3.5" />
                  <span>Defaults &amp; Budget Alert</span>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1.5">
                    Default landing tab
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'home', label: 'Home', icon: Home },
                        { id: 'shopping', label: 'Shop', icon: ShoppingBag },
                        { id: 'history', label: 'History', icon: History },
                        { id: 'reports', label: 'Reports', icon: BarChart3 },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => {
                      const active = prefs.defaultLandingTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updatePrefs({ defaultLandingTab: id })}
                          className={`min-h-[42px] px-2 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 border cursor-pointer ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#374151] dark:text-[#D1D5DB] border-transparent'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] px-3.5 py-2">
                  <ToggleRow
                    title="Monthly budget warning"
                    description="Highlight when spending approaches your monthly budget"
                    checked={prefs.budgetWarningEnabled}
                    onChange={(v) => updatePrefs({ budgetWarningEnabled: v })}
                    accentClass="bg-amber-500"
                  />
                  {prefs.budgetWarningEnabled && (
                    <div className="pt-2 pb-1.5 border-t border-black/5 dark:border-white/5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-[#5B6472] dark:text-[#9CA7B5]">
                          Alert threshold
                        </span>
                        <span className="text-amber-600 dark:text-amber-400 tabular-nums">
                          {prefs.budgetAlertPercent}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={100}
                        step={5}
                        value={prefs.budgetAlertPercent}
                        onChange={(e) =>
                          updatePrefs({
                            budgetAlertPercent: Number(e.target.value),
                          })
                        }
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Smart Features */}
              <div className="space-y-2 pt-2 border-t border-black/5 dark:border-white/5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Smart Features</span>
                </div>
                <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] px-3.5 divide-y divide-black/5 dark:divide-white/5">
                  <ToggleRow
                    title="Auto-expand shorthand"
                    description="Expand terms like r.oil → Refined Oil while adding items"
                    checked={prefs.autoExpandShorthand}
                    onChange={(v) => updatePrefs({ autoExpandShorthand: v })}
                    accentClass="bg-emerald-600"
                  />
                  <ToggleRow
                    title="Auto-collapse Bill basics"
                    description="Start section 1 collapsed when scanning bills to save space"
                    checked={prefs.autoCollapseBillBasics}
                    onChange={(v) => updatePrefs({ autoCollapseBillBasics: v })}
                    accentClass="bg-sky-600"
                  />
                  <ToggleRow
                    title="Brand-aware bill matching"
                    description="Match brands like Colgate directly to planned Toothpaste"
                    checked={prefs.brandAwareMatching}
                    onChange={(v) => updatePrefs({ brandAwareMatching: v })}
                    accentClass="bg-indigo-600"
                  />
                </div>
              </div>

              {/* Safety & Alerts */}
              <div className="space-y-2 pt-2 border-t border-black/5 dark:border-white/5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                  <Bell className="w-3.5 h-3.5" />
                  <span>Safety &amp; Alerts</span>
                </div>
                <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] px-3.5 divide-y divide-black/5 dark:divide-white/5">
                  <ToggleRow
                    title="Confirm before deleting"
                    description="Ask confirmation before removing bills or trips"
                    checked={prefs.confirmDestructiveActions}
                    onChange={(v) =>
                      updatePrefs({ confirmDestructiveActions: v })
                    }
                    accentClass="bg-rose-600"
                  />
                  <ToggleRow
                    title="Toast feedback alerts"
                    description="Show brief confirmation pills after actions"
                    checked={prefs.showToastAlerts}
                    onChange={(v) => updatePrefs({ showToastAlerts: v })}
                    accentClass="bg-violet-600"
                  />
                </div>
              </div>

              {/* Reset */}
              <div className="pt-2 border-t border-black/5 dark:border-white/5 flex flex-wrap items-center justify-between gap-2">
                {!confirmResetPrefs ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetPrefs(true)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset App Settings
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                      Reset preferences only?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateAppPreferences?.({
                          ...DEFAULT_APP_PREFERENCES,
                        });
                        setConfirmResetPrefs(false);
                        setSettingsNotice('Reset');
                        window.setTimeout(() => setSettingsNotice(null), 1800);
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                    >
                      Yes, reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetPrefs(false)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="min-h-[38px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer ml-auto"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
