import { useState } from 'react';
import { Check, Copy, ExternalLink, Share2, X } from 'lucide-react';
import { TRANSLATIONS, type Lang } from '../i18n/translations.ts';
import type { TvChannel } from '../types/tv.ts';

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  currentChannel: TvChannel | null;
  lang: Lang;
}

export function ShareModal({ open, onClose, currentChannel, lang }: ShareModalProps) {
  const t = TRANSLATIONS[lang];
  const [includeChannel, setIncludeChannel] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const baseAppUrl = window.location.origin;
  const shareUrlObj = new URL(baseAppUrl);
  if (includeChannel && currentChannel && !currentChannel.isCustom) {
    shareUrlObj.searchParams.set('channel', currentChannel.id);
    if (currentChannel.country) {
      shareUrlObj.searchParams.set('country', currentChannel.country);
    }
  }
  const shareUrl = shareUrlObj.toString();

  const shareText =
    lang === 'bn'
      ? `𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 — সম্পূর্ণ ফ্রিতে সকল দেশের লাইভ টিভি দেখুন: ${shareUrl}`
      : `Watch free live TV from every country on 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥: ${shareUrl}`;

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(
    '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 — Free Global Live TV',
  )}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full max-w-lg bg-[#131720] border border-white/10 rounded-xl p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Share2 className="w-4 h-4" />
            </div>
            <h2 id="share-modal-title" className="font-display text-lg font-semibold text-white">
              {t.shareModalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label={t.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-300 mt-3 leading-relaxed">{t.shareModalDesc}</p>

        {currentChannel && !currentChannel.isCustom && (
          <div className="mt-4 flex items-center gap-1 p-1 bg-[#0B0D11] rounded-lg border border-white/10">
            <button
              type="button"
              onClick={() => setIncludeChannel(false)}
              className={`flex-1 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                !includeChannel ? 'bg-[#1D2330] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.shareAppOnly}
            </button>
            <button
              type="button"
              onClick={() => setIncludeChannel(true)}
              className={`flex-1 px-3 py-2 text-xs font-medium rounded-md transition-colors truncate ${
                includeChannel ? 'bg-[#1D2330] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.shareCurrentChannel} ({currentChannel.name})
            </button>
          </div>
        )}

        <div className="mt-4 flex items-center gap-2 bg-[#0B0D11] border border-white/10 rounded-lg p-2">
          <input
            type="text"
            readOnly
            value={shareUrl}
            onClick={(e) => e.currentTarget.select()}
            className="flex-1 bg-transparent px-2 text-xs font-mono text-amber-300 focus:outline-none truncate"
          />
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? t.copied : t.copyLink}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/10 text-xs font-medium text-slate-100 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
            {t.shareOnWhatsapp}
          </a>
          <a
            href={telegramHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/10 text-xs font-medium text-slate-100 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
            {t.shareOnTelegram}
          </a>
        </div>
      </div>
    </div>
  );
}
