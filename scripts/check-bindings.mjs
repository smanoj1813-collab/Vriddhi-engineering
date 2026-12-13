// Inspect what the Firebase CLI will discover, not just TypeScript source.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { databaseId } from './firebase-target.mjs'

process.env.GCLOUD_PROJECT = 'demo-vriddhi-bindings'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:1'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:1'
const require = createRequire(import.meta.url)
const endpoints = require('../functions/lib/index.js')
assert.equal(require('../firebase.json').firestore.database, databaseId)
for (const name of ['judgeCodingSubmissions', 'onAttendanceRecordWrite']) {
  assert.equal(endpoints[name].__endpoint.eventTrigger.eventFilters.database, databaseId, name)
}
for (const name of ['createFeePaymentOrder', 'verifyFeePayment', 'razorpayWebhook', 'uploadPrivateFile', 'getFeeProofDownload', 'api', 'pdf']) {
  assert.deepEqual(endpoints[name].__endpoint.region, ['asia-south1'], name)
}
console.log('Compiled named database and HTTP/callable bindings verified.')
