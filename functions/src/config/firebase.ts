import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

// Initialize Firebase Admin (automatically authenticated in Cloud Functions)
if (!getApps().length) {
  initializeApp();
}

// This is a named database, not the provider database '(default)'.
export const DATABASE_ID = 'default';
export const db = getFirestore(DATABASE_ID);
export const auth = getAuth();
