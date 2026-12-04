import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  setLogLevel,
} from 'firebase/firestore';
import {
  getFirestore as getLiteFirestore,
  doc as liteDoc,
  getDoc as getLiteDoc,
} from 'firebase/firestore/lite';
import { getAuth, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Silence internal SDK background WebChannel timeout warnings on slow/offline mobile networks;
// actual operation/permission errors are still caught and reported via handleFirestoreError.
setLogLevel('silent');

// Standard Firestore instance for authenticated real-time listeners
export const db = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

// Stateless REST Firestore instance (never opens long-lived WebChannel streams or hangs 10s)
export const liteDb = firebaseConfig.firestoreDatabaseId
  ? getLiteFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getLiteFirestore(app);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGooglePopup() {
  return await signInWithPopup(auth, googleProvider);
}

// Connection test helper via stateless REST server request
export async function testFirestoreConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    await getLiteDoc(liteDoc(liteDb, 'test', 'connection'));
    return true;
  } catch {
    return false;
  }
}

