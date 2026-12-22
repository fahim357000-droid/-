import type { SubscriptionPlan } from '../types/tv.ts';

export const APP_CONFIG = {
  brandName: '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥',
  supportWhatsappDisplay: '+8801842630091',
  supportWhatsappDigits: '8801842630091',
  supportEmail: 'Fahim53500@gmail.com',
  bkashNumber: '+88018-42630091',
  bkashRaw: '01842630091',
} as const;

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: '1m',
    days: 30,
    priceBdt: 80,
    labelBn: '১ মাস',
    labelEn: '1 Month',
    durationBn: '৩০ দিন',
    durationEn: '30 days',
  },
  {
    id: '3m',
    days: 90,
    priceBdt: 200,
    labelBn: '৩ মাস',
    labelEn: '3 Months',
    durationBn: '৯০ দিন',
    durationEn: '90 days',
    badgeBn: 'জনপ্রিয়',
    badgeEn: 'Popular',
  },
  {
    id: '6m',
    days: 180,
    priceBdt: 450,
    labelBn: '৬ মাস',
    labelEn: '6 Months',
    durationBn: '১৮০ দিন',
    durationEn: '180 days',
  },
  {
    id: '1y',
    days: 365,
    priceBdt: 800,
    labelBn: '১ বছর',
    labelEn: '1 Year',
    durationBn: '৩৬৫ দিন',
    durationEn: '365 days',
    badgeBn: 'সেরা সাশ্রয়',
    badgeEn: 'Best Value',
  },
];

export function buildWhatsappUrl(message: string): string {
  return `https://wa.me/${APP_CONFIG.supportWhatsappDigits}?text=${encodeURIComponent(message)}`;
}

export function buildSupportMailtoUrl(subject: string, body: string): string {
  return `mailto:${APP_CONFIG.supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
