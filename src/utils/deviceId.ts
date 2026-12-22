const MANUAL_MAC_KEY = 'ssf_tv_manual_mac_v1';
const SESSION_TOKEN_KEY = 'ssf_tv_session_token_v1';
const LEGACY_DEVICE_MAC_KEY = 'ssf_tv_device_mac_v1';

export function normalizeMacInput(raw: string): string {
  const hex = raw.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  if (hex.length !== 12) return '';
  return hex.match(/.{2}/g)?.join(':') ?? '';
}

/**
 * Returns only a MAC address that was manually entered and saved on this device.
 * Never auto-generates random MAC addresses.
 */
export function getSavedDeviceMac(): string | null {
  try {
    // Clean up any legacy auto-generated random MAC key so it stops regenerating/confusing admins
    if (localStorage.getItem(LEGACY_DEVICE_MAC_KEY)) {
      localStorage.removeItem(LEGACY_DEVICE_MAC_KEY);
    }
    const saved = localStorage.getItem(MANUAL_MAC_KEY);
    if (!saved) return null;
    const normalized = normalizeMacInput(saved);
    return normalized || null;
  } catch {
    return null;
  }
}

export function saveDeviceMac(raw: string): string {
  const normalized = normalizeMacInput(raw);
  if (!normalized) return '';
  try {
    localStorage.setItem(MANUAL_MAC_KEY, normalized);
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

export function clearSavedDeviceMac(): void {
  try {
    localStorage.removeItem(MANUAL_MAC_KEY);
    localStorage.removeItem(LEGACY_DEVICE_MAC_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getSavedAuthToken(): string | null {
  try {
    const token = localStorage.getItem(SESSION_TOKEN_KEY);
    return token && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

export function saveAuthToken(token: string): void {
  if (!token) return;
  try {
    localStorage.setItem(SESSION_TOKEN_KEY, token);
  } catch {
    // Ignore storage errors
  }
}

export function clearAuthToken(): void {
  try {
    localStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function guessDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'My Device';
  const ua = navigator.userAgent;
  if (/SmartTV|SMART-TV|Tizen|Web0S|WebOS|AppleTV|Android TV|BRAVIA|AFT/i.test(ua)) {
    return 'Smart TV';
  }
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh/i.test(ua)) return 'Mac';
  return 'My Device';
}
