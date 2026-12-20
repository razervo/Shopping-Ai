import React, { useEffect, useState } from 'react';
import { MapPin, Loader2, HardDrive, ArrowRight, Check, AlertTriangle, Crosshair } from 'lucide-react';
import type { UserProfile } from '../types';
import { lookupIndianPincode } from '../lib/pincode';
import { validateProfileLocation } from '../lib/validation';
import {
  queryGeolocationPermission,
  requestCurrentLocation,
  type GeoPermissionStatus,
} from '../lib/location';

interface ProfileSetupViewProps {
  profile: UserProfile | null;
  email: string;
  driveConnected: boolean;
  driveBusy: boolean;
  onConnectDrive: () => Promise<void>;
  onCompleteSetup: (patch: {
    displayName: string;
    postalCode: string;
    locality: string;
    state: string;
    district: string;
    phone?: string;
    profileNote?: string;
  }) => Promise<void>;
}

export const ProfileSetupView: React.FC<ProfileSetupViewProps> = ({
  profile,
  email,
  driveConnected,
  driveBusy,
  onConnectDrive,
  onCompleteSetup,
}) => {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [postalCode, setPostalCode] = useState(profile?.postalCode || '');
  const [locality, setLocality] = useState(profile?.locality || '');
  const [stateName, setStateName] = useState(profile?.state || '');
  const [district, setDistrict] = useState(profile?.district || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [profileNote, setProfileNote] = useState(profile?.profileNote || '');
  const [postOffices, setPostOffices] = useState<string[]>([]);

  const [pinBusy, setPinBusy] = useState(false);
  const [pinHint, setPinHint] = useState<string | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [geoPerm, setGeoPerm] = useState<GeoPermissionStatus | null>(null);
  const [gpsGuidance, setGpsGuidance] = useState<string | null>(null);
  const [gpsInfo, setGpsInfo] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    void queryGeolocationPermission().then(setGeoPerm);
  }, []);

  useEffect(() => {
    const clean = postalCode.replace(/\D/g, '');
    if (clean.length !== 6) {
      setPostOffices([]);
      setPinHint(null);
      return;
    }
    let cancelled = false;
    setPinBusy(true);
    setPinHint(null);
    void lookupIndianPincode(clean).then((res) => {
      if (cancelled) return;
      setPinBusy(false);
      if (res) {
        if (res.state) setStateName(res.state);
        if (res.district) setDistrict(res.district);
        setPostOffices(res.postOffices);
        setPinHint(`Found ${res.district}, ${res.state}`);
      } else {
        setPinHint('Could not auto-fill State & District. You can still type them below.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [postalCode]);

  const validation = validateProfileLocation({ postalCode, locality, phone });
  const showError = (field: string) => (submitAttempted || touched[field]) && validation.errors[field];

  const handleUseGps = async () => {
    setSaveError(null);
    setGpsGuidance(null);
    setGpsInfo(null);
    setGpsBusy(true);
    try {
      const result = await requestCurrentLocation();
      void queryGeolocationPermission().then(setGeoPerm);
      if (!result.ok) {
        setSaveError(result.error.message);
        setGpsGuidance(result.error.guidance);
        return;
      }
      const d = result.data;
      if (d.postalCode) setPostalCode(d.postalCode);
      if (d.locality) setLocality(d.locality);
      if (d.state) setStateName(d.state);
      if (d.district) setDistrict(d.district);
      if (d.lookupFailed) {
        setSaveError('Location coordinates were detected, but area name lookup failed.');
        setGpsGuidance('Please type your 6-digit PIN code and locality manually below.');
      } else {
        setGpsInfo(
          `Detected location (±${d.accuracyMeters} m). Review the fields below before saving.`,
        );
      }
    } finally {
      setGpsBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setSaveError(null);
    if (!validation.valid) return;

    setSaving(true);
    try {
      await onCompleteSetup({
        displayName: displayName.trim() || profile?.displayName || 'Household',
        postalCode: postalCode.replace(/\D/g, '').slice(0, 6),
        locality: locality.trim(),
        state: stateName.trim(),
        district: district.trim(),
        phone: phone.trim(),
        profileNote: profileNote.trim(),
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save your setup. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#F3F6FA] px-4 py-8 sm:py-12">
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <img
            src="/src/assets/images/shopping_hisab_mark_1797657753377.jpg"
            alt="Shopping Hisab"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover"
          />
          <div>
            <p className="text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6]">
              One-time setup
            </p>
            <h1 className="text-xl font-extrabold tracking-tight">
              Set your shopping location
            </h1>
          </div>
        </div>

        <p className="text-sm text-[#5B6472] dark:text-[#9CA7B5] leading-relaxed">
          Enter your 6-digit PIN code and locality once so grocery price comparisons match your area. You can change this anytime in Profile.
        </p>

        <form onSubmit={handleSubmit} noValidate className="super-card rounded-3xl p-6 space-y-5">
          {/* Prefilled account summary */}
          <div className="flex items-center gap-3 pb-4 border-b border-[#111827]/7 dark:border-white/8">
            {profile?.photoURL ? (
              <img
                src={profile.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-[#0A5C48] text-white font-bold flex items-center justify-center shrink-0">
                {(displayName || email || 'H').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{displayName || 'Household Member'}</p>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] truncate">{email}</p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#0A5C48] dark:text-[#5FD1B6]" />
                Location details
              </span>
              <button
                type="button"
                disabled={gpsBusy}
                onClick={() => void handleUseGps()}
                className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {gpsBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crosshair className="w-3.5 h-3.5" />}
                {geoPerm === 'denied' ? 'Retry location' : 'Auto-detect'}
              </button>
            </div>
            {gpsInfo && (
              <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-400/25 rounded-xl px-3 py-2">
                {gpsInfo}
              </p>
            )}
            {gpsGuidance && (
              <p className="text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 rounded-xl px-3 py-2 leading-relaxed">
                {gpsGuidance}
              </p>
            )}
          </div>

          <div className="space-y-4">
            {/* Required: PIN Code */}
            <div>
              <label htmlFor="setup-pin" className="block text-xs font-semibold text-[#111827] dark:text-[#E5EBF3] mb-1.5">
                PIN code <span className="text-[#E05A16]">*</span>
              </label>
              <div className="relative">
                <input
                  id="setup-pin"
                  type="text"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={6}
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  onBlur={() => setTouched((t) => ({ ...t, postalCode: true }))}
                  placeholder="6-digit Indian PIN (e.g. 560038)"
                  className={`w-full min-h-[48px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-base font-semibold tabular-nums text-[#111827] dark:text-[#F3F6FA] border focus:outline-none ${
                    showError('postalCode')
                      ? 'border-[#E05A16]'
                      : 'border-transparent focus:border-[#0A5C48]'
                  }`}
                />
                {pinBusy && (
                  <Loader2 className="w-4 h-4 animate-spin text-[#0A5C48] absolute right-3.5 top-1/2 -translate-y-1/2" />
                )}
              </div>
              {showError('postalCode') ? (
                <p role="alert" className="text-xs text-[#C24A0E] dark:text-[#FFB48C] mt-1.5">
                  {validation.errors.postalCode}
                </p>
              ) : pinHint ? (
                <p className="text-xs text-[#0A5C48] dark:text-[#5FD1B6] mt-1.5 inline-flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  {pinHint}
                </p>
              ) : null}
            </div>

            {/* Auto-resolved State & District */}
            {(stateName || district || pinHint) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="setup-state" className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                    State (auto-filled)
                  </label>
                  <input
                    id="setup-state"
                    type="text"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    placeholder="State"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                  />
                </div>
                <div>
                  <label htmlFor="setup-district" className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                    District (auto-filled)
                  </label>
                  <input
                    id="setup-district"
                    type="text"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="District"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                  />
                </div>
              </div>
            )}

            {/* Required: Locality / nearest market */}
            <div>
              <label htmlFor="setup-locality" className="block text-xs font-semibold text-[#111827] dark:text-[#E5EBF3] mb-1.5">
                Locality or nearest market <span className="text-[#E05A16]">*</span>
              </label>
              <input
                id="setup-locality"
                type="text"
                list="setup-po-list"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, locality: true }))}
                placeholder="e.g. Indiranagar, Kothrud, Sector 18"
                className={`w-full min-h-[48px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA] border focus:outline-none ${
                  showError('locality')
                    ? 'border-[#E05A16]'
                    : 'border-transparent focus:border-[#0A5C48]'
                }`}
              />
              {postOffices.length > 0 && (
                <datalist id="setup-po-list">
                  {postOffices.map((po) => (
                    <option key={po} value={po} />
                  ))}
                </datalist>
              )}
              {showError('locality') && (
                <p role="alert" className="text-xs text-[#C24A0E] dark:text-[#FFB48C] mt-1.5">
                  {validation.errors.locality}
                </p>
              )}
            </div>

            {/* Optional fields */}
            <div className="pt-3 border-t border-[#111827]/7 dark:border-white/8 space-y-4">
              <div>
                <label htmlFor="setup-name" className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Display name <span className="font-normal">(Optional)</span>
                </label>
                <input
                  id="setup-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
              <div>
                <label htmlFor="setup-phone" className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Phone number <span className="font-normal">(Optional)</span>
                </label>
                <input
                  id="setup-phone"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  onBlur={() => setTouched((t) => ({ ...t, phone: true }))}
                  placeholder="10-digit mobile number"
                  className={`w-full min-h-[44px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm tabular-nums text-[#111827] dark:text-[#F3F6FA] border focus:outline-none ${
                    showError('phone')
                      ? 'border-[#E05A16]'
                      : 'border-transparent focus:border-[#0A5C48]'
                  }`}
                />
                {showError('phone') && (
                  <p role="alert" className="text-xs text-[#C24A0E] dark:text-[#FFB48C] mt-1">
                    {validation.errors.phone}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="setup-note" className="block text-xs font-semibold text-[#5B6472] dark:text-[#9CA7B5] mb-1">
                  Additional household note <span className="font-normal">(Optional)</span>
                </label>
                <input
                  id="setup-note"
                  type="text"
                  value={profileNote}
                  onChange={(e) => setProfileNote(e.target.value)}
                  placeholder="e.g. Family of 4, prefer organic dals"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-sm text-[#111827] dark:text-[#F3F6FA]"
                />
              </div>
            </div>
          </div>

          {saveError && (
            <div role="alert" className="rounded-xl bg-[#E05A16]/10 text-[#C24A0E] dark:text-[#FFB48C] p-3 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{saveError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[50px] px-6 rounded-xl bg-[#0A5C48] hover:bg-[#074335] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Save &amp; Continue
            {!saving && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>

        {/* Optional Google Drive card — clearly not forced during setup */}
        <section className="super-card rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0A5C48]/10 text-[#0A5C48] dark:text-[#5FD1B6] flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold">Google Drive <span className="text-xs font-normal text-[#5B6472]">(Optional)</span></p>
              <p className="text-xs text-[#5B6472] dark:text-[#9CA7B5] mt-0.5 leading-relaxed">
                Connect your Google Drive to save your grocery bills privately in your own account.
              </p>
            </div>
          </div>
          {driveConnected ? (
            <span className="text-xs font-bold text-[#0A5C48] dark:text-[#5FD1B6] inline-flex items-center gap-1 shrink-0">
              <Check className="w-4 h-4" />
              Connected
            </span>
          ) : (
            <button
              type="button"
              disabled={driveBusy}
              onClick={() => void onConnectDrive()}
              className="min-h-[42px] px-4 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs font-semibold text-[#0A5C48] dark:text-[#5FD1B6] shrink-0 cursor-pointer disabled:opacity-50"
            >
              {driveBusy ? 'Connecting…' : 'Connect Drive'}
            </button>
          )}
        </section>
      </div>
    </div>
  );
};
