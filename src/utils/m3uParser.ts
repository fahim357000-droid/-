import type { TvChannel } from '../types/tv.ts';

export function parseM3uPlaylist(content: string): TvChannel[] {
  const lines = content.split(/\r?\n/);
  const results: TvChannel[] = [];

  let pendingName = '';
  let pendingLogo: string | null = null;
  let pendingCategory = 'general';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
      const groupMatch = line.match(/group-title="([^"]*)"/i);
      const commaIdx = line.lastIndexOf(',');

      pendingLogo = logoMatch?.[1]?.trim() || null;
      pendingCategory = groupMatch?.[1]?.trim().toLowerCase() || 'general';
      pendingName = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : 'Custom Channel';
      continue;
    }

    if (!line.startsWith('#') && (line.startsWith('http://') || line.startsWith('https://'))) {
      const name = pendingName || `Custom Channel ${results.length + 1}`;
      results.push({
        id: `custom_${Date.now()}_${results.length}`,
        name,
        country: 'CUSTOM',
        countryName: 'Custom',
        countryFlag: '📡',
        categories: [pendingCategory],
        logo: pendingLogo,
        isCustom: true,
        streams: [{ url: line, quality: null }],
      });
      pendingName = '';
      pendingLogo = null;
      pendingCategory = 'general';
    }
  }

  return results;
}
