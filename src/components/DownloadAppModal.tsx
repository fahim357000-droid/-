import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Share,
  Smartphone,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import type { Lang } from '../i18n/translations.ts';
import type { DevicePlatform } from '../hooks/usePWAInstall.ts';
import type { AppSettings } from '../types/tv.ts';

interface DownloadAppModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  isInstallable: boolean;
  isInstalled: boolean;
  detectedPlatform: DevicePlatform;
  initialPlatform?: DevicePlatform | null;
  appSettings?: AppSettings | null;
  onInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

interface PlatformTheme {
  id: DevicePlatform;
  titleBn: string;
  titleEn: string;
  subBn: string;
  subEn: string;
  realBtnBn: string;
  realBtnEn: string;
  cardBg: string;
  activeTab: string;
  inactiveTab: string;
  iconBox: string;
  ctaBtn: string;
  stepBadge: string;
  accentText: string;
}

const PLATFORMS: PlatformTheme[] = [
  {
    id: 'android',
    titleBn: 'Android মোবাইল',
    titleEn: 'Android Mobile',
    subBn: 'ফোন ও ট্যাবলেট',
    subEn: 'Phones & Tablets',
    realBtnBn: 'ডাউনলোড করুন Android অ্যাপ (.apk)',
    realBtnEn: 'Download Android App (.apk)',
    cardBg: 'from-emerald-500/20 via-teal-500/12 to-[#13262A] border-emerald-400/50',
    activeTab:
      'bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 border-emerald-200 shadow-lg shadow-emerald-500/30',
    inactiveTab:
      'bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-100 border-emerald-400/35',
    iconBox: 'bg-emerald-400/20 text-emerald-300 border-emerald-300/40',
    ctaBtn:
      'bg-gradient-to-r from-emerald-400 via-emerald-500 to-teal-500 hover:from-emerald-300 hover:to-teal-400 text-slate-950 shadow-lg shadow-emerald-500/30',
    stepBadge: 'bg-emerald-400 text-slate-950',
    accentText: 'text-emerald-300',
  },
  {
    id: 'tv',
    titleBn: 'Android টিভি',
    titleEn: 'Android TV',
    subBn: 'Android ও Smart TV',
    subEn: 'Android & Smart TV',
    realBtnBn: 'ডাউনলোড করুন Android TV অ্যাপ (.apk)',
    realBtnEn: 'Download Android TV App (.apk)',
    cardBg: 'from-violet-500/22 via-purple-500/12 to-[#1F1836] border-violet-400/50',
    activeTab:
      'bg-gradient-to-br from-violet-400 to-purple-500 text-slate-950 border-violet-200 shadow-lg shadow-violet-500/30',
    inactiveTab:
      'bg-violet-500/12 hover:bg-violet-500/22 text-violet-100 border-violet-400/35',
    iconBox: 'bg-violet-400/20 text-violet-200 border-violet-300/40',
    ctaBtn:
      'bg-gradient-to-r from-violet-400 via-purple-400 to-fuchsia-400 hover:from-violet-300 hover:to-fuchsia-300 text-slate-950 shadow-lg shadow-violet-500/30',
    stepBadge: 'bg-violet-400 text-slate-950',
    accentText: 'text-violet-300',
  },
  {
    id: 'pc',
    titleBn: 'ল্যাপটপ / পিসি',
    titleEn: 'Laptop / PC',
    subBn: 'Windows ও Mac',
    subEn: 'Windows & Mac',
    realBtnBn: 'ডাউনলোড করুন Windows / PC অ্যাপ',
    realBtnEn: 'Download Windows / PC App',
    cardBg: 'from-sky-500/22 via-blue-500/12 to-[#122238] border-sky-400/50',
    activeTab:
      'bg-gradient-to-br from-sky-400 to-blue-500 text-slate-950 border-sky-200 shadow-lg shadow-sky-500/30',
    inactiveTab:
      'bg-sky-500/12 hover:bg-sky-500/22 text-sky-100 border-sky-400/35',
    iconBox: 'bg-sky-400/20 text-sky-200 border-sky-300/40',
    ctaBtn:
      'bg-gradient-to-r from-sky-400 via-cyan-400 to-blue-500 hover:from-sky-300 hover:to-blue-400 text-slate-950 shadow-lg shadow-sky-500/30',
    stepBadge: 'bg-sky-400 text-slate-950',
    accentText: 'text-sky-300',
  },
  {
    id: 'ios',
    titleBn: 'iPhone',
    titleEn: 'iPhone',
    subBn: 'iPhone ও iPad',
    subEn: 'iPhone & iPad',
    realBtnBn: 'iPhone অ্যাপ ইনস্টল / খুলুন',
    realBtnEn: 'Open / Install iPhone App',
    cardBg: 'from-rose-500/22 via-pink-500/12 to-[#2B1726] border-rose-400/50',
    activeTab:
      'bg-gradient-to-br from-rose-400 to-pink-500 text-slate-950 border-rose-200 shadow-lg shadow-rose-500/30',
    inactiveTab:
      'bg-rose-500/12 hover:bg-rose-500/22 text-rose-100 border-rose-400/35',
    iconBox: 'bg-rose-400/20 text-rose-200 border-rose-300/40',
    ctaBtn:
      'bg-gradient-to-r from-rose-400 via-pink-400 to-fuchsia-400 hover:from-rose-300 hover:to-pink-300 text-slate-950 shadow-lg shadow-rose-500/30',
    stepBadge: 'bg-rose-400 text-slate-950',
    accentText: 'text-rose-300',
  },
];

function PlatformIcon({ id, className }: { id: DevicePlatform; className?: string }) {
  if (id === 'pc') return <Laptop className={className} />;
  if (id === 'tv') return <Tv className={className} />;
  return <Smartphone className={className} />;
}

export function DownloadAppModal({
  open,
  onClose,
  lang,
  isInstallable,
  isInstalled,
  detectedPlatform,
  initialPlatform,
  appSettings,
  onInstall,
}: DownloadAppModalProps) {
  const [activeTab, setActiveTab] = useState<DevicePlatform>(initialPlatform ?? detectedPlatform);
  const [installing, setInstalling] = useState(false);
  const [installFeedback, setInstallFeedback] = useState<'accepted' | 'dismissed' | 'unavailable' | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (open) {
      setActiveTab(initialPlatform ?? detectedPlatform);
      setInstallFeedback(null);
      setCopiedUrl(false);
    }
  }, [open, detectedPlatform, initialPlatform]);

  if (!open) return null;

  const isBn = lang === 'bn';
  const current = PLATFORMS.find((p) => p.id === activeTab) ?? PLATFORMS[0];
  const appOriginUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const realInstallerUrl =
    current.id === 'android'
      ? appSettings?.androidApkUrl || ''
      : current.id === 'tv'
        ? appSettings?.androidTvApkUrl || ''
        : current.id === 'pc'
          ? appSettings?.windowsExeUrl || ''
          : appSettings?.iosAppUrl || '';

  const handleDirectInstall = async () => {
    setInstalling(true);
    setInstallFeedback(null);
    try {
      const outcome = await onInstall();
      setInstallFeedback(outcome);
    } finally {
      setInstalling(false);
    }
  };

  const handleCopyAppUrl = async () => {
    if (!appOriginUrl) return;
    try {
      await navigator.clipboard.writeText(appOriginUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const stepsByPlatform: Record<DevicePlatform, string[]> = isBn
    ? {
        android: [
          'এই অ্যাপের সরাসরি লিংকটি আপনার Android মোবাইলের Google Chrome ব্রাউজারে খুলুন।',
          'উপরের সবুজ "এখনই অ্যাপ ইনস্টল করুন" বাটনে চাপ দিন — অথবা Chrome-এর ডান কোণার (⋮) মেনুতে ক্লিক করুন।',
          '"Install app" সিলেক্ট করলেই আসল ফুলস্ক্রিন অ্যাপ আইকন আপনার ফোনে ইনস্টল হয়ে যাবে (কোনো .html ফাইল নয়)।',
        ],
        tv: [
          'আপনার Android TV বা Smart TV-তে Google Chrome অথবা TV Bro ব্রাউজার ওপেন করুন।',
          'অ্যাপটির সরাসরি লিংক লিখে চালু করুন এবং মেনু থেকে "Install app" বা "Add to Home Screen" সিলেক্ট করুন।',
          'রিমোট থেকে ১ ক্লিকেই ফুলস্ক্রিনে সব লাইভ টিভি চ্যানেল চলবে। (এডমিন চাইলে প্রকৃত .apk লিংকও যুক্ত করতে পারবেন।)',
        ],
        pc: [
          'কম্পিউটার বা ল্যাপটপে Google Chrome অথবা Microsoft Edge ব্রাউজারে অ্যাপটি খুলুন।',
          'Address Bar-এর ডান পাশের ইনস্টল (Install App) আইকনে অথবা উপরের বাটনে ক্লিক করুন।',
          'Desktop ও Start Menu-তে 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 আলাদা সফটওয়্যার হিসেবে ইনস্টল হয়ে যাবে।',
        ],
        ios: [
          'iPhone বা iPad-এ Apple Safari ব্রাউজারে এই অ্যাপটির সরাসরি লিংক খুলুন।',
          'নিচের Share বাটনে ট্যাপ করুন।',
          'স্ক্রল করে "Add to Home Screen" সিলেক্ট করে উপরে "Add" চাপলেই ফুলস্ক্রিন অ্যাপ ইনস্টল হয়ে যাবে।',
        ],
      }
    : {
        android: [
          'Open the direct app URL in Google Chrome on your Android phone.',
          'Tap the green Install button above — or open Chrome menu (⋮).',
          'Tap "Install app" to install the full-screen native-style app directly on your phone (no .html file).',
        ],
        tv: [
          'Open Google Chrome or TV Bro on your Android TV / Smart TV.',
          'Open the direct app URL and choose "Install app" or "Add to Home Screen" from the menu.',
          'Launch full-screen Live TV anytime with one click from your remote.',
        ],
        pc: [
          'Open this app in Google Chrome or Microsoft Edge on your PC or laptop.',
          'Click the Install icon inside the address bar or use the Install button above.',
          '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 installs as a standalone desktop window on your PC.',
        ],
        ios: [
          'Open the direct app URL in Safari on your iPhone or iPad.',
          'Tap the Share button in the Safari toolbar.',
          'Scroll down, tap "Add to Home Screen", then tap "Add" to install the full-screen app.',
        ],
      };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2.5 sm:p-4 pt-3 bg-slate-950/80 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-app-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col bg-gradient-to-b from-[#1B2640] via-[#152038] to-[#111827] border border-white/20 rounded-2xl shadow-2xl overflow-hidden sm:my-auto">
        {/* Vibrant 4-Color Accent Bar */}
        <div className="h-2 w-full flex shrink-0">
          <div className="flex-1 bg-emerald-400" />
          <div className="flex-1 bg-violet-400" />
          <div className="flex-1 bg-sky-400" />
          <div className="flex-1 bg-rose-400" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-6 pt-4 sm:pt-5 pb-4 border-b border-white/15 flex items-start justify-between gap-3 shrink-0 bg-white/[0.04]">
          <div className="flex items-start gap-3.5 min-w-0">
            <img
              src={appSettings?.brandLogoUrl || '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg'}
              alt={appSettings?.brandName || '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥'}
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover border-2 border-amber-400/70 shadow-lg shrink-0"
            />
            <div className="min-w-0">
              <h2
                id="download-app-modal-title"
                className="font-display text-xl sm:text-2xl font-bold text-white leading-tight"
              >
                {isBn ? 'অ্যাপ ইনস্টল ও ডাউনলোড' : 'Install & Download App'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 text-slate-200 hover:text-white hover:bg-white/20 transition-colors shrink-0"
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5">
          {/* Already Installed Notice */}
          {(isInstalled || installFeedback === 'accepted') && (
            <div className="px-4 py-3.5 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-sm text-emerald-100 flex items-center gap-2.5 font-medium">
              <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
              <span>
                {isBn
                  ? 'অ্যাপটি ইতিমধ্যেই আপনার ডিভাইসে ইনস্টল করা আছে! হোম স্ক্রিন আইকন থেকে সরাসরি চালু করুন।'
                  : 'The app is already installed on this device! Launch it from your home screen.'}
              </span>
            </div>
          )}

          {/* Device Selector */}
          <div>
            <p className="text-sm sm:text-base font-bold text-white mb-2.5 flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-400 text-slate-950 text-xs font-extrabold">
                {isBn ? '১' : '1'}
              </span>
              <span>{isBn ? 'আপনার ডিভাইস নির্বাচন করুন' : 'Choose Your Device'}</span>
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {PLATFORMS.map((p) => {
                const active = activeTab === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(p.id);
                      setInstallFeedback(null);
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 px-3 py-3.5 rounded-2xl border-2 transition-all text-center ${
                      active ? p.activeTab : p.inactiveTab
                    }`}
                  >
                    <PlatformIcon id={p.id} className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
                    <span className="text-sm sm:text-[15px] font-bold leading-tight">
                      {isBn ? p.titleBn : p.titleEn}
                    </span>
                    <span
                      className={`text-[11px] sm:text-xs leading-tight ${
                        active ? 'text-slate-900/80 font-semibold' : 'text-slate-300'
                      }`}
                    >
                      {isBn ? p.subBn : p.subEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Platform Action Card */}
          <div className={`rounded-2xl bg-gradient-to-br border-2 p-4 sm:p-5 space-y-4 shadow-xl ${current.cardBg}`}>
            <div className="flex items-center gap-3">
              <div className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${current.iconBox}`}>
                <PlatformIcon id={current.id} className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-lg sm:text-xl font-bold text-white leading-tight">
                  {isBn ? `${current.titleBn} অ্যাপ ইনস্টল` : `Install on ${current.titleEn}`}
                </h3>
                <p className={`text-xs sm:text-sm font-semibold mt-0.5 ${current.accentText}`}>
                  {realInstallerUrl
                    ? isBn
                      ? 'আসল অ্যাপ ইনস্টলার লিংক প্রস্তুত আছে'
                      : 'Direct native installer link available'
                    : isBn
                      ? '১ ক্লিকে সরাসরি Chrome / Safari অ্যাপ ইনস্টল'
                      : 'Direct 1-click Chrome / Safari app install'}
                </p>
              </div>
            </div>

            {/* Real Admin-Configured .apk / .exe / App Store Download Link */}
            {realInstallerUrl && (
              <a
                href={realInstallerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`w-full flex items-center justify-center gap-2.5 py-4 px-5 rounded-xl text-base sm:text-lg font-extrabold transition-all ${current.ctaBtn}`}
              >
                <Download className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                <span>{isBn ? current.realBtnBn : current.realBtnEn}</span>
              </a>
            )}

            {/* Direct 1-Click PWA Install Button */}
            {isInstallable && !isInstalled ? (
              <button
                type="button"
                disabled={installing}
                onClick={() => void handleDirectInstall()}
                className={`w-full flex items-center justify-center gap-2.5 py-4 px-5 rounded-xl text-base sm:text-lg font-extrabold disabled:opacity-60 transition-all ${
                  realInstallerUrl
                    ? 'bg-white/15 hover:bg-white/25 text-white border border-white/25'
                    : current.ctaBtn
                }`}
              >
                <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
                <span>
                  {installing
                    ? isBn
                      ? 'ইনস্টলার খোলা হচ্ছে...'
                      : 'Opening Installer...'
                    : isBn
                      ? `এখনই ${current.titleBn} অ্যাপ ইনস্টল করুন`
                      : `Install ${current.titleEn} App Now`}
                </span>
              </button>
            ) : !realInstallerUrl && current.id !== 'ios' ? (
              <div className="space-y-2.5">
                <a
                  href={appOriginUrl || '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`w-full flex items-center justify-center gap-2.5 py-4 px-5 rounded-xl text-base sm:text-lg font-extrabold transition-all ${current.ctaBtn}`}
                >
                  <ExternalLink className="w-5 h-5 shrink-0" />
                  <span>
                    {isBn
                      ? 'সরাসরি ব্রাউজারে খুলে অ্যাপ ইনস্টল করুন'
                      : 'Open in Full Browser to Install'}
                  </span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyAppUrl()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-sm font-bold text-white transition-colors"
                >
                  {copiedUrl ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4 text-amber-300" />}
                  <span>
                    {copiedUrl
                      ? isBn
                        ? 'অ্যাপ লিংক কপি হয়েছে!'
                        : 'App URL Copied!'
                      : isBn
                        ? 'অ্যাপ লিংক কপি করুন (Chrome-এ পেস্ট করুন)'
                        : 'Copy App Link (Open in Chrome)'}
                  </span>
                </button>
              </div>
            ) : null}

            {/* Clear 1-2-3 Steps */}
            <div className="rounded-xl bg-slate-950/45 border border-white/15 p-4 space-y-3">
              <p className="text-sm sm:text-base font-bold text-white">
                {isBn ? 'সঠিকভাবে ইনস্টল করার নিয়ম' : 'How to Install Properly'}
              </p>
              <ol className="space-y-2.5">
                {stepsByPlatform[current.id].map((step, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm sm:text-[15px] text-slate-100 leading-relaxed">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-extrabold shrink-0 mt-0.5 ${current.stepBadge}`}
                    >
                      {isBn ? ['১', '২', '৩'][idx] : idx + 1}
                    </span>
                    <span className="flex-1">
                      {step}
                      {current.id === 'ios' && idx === 1 && (
                        <Share className="w-4 h-4 text-rose-300 inline ml-1.5 align-text-bottom" />
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          {/* Honest Clear Explanation */}
          <div className="rounded-xl bg-white/[0.06] border border-white/15 px-4 py-3 text-xs sm:text-sm text-slate-200 leading-relaxed">
            {isBn ? (
              <>
                <strong className="text-amber-300">গুরুত্বপূর্ণ তথ্য:</strong> ওয়েব ব্রাউজার থেকে সরাসরি আসল{' '}
                <strong className="text-white">.apk</strong> বা <strong className="text-white">.exe</strong> ফাইল তৈরি
                হয় না — তাই এখান থেকে <span className="font-mono">.html</span> ফাইল ডাউনলোড সরিয়ে দেওয়া হয়েছে। সরাসরি
                Chrome-এ <strong>"Install app"</strong> করলে আসল অ্যাপ হিসেবেই বসবে। আর এডমিন চাইলে{' '}
                <strong>PWABuilder.com</strong> থেকে এই অ্যাপের আসল সাইন করা <span className="font-mono">.apk</span> বানিয়ে
                এডমিন প্যানেল বা AI চ্যাটবটে লিংকটি সেট করে দিলেই সবাই সরাসরি <span className="font-mono">.apk</span> ডাউনলোড
                করতে পারবে!
              </>
            ) : (
              <>
                <strong className="text-amber-300">Note:</strong> Confusing .html downloads have been moved to the Admin
                Panel. Use Chrome's direct <strong>Install app</strong> button above for a real full-screen app, or ask
                the Admin AI Assistant to attach a signed <span className="font-mono">.apk</span> /{' '}
                <span className="font-mono">.exe</span> link (e.g. built free via PWABuilder.com).
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
