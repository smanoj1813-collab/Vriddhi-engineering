// One node:test worker per file. Even an accidentally unstubbed SDK call can
// only reach closed loopback ports, never a developer's configured project.
import { getFirestore } from 'firebase-admin/firestore'
import { getApps, initializeApp } from 'firebase-admin/app'
import { makeCostStore } from './costStore'

process.env.GCLOUD_PROJECT = 'demo-vriddhi-repair'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:1'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:1'
if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT })

export function demoStore() {
  const store = makeCostStore()
  // Serialize handlers at the transaction boundary. This models the state
  // seen by a re-tried callback, not Firestore's lock/retry machinery.
  const transaction = store.db.runTransaction
  let tail: Promise<unknown> = Promise.resolve()
  store.db.runTransaction = (callback) => {
    const current = tail.then(() => transaction(callback))
    tail = current.catch(() => undefined)
    return current
  }
  Object.assign(getFirestore('default'), store.db)
  return store
}
