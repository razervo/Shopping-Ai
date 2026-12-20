import React from 'react';
import { ShieldCheck, X, HardDrive, Lock, Smartphone } from 'lucide-react';

interface PrivacyTermsModalProps {
  open: boolean;
  initialTab?: 'privacy' | 'terms';
  onClose: () => void;
}

export const PrivacyTermsModal: React.FC<PrivacyTermsModalProps> = ({
  open,
  initialTab = 'privacy',
  onClose,
}) => {
  const [tab, setTab] = React.useState<'privacy' | 'terms'>(initialTab);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Privacy policy and terms"
        className="w-full sm:max-w-xl bg-[#FAF6F0] dark:bg-[#151E1B] rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="sm:hidden w-10 h-1.5 bg-[#1A2421]/15 dark:bg-white/20 rounded-full mx-auto mt-3 shrink-0" />
        <div className="px-5 py-4 flex items-center justify-between border-b border-[#1A2421]/8 dark:border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0F5C4C] dark:text-[#5FD1B6]" />
            <h2 className="text-lg font-bold text-[#1A2421] dark:text-[#F4F1EA]">
              Privacy &amp; Terms
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#5C6B66] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3 flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === 'privacy'
                ? 'bg-[#0F5C4C] text-white'
                : 'bg-white dark:bg-[#1E2A26] text-[#5C6B66] dark:text-[#A3B3AE]'
            }`}
          >
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => setTab('terms')}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === 'terms'
                ? 'bg-[#0F5C4C] text-white'
                : 'bg-white dark:bg-[#1E2A26] text-[#5C6B66] dark:text-[#A3B3AE]'
            }`}
          >
            Terms of Use
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs text-[#1A2421] dark:text-[#E5EBF3] leading-relaxed">
          {tab === 'privacy' ? (
            <>
              <p className="text-[#5C6B66] dark:text-[#A3B3AE]">
                Effective for Shopping Hisab web app, PWA, and Android TWA APK.
              </p>

              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] p-4 space-y-2">
                <p className="font-bold flex items-center gap-2 text-sm">
                  <HardDrive className="w-4 h-4 text-[#0F5C4C] dark:text-[#5FD1B6]" />
                  1. You own your data in your Google Drive &amp; Device
                </p>
                <p>
                  Shopping Hisab stores your shopping lists, price estimates, trips, bills, and receipt photos locally on your device (IndexedDB) and, when signed in with Google, inside your own private <strong>Google Drive &rarr; Shopping Hisab</strong> folder (<code>shopping-hisab-data.json</code> plus uploaded bill images/PDFs).
                </p>
                <p>
                  The app only requests the limited <code>https://www.googleapis.com/auth/drive.file</code> permission, which grants access strictly to the folder and files created by Shopping Hisab—never your other Google Drive files.
                </p>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] p-4 space-y-2">
                <p className="font-bold flex items-center gap-2 text-sm">
                  <Lock className="w-4 h-4 text-[#0F5C4C] dark:text-[#5FD1B6]" />
                  2. Receipt OCR &amp; AI processing
                </p>
                <p>
                  Common Hindi/English text parsing and <code>±₹1</code> bill arithmetic happen directly on your device. Only when you upload a receipt photo/PDF for scanning or request an AI price estimate is that specific image or item list sent transiently to our edge API for extraction without server-side database retention.
                </p>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] p-4 space-y-2">
                <p className="font-bold flex items-center gap-2 text-sm">
                  <Smartphone className="w-4 h-4 text-[#0F5C4C] dark:text-[#5FD1B6]" />
                  3. Location &amp; data deletion
                </p>
                <p>
                  Location (PIN code, locality, or optional GPS) is entered or requested solely on your device to personalize Indian grocery price comparisons. You can disconnect Google Drive, clear local device storage, or delete the <em>Shopping Hisab</em> folder in Google Drive at any time.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] p-4 space-y-2">
                <p className="font-bold text-sm">Personal household budgeting tool</p>
                <p>
                  Shopping Hisab is provided free for personal and household grocery planning, receipt auditing, and expense tracking in INR (₹).
                </p>
              </div>
              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] p-4 space-y-2">
                <p className="font-bold text-sm">Indicative estimates &amp; OCR review</p>
                <p>
                  AI-estimated grocery prices are indicative Indian retail benchmarks only and not live store quotes. Extracted bill line items and quantities should always be reviewed by you before confirming trip totals.
                </p>
              </div>
              <div className="rounded-2xl bg-white dark:bg-[#1E2A26] p-4 space-y-2">
                <p className="font-bold text-sm">Your responsibility for backups</p>
                <p>
                  Because data is stored in your own Google Drive and device browser storage, keeping your Google Drive account connected ensures cross-device sync and backup if you clear browser data or change phones.
                </p>
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 bg-white dark:bg-[#192320] border-t border-[#1A2421]/8 dark:border-white/10 pb-safe shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-xl bg-[#0F5C4C] hover:bg-[#0B463A] text-white text-sm font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
