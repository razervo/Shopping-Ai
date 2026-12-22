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

export const hasFirestoreBackend = Boolean(activeFirebaseConfig.firestoreDatabaseId);

const app = initializeApp(activeFirebaseConfig);

// Pass explicit firestoreDatabaseId when backed by Firestore;
// force long polling so mobile NATs, Cloudflare proxies, and iframes do not fail WebChannel with [code=unavailable].
export const db = initializeFirestore(
  app,
  { experimentalForceLongPolling: true },
  activeFirebaseConfig.firestoreDatabaseId || undefined,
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

export async function testConnection(): Promise<void> {
  if (!hasFirestoreBackend) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
