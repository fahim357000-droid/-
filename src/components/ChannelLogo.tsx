import { useState } from 'react';
import { Tv } from 'lucide-react';

interface ChannelLogoProps {
  src: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export function ChannelLogo({ src, name, size = 'md' }: ChannelLogoProps) {
  const [failed, setFailed] = useState(false);

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 text-xs rounded-md'
      : size === 'lg'
        ? 'w-14 h-14 text-base rounded-lg'
        : 'w-11 h-11 text-sm rounded-lg';

  if (src && !failed) {
    return (
      <div
        className={`${sizeClass} shrink-0 bg-[#1A1F2B] border border-white/10 flex items-center justify-center overflow-hidden p-1.5`}
      >
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} shrink-0 bg-gradient-to-br from-[#1D2432] to-[#131720] border border-white/10 flex items-center justify-center font-display font-semibold tracking-tight text-amber-400/90`}
      aria-hidden="true"
    >
      {initials || <Tv className="w-4 h-4 text-slate-400" />}
    </div>
  );
}
