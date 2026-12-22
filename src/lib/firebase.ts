import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const USER_PRODUCTION_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBg8ijY4wQxUe7_NdSEiPMcWTx8qt57uN8',
  authDomain: 'shopping-hisab-f5002.firebaseapp.com',
  projectId: 'shopping-hisab-f5002',
  storageBucket: 'shopping-hisab-f5002.firebasestorage.app',
  messagingSenderId: '1001878062237',
  appId: '1:1001878062237:web:b741c510ffbd555b644074',
  firestoreDatabaseId: '',
};

const isPreviewHost =
  typeof window !== 'undefined' &&
  (window.location.hostname.endsWith('.run.app') ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1');

const activeFirebaseConfig = isPreviewHost
  ? firebaseConfig
  : USER_PRODUCTION_FIREBASE_CONFIG;

export const activeFirebaseProjectId = activeFirebaseConfig.projectId;
export const activeFirestoreDatabaseId = activeFirebaseConfig.firestoreDatabaseId || '';
export const hasFirestoreBackend = Boolean(activeFirestoreDatabaseId);

const app = initializeApp(activeFirebaseConfig);

// Lazy network behavior: initializeFirestore opens no network stream until a query is actually called.
// Force long polling so if a legacy migration query runs behind mobile NATs/proxies/iframes it avoids WebChannel drops.
export const db = initializeFirestore(
  app,
  { experimentalForceLongPolling: true },
  activeFirestoreDatabaseId || undefined,
);

// Use localStorage + in-memory persistence instead of default IndexedDB to eliminate
// Firebase Auth DB_TIMEOUT (auth/internal-error) on Android Chrome PWAs and mobile WebViews.
export const auth = initializeAuth(app, {
  persistence: [browserLocalPersistence, inMemoryPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/drive.file');
googleProvider.setCustomParameters({ prompt: 'consent select_account' });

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

/**
 * Lightweight one-shot HTTPS REST probe to check whether a signed-in user has
 * legacy Firestore records before opening any Firestore JS SDK streaming channel.
 * Prevents spurious `[code=unavailable]` console errors in Drive-first mode.
 */
export async function probeLegacyFirestoreUser(
  uid: string,
  idToken: string,
): Promise<'exists' | 'missing' | 'unavailable'> {
  if (!hasFirestoreBackend || !activeFirestoreDatabaseId || !uid || !idToken) {
    return 'unavailable';
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'unavailable';
  }
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    activeFirebaseProjectId,
  )}/databases/${encodeURIComponent(activeFirestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;
  const headers = { Authorization: `Bearer ${idToken}` };
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const profileRes = await fetch(baseUrl, { headers, signal: controller.signal });
      if (profileRes.status === 200) return 'exists';
      if (profileRes.status !== 404) return 'unavailable';
      const listsRes = await fetch(`${baseUrl}/lists?pageSize=1`, {
        headers,
        signal: controller.signal,
      });
      if (listsRes.status === 200) {
        const body = (await listsRes.json()) as { documents?: unknown[] };
        return Array.isArray(body.documents) && body.documents.length > 0 ? 'exists' : 'missing';
      }
      return listsRes.status === 404 ? 'missing' : 'unavailable';
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    return 'unavailable';
  }
}

export async function testConnection(): Promise<void> {
  // Primary persistence is IndexedDB + user-owned Google Drive (drive.file).
  // Do not run an unauthenticated getDocFromServer('test/connection') probe on boot,
  // because firestore.rules denies test/connection and opening a Firestore stream
  // unauthenticated triggers spurious `[code=unavailable]` backend connection errors.
  if (!hasFirestoreBackend || !auth.currentUser) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await getDocFromServer(doc(db, 'users', auth.currentUser.uid));
  } catch {
    // Non-fatal: app operates fully on IndexedDB + Google Drive.
  }
}
