import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const BOOTSTRAP_ADMIN_EMAILS = [
  'fahim357000@gmail.com',
  'akramulhassanfahimm@gmail.com',
] as const;

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// CRITICAL: Always pass firebaseConfig.firestoreDatabaseId explicitly
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Keep Google Cloud Admin session permanently signed in across browser restarts & tabs
const persistenceReadyPromise: Promise<void> =
  typeof window !== 'undefined'
    ? setPersistence(auth, browserLocalPersistence).catch(() => {
        // Fallback to Firebase default persistence if storage is restricted
      })
    : Promise.resolve();

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (BOOTSTRAP_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function isVerifiedGoogleUser(user: User | null | undefined): boolean {
  return Boolean(user && user.email && user.emailVerified);
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function formatFirebaseAuthError(error: unknown, lang: 'bn' | 'en'): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const inIframe = isRunningInIframe();

  if (code === 'auth/popup-blocked') {
    return lang === 'bn'
      ? inIframe
        ? 'প্রিভিউ ফ্রেমের ভেতরে ব্রাউজার Google পপআপ ব্লক করেছে। নিচের "নতুন ট্যাবে খুলে সাইন ইন করুন" বাটনে চাপ দিয়ে সরাসরি Chrome-এ খুলুন।'
        : 'ব্রাউজার Google পপআপ ব্লক করেছে। ব্রাউজারের পপআপ অনুমতি চালু করে আবার চেষ্টা করুন।'
      : inIframe
        ? 'Browser blocked the Google sign-in popup inside the preview frame. Tap "Open in Browser to Sign In" below and sign in directly in Chrome.'
        : 'Browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
  }

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return lang === 'bn'
      ? inIframe
        ? 'Google পপআপ সম্পন্ন হওয়ার আগেই বন্ধ হয়ে গেছে (মোবাইল প্রিভিউ ফ্রেমে এটি প্রায়ই হয়)। নিচের বাটনে চাপ দিয়ে সরাসরি Chrome ট্যাবে খুলে সাইন ইন করুন।'
        : 'Google সাইন ইন পপআপটি সম্পন্ন হওয়ার আগেই বন্ধ করা হয়েছে। আবার চেষ্টা করুন।'
      : inIframe
        ? 'The Google sign-in popup closed before finishing (common inside mobile preview frames). Tap "Open in Browser to Sign In" below to sign in in Chrome.'
        : 'The Google sign-in popup was closed before completing. Please try again.';
  }

  if (code === 'auth/unauthorized-domain') {
    return lang === 'bn'
      ? `এই ডোমেইনটি (${host}) Firebase Authorized Domains-এ যুক্ত নেই। Render বা কাস্টম ডোমেইন ব্যবহার করলে Firebase Console > Authentication > Settings > Authorized domains-এ "${host}" যোগ করুন, অথবা এই অ্যাপের AI Studio লাইভ লিংক ব্যবহার করুন (সেখানে Google সাইন ইন চালু আছে)।`
      : `This domain (${host}) is not in Firebase Authorized Domains. If using a custom host like Render, add "${host}" under Firebase Console > Authentication > Settings > Authorized domains, or use the AI Studio hosted app link where Google sign-in is already authorized.`;
  }

  if (code === 'auth/operation-not-supported-in-this-environment') {
    return lang === 'bn'
      ? 'এই প্রিভিউ ব্রাউজারে পপআপ সাইন ইন সাপোর্ট করে না। সরাসরি Chrome ট্যাবে খুলে সাইন ইন করুন।'
      : 'Popup sign-in is not supported in this preview environment. Open the app directly in Chrome to sign in.';
  }

  if (code === 'auth/network-request-failed') {
    return lang === 'bn'
      ? 'ইন্টারনেট সংযোগ দুর্বল বা বন্ধ ছিল। নেট চেক করে আবার চেষ্টা করুন।'
      : 'Network error during Google sign-in. Please check your connection and try again.';
  }

  if (code) {
    return lang === 'bn'
      ? `Google সাইন ইন ব্যর্থ হয়েছে (${code})।`
      : `Google sign-in failed (${code}).`;
  }

  return lang === 'bn'
    ? 'Google সাইন ইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।'
    : 'Google sign-in was cancelled or failed.';
}

export function formatCloudErrorMessage(err: unknown, lang: 'bn' | 'en'): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const check = (msg: string): string => {
    const lower = msg.toLowerCase();
    if (lower.includes('missing or insufficient permissions') || lower.includes('permission_denied')) {
      return lang === 'bn'
        ? 'এই জিমেইলটির এখনো স্থায়ী এডমিন অনুমতি নেই। অনুগ্রহ করে অনুমোদিত এডমিন জিমেইল দিয়ে সাইন ইন করুন অথবা মালিকের অ্যাকাউন্ট থেকে এই জিমেইলটি এডমিন তালিকায় যোগ করুন।'
        : 'This Gmail does not have permanent admin permission yet. Sign in with an authorized admin Gmail or ask the owner account to add this Gmail to the Admin Gmail list.';
    }
    if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
      return lang === 'bn'
        ? 'সার্ভারের সাথে সংযোগ সাময়িকভাবে বিচ্ছিন্ন হয়েছিল। একটু অপেক্ষা করে আবার চেষ্টা করুন।'
        : 'Temporarily unable to reach the server. Please check your connection and try again.';
    }
    if (lower.includes('unavailable') || lower.includes('offline')) {
      return lang === 'bn'
        ? 'ইন্টারনেট সংযোগ নেই বা ডাটাবেস সাময়িকভাবে ব্যস্ত। আবার চেষ্টা করুন।'
        : 'Database temporarily unavailable or offline. Please try again.';
    }
    return msg;
  };
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string | null };
    if (parsed && typeof parsed.error === 'string') {
      return check(parsed.error);
    }
  } catch {
    // Plain error message
  }
  return raw ? check(raw) : lang === 'bn' ? 'ক্লাউড সিঙ্কে সমস্যা হয়েছে।' : 'Cloud sync failed.';
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function signInCloudAdmin() {
  await persistenceReadyPromise;
  return signInWithPopup(auth, googleProvider);
}

export async function signOutCloudAdmin() {
  return signOut(auth);
}

export async function getFreshIdToken(forceRefresh = false): Promise<string | null> {
  await persistenceReadyPromise;
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'appConfig', 'settings'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
