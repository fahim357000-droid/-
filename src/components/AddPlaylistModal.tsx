import { useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { TRANSLATIONS, type Lang } from '../i18n/translations.ts';
import type { TvChannel } from '../types/tv.ts';
import { parseM3uPlaylist } from '../utils/m3uParser.ts';

interface AddPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onAddChannels: (channels: TvChannel[]) => void;
  lang: Lang;
  authToken?: string | null;
}

export function AddPlaylistModal({ open, onClose, onAddChannels, lang, authToken }: AddPlaylistModalProps) {
  const t = TRANSLATIONS[lang];
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl.startsWith('http://') && !trimmedUrl.startsWith('https://')) {
      setError(lang === 'bn' ? 'সঠিক http:// বা https:// লিংক দিন।' : 'Enter a valid http:// or https:// URL.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // If it looks like an M3U playlist file (not an HLS video manifest), try fetching & parsing
      if (/\.m3u(\?|$)/i.test(trimmedUrl)) {
        const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {};
        const res = await fetch(`/api/stream-proxy?url=${encodeURIComponent(trimmedUrl)}`, { headers });
        if (res.status === 401) {
          throw new Error(lang === 'bn' ? 'M3U ইমপোর্ট করতে আগে লগইন করুন।' : 'Please sign in first to import an M3U playlist.');
        }
        if (!res.ok) throw new Error('Could not fetch playlist');
        const text = await res.text();
        const parsed = parseM3uPlaylist(text);
        if (parsed.length === 0) {
          throw new Error('No channels found in playlist');
        }
        onAddChannels(parsed);
        setName('');
        setUrl('');
        onClose();
        return;
      }

      // Single direct stream (.m3u8 or .mp4)
      const singleChannel: TvChannel = {
        id: `custom_${Date.now()}`,
        name: name.trim() || 'Custom Live TV',
        country: 'CUSTOM',
        countryName: 'Custom',
        countryFlag: '📡',
        categories: ['general'],
        logo: null,
        isCustom: true,
        streams: [{ url: trimmedUrl, quality: null }],
      };
      onAddChannels([singleChannel]);
      setName('');
      setUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md bg-[#131720] border border-white/10 rounded-xl p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-display text-lg font-semibold text-white">{t.customModalTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label={t.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-400 mt-2 leading-relaxed">{t.customModalDesc}</p>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {t.channelNameLabel}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Somoy TV HD"
              className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {t.streamUrlLabel}
            </label>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/live/stream.m3u8"
              className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2.5 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] text-xs font-medium text-slate-200 transition-colors"
            >
              {t.close}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              {loading ? t.importing : t.addChannelBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
