import { useMemo, useState } from 'react';
import { Globe, Search, X } from 'lucide-react';
import { TRANSLATIONS, type Lang } from '../i18n/translations.ts';
import type { CountrySummary } from '../types/tv.ts';

interface CountrySidebarProps {
  countries: CountrySummary[];
  selectedCountry: string;
  totalChannels: number;
  onSelectCountry: (code: string) => void;
  lang: Lang;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function CountrySidebar({
  countries,
  selectedCountry,
  totalChannels,
  onSelectCountry,
  lang,
  mobileOpen,
  onCloseMobile,
}: CountrySidebarProps) {
  const t = TRANSLATIONS[lang];
  const [countryQuery, setCountryQuery] = useState('');

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
    );
  }, [countries, countryQuery]);

  const content = (
    <div className="flex flex-col h-full bg-[#130f26]/82 border-r border-white/15">
      <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Globe className="w-4 h-4 text-amber-400" />
          <span>{t.countries}</span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
          aria-label={t.close}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 border-b border-white/10">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={countryQuery}
            onChange={(e) => setCountryQuery(e.target.value)}
            placeholder={t.searchCountry}
            className="w-full bg-[#161B24] border border-white/10 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onSelectCountry('ALL');
            onCloseMobile();
          }}
          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-left text-xs font-medium transition-colors ${
            selectedCountry === 'ALL'
              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
          }`}
        >
          <span className="truncate">🌐 {t.allCountries}</span>
          <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
            {totalChannels}
          </span>
        </button>

        {filteredCountries.map((country) => {
          const active = selectedCountry === country.code;
          return (
            <button
              key={country.code}
              type="button"
              onClick={() => {
                onSelectCountry(country.code);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs transition-colors ${
                active
                  ? 'bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
              }`}
            >
              <span className="truncate">
                <span className="mr-2">{country.flag}</span>
                {country.name}
              </span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                {country.count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[272px] shrink-0 h-[calc(100vh-65px)] sticky top-[65px]">
        {content}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full">{content}</aside>
        </div>
      )}
    </>
  );
}
