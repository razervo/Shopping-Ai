import React, { useEffect, useState } from 'react';
import {
  LogOut,
  Download,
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
} from 'lucide-react';
import type { ActualPurchase, ShoppingSession, ThemePreference, UserProfile } from '../types';
import { exportTripsCSV, exportTripsPDF } from '../lib/exports';
import { lookupIndianPincode } from '../lib/pincode';
import { validateProfileLocation } from '../lib/validation';
import {
  queryGeolocationPermission,
  requestCurrentLocation,
  type GeoPermissionStatus,
} from '../lib/location';
import { StatusBadge } from './StatusBadge';
import { PWAInstallButton } from './PWAInstallButton';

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
  completedSessions: ShoppingSession[];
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
  onLoadPurchases: (sessionId: string) => Promise<ActualPurchase[]>;
  onLogExport: (kind: 'export_csv' | 'export_pdf', summary: string) => Promise<void>;
  onSignOut: () => void;
  onSwitchAccount?: () => void;
  authSwitching?: boolean;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  email,
  isGuestMode = false,
  completedSessions,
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
  onLoadPurchases,
  onLogExport,
  onSignOut,
  onSwitchAccount,
  authSwitching = false,
}) => {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [profileNote, setProfileNote] = useState(profile?.profileNote || '');
  const [monthlyBudget, setMonthlyBudget] = useState(String(profile?.monthlyBudget ?? 12000));
  const [defaultShop, setDefaultShop] = useState(profile?.defaultShop || '');
  const [preferredUnits, setPreferredUnits] = useState<'metric' | 'household'>(profile?.preferredUnits || 'metric');
  const [language, setLanguage] = useState<'en' | 'hi-en'>(profile?.language || 'en');
  const [theme, setTheme] = useState<ThemePreference>(profile?.theme || 'light');

  // Location fields
  const [stateName, setStateName] = useState(profile?.state || '');
  const [district, setDistrict] = useState(profile?.district || '');
  const [locality, setLocality] = useState(profile?.locality || '');
  const [postalCode, setPostalCode] = useState(profile?.postalCode || '');
  const [preferredMarket, setPreferredMarket] = useState(profile?.preferredMarket || '');
  const [pinBusy, setPinBusy] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [locGuidance, setLocGuidance] = useState<string | null>(null);
  const [locNotice, setLocNotice] = useState<string | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [geoPerm, setGeoPerm] = useState<GeoPermissionStatus | null>(null);

  useEffect(() => {
    void queryGeolocationPermission().then(setGeoPerm);
  }, []);

  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [savingLoc, setSavingLoc] = useState(false);
  const [exporting, setExporting] = useState(false);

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
      setLocError(v.errors.postalCode || v.errors.locality || v.errors.phone || 'Please check location fields.');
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
      setLocError(err instanceof Error ? err.message : 'Could not save location.');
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
        setLocGuidance('Please enter your city, locality, and 6-digit PIN code manually below.');
      } else {
        setLocNotice(`Detected approximate area (±${d.accuracyMeters} m). Review and tap Save location.`);
      }
    } finally {
      setGpsBusy(false);
    }
  };

  const handleExportAll = async (fmt: 'csv' | 'pdf') => {
    setExporting(true);
    try {
      const map: Record<string, ActualPurchase[]> = {};
      for (const s of completedSessions) {
        map[s.id] = await onLoadPurchases(s.id);
      }
      if (fmt === 'csv') {
        exportTripsCSV(completedSessions, map, 'shopping-hisab-all-data.csv');
        await onLogExport('export_csv', 'Exported full data archive CSV');
      } else {
        exportTripsPDF('Full Household Grocery Archive', completedSessions, map, 'shopping-hisab-all-data.pdf');
        await onLogExport('export_pdf', 'Exported full data archive PDF');
      }
    } finally {
      setExporting(false);
    }
  };

  const linkedEmail = profile?.driveAccountEmail || '';

  return (
    <div className="max-w-2xl mx-auto space-y-6 pb-20 lg:pb-6">
      {/* Account Summary */}
      <div className="bg-white dark:bg-[#192320] rounded-3xl p-6 shadow-sm flex items-center gap-4">
        {profile?.photoURL ? (
          <img
            src={profile.photoURL}
            alt={profile.displayName}
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-2xl object-cover shrink-0"
          />
        ) : (
          <div className="w-16 h-16 rounded-2xl bg-[#0F5C4C] text-white text-2xl font-bold flex items-center justify-center shrink-0">
            {(profile?.displayName || 'H').charAt(0).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold text-[#1A2421] dark:text-[#F4F1EA] truncate">
            {profile?.displayName || 'Household Member'}
          </h1>
          <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] truncate">{email}</p>
          <p className="text-xs text-[#0F5C4C] dark:text-[#5FD1B6] mt-1 font-medium">
            Currency: Indian Rupee (₹)
          </p>
        </div>
      </div>

      {/* Install App PWA Card (auto-hidden inside installed PWA / APK) */}
      <PWAInstallButton variant="card" />

      {/* Personal Google Drive Storage & Sync */}
      <section className="bg-white dark:bg-[#192320] rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#0F5C4C]/10 dark:bg-[#5FD1B6]/15 text-[#0F5C4C] dark:text-[#5FD1B6] flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#1A2421] dark:text-[#F4F1EA]">
                Personal Google Drive storage
              </h2>
              <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] mt-0.5 leading-relaxed">
                All your lists, trips, bills, price history, and receipt photos stay privately in your own 15 GB <strong>Google Drive &rarr; &ldquo;Shopping Hisab&rdquo;</strong> folder using <code>drive.file</code> access only, paired with instant offline storage on this phone.
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[#FAF6F0] dark:bg-[#151E1B] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-[#5C6B66] dark:text-[#A3B3AE]">
              Storage status
            </p>
            {isGuestMode ? (
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="pending" label="Device only (Free Offline)" />
                <span className="text-xs text-[#5C6B66] dark:text-[#A3B3AE]">
                  Connect Google Drive anytime to back up &amp; sync
                </span>
              </div>
            ) : driveConnected && !driveTokenExpired ? (
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="completed" label="Drive Sync Active" />
                {linkedEmail && <span className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] truncate">{linkedEmail}</span>}
              </div>
            ) : driveTokenExpired || linkedEmail ? (
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="pending" label="Reconnect Drive needed" iconVariant="alert" />
                {linkedEmail && <span className="text-xs text-[#5C6B66] dark:text-[#A3B3AE] truncate">{linkedEmail}</span>}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="not_started" label="Saved on this device" />
                <span className="text-xs text-[#5C6B66] dark:text-[#A3B3AE]">Connect Drive to enable cloud backup</span>
              </div>
            )}
            {!isGuestMode && (
              <p className="text-[11px] text-[#5C6B66] dark:text-[#98A8A2]">
                {driveSyncBusy
                  ? 'Syncing shopping-hisab-data.json to your Google Drive…'
                  : driveLastSyncMs > 0
                  ? `Last synced: ${new Date(driveLastSyncMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${pendingDriveSync ? ' · Saving latest changes…' : ''}`
                  : profile?.driveFolderId
                  ? 'Private folder ready inside your Google Drive (`shopping-hisab-data.json`)'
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
                className="min-h-[44px] px-5 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {driveBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <HardDrive className="w-4 h-4" />}
                Sign in &amp; Sync to Google Drive
              </button>
            ) : driveConnected && !driveTokenExpired ? (
              <>
                {onSyncDriveNow && (
                  <button
                    type="button"
                    disabled={driveBusy || driveSyncBusy}
                    onClick={() => void onSyncDriveNow()}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {driveSyncBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
                    Sync now
                  </button>
                )}
                {onRestoreFromDrive && (
                  <button
                    type="button"
                    disabled={driveBusy || driveSyncBusy}
                    onClick={() => void onRestoreFromDrive()}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#24322E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CloudDownload className="w-3.5 h-3.5" />
                    Restore
                  </button>
                )}
                <button
                  type="button"
                  disabled={driveBusy}
                  onClick={() => void onConnectDrive()}
                  className="min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#24322E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {driveBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Reconnect
                </button>
                <button
                  type="button"
                  disabled={driveBusy}
                  onClick={() => setConfirmDisconnect(true)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#D95D1A]/10 text-[#9B3E0E] dark:text-[#FFB48C] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                className="min-h-[44px] px-5 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {driveBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <HardDrive className="w-4 h-4" />}
                {driveTokenExpired || linkedEmail ? 'Reconnect Google Drive' : 'Connect Google Drive'}
              </button>
            )}
          </div>
        </div>

        {driveError && (
          <div role="alert" className="rounded-xl bg-[#D95D1A]/10 text-[#9B3E0E] dark:text-[#FFB48C] p-3 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{driveError}</span>
          </div>
        )}

        {confirmDisconnect && (
          <div className="rounded-2xl border border-[#D95D1A]/40 bg-[#D95D1A]/8 p-4 space-y-3">
            <p className="text-xs text-[#1A2421] dark:text-[#F4F1EA] leading-relaxed">
              Disconnect Google Drive from Shopping Hisab? Existing bills and data already saved inside your personal Drive will <strong>not</strong> be deleted. New edits will be stored on this device until you reconnect.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  setConfirmDisconnect(false);
                  await onDisconnectDrive();
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#D95D1A] text-white text-xs font-semibold cursor-pointer"
              >
                Yes, disconnect
              </button>
              <button
                type="button"
                onClick={() => setConfirmDisconnect(false)}
                className="min-h-[40px] px-4 rounded-xl bg-white dark:bg-[#24322E] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Location & Market Settings */}
      <form onSubmit={handleSaveLocation} className="bg-white dark:bg-[#192320] rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="w-5 h-5 text-[#0F5C4C] dark:text-[#5FD1B6]" />
            <h2 className="text-base font-bold text-[#1A2421] dark:text-[#F4F1EA]">
              Location &amp; local market
            </h2>
            {geoPerm === 'granted' && <StatusBadge tone="completed" label="Location allowed" />}
            {geoPerm === 'denied' && <StatusBadge tone="error" label="Permission blocked" />}
            {geoPerm === 'insecure' && <StatusBadge tone="error" label="HTTPS required" />}
            {geoPerm === 'unsupported' && <StatusBadge tone="not_started" label="Manual only" />}
          </div>
          <button
            type="button"
            disabled={gpsBusy}
            onClick={() => void handleDetectLocation()}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-xs font-semibold text-[#0F5C4C] dark:text-[#5FD1B6] inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer disabled:opacity-50"
          >
            {gpsBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crosshair className="w-3.5 h-3.5" />}
            {geoPerm === 'denied' ? 'Retry location permission' : 'Use current area (optional)'}
          </button>
        </div>

        <p className="text-xs text-[#5C6B66] dark:text-[#A3B3AE]">
          Used to tailor Google Shopping links, regional price comparisons, and your saved local shop quotes.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">State / UT</label>
            <select
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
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
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">District / City</label>
            <input
              type="text"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              placeholder="e.g. Bengaluru Urban / Pune"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">
              Locality or nearest market <span className="text-[#E05A16]">*</span>
            </label>
            <input
              type="text"
              value={locality}
              onChange={(e) => setLocality(e.target.value)}
              placeholder="e.g. Indiranagar / Kothrud"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">
              PIN code (6 digits) <span className="text-[#E05A16]">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={postalCode}
                onChange={(e) => handlePinChange(e.target.value)}
                placeholder="e.g. 560038"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums text-[#1A2421] dark:text-[#F4F1EA]"
              />
              {pinBusy && (
                <Loader2 className="w-4 h-4 animate-spin text-[#0F5C4C] absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Preferred nearby market / supermarket</label>
            <input
              type="text"
              value={preferredMarket}
              onChange={(e) => setPreferredMarket(e.target.value)}
              placeholder="e.g. DMart Ready, Reliance Smart, Local Subzi Mandi"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            />
          </div>
        </div>

        {(locError || locGuidance) && (
          <div role="alert" className="text-xs text-amber-950 dark:text-amber-100 bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/30 rounded-xl p-3 space-y-1">
            {locError && <p className="font-bold">{locError}</p>}
            {locGuidance && <p className="leading-relaxed">{locGuidance}</p>}
          </div>
        )}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={savingLoc}
            className="min-h-[44px] px-5 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {savingLoc ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Save location
          </button>
          {locNotice && (
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
              <Check className="w-4 h-4" />
              {locNotice}
            </span>
          )}
        </div>
      </form>

      {/* Preferences Form */}
      <form onSubmit={handleSave} className="bg-white dark:bg-[#192320] rounded-3xl p-6 shadow-sm space-y-4">
        <h2 className="text-base font-bold text-[#1A2421] dark:text-[#F4F1EA]">
          Household preferences
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Display name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Monthly budget (₹)</label>
            <input
              type="number"
              min="0"
              step="100"
              value={monthlyBudget}
              onChange={(e) => setMonthlyBudget(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums text-[#1A2421] dark:text-[#F4F1EA]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Default shop <span className="font-normal">(Optional)</span></label>
            <input
              type="text"
              value={defaultShop}
              onChange={(e) => setDefaultShop(e.target.value)}
              placeholder="e.g. Local Kirana / DMart"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Phone number <span className="font-normal">(Optional)</span></label>
            <input
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit mobile number"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm tabular-nums text-[#1A2421] dark:text-[#F4F1EA]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Additional profile note <span className="font-normal">(Optional)</span></label>
            <input
              type="text"
              value={profileNote}
              onChange={(e) => setProfileNote(e.target.value)}
              placeholder="e.g. Family of 4, monthly bulk shopper"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Unit preference</label>
            <select
              value={preferredUnits}
              onChange={(e) => setPreferredUnits(e.target.value as 'metric' | 'household')}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            >
              <option value="metric">Metric (kg, g, litre, ml)</option>
              <option value="household">Household (packet, dozen, bundle)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'en' | 'hi-en')}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            >
              <option value="en">English</option>
              <option value="hi-en">English + Hinglish item hints</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5C6B66] mb-1">Theme</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as ThemePreference)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#FAF6F0] dark:bg-[#151E1B] text-sm text-[#1A2421] dark:text-[#F4F1EA]"
            >
              <option value="light">Light (warm cream)</option>
              <option value="dark">Dark</option>
              <option value="system">System default</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[46px] px-6 rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Save preferences
          </button>
          {savedNotice && (
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
              <Check className="w-4 h-4" />
              Saved
            </span>
          )}
        </div>
      </form>

      {/* Data export */}
      <div className="bg-white dark:bg-[#192320] rounded-3xl p-6 shadow-sm space-y-3">
        <h2 className="text-base font-bold">Export your shopping data</h2>
        <p className="text-xs text-[#5C6B66]">
          Download all {completedSessions.length} completed trips and purchased items anytime.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={exporting || completedSessions.length === 0}
            onClick={() => void handleExportAll('csv')}
            className="min-h-[44px] px-4 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={exporting || completedSessions.length === 0}
            onClick={() => void handleExportAll('pdf')}
            className="min-h-[44px] px-4 rounded-xl bg-[#FAF6F0] dark:bg-[#24322E] text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Privacy & Sign out */}
      <div className="bg-white dark:bg-[#192320] rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#0F5C4C] dark:text-[#5FD1B6] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-bold">Privacy policy &amp; account isolation</h2>
            <p className="text-xs text-[#5C6B66] mt-1 leading-relaxed">
              Every list, shopping trip, bill, local quote, and price history entry belongs strictly to you inside your device and your private Google Drive (`drive.file` access only). No shared quota limits apply.
            </p>
            {onOpenLegal && (
              <div className="flex flex-wrap gap-3 mt-2 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="font-semibold text-[#0F5C4C] dark:text-[#5FD1B6] underline cursor-pointer"
                >
                  Read Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  className="font-semibold text-[#0F5C4C] dark:text-[#5FD1B6] underline cursor-pointer"
                >
                  Terms of Use
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {!isGuestMode && onSwitchAccount && (
            <button
              type="button"
              disabled={authSwitching}
              onClick={onSwitchAccount}
              className="min-h-[46px] px-5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-400/30 text-blue-900 dark:text-blue-200 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {authSwitching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
              Switch Google Account
            </button>
          )}
          <button
            type="button"
            disabled={authSwitching}
            onClick={onSignOut}
            className="min-h-[46px] px-5 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-500/15 dark:hover:bg-red-500/25 border border-red-200 dark:border-red-400/30 text-red-800 dark:text-red-200 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <LogOut className="w-4 h-4" />
            {isGuestMode ? 'Back to welcome screen' : 'Sign out'}
          </button>
        </div>
      </div>
    </div>
  );
};
