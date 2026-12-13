// Loopback requests against the compiled v2 HTTP exports (not a mock router).
// Network clients are replaced at the SDK boundary before any request.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createHmac, createHash } = require('node:crypto')
const { once } = require('node:events')
const { runInNewContext } = require('node:vm')
const express = require('express')
const { makeCostStore } = require('../test/helpers/costStore.ts')
process.env.GCLOUD_PROJECT = 'demo-vriddhi-http'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:1'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:1'
process.env.RAZORPAY_WEBHOOK_SECRET = 'test-endpoint'
const { getAuth } = require('firebase-admin/auth')
const { getStorage } = require('firebase-admin/storage')
const { getFirestore } = require('firebase-admin/firestore')
const { api, pdf, razorpayWebhook } = require('../lib/index')
const renderer = require('../lib/utils/pdfRenderer')
const { buildAppsScriptSnippet } = require('../lib/admissions')

async function fixture(t) {
  const store = makeCostStore()
  Object.assign(getFirestore('default'), store.db)
  const app = express()
  app.use('/gateway', express.json({ verify(req, _res, bytes) { req.rawBody = bytes } }), razorpayWebhook)
  app.use('/pdf', pdf)
  app.use('/api', api)
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  return { store, origin, post: (path, data, headers) => fetch(`${origin}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
  }) }
}

test('résumé: both mounted paths verify current claims, role, reservation, refund and limiter', async t => {
  const { post, store } = await fixture(t)
  const uid = 'demo'
  const collegeId = 'a'
  const token = { uid, role: 'student', collegeId }
  store.seed('users', [{ id: uid, ...token }, { id: 'staff', role: 'faculty', collegeId }])
  store.seed('colleges/a/config', [{ id: 'resumeBuilder', enabled: true, downloadsPerTemplate: 4 }])
  t.mock.method(getAuth(), 'verifyIdToken', async (key, checkRevoked) => {
    assert.equal(checkRevoked, true)
    return { student: token, other: { ...token, collegeId: 'b' }, missing: { ...token, uid: 'missing' },
      staff: { uid: 'staff', role: 'faculty', collegeId }, stale: { ...token, role: 'faculty' },
      temporary: { ...token, mustChangePassword: true }, noClaim: { uid } }[key]
  })
  let fail = false
  const render = renderer.renderPdfToBuffer
  t.mock.method(renderer, 'renderPdfToBuffer', async (html, options) => {
    assert.match(html, /Demo Student/)
    if (fail) throw new Error('synthetic render failure')
    return process.env.CHROME_PATH ? render(html, options) : Buffer.from('%PDF-1.7\n%%EOF')
  })
  const saved = []
  t.mock.method(getStorage(), 'bucket', () => ({ file: path => ({ save: async buffer => { saved.push({ buffer, path }) } }) }))
  const request = (key, base = '/pdf') => post(`${base}/resume/pdf`, { templateId: 'classic', data: { contact: { fullName: 'Demo Student' } } },
    key ? { Authorization: `Bearer ${key}` } : {})
  assert.equal((await request()).status, 401)
  for (const key of ['other', 'missing', 'staff', 'stale', 'temporary', 'noClaim']) assert.equal((await request(key)).status, 403, key)
  assert.equal(store.counters.writes, 0)
  const success = await request('student')
  const bytes = Buffer.from(await success.arrayBuffer())
  assert.equal(success.status, 200, bytes.toString().slice(0, 200))
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF')
  assert.equal(saved.length, 1)
  assert.match(saved[0].path, /^resumes\/a\/demo\//)
  assert.equal(saved[0].buffer.length, bytes.length)
  const used = async () => (await store.db.doc(`resumes/${uid}`).get()).data().credits.used.classic
  assert.equal(await used(), 1)
  fail = true
  const failed = await request('student', '/pdf/api')
  assert.equal(failed.ok, false)
  assert.equal((await failed.json()).creditReleased, true)
  assert.equal(await used(), 1)
  const ledger = await store.db.collection('resumeDownloads').get()
  assert.deepEqual(ledger.docs.map(d => d.data().status).sort(), ['failed', 'ready'])
  // The legacy and dedicated routes use one limiter for both path spellings.
  for (let i = 0; i < 4; i++) {
    const invalid = await post('/pdf/resume/pdf', { templateId: 'not-a-template' }, { authorization: 'Bearer student' })
    assert.equal(invalid.status, 400)
  }
  assert.equal((await request('student', '/pdf/api')).status, 429)
  assert.equal(await used(), 1)
  console.log('Résumé route bytes:', bytes.length, process.env.CHROME_PATH ? '(Chromium)' : '(renderer double)')
})

test('admissions: generated form sends to stripped route, retries dedupe across aliases and intake can be disabled', async t => {
  const { store, origin, post } = await fixture(t)
  const token = 'demo-ingest'
  const id = createHash('sha256').update(token).digest('hex')
  store.seed('admissionIngestTokens', [{ id, collegeId: 'a' }])
  store.seed('colleges/a/config', [{ id: 'admission', intakeEnabled: true, fieldMapping: { applicantName: 'Name' } }])
  const path = '/api/admissions/ingest'
  const url = `${origin}${path}`
  let body
  const context = { UrlFetchApp: { fetch(endpoint, options) {
    assert.equal(endpoint, url)
    body = JSON.parse(options.payload)
    return { getResponseCode: () => 201 }
  } } }
  runInNewContext(buildAppsScriptSnippet(url, token), context)
  context.onFormSubmit({ response: { getId: () => 'r1', getTimestamp: () => new Date(),
    getItemResponses: () => [{ getItem: () => ({ getTitle: () => 'Name' }), getResponse: () => 'Demo Applicant' }] } })
  assert.equal((await post(path, {})).status, 401)
  assert.equal((await post(path, { ...body, answers: { Other: 'unmapped' } })).status, 422)
  assert.equal((await post(path, { ...body, responseId: '' })).status, 422)
  const response = await post(path, body)
  const created = await response.json()
  assert.equal(response.status, 201, JSON.stringify(created))
  const retry = await post(`/api${path}`, body)
  assert.deepEqual(await retry.json(), { status: 'duplicate', applicationNo: created.applicationNo })
  assert.equal((await store.db.collection('admissionApplications').get()).size, 1)
  await store.db.doc('colleges/a/config/admission').update({ intakeEnabled: false })
  assert.equal((await post(path, body)).status, 403)
})

test('signed capture retries through the real webhook settle once; missing or ambiguous orders are held', async t => {
  const { store, post } = await fixture(t)
  const orderId = 'order_demo'
  const feeBase = 'colleges/a/feePayments/fee'
  const orderBase = 'colleges/a/paymentOrders'
  const order = { id: orderId, collegeId: 'a', paymentId: 'fee', studentId: 'student', provider: 'razorpay',
    razorpayOrderId: orderId, status: 'created', currency: 'INR', amount: 15 }
  store.seed('colleges/a/feePayments', [{ id: 'fee', amount: 20, paidAmount: 5, studentId: 'student' }])
  store.seed(orderBase, [order])
  const db = getFirestore('default')
  t.mock.method(db, 'collectionGroup', name => { assert.equal(name, 'paymentOrders'); return store.db.collection(orderBase) })
  const body = { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: orderId,
    status: 'captured', amount: 1500, captured: true, currency: 'INR', method: 'upi' } } } }
  const signature = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(JSON.stringify(body)).digest('hex')
  const notify = () => post('/gateway', body, { 'x-razorpay-signature': signature })
  assert.equal((await post('/gateway', body)).status, 400)
  assert.equal(store.counters.writes, 0)
  assert.equal((await notify()).status, 200)
  assert.equal((await notify()).status, 200)
  assert.equal((await store.db.collection(`${feeBase}/transactions`).get()).size, 1)
  assert.equal((await store.db.doc(feeBase).get()).data().paidAmount, 20)
  await store.db.doc(`${orderBase}/ambiguous`).set(order)
  assert.equal((await notify()).status, 409)
})
