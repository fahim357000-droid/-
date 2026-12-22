import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  KeyRound,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Shield,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import {
  APP_CONFIG,
  SUBSCRIPTION_PLANS,
  buildSupportMailtoUrl,
  buildWhatsappUrl,
} from '../config/appConfig.ts';
import { TRANSLATIONS, type Lang } from '../i18n/translations.ts';
import type {
  AuthSession,
  PaymentConfigResponse,
  PaymentMethod,
  PaymentRequestStatus,
  SubscriptionPlan,
} from '../types/tv.ts';
import { getSavedDeviceMac, normalizeMacInput, saveDeviceMac } from '../utils/deviceId.ts';

interface SubscriptionModalProps {
  open: boolean;
  expiredBanner?: boolean;
  onClose: () => void;
  onSwitchToAdmin: () => void;
  onDeviceAuthenticated?: (session: AuthSession) => void;
  brandName?: string;
  brandLogoUrl?: string;
  lang: Lang;
}

interface SubmittedOrder {
  orderId: string;
  phone: string;
  status: PaymentRequestStatus;
  amountBdt: number;
  method: PaymentMethod;
  planId: '1m' | '3m' | '6m' | '1y';
}

const LS_LAST_ORDER = 'ssf_tv_last_order_v1';

function loadLastOrder(): SubmittedOrder | null {
  try {
    const raw = localStorage.getItem(LS_LAST_ORDER);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SubmittedOrder>;
    if (
      parsed &&
      typeof parsed.orderId === 'string' &&
      typeof parsed.phone === 'string' &&
      (parsed.status === 'pending' || parsed.status === 'approved' || parsed.status === 'rejected')
    ) {
      return {
        orderId: parsed.orderId,
        phone: parsed.phone,
        status: parsed.status,
        amountBdt: typeof parsed.amountBdt === 'number' ? parsed.amountBdt : 0,
        method: 'bKash',
        planId:
          parsed.planId === '1m' || parsed.planId === '3m' || parsed.planId === '6m' || parsed.planId === '1y'
            ? parsed.planId
            : '3m',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveLastOrder(order: SubmittedOrder | null): void {
  try {
    if (!order) {
      localStorage.removeItem(LS_LAST_ORDER);
    } else {
      localStorage.setItem(LS_LAST_ORDER, JSON.stringify(order));
    }
  } catch {
    // Ignore storage failures
  }
}

export function SubscriptionModal({
  open,
  expiredBanner = false,
  onClose,
  onSwitchToAdmin,
  onDeviceAuthenticated,
  brandName = '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥',
  brandLogoUrl = '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg',
  lang,
}: SubscriptionModalProps) {
  const t = TRANSLATIONS[lang];
  const [activeTab, setActiveTab] = useState<'pay' | 'login' | 'mac'>('pay');
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>(SUBSCRIPTION_PLANS[1]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Direct online payment form state
  const [payerName, setPayerName] = useState('');
  const [subPhone, setSubPhone] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [txId, setTxId] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState<SubmittedOrder | null>(() => loadLastOrder());
  const [checkingOrder, setCheckingOrder] = useState(false);

  // Customer mobile login state
  const [loginPhone, setLoginPhone] = useState(() => loadLastOrder()?.phone ?? '');
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Auto-payment gateway capabilities (booleans only, zero secrets)
  const [payConfig, setPayConfig] = useState<PaymentConfigResponse>({
    bkashAutoEnabled: false,
    smsAutoEnabled: false,
  });
  const [bkashRedirecting, setBkashRedirecting] = useState(false);

  // Manual MAC address unlock state
  const [macInput, setMacInput] = useState(() => getSavedDeviceMac() ?? '');
  const [macError, setMacError] = useState<string | null>(null);
  const [macSubmitting, setMacSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch('/api/payments/config', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<PaymentConfigResponse>) : null))
      .then((data) => {
        if (data) setPayConfig(data);
      })
      .catch(() => {
        // Keep defaults
      });
  }, [open]);

  // Auto-poll pending payment order every 5 seconds so approval unlocks TV automatically without tapping Refresh
  useEffect(() => {
    if (!open || !lastOrder || lastOrder.status !== 'pending') return;
    const timer = setInterval(() => {
      fetch(
        `/api/payments/status/${encodeURIComponent(lastOrder.orderId)}?phone=${encodeURIComponent(lastOrder.phone)}`,
        { cache: 'no-store' },
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { status?: PaymentRequestStatus } | null) => {
          if (!data?.status || data.status === 'pending') return;
          const updated: SubmittedOrder = { ...lastOrder, status: data.status };
          setLastOrder(updated);
          saveLastOrder(updated);
          if (data.status === 'approved') {
            fetch('/api/auth/subscriber-login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ phone: lastOrder.phone }),
            })
              .then((lr) => (lr.ok ? (lr.json() as Promise<AuthSession>) : null))
              .then((session) => {
                if (session && session.token && onDeviceAuthenticated) {
                  onDeviceAuthenticated(session);
                  onClose();
                }
              })
              .catch(() => {
                // Keep approved button visible
              });
          }
        })
        .catch(() => {
          // Ignore transient poll failures
        });
    }, 5000);
    return () => clearInterval(timer);
  }, [open, lastOrder, onDeviceAuthenticated, onClose]);

  if (!open) return null;

  const handleBkashAutoPay = async () => {
    setPayError(null);
    const cleanedPhone = subPhone.trim();
    if (!cleanedPhone) {
      setPayError(
        lang === 'bn'
          ? 'আগে আপনার সাবস্ক্রিপশন মোবাইল নাম্বারটি লিখুন।'
          : 'Please enter your mobile number first.',
      );
      return;
    }
    setBkashRedirecting(true);
    try {
      const res = await fetch('/api/payments/bkash/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlan.id,
          name: payerName.trim(),
          phone: cleanedPhone,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.bkashURL !== 'string') {
        setPayError(
          data?.message ||
            (lang === 'bn' ? 'bKash পেমেন্ট শুরু করা যায়নি।' : 'Could not launch bKash checkout.'),
        );
        return;
      }
      const parsed = new URL(data.bkashURL);
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.protocol === 'https:' &&
        (host.endsWith('.bka.sh') || host === 'bka.sh' || host.endsWith('.bkash.com') || host === 'bkash.com')
      ) {
        window.location.assign(parsed.toString());
      } else {
        setPayError(lang === 'bn' ? 'নিরাপদ bKash লিংক পাওয়া যায়নি।' : 'Invalid bKash payment URL.');
      }
    } catch {
      setPayError(lang === 'bn' ? 'সার্ভারে সংযোগ করা যাচ্ছে না।' : 'Could not reach the server.');
    } finally {
      setBkashRedirecting(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmitPayment = async (e: FormEvent) => {
    e.preventDefault();
    setPayError(null);
    const cleanedPhone = subPhone.trim();
    const cleanedTx = txId.trim();
    if (!cleanedPhone || !cleanedTx) {
      setPayError(
        lang === 'bn'
          ? 'মোবাইল নাম্বার ও ট্রানজেকশন আইডি (TrxID) লিখুন।'
          : 'Enter your mobile number and Transaction ID (TrxID).',
      );
      return;
    }

    setPaySubmitting(true);
    try {
      const res = await fetch('/api/payments/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlan.id,
          method: 'bKash' as PaymentMethod,
          name: payerName.trim(),
          phone: cleanedPhone,
          senderNumber: senderNumber.trim() || cleanedPhone,
          txId: cleanedTx,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.error === 'duplicate_txid') {
          setPayError(t.onlinePayDuplicateTx);
        } else {
          setPayError(
            data?.message ||
              (lang === 'bn' ? 'পেমেন্ট জমা দেওয়া যায়নি। সঠিক তথ্য দিন।' : 'Could not submit payment.'),
          );
        }
        return;
      }

      const order: SubmittedOrder = {
        orderId: String(data.orderId),
        phone: String(data.phone),
        status: data.status as PaymentRequestStatus,
        amountBdt: Number(data.amountBdt) || selectedPlan.priceBdt,
        method: 'bKash',
        planId: selectedPlan.id,
      };
      setLastOrder(order);
      saveLastOrder(order);
      setLoginPhone(order.phone);
      setTxId('');

      // If matched against an authenticated SMS receipt, unlock & start Live TV immediately!
      if (data?.autoActivated && data?.authSession?.token && onDeviceAuthenticated) {
        onDeviceAuthenticated(data.authSession as AuthSession);
        onClose();
      }
    } catch {
      setPayError(
        lang === 'bn' ? 'সার্ভারে সংযোগ করা যাচ্ছে না।' : 'Could not reach the server.',
      );
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleCheckOrderStatus = async () => {
    if (!lastOrder || checkingOrder) return;
    setCheckingOrder(true);
    setPayError(null);
    try {
      const res = await fetch(
        `/api/payments/status/${encodeURIComponent(lastOrder.orderId)}?phone=${encodeURIComponent(lastOrder.phone)}`,
        { cache: 'no-store' },
      );
      if (!res.ok) {
        setPayError(
          lang === 'bn' ? 'অর্ডারটি খুঁজে পাওয়া যায়নি।' : 'Order status could not be found.',
        );
        return;
      }
      const data = await res.json();
      const updated: SubmittedOrder = {
        ...lastOrder,
        status: data.status as PaymentRequestStatus,
      };
      setLastOrder(updated);
      saveLastOrder(updated);
    } catch {
      setPayError(
        lang === 'bn' ? 'সার্ভারে সংযোগ করা যাচ্ছে না।' : 'Could not reach the server.',
      );
    } finally {
      setCheckingOrder(false);
    }
  };

  const handleSubscriberLogin = async (phoneToUse: string) => {
    const cleaned = phoneToUse.trim();
    if (!cleaned) {
      setLoginError(t.invalidPhone);
      return;
    }
    setLoginSubmitting(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/auth/subscriber-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleaned }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.token) {
        if (data?.code === 'INVALID_PHONE') {
          setLoginError(t.invalidPhone);
        } else if (data?.code === 'EXPIRED') {
          setLoginError(t.phoneExpired);
        } else if (data?.code === 'DISABLED') {
          setLoginError(t.phoneDisabled);
        } else {
          setLoginError(t.phoneNotFound);
        }
        return;
      }
      if (onDeviceAuthenticated) {
        onDeviceAuthenticated(data as AuthSession);
      }
      onClose();
    } catch {
      setLoginError(
        lang === 'bn' ? 'সার্ভারে সংযোগ করা যাচ্ছে না।' : 'Could not reach the server.',
      );
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleMacUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setMacError(null);
    const normalized = normalizeMacInput(macInput);
    if (!normalized) {
      setMacError(
        lang === 'bn'
          ? 'সঠিক MAC Address দিন (যেমন AA:BB:CC:DD:EE:FF)।'
          : 'Enter a valid MAC address (e.g. AA:BB:CC:DD:EE:FF).',
      );
      return;
    }
    setMacSubmitting(true);
    try {
      const res = await fetch('/api/auth/device-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mac: normalized }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.token) {
        setMacError(
          lang === 'bn'
            ? 'এই MAC Address টি এডমিন প্যানেলে যুক্ত বা সচল নেই।'
            : 'This MAC address is not authorized or active.',
        );
        return;
      }
      saveDeviceMac(normalized);
      if (onDeviceAuthenticated) {
        onDeviceAuthenticated(data as AuthSession);
      }
      onClose();
    } catch {
      setMacError(
        lang === 'bn' ? 'সার্ভারে সংযোগ করা যাচ্ছে না।' : 'Could not reach the server.',
      );
    } finally {
      setMacSubmitting(false);
    }
  };

  const targetPayNumber = APP_CONFIG.bkashNumber;
  const targetPayRaw = APP_CONFIG.bkashRaw;

  const paymentWhatsappMessage = lastOrder
    ? lang === 'bn'
      ? `আসসালামু আলাইকুম, আমি 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥-তে অনলাইন পেমেন্ট জমা দিয়েছি। অর্ডার আইডি: ${lastOrder.orderId}, মোবাইল: ${lastOrder.phone}, পরিমাণ: ${lastOrder.amountBdt} টাকা (${lastOrder.method})।`
      : `Hello, I submitted an online payment on 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥. Order ID: ${lastOrder.orderId}, Phone: ${lastOrder.phone}, Amount: ${lastOrder.amountBdt} BDT (${lastOrder.method}).`
    : lang === 'bn'
      ? `আসসালামু আলাইকুম, আমি 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥-এর "${selectedPlan.labelBn} (${selectedPlan.priceBdt} টাকা)" প্যাকেজ সম্পর্কে যোগাযোগ করছি।`
      : `Hello, I am contacting regarding the 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 ${selectedPlan.labelEn} (${selectedPlan.priceBdt} BDT) plan.`;

  const supportMailHref = buildSupportMailtoUrl(
    '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 Subscription Support',
    `Plan: ${selectedPlan.labelEn} (${selectedPlan.priceBdt} BDT)\n`,
  );

  const PLAN_STYLES: Record<
    SubscriptionPlan['id'],
    { gradient: string; border: string; badgeBg: string; priceText: string; checkBg: string }
  > = {
    '1m': {
      gradient: 'from-sky-500/25 via-blue-500/15 to-[#162036]',
      border: 'border-sky-400/50 hover:border-sky-300',
      badgeBg: 'bg-sky-400 text-slate-950',
      priceText: 'text-sky-200',
      checkBg: 'bg-sky-400 text-slate-950',
    },
    '3m': {
      gradient: 'from-amber-400/30 via-orange-500/20 to-[#241E1C]',
      border: 'border-amber-400/60 hover:border-amber-300',
      badgeBg: 'bg-amber-400 text-slate-950',
      priceText: 'text-amber-300',
      checkBg: 'bg-amber-400 text-slate-950',
    },
    '6m': {
      gradient: 'from-violet-500/25 via-purple-500/15 to-[#1E1A36]',
      border: 'border-violet-400/50 hover:border-violet-300',
      badgeBg: 'bg-violet-400 text-slate-950',
      priceText: 'text-violet-200',
      checkBg: 'bg-violet-400 text-slate-950',
    },
    '1y': {
      gradient: 'from-emerald-500/25 via-teal-500/15 to-[#132826]',
      border: 'border-emerald-400/50 hover:border-emerald-300',
      badgeBg: 'bg-emerald-400 text-slate-950',
      priceText: 'text-emerald-300',
      checkBg: 'bg-emerald-400 text-slate-950',
    },
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/75 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sub-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[94vh] flex flex-col bg-gradient-to-b from-[#1A243B] via-[#141D30] to-[#111827] border border-white/20 rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Vibrant Top Brand Accent Strip */}
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-400 via-[#E2136E] to-emerald-400 shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 border-b border-white/15 flex items-start justify-between gap-3 shrink-0 bg-white/[0.03]">
          <div className="flex items-start gap-3">
            <img
              src={brandLogoUrl || '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg'}
              alt={brandName}
              className="w-11 h-11 rounded-xl object-cover border border-amber-400/50 shadow-md shrink-0 mt-0.5"
            />
            <div>
              <h2
                id="sub-modal-title"
                className="font-display text-lg sm:text-2xl font-bold text-white leading-tight"
              >
                {t.plansTitle}
              </h2>
              <p className="text-xs sm:text-sm text-slate-200 mt-1 leading-relaxed">
                {lang === 'bn'
                  ? 'বিকাশে টাকা পাঠিয়ে নিচে TrxID দিন — অনুমোদন হলেই লাইভ টিভি চালু হবে।'
                  : 'Send payment via bKash and submit your TrxID below to unlock Live TV.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 text-slate-200 hover:text-white hover:bg-white/20 transition-colors shrink-0"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* High-Contrast Pill Tabs */}
        <div className="px-4 sm:px-6 py-3 shrink-0 bg-[#101827]/70 border-b border-white/10">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-white/10 border border-white/10">
            <button
              type="button"
              onClick={() => setActiveTab('pay')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                activeTab === 'pay'
                  ? 'bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-950 shadow-md'
                  : 'text-slate-100 hover:bg-white/10'
              }`}
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>{t.onlinePayTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('login')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                activeTab === 'login'
                  ? 'bg-gradient-to-r from-sky-400 to-cyan-300 text-slate-950 shadow-md'
                  : 'text-slate-100 hover:bg-white/10'
              }`}
            >
              <Phone className="w-4 h-4 shrink-0" />
              <span>{t.loginTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mac')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                activeTab === 'mac'
                  ? 'bg-gradient-to-r from-emerald-400 to-teal-300 text-slate-950 shadow-md'
                  : 'text-slate-100 hover:bg-white/10'
              }`}
            >
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>{t.macTab}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5">
          {expiredBanner && (
            <div className="px-4 py-3.5 rounded-xl bg-red-500/20 border border-red-400/50 text-sm text-red-100 leading-relaxed">
              <strong className="font-bold text-white">{t.subscriptionExpiredTitle}: </strong>
              {t.subscriptionExpiredDesc}
            </div>
          )}

          {activeTab === 'pay' && (
            <>
              {/* Submitted Order Receipt / Live Status Tracker */}
              {lastOrder && (
                <div
                  className={`rounded-2xl border-2 p-4 space-y-3 shadow-lg ${
                    lastOrder.status === 'approved'
                      ? 'bg-emerald-500/20 border-emerald-400'
                      : lastOrder.status === 'rejected'
                        ? 'bg-red-500/20 border-red-400'
                        : 'bg-amber-400/15 border-amber-400/70'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {lastOrder.status === 'approved' ? (
                      <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0 mt-0.5" />
                    ) : lastOrder.status === 'rejected' ? (
                      <XCircle className="w-6 h-6 text-red-300 shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-6 h-6 text-amber-300 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      <p className="text-base font-bold text-white">
                        {lastOrder.status === 'approved'
                          ? t.onlinePayStatusApproved
                          : lastOrder.status === 'rejected'
                            ? t.onlinePayStatusRejected
                            : t.onlinePaySuccessTitle}
                      </p>
                      <p className="text-sm text-slate-100">
                        {t.onlinePayOrderIdLabel}:{' '}
                        <span className="font-mono font-bold text-amber-300">
                          {lastOrder.orderId}
                        </span>
                        {' · '}
                        <span className="font-mono text-white">{lastOrder.phone}</span>
                        {' · '}
                        <span className="font-bold text-white tabular-nums">
                          ৳{lastOrder.amountBdt}
                        </span>
                      </p>
                      {lastOrder.status === 'pending' && (
                        <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                          {t.onlinePaySuccessDesc}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {lastOrder.status === 'approved' ? (
                      <button
                        type="button"
                        onClick={() => void handleSubscriberLogin(lastOrder.phone)}
                        disabled={loginSubmitting}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-slate-950 text-sm font-bold transition-colors shadow-md"
                      >
                        <Check className="w-4 h-4" />
                        {loginSubmitting ? t.checkingAccess : t.onlinePayLoginNow}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleCheckOrderStatus()}
                        disabled={checkingOrder}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-sm font-semibold text-white transition-colors"
                      >
                        <RefreshCw className={`w-4 h-4 ${checkingOrder ? 'animate-spin' : ''}`} />
                        {t.onlinePayCheckStatus}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setLastOrder(null);
                        saveLastOrder(null);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      {t.onlinePayNewBtn}
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 1: Choose Subscription Plan */}
              <section className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-amber-400 text-slate-950 text-sm font-extrabold flex items-center justify-center shrink-0">
                    {lang === 'bn' ? '১' : '1'}
                  </span>
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    {lang === 'bn' ? 'প্যাকেজ নির্বাচন করুন' : 'Choose Your Plan'}
                  </h3>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {SUBSCRIPTION_PLANS.map((plan) => {
                    const selected = selectedPlan.id === plan.id;
                    const badge = lang === 'bn' ? plan.badgeBn : plan.badgeEn;
                    const style = PLAN_STYLES[plan.id];
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setSelectedPlan(plan)}
                        className={`relative rounded-2xl p-3.5 sm:p-4 text-left border-2 bg-gradient-to-br transition-all ${style.gradient} ${
                          selected
                            ? 'border-white ring-2 ring-amber-300/80 shadow-xl scale-[1.02]'
                            : `${style.border} opacity-90 hover:opacity-100`
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <p className="text-sm sm:text-base font-bold text-white">
                            {lang === 'bn' ? plan.labelBn : plan.labelEn}
                          </p>
                          {selected && (
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${style.checkBg}`}
                            >
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <p
                          className={`font-display text-3xl font-extrabold tabular-nums mt-1.5 leading-none ${style.priceText}`}
                        >
                          ৳{plan.priceBdt}
                        </p>
                        <p className="text-xs sm:text-sm font-medium text-slate-100 mt-2 tabular-nums">
                          {lang === 'bn' ? plan.durationBn : plan.durationEn}
                        </p>
                        {badge && (
                          <span
                            className={`inline-block mt-2 px-2 py-0.5 rounded-full text-[11px] font-bold ${style.badgeBg}`}
                          >
                            {badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* STEP 2 & STEP 3 wrapped inside payment form */}
              <form onSubmit={(e) => void handleSubmitPayment(e)} className="space-y-5">
                {/* STEP 2: Send Money via bKash */}
                <section className="rounded-2xl bg-gradient-to-br from-[#E2136E]/25 via-[#2A1633] to-[#1A1630] border-2 border-[#E2136E]/75 p-4 sm:p-5 space-y-4 shadow-lg">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-full bg-[#E2136E] text-white text-sm font-extrabold flex items-center justify-center shrink-0 shadow">
                        {lang === 'bn' ? '২' : '2'}
                      </span>
                      <h3 className="text-base sm:text-lg font-bold text-white">
                        {lang === 'bn' ? 'বিকাশে (bKash) টাকা পাঠান' : 'Send Money via bKash'}
                      </h3>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-amber-400 text-slate-950 text-xs sm:text-sm font-extrabold tabular-nums shadow">
                      {lang === 'bn' ? selectedPlan.labelBn : selectedPlan.labelEn} · ৳{selectedPlan.priceBdt}
                    </span>
                  </div>

                  {payConfig.bkashAutoEnabled && (
                    <button
                      type="button"
                      disabled={bkashRedirecting}
                      onClick={() => void handleBkashAutoPay()}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#E2136E] hover:bg-[#F51B7F] disabled:opacity-50 text-white text-sm sm:text-base font-bold transition-colors shadow-lg"
                    >
                      <CreditCard className="w-5 h-5" />
                      {bkashRedirecting
                        ? lang === 'bn'
                          ? 'bKash পেজ খুলছে...'
                          : 'Opening bKash...'
                        : lang === 'bn'
                          ? `bKash দিয়ে অটো পেমেন্ট করুন (৳${selectedPlan.priceBdt})`
                          : `Pay Automatically with bKash (৳${selectedPlan.priceBdt})`}
                    </button>
                  )}

                  {/* Highlighted bKash Number Box */}
                  <div className="rounded-xl bg-[#140F20]/85 border border-white/15 p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs sm:text-sm font-medium text-pink-200">
                          {lang === 'bn' ? 'বিকাশ পার্সোনাল নাম্বার (Send Money)' : 'bKash Personal Number (Send Money)'}
                        </p>
                        <p className="text-2xl sm:text-3xl font-mono font-extrabold tabular-nums text-white tracking-wide mt-0.5">
                          {targetPayNumber}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopy('bKash', targetPayRaw)}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs sm:text-sm font-bold text-white transition-colors"
                        >
                          {copiedKey === 'bKash' ? (
                            <Check className="w-4 h-4 text-emerald-300" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                          {copiedKey === 'bKash' ? t.copied : t.copyNumber}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopy('amount', String(selectedPlan.priceBdt))}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-xs sm:text-sm font-extrabold text-slate-950 tabular-nums transition-colors"
                        >
                          {copiedKey === 'amount' ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                          {copiedKey === 'amount' ? t.copied : `৳${selectedPlan.priceBdt}`}
                        </button>
                      </div>
                    </div>

                    <a
                      href="tel:*247%23"
                      onClick={() => {
                        void handleCopy('bKash', targetPayRaw);
                      }}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#E2136E] hover:bg-[#F51B7F] text-white text-sm sm:text-base font-bold transition-colors shadow-md"
                    >
                      <Smartphone className="w-4 h-4" />
                      {lang === 'bn'
                        ? 'নাম্বার কপি করে *247# ডায়াল করুন'
                        : 'Copy Number & Dial *247#'}
                    </a>
                  </div>

                  {/* Crisp 3-Step Instructions */}
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-start gap-2.5 text-sm text-slate-100 leading-snug">
                      <span className="w-5 h-5 rounded-full bg-pink-400/30 border border-pink-300/60 text-pink-100 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {lang === 'bn' ? '১' : '1'}
                      </span>
                      <span>
                        {lang === 'bn'
                          ? `উপরের নাম্বারে bKash থেকে `
                          : `Send `}
                        <strong className="text-amber-300 font-bold tabular-nums">
                          ৳{selectedPlan.priceBdt}
                        </strong>
                        {lang === 'bn'
                          ? ' Send Money করুন।'
                          : ' via bKash Send Money to the number above.'}
                      </span>
                    </div>
                    <div className="flex items-start gap-2.5 text-sm text-slate-100 leading-snug">
                      <span className="w-5 h-5 rounded-full bg-emerald-400/30 border border-emerald-300/60 text-emerald-100 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {lang === 'bn' ? '২' : '2'}
                      </span>
                      <span>
                        {lang === 'bn'
                          ? 'টাকা সরাসরি মালিকের মোবাইলে যাবে — কখনো আপনার PIN বা OTP চাওয়া হবে না।'
                          : 'Money goes directly to the owner — we never ask for your PIN or OTP.'}
                      </span>
                    </div>
                    <div className="flex items-start gap-2.5 text-sm text-slate-100 leading-snug">
                      <span className="w-5 h-5 rounded-full bg-amber-400/30 border border-amber-300/60 text-amber-100 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {lang === 'bn' ? '৩' : '3'}
                      </span>
                      <span>
                        {lang === 'bn'
                          ? 'SMS-এ পাওয়া TrxID নিচের বক্সে লিখে জমা দিন।'
                          : 'Enter the TrxID from your bKash SMS below and submit.'}
                      </span>
                    </div>
                  </div>
                </section>

                {/* STEP 3: Submit Details & TrxID */}
                <section className="rounded-2xl bg-[#1A2540] border border-sky-400/35 p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-full bg-emerald-400 text-slate-950 text-sm font-extrabold flex items-center justify-center shrink-0">
                        {lang === 'bn' ? '৩' : '3'}
                      </span>
                      <h3 className="text-base sm:text-lg font-bold text-white">
                        {lang === 'bn' ? 'আপনার তথ্য ও TrxID জমা দিন' : 'Submit Your Info & TrxID'}
                      </h3>
                    </div>
                    {(payConfig.bkashAutoEnabled || payConfig.smsAutoEnabled) && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-400/20 border border-emerald-400/50 text-emerald-200 text-xs font-bold">
                        {lang === 'bn' ? 'অটো চালু সক্রিয়' : 'Instant Auto Active'}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-sm font-semibold text-slate-100 mb-1.5">
                        {t.adminCustomerName}
                      </label>
                      <input
                        type="text"
                        value={payerName}
                        onChange={(e) => setPayerName(e.target.value)}
                        placeholder={lang === 'bn' ? 'আপনার নাম লিখুন' : 'Your full name'}
                        className="w-full bg-[#0F172A] border border-white/20 rounded-xl px-4 py-3 text-sm sm:text-base text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-100 mb-1.5">
                        {t.customerPhoneLabel} <span className="text-amber-300">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={subPhone}
                        onChange={(e) => setSubPhone(e.target.value)}
                        placeholder={t.customerPhonePlaceholder}
                        className="w-full bg-[#0F172A] border border-white/20 rounded-xl px-4 py-3 text-sm sm:text-base font-mono text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-100 mb-1.5">
                        {t.onlinePaySenderLabel} <span className="text-amber-300">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={senderNumber}
                        onChange={(e) => setSenderNumber(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className="w-full bg-[#0F172A] border border-white/20 rounded-xl px-4 py-3 text-sm sm:text-base font-mono text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-100 mb-1.5">
                        {t.onlinePayTxIdLabel} <span className="text-amber-300">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={txId}
                        onChange={(e) => setTxId(e.target.value.toUpperCase())}
                        placeholder={lang === 'bn' ? 'যেমন: BL94X7K2PQ' : 'e.g. BL94X7K2PQ'}
                        className="w-full bg-[#0F172A] border border-white/20 rounded-xl px-4 py-3 text-sm sm:text-base font-mono uppercase text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30"
                      />
                    </div>
                  </div>

                  {payError && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-red-500/20 border border-red-400/50 text-sm font-medium text-red-100">
                      {payError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={paySubmitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-400 hover:from-amber-300 hover:to-orange-300 disabled:opacity-50 text-slate-950 text-base font-extrabold transition-all shadow-lg"
                  >
                    <CreditCard className="w-5 h-5" />
                    {paySubmitting
                      ? t.onlinePaySubmitting
                      : `${t.onlinePaySubmitBtn} (৳${selectedPlan.priceBdt})`}
                  </button>
                </section>
              </form>
            </>
          )}

          {activeTab === 'login' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSubscriberLogin(loginPhone);
              }}
              className="rounded-2xl bg-gradient-to-br from-sky-500/20 via-[#19243D] to-[#121A2D] border-2 border-sky-400/45 p-5 space-y-4 shadow-lg"
            >
              <div>
                <h3 className="text-lg font-bold text-white">{t.loginWithPhone}</h3>
                <p className="text-sm text-slate-200 mt-1 leading-relaxed">
                  {lang === 'bn'
                    ? 'আপনার পেমেন্ট অনুমোদন হয়ে থাকলে মোবাইল নাম্বারটি দিয়ে সরাসরি লাইভ টিভি চালু করুন।'
                    : 'Sign in with your approved mobile number to start watching live TV.'}
                </p>
              </div>
              <input
                type="tel"
                required
                value={loginPhone}
                onChange={(e) => setLoginPhone(e.target.value)}
                placeholder={t.customerPhonePlaceholder}
                className="w-full bg-[#0F172A] border border-white/25 rounded-xl px-4 py-3.5 text-base font-mono text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/30"
              />
              {loginError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-500/20 border border-red-400/50 text-sm text-red-100">
                  {loginError}
                </div>
              )}
              <button
                type="submit"
                disabled={loginSubmitting}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-sky-400 to-cyan-300 hover:from-sky-300 hover:to-cyan-200 disabled:opacity-50 text-slate-950 text-base font-extrabold transition-colors shadow-lg"
              >
                {loginSubmitting ? t.checkingAccess : t.activateNowBtn}
              </button>
            </form>
          )}

          {activeTab === 'mac' && (
            <form
              onSubmit={(e) => void handleMacUnlock(e)}
              className="rounded-2xl bg-gradient-to-br from-emerald-500/20 via-[#16292B] to-[#121C24] border-2 border-emerald-400/45 p-5 space-y-4 shadow-lg"
            >
              <div className="flex items-center gap-2 text-base font-bold text-emerald-200">
                <KeyRound className="w-5 h-5" />
                <span>
                  {lang === 'bn'
                    ? 'সংরক্ষিত MAC Address দিয়ে আনলক করুন'
                    : 'Unlock with Saved MAC Address'}
                </span>
              </div>
              <input
                type="text"
                value={macInput}
                onChange={(e) => setMacInput(e.target.value)}
                placeholder="AA:BB:CC:DD:EE:FF"
                className="w-full bg-[#0F172A] border border-white/25 rounded-xl px-4 py-3.5 text-base font-mono text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30"
              />
              {macError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-500/20 border border-red-400/50 text-sm text-red-100">
                  {macError}
                </div>
              )}
              <button
                type="submit"
                disabled={macSubmitting}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-300 hover:from-emerald-300 hover:to-teal-200 disabled:opacity-50 text-slate-950 text-base font-extrabold transition-colors shadow-lg"
              >
                {macSubmitting
                  ? t.checkingAccess
                  : lang === 'bn'
                    ? 'আনলক করুন'
                    : 'Unlock'}
              </button>
            </form>
          )}

          {/* Direct WhatsApp Support CTA */}
          <a
            href={buildWhatsappUrl(paymentWhatsappMessage)}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm sm:text-base font-extrabold transition-colors shadow-lg"
          >
            <MessageCircle className="w-5 h-5" />
            {t.supportWhatsapp}
          </a>

          {/* Footer: Selected plan + Email + Admin Panel */}
          <div className="pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-slate-200">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span>
                {t.selectedPlanLabel}:{' '}
                <strong className="text-amber-300 font-bold">
                  {lang === 'bn' ? selectedPlan.labelBn : selectedPlan.labelEn} — ৳{selectedPlan.priceBdt}
                </strong>
              </span>
              <a
                href={supportMailHref}
                className="inline-flex items-center gap-1.5 text-sky-300 hover:text-sky-200 font-medium"
              >
                <Mail className="w-4 h-4" />
                {APP_CONFIG.supportEmail}
              </a>
            </div>

            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-300 font-bold whitespace-nowrap transition-colors"
            >
              <Shield className="w-4 h-4" />
              {t.adminPanelBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
