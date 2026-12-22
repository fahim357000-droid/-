import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  Bot,
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  CreditCard,
  Download,
  ExternalLink,
  FileCode2,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Shield,
  Sparkles,
  Trash2,
  Tv,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { SUBSCRIPTION_PLANS } from '../config/appConfig.ts';
import { TRANSLATIONS, type Lang } from '../i18n/translations.ts';
import type {
  AdminAssistantAction,
  AdminAssistantChatTurn,
  AdminAssistantResponse,
  AdminStats,
  AppSettings,
  AuthSession,
  PaymentRequestRecord,
  SubscriberRecord,
  TrustedDeviceRecord,
} from '../types/tv.ts';
import {
  clearSavedDeviceMac,
  getSavedDeviceMac,
  guessDeviceLabel,
  normalizeMacInput,
  saveDeviceMac,
} from '../utils/deviceId.ts';
import {
  auth,
  formatCloudErrorMessage,
  formatFirebaseAuthError,
  getFreshIdToken,
  isBootstrapAdminEmail,
  isRunningInIframe,
  isVerifiedGoogleUser,
  signInCloudAdmin,
} from '../firebase.ts';
import {
  claimPermanentAdminOwner,
  deleteDeviceFromCloud,
  deleteSubscriberFromCloud,
  fetchAdminAccessState,
  fetchWithRetry,
  isValidAdminEmail,
  isVerifiedCloudAdmin,
  pullFullCloudSnapshot,
  pushSnapshotToCloud,
  saveAdminEmailsToCloud,
  type AdminAccessState,
  type CloudSnapshot,
} from '../utils/cloudSync.ts';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  authSession: AuthSession | null;
  onAdminAuthenticated: (session: AuthSession) => void;
  onRefreshAdminSession?: () => Promise<AuthSession | null>;
  onLogout: () => void;
  appSettings?: AppSettings | null;
  onDataChanged?: (scopes: Array<'admin' | 'catalog' | 'settings'>) => void;
  lang: Lang;
}

interface AiUiMessage extends AdminAssistantChatTurn {
  id: string;
  actions?: AdminAssistantAction[];
  isError?: boolean;
}

function formatDateShort(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function daysRemaining(expiresAt: number): number {
  const diff = expiresAt - Date.now();
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function AdminPanelModal({
  open,
  onClose,
  authSession,
  onAdminAuthenticated,
  onRefreshAdminSession,
  onLogout,
  appSettings,
  onDataChanged,
  lang,
}: AdminPanelModalProps) {
  const t = TRANSLATIONS[lang];
  const isAdmin = authSession?.role === 'admin';

  const [setupRequired, setSetupRequired] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [subscribers, setSubscribers] = useState<SubscriberRecord[]>([]);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceRecord[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequestRecord[]>([]);
  const [actingPaymentId, setActingPaymentId] = useState<string | null>(null);
  const [stats, setStats] = useState<AdminStats>({
    total: 0,
    active: 0,
    expired: 0,
    disabled: 0,
    totalRevenueBdt: 0,
    pendingPayments: 0,
  });
  const [loadingList, setLoadingList] = useState(false);
  const [subSearch, setSubSearch] = useState('');

  // New subscriber form state (TxID removed per owner request)
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPlanId, setNewPlanId] = useState<'1m' | '3m' | '6m' | '1y'>('1m');
  const [newCustomDays, setNewCustomDays] = useState('');
  const [newPaymentMethod, setNewPaymentMethod] = useState('bKash');
  const [newAmount, setNewAmount] = useState('80');
  const [newNote, setNewNote] = useState('');
  const [extendExisting, setExtendExisting] = useState(true);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  // Manual Trusted MAC devices state (zero auto-generated MACs)
  const [newDeviceMac, setNewDeviceMac] = useState('');
  const [newDeviceLabel, setNewDeviceLabel] = useState(() => guessDeviceLabel());
  const [bindThisBrowser, setBindThisBrowser] = useState(false);
  const [boundLocalMac, setBoundLocalMac] = useState<string | null>(() => getSavedDeviceMac());
  const [deviceMsg, setDeviceMsg] = useState<string | null>(null);
  const [deviceMsgIsError, setDeviceMsgIsError] = useState(false);
  const [deviceSubmitting, setDeviceSubmitting] = useState(false);

  // Admin AI Assistant Chatbot state
  const [aiMessages, setAiMessages] = useState<AiUiMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text:
        lang === 'bn'
          ? 'আসসালামু আলাইকুম! আমি আপনার 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 এডমিন AI। আমাকে মেসেজ করে যেকোনো গ্রাহক চালু/বন্ধ, পেমেন্ট অনুমোদন, চ্যানেল উপরে-নিচে, ফ্রি ট্রায়াল সময়, নোটিশ ব্যানার অথবা আসল APK লিংক সেট করতে পারবেন।'
          : 'Hello! I am your 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 Admin AI. Message me to manage subscribers, approve payments, reorder channels, update trial duration, notices, or set real APK download URLs.',
    },
  ]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const aiEndRef = useRef<HTMLDivElement | null>(null);

  // Live App Settings, Software Profile, Theme & APK installer URLs state
  const [settingsForm, setSettingsForm] = useState<AppSettings>({
    trialMinutes: appSettings?.trialMinutes ?? 5,
    announcementEnabled: Boolean(appSettings?.announcementEnabled),
    announcementText: appSettings?.announcementText ?? '',
    maintenanceMode: Boolean(appSettings?.maintenanceMode),
    bkashNumber: appSettings?.bkashNumber ?? '',
    supportWhatsapp: appSettings?.supportWhatsapp ?? '',
    androidApkUrl: appSettings?.androidApkUrl ?? '',
    androidTvApkUrl: appSettings?.androidTvApkUrl ?? '',
    windowsExeUrl: appSettings?.windowsExeUrl ?? '',
    iosAppUrl: appSettings?.iosAppUrl ?? '',
    brandName: appSettings?.brandName ?? '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥',
    brandLogoUrl: appSettings?.brandLogoUrl ?? '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg',
    tagline: appSettings?.tagline ?? 'বিশ্বব্যাপী লাইভ টিভি নেটওয়ার্ক',
    themePreset: appSettings?.themePreset ?? 'midnight',
    bgColorHex: appSettings?.bgColorHex ?? '',
    accentColorHex: appSettings?.accentColorHex ?? '',
    fontScale: appSettings?.fontScale ?? 'large',
    defaultChannelId: appSettings?.defaultChannelId ?? '',
  });
  const DEFAULT_BRAND_LOGO = '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg';
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState<'save' | 'delete' | null>(null);
  const [logoNotice, setLogoNotice] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Admin HTML Extract Export state
  const [exportingHtml, setExportingHtml] = useState(false);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  useEffect(() => {
    if (appSettings) {
      setSettingsForm(appSettings);
    }
  }, [appSettings]);

  const handleLogoFileChange = (file: File | null) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/.test(file.type)) {
      setLogoNotice({
        tone: 'error',
        text:
          lang === 'bn'
            ? 'শুধু PNG, JPG, WebP বা GIF ছবি সিলেক্ট করুন।'
            : 'Please select a PNG, JPG, WebP, or GIF image.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 256;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/png', 0.9);
        if (dataUrl.length > 440_000) {
          setLogoNotice({
            tone: 'error',
            text:
              lang === 'bn'
                ? 'ছবিটি একটু বড় হয়েছে। আরও ছোট ছবি সিলেক্ট করুন।'
                : 'Image is too large after resizing. Please choose a smaller image.',
          });
          return;
        }
        setSettingsForm((prev) => ({ ...prev, brandLogoUrl: dataUrl }));
        setLogoNotice({
          tone: 'info',
          text:
            lang === 'bn'
              ? 'নতুন ছবি প্রস্তুত — "সেভ" বাটনে চাপ দিলে সব জায়গায় লোগো পরিবর্তন হবে।'
              : 'New image ready — tap Save to update the logo everywhere.',
        });
      };
      img.onerror = () => {
        setLogoNotice({
          tone: 'error',
          text:
            lang === 'bn'
              ? 'ছবিটি পড়া যায়নি। অন্য একটি ছবি চেষ্টা করুন।'
              : 'Could not read image. Please try another file.',
        });
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  };

  // Firebase Permanent Cloud Vault & Multi-Gmail Admin state
  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [cloudAccess, setCloudAccess] = useState<AdminAccessState>({ status: 'signed_out', config: null });
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudMsg, setCloudMsg] = useState<string | null>(null);
  const [cloudMsgTone, setCloudMsgTone] = useState<'info' | 'success' | 'error'>('info');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminEmailBusy, setAdminEmailBusy] = useState(false);
  const autoCloudRestoredRef = useRef(false);
  const inPreviewIframe = useMemo(() => isRunningInIframe(), []);

  const refreshCloudAccess = useCallback(async () => {
    try {
      const state = await fetchAdminAccessState();
      setCloudAccess(state);
      return state;
    } catch (err) {
      setCloudMsgTone('error');
      setCloudMsg(formatCloudErrorMessage(err, lang));
      return null;
    }
  }, [lang]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setCloudUser(u);
      if (u && isVerifiedGoogleUser(u)) {
        void refreshCloudAccess();
      } else {
        setCloudAccess({ status: 'signed_out', config: null });
      }
    });
    return unsub;
  }, [refreshCloudAccess]);

  const formatCloudError = useCallback(
    (err: unknown): string => formatCloudErrorMessage(err, lang),
    [lang],
  );

  const authorizedFetch = useCallback(
    async (url: string, init: RequestInit = {}): Promise<Response> => {
      const currentToken = authSession?.token || '';
      const buildHeaders = (tok: string): HeadersInit => ({
        ...(init.headers || {}),
        Authorization: `Bearer ${tok}`,
      });
      const res = await fetchWithRetry(url, { ...init, headers: buildHeaders(currentToken) }, 1);
      if (res.status === 401 && onRefreshAdminSession) {
        const refreshed = await onRefreshAdminSession();
        if (refreshed?.token) {
          return fetchWithRetry(url, { ...init, headers: buildHeaders(refreshed.token) }, 1);
        }
      }
      return res;
    },
    [authSession?.token, onRefreshAdminSession],
  );

  const syncNowToCloud = useCallback(
    async (silent = false) => {
      if (!authSession || authSession.role !== 'admin') return;
      if (!isVerifiedCloudAdmin()) return;
      if (!silent) {
        setCloudBusy(true);
        setCloudMsg(null);
      }
      try {
        const res = await authorizedFetch('/api/admin/cloud-snapshot', { cache: 'no-store' });
        if (!res.ok) {
          if (!silent) {
            setCloudMsgTone('error');
            setCloudMsg(
              lang === 'bn'
                ? `সার্ভার থেকে ডাটা পড়া যায়নি (HTTP ${res.status})। আবার চেষ্টা করুন।`
                : `Could not read server snapshot (HTTP ${res.status}). Please try again.`,
            );
          }
          return;
        }
        const snap = (await res.json()) as CloudSnapshot;
        const counts = await pushSnapshotToCloud(snap);
        if (!silent) {
          setCloudMsgTone('success');
          setCloudMsg(
            lang === 'bn'
              ? `ক্লাউডে স্থায়ীভাবে সেভ হয়েছে: ${counts.devices}টি MAC, ${counts.subscribers}জন গ্রাহক, ${counts.payments}টি পেমেন্ট।`
              : `Saved permanently to cloud: ${counts.devices} MACs, ${counts.subscribers} subscribers, ${counts.payments} payments.`,
          );
        }
      } catch (err) {
        if (!silent) {
          setCloudMsgTone('error');
          setCloudMsg(formatCloudError(err));
        }
      } finally {
        if (!silent) setCloudBusy(false);
      }
    },
    [authSession, authorizedFetch, lang, formatCloudError],
  );

  const restoreFromCloud = useCallback(
    async (silent = false) => {
      if (!authSession || authSession.role !== 'admin') return;
      if (!isVerifiedCloudAdmin()) return;
      if (!silent) {
        setCloudBusy(true);
        setCloudMsg(null);
      }
      try {
        const cloudSnap = await pullFullCloudSnapshot();
        const hasCloudData =
          cloudSnap.trustedDevices.length > 0 ||
          cloudSnap.subscribers.length > 0 ||
          cloudSnap.paymentRequests.length > 0 ||
          cloudSnap.channelOrder.length > 0 ||
          Boolean(cloudSnap.settings);
        if (!hasCloudData) {
          if (!silent) {
            setCloudMsgTone('info');
            setCloudMsg(
              lang === 'bn'
                ? 'ক্লাউডে এখনো কোনো ব্যাকআপ নেই — আগে "এখনই সেভ করুন" চাপুন।'
                : 'No cloud backup found yet — click Save Now first.',
            );
          }
          return;
        }
        const res = await authorizedFetch('/api/admin/cloud-restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cloudSnap),
        });
        if (!res.ok) {
          if (!silent) {
            setCloudMsgTone('error');
            setCloudMsg(
              lang === 'bn'
                ? `ডাটা পুনরুদ্ধার ব্যর্থ হয়েছে (HTTP ${res.status})।`
                : `Cloud restore failed (HTTP ${res.status}).`,
            );
          }
          return;
        }
        const data = (await res.json()) as {
          restoredDevices: number;
          restoredSubscribers: number;
          restoredPayments: number;
        };
        if (!silent || data.restoredDevices > 0 || data.restoredSubscribers > 0 || data.restoredPayments > 0) {
          setCloudMsgTone('success');
          setCloudMsg(
            lang === 'bn'
              ? `ক্লাউড থেকে পুনরুদ্ধার সম্পন্ন: ${data.restoredDevices}টি MAC, ${data.restoredSubscribers}জন গ্রাহক, ${data.restoredPayments}টি পেমেন্ট।`
              : `Restored from cloud: ${data.restoredDevices} MACs, ${data.restoredSubscribers} subscribers, ${data.restoredPayments} payments.`,
          );
          onDataChanged?.(['settings', 'catalog', 'admin']);
        }
      } catch (err) {
        if (!silent) {
          setCloudMsgTone('error');
          setCloudMsg(formatCloudError(err));
        }
      } finally {
        if (!silent) setCloudBusy(false);
      }
    },
    [authSession, authorizedFetch, lang, onDataChanged, formatCloudError],
  );

  const exchangeGoogleTokenForAdminSession = useCallback(
    async (): Promise<AuthSession | null> => {
      const idToken = await getFreshIdToken(true);
      if (!idToken) return null;
      const res = await fetchWithRetry('/api/admin/google-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }, 1);
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as AuthSession;
      if (data?.token && data.role === 'admin') {
        onAdminAuthenticated(data);
        return data;
      }
      return null;
    },
    [onAdminAuthenticated],
  );

  const handleLoginWithGoogle = async () => {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      await signInCloudAdmin();
      const access = await refreshCloudAccess();
      if (access?.status === 'unclaimed') {
        await claimPermanentAdminOwner();
        await refreshCloudAccess();
      } else if (access?.status === 'unauthorized') {
        setAuthError(
          lang === 'bn'
            ? `এই জিমেইল (${access.email}) এখনো অনুমোদিত এডমিন তালিকায় নেই। মালিকের জিমেইল দিয়ে সাইন ইন করুন অথবা মালিককে এই জিমেইলটি এডমিন তালিকায় যোগ করতে বলুন।`
            : `This Gmail (${access.email}) is not in the authorized admin list yet. Sign in with the owner Gmail or add this Gmail in the Admin Gmail settings.`,
        );
        return;
      }
      const session = await exchangeGoogleTokenForAdminSession();
      if (!session) {
        setAuthError(
          lang === 'bn'
            ? 'Google যাচাই সম্পন্ন হয়েছে, কিন্তু সার্ভার সেশন তৈরি হয়নি। আবার চেষ্টা করুন।'
            : 'Google sign-in succeeded, but could not start the admin session. Please try again.',
        );
      }
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err, lang));
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleCloudGoogleSignIn = async () => {
    setCloudBusy(true);
    setCloudMsg(null);
    try {
      await signInCloudAdmin();
      const access = await refreshCloudAccess();
      if (!access || access.status === 'signed_out') return;
      if (access.status === 'unclaimed') {
        setCloudMsgTone('info');
        setCloudMsg(
          lang === 'bn'
            ? `সংযুক্ত: ${access.email} — এখন "এই জিমেইলটি স্থায়ী এডমিন বানান" বাটনে চাপ দিয়ে লক করুন।`
            : `Signed in as ${access.email}. Click "Set as Permanent Admin Owner" below to claim ownership.`,
        );
        return;
      }
      if (access.status === 'unauthorized') {
        setCloudMsgTone('error');
        setCloudMsg(
          lang === 'bn'
            ? `এই জিমেইলটি (${access.email}) অনুমোদিত এডমিন তালিকায় নেই। অন্য অনুমোদিত জিমেইল দিয়ে সাইন ইন করুন অথবা মালিকের অ্যাকাউন্ট থেকে এটি যোগ করুন।`
            : `This Gmail (${access.email}) is not on the authorized admin list. Switch to an authorized Gmail or add this one from the owner account.`,
        );
        return;
      }
      setCloudMsgTone('info');
      setCloudMsg(
        lang === 'bn'
          ? 'ক্লাউড যুক্ত হয়েছে! ডাটা মিলিয়ে নেওয়া হচ্ছে...'
          : 'Cloud connected! Syncing records...',
      );
      autoCloudRestoredRef.current = true;
      await restoreFromCloud(true);
      await syncNowToCloud(false);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('Cloud Google sign-in error:', err);
      }
      setCloudMsgTone('error');
      setCloudMsg(formatFirebaseAuthError(err, lang));
    } finally {
      setCloudBusy(false);
    }
  };

  const handleClaimOwner = async () => {
    setCloudBusy(true);
    setCloudMsg(null);
    try {
      const cfg = await claimPermanentAdminOwner();
      setCloudAccess({ status: 'authorized', config: cfg, email: cfg.ownerEmail, isOwner: true });
      setCloudMsgTone('success');
      setCloudMsg(
        lang === 'bn'
          ? `${cfg.ownerEmail} সফলভাবে স্থায়ী এডমিন মালিক হিসেবে সেটআপ হয়েছে! এখন আর বারবার লগআউট হবে না।`
          : `${cfg.ownerEmail} is now permanently set as the Admin Owner!`,
      );
      autoCloudRestoredRef.current = true;
      await syncNowToCloud(false);
    } catch (err) {
      setCloudMsgTone('error');
      setCloudMsg(formatCloudError(err));
    } finally {
      setCloudBusy(false);
    }
  };

  const handleAddAdminEmail = async (e: FormEvent) => {
    e.preventDefault();
    const email = newAdminEmail.trim().toLowerCase();
    if (!isValidAdminEmail(email)) {
      setCloudMsgTone('error');
      setCloudMsg(
        lang === 'bn'
          ? 'সঠিক একটি জিমেইল বা ইমেইল ঠিকানা লিখুন।'
          : 'Enter a valid Gmail / email address.',
      );
      return;
    }
    setAdminEmailBusy(true);
    setCloudMsg(null);
    try {
      const existingList = cloudAccess.config?.adminEmails ?? (cloudUser?.email ? [cloudUser.email.toLowerCase()] : []);
      if (existingList.length >= 10 && !existingList.includes(email)) {
        setCloudMsgTone('error');
        setCloudMsg(
          lang === 'bn'
            ? 'সর্বোচ্চ ১০টি স্থায়ী এডমিন জিমেইল যোগ করা যাবে।'
            : 'You can add up to 10 permanent admin Gmails.',
        );
        return;
      }
      const next = Array.from(new Set([...existingList, email]));
      const updated = await saveAdminEmailsToCloud(next, true);
      setCloudAccess({
        status: 'authorized',
        config: updated,
        email: cloudUser?.email?.toLowerCase() ?? updated.ownerEmail,
        isOwner: true,
      });
      setNewAdminEmail('');
      setCloudMsgTone('success');
      setCloudMsg(
        lang === 'bn'
          ? `${email} স্থায়ী এডমিন তালিকায় যুক্ত হয়েছে!`
          : `${email} added to permanent admins!`,
      );
    } catch (err) {
      setCloudMsgTone('error');
      setCloudMsg(formatCloudError(err));
    } finally {
      setAdminEmailBusy(false);
    }
  };

  const handleRemoveAdminEmail = async (targetEmail: string) => {
    if (!cloudAccess.config) return;
    if (targetEmail === cloudAccess.config.ownerEmail) return;
    setAdminEmailBusy(true);
    setCloudMsg(null);
    try {
      const next = cloudAccess.config.adminEmails.filter((e) => e !== targetEmail);
      const updated = await saveAdminEmailsToCloud(next, false);
      setCloudAccess({
        status: 'authorized',
        config: updated,
        email: cloudUser?.email?.toLowerCase() ?? updated.ownerEmail,
        isOwner: true,
      });
      setCloudMsgTone('info');
      setCloudMsg(
        lang === 'bn'
          ? `${targetEmail} এডমিন তালিকা থেকে সরানো হয়েছে।`
          : `${targetEmail} removed from permanent admins.`,
      );
    } catch (err) {
      setCloudMsgTone('error');
      setCloudMsg(formatCloudError(err));
    } finally {
      setAdminEmailBusy(false);
    }
  };

  useEffect(() => {
    if (!open || !authSession || authSession.role !== 'admin') return;
    if (cloudAccess.status !== 'authorized') return;
    if (autoCloudRestoredRef.current) return;
    autoCloudRestoredRef.current = true;
    void restoreFromCloud(true)
      .then(() => fetchSubscribers())
      .catch((err) => {
        setCloudMsgTone('error');
        setCloudMsg(formatCloudError(err));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, authSession, cloudAccess.status]);

  useEffect(() => {
    aiEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [aiMessages, aiLoading]);

  const fetchAuthStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as { adminSetupRequired: boolean };
        setSetupRequired(Boolean(data.adminSetupRequired));
      }
    } catch {
      // Ignore network failure
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const fetchSubscribers = useCallback(async () => {
    if (!authSession || authSession.role !== 'admin') return;
    setLoadingList(true);
    try {
      const [subsRes, devsRes, paysRes] = await Promise.all([
        authorizedFetch('/api/admin/subscribers'),
        authorizedFetch('/api/admin/devices'),
        authorizedFetch('/api/admin/payments'),
      ]);
      if (subsRes.status === 401 || devsRes.status === 401 || paysRes.status === 401) {
        // Only logout if Google re-auth also could not renew the session
        onLogout();
        return;
      }
      if (subsRes.ok) {
        const data = (await subsRes.json()) as {
          subscribers: SubscriberRecord[];
          stats: AdminStats;
        };
        setSubscribers(data.subscribers);
        setStats(data.stats);
      }
      if (devsRes.ok) {
        const devData = (await devsRes.json()) as { devices: TrustedDeviceRecord[] };
        setTrustedDevices(devData.devices);
      }
      if (paysRes.ok) {
        const payData = (await paysRes.json()) as {
          payments: PaymentRequestRecord[];
        };
        setPaymentRequests(payData.payments);
      }
    } catch {
      // Keep current data visible on transient offline errors
    } finally {
      setLoadingList(false);
    }
  }, [authSession, authorizedFetch, onLogout]);

  useEffect(() => {
    if (!open) return;
    if (isAdmin) {
      void fetchSubscribers();
    } else {
      void fetchAuthStatus();
    }
  }, [open, isAdmin, fetchAuthStatus, fetchSubscribers]);

  const filteredSubs = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    if (!q) return subscribers;
    return subscribers.filter(
      (s) => s.name.toLowerCase().includes(q) || s.phone.includes(q),
    );
  }, [subscribers, subSearch]);

  if (!open) return null;

  const handlePlanChange = (planId: '1m' | '3m' | '6m' | '1y') => {
    setNewPlanId(planId);
    const plan = SUBSCRIPTION_PLANS.find((p) => p.id === planId);
    if (plan) {
      setNewAmount(String(plan.priceBdt));
    }
  };

  const handleAdminAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = passcode.trim();
    if (!trimmed) return;

    setAuthSubmitting(true);
    try {
      const endpoint = setupRequired ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });
      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      const data = isJson ? await res.json() : null;

      if (!isJson && (res.status === 404 || res.status === 405)) {
        setAuthError(
          lang === 'bn'
            ? 'এই হোস্টিংয়ে (যেমন GitHub Pages) ব্যাকএন্ড সার্ভার চালু নেই, তাই এডমিন প্যানেল লগইন করা যাচ্ছে না। অনুগ্রহ করে পূর্ণ সার্ভারসহ পাবলিশ করা লিংকটি ব্যবহার করুন।'
            : 'Backend server is not running on this static host (e.g. GitHub Pages). Please open the published full-stack app URL to use the Admin Panel.',
        );
        return;
      }

      if (!res.ok) {
        if (data?.setupRequired) {
          setSetupRequired(true);
        }
        setAuthError(data?.error || t.adminInvalidPasscode);
        return;
      }
      if (!data?.token) {
        setAuthError(
          lang === 'bn'
            ? 'সার্ভার থেকে সঠিক তথ্য পাওয়া যায়নি।'
            : 'Unexpected response from server.',
        );
        return;
      }
      setPasscode('');
      setSetupRequired(false);
      onAdminAuthenticated(data as AuthSession);
    } catch {
      setAuthError(
        lang === 'bn'
          ? 'সার্ভারে সংযোগ হচ্ছে না। ব্যাকএন্ড সার্ভারসহ হোস্টিং থেকে অ্যাপটি চালু করুন।'
          : 'Could not reach the backend server. Please open the app from a full-stack host.',
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleAddSubscriber = async (e: FormEvent) => {
    e.preventDefault();
    if (!authSession || authSession.role !== 'admin') return;
    setFormMsg(null);
    setFormSubmitting(true);
    try {
      const body = {
        name: newName.trim(),
        phone: newPhone.trim(),
        planId: newPlanId,
        days: newCustomDays.trim() ? Number(newCustomDays) : undefined,
        paymentMethod: newPaymentMethod,
        amountPaid: Number(newAmount) || 0,
        note: newNote.trim(),
        extendExisting,
      };
      const res = await fetch('/api/admin/subscribers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormMsg(data?.error || 'Error activating customer');
        return;
      }
      setNewName('');
      setNewPhone('');
      setNewCustomDays('');
      setNewNote('');
      setFormMsg(
        lang === 'bn'
          ? `সফলভাবে একটিভ হয়েছে: ${data.subscriber.phone}`
          : `Activated: ${data.subscriber.phone}`,
      );
      await fetchSubscribers();
      void syncNowToCloud(true);
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleSaveDevice = async (macRaw: string, labelRaw: string) => {
    if (!authSession || authSession.role !== 'admin') return;
    const normalized = normalizeMacInput(macRaw);
    if (!normalized) {
      setDeviceMsgIsError(true);
      setDeviceMsg(
        lang === 'bn'
          ? 'সঠিক MAC Address দিন (যেমন AA:BB:CC:DD:EE:FF)।'
          : 'Enter a valid MAC address (e.g. AA:BB:CC:DD:EE:FF).',
      );
      return;
    }
    setDeviceSubmitting(true);
    setDeviceMsg(null);
    setDeviceMsgIsError(false);
    try {
      const res = await fetch('/api/admin/devices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({ mac: normalized, label: labelRaw.trim() || 'Admin Device' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeviceMsgIsError(true);
        setDeviceMsg(data?.error || 'Failed to add device');
        return;
      }
      if (bindThisBrowser) {
        saveDeviceMac(normalized);
        setBoundLocalMac(normalized);
      }
      setNewDeviceMac('');
      setBindThisBrowser(false);
      setDeviceMsg(
        lang === 'bn'
          ? `স্থায়ীভাবে সেভ হয়েছে: ${normalized}`
          : `Permanently saved: ${normalized}`,
      );
      await fetchSubscribers();
      void syncNowToCloud(true);
    } finally {
      setDeviceSubmitting(false);
    }
  };

  const handleToggleDevice = async (id: string, nextActive: boolean) => {
    if (!authSession || authSession.role !== 'admin') return;
    const res = await fetch(`/api/admin/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authSession.token}`,
      },
      body: JSON.stringify({ active: nextActive }),
    });
    if (res.ok) {
      await fetchSubscribers();
      void syncNowToCloud(true);
    }
  };

  const handleDeleteDevice = async (id: string, mac?: string) => {
    if (!authSession || authSession.role !== 'admin') return;
    const res = await fetch(`/api/admin/devices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    if (res.ok) {
      if (mac && boundLocalMac === mac) {
        clearSavedDeviceMac();
        setBoundLocalMac(null);
      }
      if (isVerifiedCloudAdmin()) {
        void deleteDeviceFromCloud(id).catch(() => {});
      }
      await fetchSubscribers();
    }
  };

  const handlePatchSubscriber = async (
    id: string,
    payload: { active?: boolean; addDays?: number },
  ) => {
    if (!authSession || authSession.role !== 'admin') return;
    const res = await fetch(`/api/admin/subscribers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authSession.token}`,
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await fetchSubscribers();
      void syncNowToCloud(true);
    }
  };

  const handleDeleteSubscriber = async (id: string) => {
    if (!authSession || authSession.role !== 'admin') return;
    const res = await fetch(`/api/admin/subscribers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    if (res.ok) {
      if (isVerifiedCloudAdmin()) {
        void deleteSubscriberFromCloud(id).catch(() => {});
      }
      await fetchSubscribers();
    }
  };

  const handlePaymentAction = async (id: string, action: 'approve' | 'reject') => {
    if (!authSession || authSession.role !== 'admin' || actingPaymentId) return;
    setActingPaymentId(id);
    try {
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authSession.token}` },
      });
      if (res.ok) {
        await fetchSubscribers();
        void syncNowToCloud(true);
      }
    } finally {
      setActingPaymentId(null);
    }
  };

  const sendAiMessage = async (customText?: string) => {
    if (!authSession || authSession.role !== 'admin' || aiLoading) return;
    const text = (customText ?? aiInput).trim();
    if (!text) return;

    const history: AdminAssistantChatTurn[] = aiMessages
      .filter((m) => !m.isError && m.id !== 'welcome')
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: AiUiMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
    };
    setAiMessages((prev) => [...prev, userMsg]);
    if (!customText) setAiInput('');
    setAiLoading(true);

    try {
      const res = await fetch('/api/admin/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({ message: text, history }),
      });
      const data = (await res.json().catch(() => null)) as
        | (AdminAssistantResponse & { message?: string; error?: string })
        | null;

      if (res.status === 401) {
        onLogout();
        return;
      }

      if (!res.ok || !data?.reply) {
        setAiMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            isError: true,
            text:
              data?.message ||
              data?.error ||
              (lang === 'bn'
                ? 'AI থেকে উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।'
                : 'Could not get a response from AI. Please try again.'),
          },
        ]);
        return;
      }

      setAiMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          actions: Array.isArray(data.actions) ? data.actions : [],
        },
      ]);

      const scopes = Array.isArray(data.refreshScopes) ? data.refreshScopes : [];
      if (scopes.includes('admin')) {
        await fetchSubscribers();
      }
      if (scopes.length > 0 && onDataChanged) {
        onDataChanged(scopes);
      }
      if (scopes.length > 0) {
        void syncNowToCloud(true);
      }
    } catch {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          isError: true,
          text:
            lang === 'bn'
              ? 'নেটওয়ার্ক সমস্যার কারণে AI সার্ভারে সংযোগ করা যায়নি।'
              : 'Network error while reaching the AI server.',
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!authSession || authSession.role !== 'admin') return;
    setSettingsSaving(true);
    setSettingsMsg(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify(settingsForm),
      });
      const data = (await res.json().catch(() => null)) as { settings?: AppSettings; error?: string } | null;
      if (!res.ok || !data?.settings) {
        setSettingsMsg(data?.error || 'Failed to save settings.');
        return;
      }
      setSettingsForm(data.settings);
      setSettingsMsg(lang === 'bn' ? 'অ্যাপ সেটিংস সফলভাবে সেভ হয়েছে!' : 'App settings saved!');
      onDataChanged?.(['settings']);
      void syncNowToCloud(true);
    } finally {
      setSettingsSaving(false);
    }
  };

  const savedLogoUrl = appSettings?.brandLogoUrl || DEFAULT_BRAND_LOGO;
  const currentLogoPreview = settingsForm.brandLogoUrl || DEFAULT_BRAND_LOGO;
  const hasUnsavedLogo = currentLogoPreview !== savedLogoUrl;
  const hasCustomLogo = currentLogoPreview !== DEFAULT_BRAND_LOGO || savedLogoUrl !== DEFAULT_BRAND_LOGO;

  const persistLogoUrl = async (nextLogoUrl: string, action: 'save' | 'delete') => {
    if (!authSession || authSession.role !== 'admin' || logoBusy) return;
    setLogoBusy(action);
    setLogoNotice(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({ brandLogoUrl: nextLogoUrl }),
      });
      const data = (await res.json().catch(() => null)) as { settings?: AppSettings; error?: string } | null;
      if (!res.ok || !data?.settings) {
        setLogoNotice({
          tone: 'error',
          text:
            data?.error ||
            (lang === 'bn' ? 'লোগো আপডেট করা যায়নি। আবার চেষ্টা করুন।' : 'Could not update logo. Please try again.'),
        });
        return;
      }
      setSettingsForm((prev) => ({ ...prev, brandLogoUrl: data.settings!.brandLogoUrl }));
      setLogoNotice({
        tone: 'success',
        text:
          action === 'save'
            ? lang === 'bn'
              ? 'লোগো সেভ হয়েছে — সফটওয়্যারের সব জায়গায় পরিবর্তন হয়ে গেছে!'
              : 'Logo saved — updated everywhere in the app!'
            : lang === 'bn'
              ? 'কাস্টম লোগো ডিলিট হয়েছে — ডিফল্ট লোগো চালু আছে।'
              : 'Custom logo deleted — default logo restored everywhere.',
      });
      onDataChanged?.(['settings']);
      void syncNowToCloud(true);
    } catch {
      setLogoNotice({
        tone: 'error',
        text: lang === 'bn' ? 'নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।' : 'Network error. Please try again.',
      });
    } finally {
      setLogoBusy(null);
    }
  };

  const handleDeleteLogo = () => {
    if (savedLogoUrl === DEFAULT_BRAND_LOGO) {
      setSettingsForm((prev) => ({ ...prev, brandLogoUrl: DEFAULT_BRAND_LOGO }));
      setLogoNotice({
        tone: 'info',
        text: lang === 'bn' ? 'সিলেক্ট করা ছবি বাদ দেওয়া হয়েছে।' : 'Selected image removed.',
      });
      return;
    }
    void persistLogoUrl(DEFAULT_BRAND_LOGO, 'delete');
  };

  const handleExportHtml = async () => {
    if (!authSession || authSession.role !== 'admin' || exportingHtml) return;
    setExportingHtml(true);
    setExportMsg(null);
    try {
      const res = await fetch('/api/admin/export-html', {
        headers: { Authorization: `Bearer ${authSession.token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok) {
        setExportMsg(lang === 'bn' ? 'HTML ফাইল এক্সপোর্ট ব্যর্থ হয়েছে।' : 'HTML export failed.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Fahim-Official-Smart-Live-TV-Extracted.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setExportMsg(
        lang === 'bn'
          ? 'সম্পূর্ণ HTML Extract ফাইল (SSF-SMART-LIVE-TV-Extracted.html) ডাউনলোড হয়েছে!'
          : 'Extracted HTML backup downloaded!',
      );
    } catch {
      setExportMsg(lang === 'bn' ? 'নেটওয়ার্ক সমস্যার কারণে ডাউনলোড হয়নি।' : 'Download failed due to network error.');
    } finally {
      setExportingHtml(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      {!isAdmin ? (
        <div className="w-full max-w-md bg-[#11151D] border border-white/10 rounded-xl p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <KeyRound className="w-4 h-4" />
              </div>
              <h2 id="admin-modal-title" className="font-display text-lg font-semibold text-white">
                {setupRequired ? t.adminSetupTitle : t.adminLoginTitle}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              aria-label={t.close}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-400 mt-3 leading-relaxed">
            {statusLoading
              ? t.checkingAccess
              : setupRequired
                ? t.adminSetupDesc
                : t.adminLoginDesc}
          </p>

          {/* 1-Tap Permanent Google Admin Sign-In */}
          <div className="mt-4 space-y-2">
            <button
              type="button"
              disabled={authSubmitting}
              onClick={() => void handleLoginWithGoogle()}
              className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 disabled:opacity-50 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Cloud className="w-4 h-4" />
              <span>
                {lang === 'bn'
                  ? 'Google (Gmail) দিয়ে স্থায়ী এডমিন লগইন'
                  : 'Continue with Google (Permanent Admin)'}
              </span>
            </button>
            {inPreviewIframe && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2 px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-cyan-300/30 text-cyan-100 text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>
                  {lang === 'bn' ? 'নতুন ট্যাবে খুলে Google সাইন ইন করুন' : 'Open in Browser for Google Sign-In'}
                </span>
              </a>
            )}
            <p className="text-[11px] text-center text-slate-500">
              {lang === 'bn' ? '— অথবা পাসকোড দিয়ে লগইন করুন —' : '— or sign in with passcode —'}
            </p>
          </div>

          <form onSubmit={(e) => void handleAdminAuthSubmit(e)} className="mt-3 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t.adminPasscodeLabel}
              </label>
              <input
                type="password"
                required
                minLength={4}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="•••••••"
                className="w-full bg-[#0B0D11] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
              />
            </div>

            {authError && (
              <p className="text-xs text-amber-200 bg-red-950/40 border border-red-400/40 rounded-lg px-3 py-2 break-words">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authSubmitting || statusLoading}
              className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-sm font-semibold transition-colors"
            >
              {authSubmitting
                ? t.checkingAccess
                : setupRequired
                  ? t.adminSetPasscodeBtn
                  : t.adminLoginBtn}
            </button>
          </form>

          {setupRequired && (
            <p className="text-[11px] text-slate-500 mt-4 leading-relaxed">{t.adminEnvNote}</p>
          )}
        </div>
      ) : (
        <div className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-[#11151D] border border-white/10 rounded-xl shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-amber-400" />
              <h2 id="admin-modal-title" className="font-display text-lg font-semibold text-white">
                {t.adminDashboardTitle}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Tv className="w-3.5 h-3.5" />
                {t.adminFreeWatch}
              </button>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1A202D] hover:bg-[#232B3D] border border-white/10 text-xs text-slate-200 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                {t.logout}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
                aria-label={t.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-6">
            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3.5">
                <p className="text-[11px] text-slate-400">{t.adminTotalUsers}</p>
                <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">
                  {stats.total}
                </p>
              </div>
              <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3.5">
                <p className="text-[11px] text-slate-400">{t.adminActiveUsers}</p>
                <p className="font-display text-2xl font-bold text-emerald-400 tabular-nums mt-1">
                  {stats.active}
                </p>
              </div>
              <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3.5">
                <p className="text-[11px] text-slate-400">{t.adminExpiredUsers}</p>
                <p className="font-display text-2xl font-bold text-red-400 tabular-nums mt-1">
                  {stats.expired + stats.disabled}
                </p>
              </div>
              <div className="rounded-lg bg-[#0B0D11] border border-white/10 p-3.5">
                <p className="text-[11px] text-slate-400">{t.adminRevenue}</p>
                <p className="font-display text-2xl font-bold text-amber-400 tabular-nums mt-1">
                  ৳{stats.totalRevenueBdt}
                </p>
              </div>
            </div>

            {/* Permanent Firebase Cloud Backup & Multi-Gmail Admin Panel */}
            <div className="rounded-2xl bg-gradient-to-br from-[#0e2d3b] via-[#132842] to-[#1a1f44] border border-cyan-400/45 p-4 sm:p-5 space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-emerald-400 flex items-center justify-center text-slate-950 shrink-0">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white">
                      {lang === 'bn'
                        ? 'স্থায়ী ক্লাউড ডাটাবেস ও এডমিন জিমেইল (আজীবন সেভ)'
                        : 'Permanent Cloud Database & Admin Gmail'}
                    </h3>
                    <p className="text-xs text-cyan-100/90">
                      {cloudAccess.status === 'authorized' && cloudUser?.email
                        ? lang === 'bn'
                          ? `সংযুক্ত: ${cloudUser.email} — সার্ভার রিস্টার্ট হলেও লগআউট হবে না।`
                          : `Connected: ${cloudUser.email} — stays signed in permanently across restarts.`
                        : cloudAccess.status === 'unclaimed' && cloudUser?.email
                          ? lang === 'bn'
                            ? `সংযুক্ত: ${cloudUser.email} — নিচে চাপ দিয়ে স্থায়ী এডমিন মালিক হিসেবে সেট করুন।`
                            : `Signed in as ${cloudUser.email} — claim permanent owner access below.`
                          : cloudAccess.status === 'unauthorized' && cloudUser?.email
                            ? lang === 'bn'
                              ? `সংযুক্ত: ${cloudUser.email} (অনুমোদিত এডমিন নয়)। অন্য জিমেইল বেছে নিন।`
                              : `Signed in as ${cloudUser.email} (not yet authorized as admin).`
                            : lang === 'bn'
                              ? 'যেকোনো Google জিমেইল দিয়ে একবার কানেক্ট করলেই সব ডাটা স্থায়ীভাবে সেভ থাকবে ও বারবার লগআউট হবে না।'
                              : 'Connect once with Google Gmail to keep admin permanently signed in and back up all records.'}
                    </p>
                  </div>
                </div>
                {cloudAccess.status === 'authorized' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => void syncNowToCloud(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-slate-950 text-xs font-bold"
                    >
                      <CloudUpload className="w-4 h-4" />
                      <span>{lang === 'bn' ? 'এখনই সেভ করুন' : 'Save Now'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => void restoreFromCloud(false).then(() => fetchSubscribers())}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-400/20 hover:bg-cyan-400/30 border border-cyan-300/40 disabled:opacity-50 text-cyan-100 text-xs font-semibold"
                    >
                      <CloudDownload className="w-4 h-4" />
                      <span>{lang === 'bn' ? 'ফিরিয়ে আনুন' : 'Restore'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => void handleCloudGoogleSignIn()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-100 font-medium"
                    >
                      <span>{lang === 'bn' ? 'জিমেইল বদলান' : 'Switch Gmail'}</span>
                    </button>
                  </div>
                ) : cloudAccess.status === 'unclaimed' ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => void handleClaimOwner()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-emerald-400 hover:from-amber-300 hover:to-emerald-300 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-bold shrink-0"
                    >
                      <Shield className="w-4 h-4" />
                      <span>
                        {lang === 'bn' ? 'এই জিমেইল স্থায়ী এডমিন বানান' : 'Set as Permanent Admin Owner'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => void handleCloudGoogleSignIn()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-bold shrink-0"
                    >
                      <Cloud className="w-4 h-4" />
                      <span>
                        {cloudUser
                          ? lang === 'bn'
                            ? 'অন্য জিমেইল দিয়ে চেষ্টা করুন'
                            : 'Switch Google Account'
                          : lang === 'bn'
                            ? 'Google দিয়ে ক্লাউড চালু করুন'
                            : 'Connect Google Cloud'}
                      </span>
                    </button>
                    {inPreviewIframe && typeof window !== 'undefined' && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-cyan-300/35 text-cyan-100 text-xs font-semibold shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'bn' ? 'নতুন ট্যাবে খুলে সাইন ইন করুন' : 'Open in Browser to Sign In'}
                        </span>
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Manage Authorized Permanent Admin Gmails (up to 10) */}
              {cloudAccess.status === 'authorized' && (
                <div className="rounded-xl bg-slate-950/45 border border-cyan-400/25 p-3 space-y-2.5">
                  <p className="text-xs font-semibold text-cyan-200">
                    {lang === 'bn'
                      ? 'অনুমোদিত স্থায়ী এডমিন জিমেইল তালিকা (যেকোনো জিমেইল যোগ করুন)'
                      : 'Authorized Permanent Admin Gmails (add any Gmail)'}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(cloudAccess.config?.adminEmails ??
                      (cloudUser?.email ? [cloudUser.email.toLowerCase()] : [])
                    ).map((email) => {
                      const isPrimary =
                        email === cloudAccess.config?.ownerEmail ||
                        (!cloudAccess.config && isBootstrapAdminEmail(email));
                      return (
                        <span
                          key={email}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[11px] text-cyan-100 font-mono"
                        >
                          <span>{email}</span>
                          {!isPrimary && cloudAccess.config && (
                            <button
                              type="button"
                              disabled={adminEmailBusy}
                              onClick={() => void handleRemoveAdminEmail(email)}
                              className="text-red-300 hover:text-red-200"
                              aria-label={`Remove ${email}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                  <form onSubmit={(e) => void handleAddAdminEmail(e)} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder={lang === 'bn' ? 'নতুন জিমেইল লিখুন (যেমন name@gmail.com)' : 'Enter Gmail to authorize (e.g. name@gmail.com)'}
                      className="flex-1 bg-[#0B0D11] border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="submit"
                      disabled={adminEmailBusy || !newAdminEmail.trim()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 text-xs font-bold whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'জিমেইল যোগ করুন' : 'Add Gmail'}</span>
                    </button>
                  </form>
                </div>
              )}

              {cloudMsg && (
                <p
                  className={`text-xs sm:text-sm font-medium rounded-lg px-3 py-2 border break-words whitespace-pre-wrap ${
                    cloudMsgTone === 'error'
                      ? 'text-amber-200 bg-red-950/45 border-red-400/45'
                      : cloudMsgTone === 'success'
                        ? 'text-emerald-200 bg-black/25 border-emerald-400/35'
                        : 'text-cyan-100 bg-black/25 border-cyan-400/35'
                  }`}
                >
                  {cloudMsg}
                </p>
              )}
            </div>

            {/* Admin AI Control Assistant Chatbot */}
            <div className="rounded-2xl bg-gradient-to-br from-[#1B2542] via-[#172038] to-[#23193B] border border-violet-400/45 p-4 sm:p-5 space-y-3 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-violet-500 to-fuchsia-500 flex items-center justify-center text-white shadow-md shrink-0">
                    <Bot className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-1.5">
                      <span>{lang === 'bn' ? 'AI এডমিন চ্যাটবট (ফুল কন্ট্রোল)' : 'AI Admin Chatbot (Full Control)'}</span>
                      <Sparkles className="w-4 h-4 text-amber-300" />
                    </h3>
                    <p className="text-xs text-slate-200">
                      {lang === 'bn'
                        ? 'মেসেজ লিখেই গ্রাহক, পেমেন্ট, চ্যানেল, নোটিশ, ট্রায়াল সময় বা APK লিংক নিয়ন্ত্রণ করুন।'
                        : 'Control subscribers, payments, channels, notices, trial minutes, and APK URLs by chat.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAiMessages([
                      {
                        id: 'welcome',
                        role: 'assistant',
                        text:
                          lang === 'bn'
                            ? 'চ্যাট রিসেট হয়েছে। এখন নতুন নির্দেশ লিখুন!'
                            : 'Chat cleared. Send a new instruction!',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-slate-100"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'নতুন চ্যাট' : 'Reset'}
                </button>
              </div>

              {/* Quick Suggestion Chips */}
              <div className="flex flex-wrap gap-1.5">
                {(lang === 'bn'
                  ? [
                      'মোট হিসাব দেখাও',
                      'পেন্ডিং পেমেন্ট দেখাও',
                      'এক্টিভ সাবস্ক্রাইবার তালিকা',
                      'ফ্রি ট্রায়াল ১০ মিনিট করে দাও',
                      'নোটিশ চালু করো: আজ রাত ৮টায় খেলা লাইভ',
                    ]
                  : [
                      'Show dashboard overview',
                      'List pending payments',
                      'List active subscribers',
                      'Set free trial to 10 minutes',
                    ]
                ).map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void sendAiMessage(chip)}
                    className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-violet-500/35 border border-white/15 text-[11px] sm:text-xs text-slate-100 transition-colors disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Chat Messages Area */}
              <div className="max-h-64 overflow-y-auto rounded-xl bg-slate-950/55 border border-white/10 p-3 space-y-2.5">
                {aiMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-slate-950 font-semibold'
                          : msg.isError
                            ? 'bg-red-500/20 border border-red-400/45 text-red-100'
                            : 'bg-white/10 border border-white/10 text-slate-100'
                      }`}
                    >
                      {msg.text}
                      {msg.actions && msg.actions.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-white/15 flex flex-wrap gap-1.5">
                          {msg.actions.map((act, i) => (
                            <span
                              key={`${msg.id}_${i}`}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                act.ok
                                  ? 'bg-emerald-500/25 text-emerald-200'
                                  : 'bg-red-500/25 text-red-200'
                              }`}
                            >
                              {act.ok ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                              {act.summary}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {aiLoading && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl px-3.5 py-2 bg-white/10 text-xs sm:text-sm text-violet-200">
                      {lang === 'bn' ? 'AI কাজ করছে...' : 'AI is working...'}
                    </div>
                  </div>
                )}
                <div ref={aiEndRef} />
              </div>

              {/* Input Row */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendAiMessage();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'লিখুন... যেমন: 017XXXXXXXX কে ১ মাসের জন্য চালু করো'
                      : 'Ask AI... e.g. activate 017XXXXXXXX for 1 month'
                  }
                  className="flex-1 bg-slate-950/70 border border-white/20 rounded-xl px-3.5 py-3 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  disabled={aiLoading || !aiInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-gradient-to-r from-cyan-400 via-violet-500 to-fuchsia-500 hover:brightness-110 disabled:opacity-50 text-white text-sm font-bold shadow-md shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'পাঠান' : 'Send'}</span>
                </button>
              </form>
            </div>

            {/* Online Payment Requests Queue */}
            <div className="rounded-xl bg-[#0B0D11] border border-amber-500/25 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-amber-400" />
                  <h3 className="text-sm font-semibold text-white">
                    {t.adminPaymentsTitle} ({paymentRequests.length})
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  {paymentRequests.filter((p) => p.status === 'pending').length > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-semibold tabular-nums">
                      {paymentRequests.filter((p) => p.status === 'pending').length} {t.adminPendingBadge}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void fetchSubscribers()}
                    disabled={loadingList}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1A202D] hover:bg-[#232B3D] border border-white/10 text-[11px] text-slate-200 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingList ? 'animate-spin' : ''}`} />
                    {lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}
                  </button>
                </div>
              </div>

              {paymentRequests.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center rounded-lg border border-white/5 bg-[#11151D]">
                  {t.adminNoPayments}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#11151D]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-slate-400 bg-[#131720]">
                      <tr>
                        <th className="px-3 py-2 font-medium">{t.onlinePayOrderIdLabel}</th>
                        <th className="px-3 py-2 font-medium">{t.adminPhone}</th>
                        <th className="px-3 py-2 font-medium">{t.adminSenderCol}</th>
                        <th className="px-3 py-2 font-medium">TrxID</th>
                        <th className="px-3 py-2 font-medium">{t.adminAmount}</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {paymentRequests.map((pay) => (
                        <tr key={pay.id} className="hover:bg-white/[0.02]">
                          <td className="px-3 py-2 font-mono text-amber-300 whitespace-nowrap">
                            {pay.orderId}
                            <span className="block text-[10px] text-slate-400 font-sans">
                              {pay.name}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-200 whitespace-nowrap">
                            {pay.phone}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap">
                            {pay.senderNumber}
                            <span className="block text-[10px] text-slate-500 font-sans">
                              {pay.method}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold text-white whitespace-nowrap">
                            {pay.txId}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-emerald-300 whitespace-nowrap">
                            ৳{pay.amountBdt}
                            <span className="block text-[10px] text-slate-500 font-sans">
                              {pay.days}d
                            </span>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`font-medium ${
                                pay.status === 'approved'
                                  ? 'text-emerald-400'
                                  : pay.status === 'rejected'
                                    ? 'text-red-400'
                                    : 'text-amber-400'
                              }`}
                            >
                              {pay.status === 'approved'
                                ? t.adminApprovedBadge
                                : pay.status === 'rejected'
                                  ? t.adminRejectedBadge
                                  : t.adminPendingBadge}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {pay.status === 'pending' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={actingPaymentId === pay.id}
                                  onClick={() => void handlePaymentAction(pay.id, 'approve')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold"
                                >
                                  <Check className="w-3 h-3" />
                                  {t.adminApproveBtn}
                                </button>
                                <button
                                  type="button"
                                  disabled={actingPaymentId === pay.id}
                                  onClick={() => void handlePaymentAction(pay.id, 'reject')}
                                  className="px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/25 disabled:opacity-50 text-red-300 text-[11px]"
                                >
                                  {t.adminRejectBtn}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Activate Customer Form */}
            <form
              onSubmit={(e) => void handleAddSubscriber(e)}
              className="rounded-xl bg-[#0B0D11] border border-white/10 p-4 space-y-4"
            >
              <h3 className="text-sm font-semibold text-white">{t.adminAddSubscriber}</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{t.adminPhone} *</label>
                  <input
                    type="tel"
                    required
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{t.adminCustomerName}</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Karim Ahmed"
                    className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{t.adminPlan}</label>
                  <select
                    value={newPlanId}
                    onChange={(e) => handlePlanChange(e.target.value as '1m' | '3m' | '6m' | '1y')}
                    className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  >
                    {SUBSCRIPTION_PLANS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {lang === 'bn' ? `${p.labelBn} (${p.priceBdt} টাকা)` : `${p.labelEn} (${p.priceBdt} BDT)`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{t.adminCustomDays}</label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={newCustomDays}
                    onChange={(e) => setNewCustomDays(e.target.value)}
                    placeholder="30"
                    className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{t.adminPaymentMethod}</label>
                  <select
                    value={newPaymentMethod}
                    onChange={(e) => setNewPaymentMethod(e.target.value)}
                    className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  >
                    <option value="bKash">bKash</option>
                    <option value="Free">Free / Gift</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{t.adminAmount}</label>
                  <input
                    type="number"
                    min={0}
                    value={newAmount}
                    onChange={(e) => setNewAmount(e.target.value)}
                    className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">{t.adminNote}</label>
                  <input
                    type="text"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="..."
                    className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={extendExisting}
                    onChange={(e) => setExtendExisting(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>{t.adminExtendExisting}</span>
                </label>

                <div className="flex items-center gap-3">
                  {formMsg && <span className="text-xs text-emerald-400">{formMsg}</span>}
                  <button
                    type="submit"
                    disabled={formSubmitting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t.adminActivateBtn}
                  </button>
                </div>
              </div>
            </form>

            {/* Subscribers List */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <h3 className="text-sm font-semibold text-white">
                  {t.adminTotalUsers} ({subscribers.length})
                </h3>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={subSearch}
                    onChange={(e) => setSubSearch(e.target.value)}
                    placeholder={t.adminSearchSub}
                    className="w-full bg-[#0B0D11] border border-white/10 rounded-lg pl-8 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {loadingList ? (
                <p className="text-xs text-slate-400 py-6 text-center">{t.checkingAccess}</p>
              ) : filteredSubs.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center rounded-lg border border-white/10 bg-[#0B0D11]">
                  {t.adminNoSubs}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#0B0D11]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-slate-400 bg-[#131720]">
                      <tr>
                        <th className="px-3.5 py-2.5 font-medium">{t.adminCustomerName}</th>
                        <th className="px-3.5 py-2.5 font-medium">{t.adminPhone}</th>
                        <th className="px-3.5 py-2.5 font-medium">{t.adminPaymentMethod}</th>
                        <th className="px-3.5 py-2.5 font-medium">{t.activeUntil}</th>
                        <th className="px-3.5 py-2.5 font-medium">Status</th>
                        <th className="px-3.5 py-2.5 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredSubs.map((sub) => {
                        const rem = daysRemaining(sub.expiresAt);
                        const isExpired = sub.expiresAt <= Date.now();
                        const statusText = !sub.active
                          ? t.adminStatusDisabled
                          : isExpired
                            ? t.adminStatusExpired
                            : t.adminStatusActive;
                        const statusColor = !sub.active
                          ? 'text-amber-400'
                          : isExpired
                            ? 'text-red-400'
                            : 'text-emerald-400';

                        return (
                          <tr key={sub.id} className="hover:bg-white/[0.02]">
                            <td className="px-3.5 py-2.5 text-white font-medium whitespace-nowrap">
                              {sub.name}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-200 whitespace-nowrap">
                              {sub.phone}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-400 whitespace-nowrap">
                              {sub.paymentMethod} · <span className="font-mono tabular-nums text-slate-300">৳{sub.amountPaid}</span>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                              {formatDateShort(sub.expiresAt)} ({rem > 0 ? `${rem}d` : '0d'})
                            </td>
                            <td className={`px-3.5 py-2.5 font-medium whitespace-nowrap ${statusColor}`}>
                              {statusText}
                            </td>
                            <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handlePatchSubscriber(sub.id, { addDays: 30 })}
                                  className="px-2 py-1 rounded bg-[#1A202D] hover:bg-[#232B3D] text-slate-200 text-[11px]"
                                >
                                  {t.adminExtend30}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handlePatchSubscriber(sub.id, { active: !sub.active })}
                                  className="px-2 py-1 rounded bg-[#1A202D] hover:bg-[#232B3D] text-slate-200 text-[11px]"
                                >
                                  {sub.active ? t.adminDisable : t.adminEnable}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSubscriber(sub.id)}
                                  className="p-1 rounded bg-red-500/10 hover:bg-red-500/20 text-red-400"
                                  aria-label={t.adminDelete}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Trusted Admin Devices (Manual MAC Address Only — Permanent Unlock) */}
            <div className="rounded-xl bg-[#0B0D11] border border-amber-500/25 p-4 space-y-4">
              <div className="flex items-start gap-2.5">
                <MonitorSmartphone className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    {t.adminTrustedDevicesTitle}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    {lang === 'bn'
                      ? 'এখন আর কোনো নতুন/অটো MAC Address তৈরি হবে না। আপনার মোবাইল বা ডিভাইসের সঠিক MAC Address ম্যানুয়ালি বসিয়ে সেভ করুন — সেটি স্থায়ীভাবে সংরক্ষিত থাকবে এবং পরিবর্তন বা লগআউট হবে না।'
                      : 'No auto-generated MAC addresses are created. Enter your exact device MAC address manually and save — it stays permanently bound without changing or logging out.'}
                  </p>
                </div>
              </div>

              {/* Manual Add Device Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveDevice(newDeviceMac, newDeviceLabel);
                }}
                className="space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      {t.adminMacAddressLabel} *
                    </label>
                    <input
                      type="text"
                      required
                      value={newDeviceMac}
                      onChange={(e) => setNewDeviceMac(e.target.value)}
                      placeholder="AA:BB:CC:DD:EE:FF"
                      className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      {t.adminDeviceLabel}
                    </label>
                    <input
                      type="text"
                      value={newDeviceLabel}
                      onChange={(e) => setNewDeviceLabel(e.target.value)}
                      placeholder="My Phone / Smart TV"
                      className="w-full bg-[#131720] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={deviceSubmitting}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t.adminAddDeviceBtn}
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bindThisBrowser}
                    onChange={(e) => setBindThisBrowser(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>
                    {lang === 'bn'
                      ? 'এই ব্রাউজারেও এই MAC Address টি স্থায়ীভাবে সেভ রাখুন (যাতে বার বার আনলক করতে না হয়)'
                      : 'Also save this MAC address on this browser so it stays permanently unlocked'}
                  </span>
                </label>
              </form>

              {deviceMsg && (
                <p className={`text-xs ${deviceMsgIsError ? 'text-red-400' : 'text-emerald-400'}`}>
                  {deviceMsg}
                </p>
              )}

              <p className="text-[11px] text-slate-500 leading-relaxed">
                {lang === 'bn'
                  ? 'টিপস: যেকোনো ডিভাইসে একবার আনলক স্ক্রিন থেকে আপনার সংরক্ষিত সঠিক MAC Address টি বসালে সেটি স্থায়ীভাবে যুক্ত থাকবে। সিকিউরিটির কারণে ব্রাউজার ফোনের আসল হার্ডওয়্যার MAC নিজে পড়তে পারে না।'
                  : 'Tip: Enter the exact saved MAC address once on any authorized device from the unlock screen to keep it permanently unlocked. Browsers cannot read hardware Wi-Fi MAC addresses automatically.'}
              </p>

              {/* Saved Devices List */}
              {trustedDevices.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center rounded-lg border border-white/5 bg-[#11151D]">
                  {t.adminNoDevices}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#11151D]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-slate-400 bg-[#131720]">
                      <tr>
                        <th className="px-3.5 py-2 font-medium">{t.adminDeviceLabel}</th>
                        <th className="px-3.5 py-2 font-medium">{t.adminMacAddressLabel}</th>
                        <th className="px-3.5 py-2 font-medium">Status</th>
                        <th className="px-3.5 py-2 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {trustedDevices.map((dev) => {
                        const isOwnerDefault = dev.mac.toUpperCase() === 'FC:2A:46:A3:FB:17';
                        return (
                        <tr key={dev.id} className={isOwnerDefault ? 'bg-amber-400/5 hover:bg-amber-400/10' : 'hover:bg-white/[0.02]'}>
                          <td className="px-3.5 py-2.5 text-white font-medium whitespace-nowrap">
                            <span>{dev.label}</span>
                            {isOwnerDefault && (
                              <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400/20 text-amber-300 border border-amber-400/40">
                                {lang === 'bn' ? 'মালিকের ডিফল্ট' : 'Owner Default'}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono tabular-nums text-amber-300 whitespace-nowrap">
                            {dev.mac}
                          </td>
                          <td
                            className={`px-3.5 py-2 font-medium whitespace-nowrap ${
                              dev.active ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {dev.active ? t.adminStatusActive : t.adminStatusDisabled}
                          </td>
                          <td className="px-3.5 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleToggleDevice(dev.id, !dev.active)}
                                className="px-2 py-1 rounded bg-[#1A202D] hover:bg-[#232B3D] text-slate-200 text-[11px]"
                              >
                                {dev.active ? t.adminDisable : t.adminEnable}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteDevice(dev.id, dev.mac)}
                                className="p-1 rounded bg-red-500/10 hover:bg-red-500/20 text-red-400"
                                aria-label={t.adminDelete}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Live App Profile, Theme, Logo & Settings Customizer */}
            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="rounded-2xl bg-gradient-to-br from-[#172546] via-[#17203a] to-[#231942] border border-sky-400/40 p-4 sm:p-5 space-y-5 shadow-lg shadow-indigo-950/30"
            >
              {/* Software Profile & Design Customizer */}
              <div className="space-y-4 pb-4 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-fuchsia-500 to-amber-400 flex items-center justify-center shrink-0">
                    <Palette className="w-5 h-5 text-slate-950" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">
                      {lang === 'bn'
                        ? 'সফটওয়্যার প্রোফাইল ও ডিজাইন কন্ট্রোল (নাম, লোগো, কালার, লেখার সাইজ)'
                        : 'Software Profile & Live Design Studio'}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-300">
                      {lang === 'bn'
                        ? 'এখান থেকে পুরো সফটওয়্যারের নাম, লোগো, ব্যাকগ্রাউন্ড কালার ও লেখার সাইজ সাথে সাথে পরিবর্তন করুন।'
                        : 'Change app name, logo, background theme colors, and text size live.'}
                    </p>
                  </div>
                </div>

                {/* Logo Image Upload with Save & Delete */}
                <div className="rounded-xl bg-slate-950/45 border border-white/10 p-3.5 space-y-2.5">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      handleLogoFileChange(e.target.files?.[0] ?? null);
                      e.currentTarget.value = '';
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      title={lang === 'bn' ? 'ছবি পরিবর্তন করতে ট্যাপ করুন' : 'Tap to choose logo image'}
                      className="group relative w-20 h-20 rounded-2xl bg-slate-900 border-2 border-amber-400/50 hover:border-amber-300 overflow-hidden flex items-center justify-center shrink-0 shadow-md transition-colors cursor-pointer"
                    >
                      <img
                        src={currentLogoPreview}
                        alt="Software logo"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-slate-950/80 py-0.5 flex items-center justify-center gap-1 text-[10px] font-semibold text-amber-300">
                        <Upload className="w-3 h-3" />
                        {lang === 'bn' ? 'ছবি দিন' : 'Change'}
                      </span>
                    </button>
                    <div className="flex-1 min-w-[180px] space-y-2.5">
                      <p className="text-xs sm:text-sm font-medium text-slate-200">
                        {lang === 'bn'
                          ? 'ছবিতে ট্যাপ করে লোগো সিলেক্ট করুন, তারপর সেভ বা ডিলিট দিন।'
                          : 'Tap the image to select a logo, then Save or Delete.'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={logoBusy !== null || !hasUnsavedLogo}
                          onClick={() => void persistLogoUrl(currentLogoPreview, 'save')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 text-xs sm:text-sm font-bold transition-colors"
                        >
                          {logoBusy === 'save' ? (
                            <RefreshCw className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          <span>
                            {logoBusy === 'save'
                              ? lang === 'bn'
                                ? 'সেভ হচ্ছে...'
                                : 'Saving...'
                              : lang === 'bn'
                                ? 'সেভ'
                                : 'Save'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={logoBusy !== null || !hasCustomLogo}
                          onClick={handleDeleteLogo}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 disabled:opacity-40 disabled:cursor-not-allowed text-rose-200 text-xs sm:text-sm font-bold transition-colors"
                        >
                          {logoBusy === 'delete' ? (
                            <RefreshCw className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                          <span>
                            {logoBusy === 'delete'
                              ? lang === 'bn'
                                ? 'ডিলিট হচ্ছে...'
                                : 'Deleting...'
                              : lang === 'bn'
                                ? 'ডিলিট'
                                : 'Delete'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                  {logoNotice && (
                    <p
                      className={`text-xs font-medium px-2.5 py-1.5 rounded-lg border ${
                        logoNotice.tone === 'success'
                          ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                          : logoNotice.tone === 'error'
                            ? 'bg-rose-500/15 border-rose-400/30 text-rose-200'
                            : 'bg-amber-500/15 border-amber-400/30 text-amber-200'
                      }`}
                    >
                      {logoNotice.text}
                    </p>
                  )}
                </div>

                {/* Brand Name & Tagline */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs sm:text-sm font-medium text-slate-200 mb-1">
                      {lang === 'bn' ? 'সফটওয়্যারের মূল নাম' : 'Software Name'}
                    </label>
                    <input
                      type="text"
                      value={settingsForm.brandName}
                      onChange={(e) => setSettingsForm((prev) => ({ ...prev, brandName: e.target.value }))}
                      className="w-full bg-slate-950/70 border border-white/15 rounded-lg px-3 py-2.5 text-sm font-semibold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs sm:text-sm font-medium text-slate-200 mb-1">
                      {lang === 'bn' ? 'সাব-টাইটেল / ট্যাগলাইন' : 'Tagline / Subtitle'}
                    </label>
                    <input
                      type="text"
                      value={settingsForm.tagline}
                      onChange={(e) => setSettingsForm((prev) => ({ ...prev, tagline: e.target.value }))}
                      className="w-full bg-slate-950/70 border border-white/15 rounded-lg px-3 py-2.5 text-sm text-white"
                    />
                  </div>
                </div>

                {/* 6 Vibrant Theme Presets */}
                <div className="space-y-2">
                  <label className="block text-xs sm:text-sm font-medium text-slate-200">
                    {lang === 'bn' ? 'কালারফুল ব্যাকগ্রাউন্ড থিম বাছাই করুন' : 'Choose Background Theme'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        { id: 'midnight', label: 'Midnight Indigo', grad: 'from-[#162447] via-[#1f4068] to-[#533483]' },
                        { id: 'ocean', label: 'Ocean Blue', grad: 'from-[#062c43] via-[#054569] to-[#0e7490]' },
                        { id: 'royal', label: 'Royal Purple', grad: 'from-[#2e1065] via-[#581c87] to-[#be185d]' },
                        { id: 'emerald', label: 'Emerald Teal', grad: 'from-[#064e3b] via-[#0f766e] to-[#047857]' },
                        { id: 'crimson', label: 'Crimson Ruby', grad: 'from-[#4c0519] via-[#9f1239] to-[#c2410c]' },
                        { id: 'sunset', label: 'Warm Sunset', grad: 'from-[#431407] via-[#9a3412] to-[#ca8a04]' },
                      ] as const
                    ).map((theme) => {
                      const active = settingsForm.themePreset === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() =>
                            setSettingsForm((prev) => ({ ...prev, themePreset: theme.id, bgColorHex: '' }))
                          }
                          className={`rounded-xl p-2.5 border text-left transition-all ${
                            active
                              ? 'border-amber-300 ring-2 ring-amber-400/50 scale-[1.01]'
                              : 'border-white/15 hover:border-white/35'
                          } bg-gradient-to-br ${theme.grad}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs sm:text-sm font-bold text-white drop-shadow">{theme.label}</span>
                            {active && <Check className="w-4 h-4 text-amber-300 shrink-0" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Color Pickers + Font Scale */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-slate-950/50 border border-white/10 p-3 space-y-2">
                    <label className="block text-xs font-medium text-slate-200">
                      {lang === 'bn' ? 'কাস্টম ব্যাকগ্রাউন্ড কালার' : 'Custom BG Color'}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settingsForm.bgColorHex || '#0F1A36'}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, bgColorHex: e.target.value.toUpperCase() }))
                        }
                        className="w-10 h-9 rounded-lg border border-white/20 bg-transparent cursor-pointer"
                      />
                      <span className="text-xs font-mono text-slate-300 flex-1">
                        {settingsForm.bgColorHex || (lang === 'bn' ? 'থিম ডিফল্ট' : 'Theme')}
                      </span>
                      {settingsForm.bgColorHex && (
                        <button
                          type="button"
                          onClick={() => setSettingsForm((prev) => ({ ...prev, bgColorHex: '' }))}
                          className="text-[11px] text-amber-300 hover:underline"
                        >
                          {lang === 'bn' ? 'রিসেট' : 'Clear'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-950/50 border border-white/10 p-3 space-y-2">
                    <label className="block text-xs font-medium text-slate-200">
                      {lang === 'bn' ? 'কাস্টম অ্যাকসেন্ট কালার' : 'Custom Accent'}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settingsForm.accentColorHex || '#F59E0B'}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, accentColorHex: e.target.value.toUpperCase() }))
                        }
                        className="w-10 h-9 rounded-lg border border-white/20 bg-transparent cursor-pointer"
                      />
                      <span className="text-xs font-mono text-slate-300 flex-1">
                        {settingsForm.accentColorHex || (lang === 'bn' ? 'থিম ডিফল্ট' : 'Theme')}
                      </span>
                      {settingsForm.accentColorHex && (
                        <button
                          type="button"
                          onClick={() => setSettingsForm((prev) => ({ ...prev, accentColorHex: '' }))}
                          className="text-[11px] text-amber-300 hover:underline"
                        >
                          {lang === 'bn' ? 'রিসেট' : 'Clear'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-950/50 border border-white/10 p-3 space-y-2">
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
                      <Type className="w-3.5 h-3.5 text-sky-400" />
                      <span>{lang === 'bn' ? 'লেখার সাইজ' : 'Text Size'}</span>
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'normal', label: lang === 'bn' ? 'স্বাভাবিক' : 'Normal' },
                          { id: 'large', label: lang === 'bn' ? 'বড়' : 'Large' },
                          { id: 'xlarge', label: lang === 'bn' ? 'আরও বড়' : 'XL' },
                        ] as const
                      ).map((sz) => (
                        <button
                          key={sz.id}
                          type="button"
                          onClick={() => setSettingsForm((prev) => ({ ...prev, fontScale: sz.id }))}
                          className={`py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                            settingsForm.fontScale === sz.id
                              ? 'bg-sky-400 text-slate-950 border-sky-300'
                              : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                          }`}
                        >
                          {sz.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Settings2 className="w-5 h-5 text-sky-400 shrink-0" />
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    {lang === 'bn' ? 'অ্যাপ সেটিংস ও আসল APK / EXE ডাউনলোড লিংক' : 'App Settings & Native APK/EXE Links'}
                  </h3>
                  <p className="text-xs text-slate-300">
                    {lang === 'bn'
                      ? 'এখান থেকে অথবা উপরের AI চ্যাটবটে বলে সরাসরি পরিবর্তন করতে পারবেন।'
                      : 'Edit here directly or ask the AI Chatbot above to update.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {lang === 'bn' ? 'ফ্রি ট্রায়াল সময় (মিনিট)' : 'Free Trial (Minutes)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={settingsForm.trialMinutes}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, trialMinutes: Number(e.target.value) || 5 }))
                    }
                    className="w-full bg-slate-950/70 border border-white/15 rounded-lg px-3 py-2 text-sm font-mono text-white"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 pt-5">
                  <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.announcementEnabled}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({ ...prev, announcementEnabled: e.target.checked }))
                      }
                      className="accent-amber-400"
                    />
                    <span>{lang === 'bn' ? 'নোটিশ ব্যানার চালু' : 'Show Notice'}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-red-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.maintenanceMode}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({ ...prev, maintenanceMode: e.target.checked }))
                      }
                      className="accent-red-400"
                    />
                    <span>{lang === 'bn' ? 'মেইনটেনেন্স মোড' : 'Maintenance'}</span>
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-300 mb-1">
                    {lang === 'bn' ? 'হোম পেজ নোটিশ বার্তা' : 'Announcement Banner Text'}
                  </label>
                  <input
                    type="text"
                    value={settingsForm.announcementText}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, announcementText: e.target.value }))
                    }
                    placeholder={lang === 'bn' ? 'যেমন: আজ রাত ৮টায় লাইভ খেলা দেখুন!' : 'e.g. Live match tonight at 8 PM!'}
                    className="w-full bg-slate-950/70 border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Android Mobile APK URL (https://...)</label>
                  <input
                    type="url"
                    value={settingsForm.androidApkUrl}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, androidApkUrl: e.target.value }))
                    }
                    placeholder="https://.../SSF-TV.apk"
                    className="w-full bg-slate-950/70 border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Android TV APK URL (https://...)</label>
                  <input
                    type="url"
                    value={settingsForm.androidTvApkUrl}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, androidTvApkUrl: e.target.value }))
                    }
                    placeholder="https://.../SSF-TV-Box.apk"
                    className="w-full bg-slate-950/70 border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Windows / PC Installer URL (https://...)</label>
                  <input
                    type="url"
                    value={settingsForm.windowsExeUrl}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, windowsExeUrl: e.target.value }))
                    }
                    placeholder="https://.../SSF-TV-Setup.exe"
                    className="w-full bg-slate-950/70 border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">iPhone App / Store URL (https://...)</label>
                  <input
                    type="url"
                    value={settingsForm.iosAppUrl}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, iosAppUrl: e.target.value }))
                    }
                    placeholder="https://apps.apple.com/..."
                    className="w-full bg-slate-950/70 border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-amber-400/10 border border-amber-400/35 p-3 flex flex-wrap items-center justify-between gap-2.5">
                <p className="text-xs text-amber-100 leading-relaxed flex-1 min-w-[200px]">
                  {lang === 'bn'
                    ? 'আসল MB সাইজের Android .apk / Windows ইনস্টলার বানাতে নিচের বাটনে চাপ দিয়ে PWABuilder থেকে ফ্রি প্যাকেজ ডাউনলোড করুন, তারপর Drive/GitHub-এ আপলোড করে উপরের ঘরে লিংক বসান।'
                    : 'Generate a real signed Android .apk / Windows package free on PWABuilder, host it on Drive/GitHub, and paste the link above.'}
                </p>
                <a
                  href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(
                    typeof window !== 'undefined' ? `${window.location.origin}/` : '',
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ফ্রি APK / EXE বানান (PWABuilder)' : 'Build Real APK / EXE'}</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                {settingsMsg ? (
                  <span className="text-xs sm:text-sm text-emerald-300 font-medium">{settingsMsg}</span>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    {lang === 'bn'
                      ? 'লিংক সেভ করলেই ডাউনলোড প্যানেল থেকে গ্রাহকরা সরাসরি আসল .apk / .exe ডাউনলোড করতে পারবে।'
                      : 'Once saved, users will download the real .apk / .exe directly from the Download panel.'}
                  </span>
                )}
                <button
                  type="submit"
                  disabled={settingsSaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-bold"
                >
                  <Check className="w-4 h-4" />
                  {settingsSaving
                    ? lang === 'bn'
                      ? 'সেভ হচ্ছে...'
                      : 'Saving...'
                    : lang === 'bn'
                      ? 'সেটিংস সেভ করুন'
                      : 'Save Settings'}
                </button>
              </div>
            </form>

            {/* Bottom Section: Admin HTML Extract & Backup Downloads (Moved from public page) */}
            <div className="rounded-2xl bg-gradient-to-br from-[#1C243D] via-[#172138] to-[#1D1B36] border border-amber-400/40 p-4 sm:p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <FileCode2 className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    {lang === 'bn'
                      ? 'HTML Extract ফাইল ও ব্যাকআপ ডাউনলোড (শুধু এডমিন)'
                      : 'HTML Extract & Backup Downloads (Admin Only)'}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-200 mt-0.5 leading-relaxed">
                    {lang === 'bn'
                      ? 'মূল পেজ থেকে সরিয়ে এখানে রাখা হয়েছে — পুরো অ্যাপের ডেটা ও লঞ্চারসহ সম্পূর্ণ Extracted HTML ফাইল অথবা ডিভাইস শর্টকাট ডাউনলোড করুন।'
                      : 'Moved here from the public page — download the complete extracted HTML snapshot (subscribers, payments, devices, order) or device launchers.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={exportingHtml}
                onClick={() => void handleExportHtml()}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 hover:brightness-105 disabled:opacity-60 text-slate-950 text-sm sm:text-base font-extrabold shadow-lg transition-all"
              >
                <Download className="w-5 h-5 shrink-0" />
                <span>
                  {exportingHtml
                    ? lang === 'bn'
                      ? 'HTML Extract তৈরি হচ্ছে...'
                      : 'Preparing Extracted HTML...'
                    : lang === 'bn'
                      ? 'সম্পূর্ণ HTML Extract ফাইল ডাউনলোড করুন (.html)'
                      : 'Download Full Extracted HTML (.html)'}
                </span>
              </button>

              {exportMsg && (
                <p className="text-xs sm:text-sm text-emerald-300 font-medium">{exportMsg}</p>
              )}

              <div className="flex flex-wrap gap-2">
                <a
                  href="/api/download/launcher?device=android"
                  download="SSF-SMART-LIVE-TV-Android-Mobile.html"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-xs font-semibold text-emerald-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Android (.html)</span>
                </a>
                <a
                  href="/api/download/launcher?device=tv"
                  download="SSF-SMART-LIVE-TV-Android-TV.html"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/40 text-xs font-semibold text-violet-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Android TV (.html)</span>
                </a>
                <a
                  href="/api/download/launcher?device=pc"
                  download="SSF-SMART-LIVE-TV-Laptop-PC.html"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-xs font-semibold text-sky-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PC / Laptop (.html)</span>
                </a>
                <a
                  href="/api/download/launcher?device=ios"
                  download="SSF-SMART-LIVE-TV-iPhone.html"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-xs font-semibold text-rose-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>iPhone (.html)</span>
                </a>
                <a
                  href="/api/download/windows-shortcut"
                  download="SSF-SMART-LIVE-TV.url"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-slate-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Windows (.url)</span>
                </a>
                <a
                  href="/api/download/mac-shortcut"
                  download="SSF-SMART-LIVE-TV.webloc"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-slate-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Mac (.webloc)</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
