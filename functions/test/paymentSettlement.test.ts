import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHmac } from 'node:crypto'
import { demoStore } from './helpers/demoStore'
import { createFeePaymentOrder, razorpayWebhook, settleCapturedPayment, verifyFeePayment } from '../src/payments'

const collegeId = 'college'
const orderId = 'order_demo'
const paymentId = 'fee'
const gatewayPaymentId = 'pay_demo'
const feeBase = `colleges/${collegeId}/feePayments`
const orderBase = `colleges/${collegeId}/paymentOrders`
const capture = { id: gatewayPaymentId, order_id: orderId, amount: 9001, currency: 'INR', status: 'captured', captured: true, method: 'card' }
const signature = createHmac('sha256', 'test').update(`${orderId}|${gatewayPaymentId}`).digest('hex')
const request = (override = {}) => ({
  auth: { uid: 'uid', token: { collegeId, role: 'student' } },
  data: { paymentId, orderId, gatewayPaymentId, signature, ...override },
}) as never
function setup() {
  const store = demoStore()
  store.seed('users', [{ id: 'uid', studentDocId: 'student', collegeId, role: 'student' }])
  store.seed(feeBase, [{ id: paymentId, studentId: 'student', amount: 120, discountTotal: 10, paidAmount: 19.99 }])
  store.seed(orderBase, [{ id: orderId, collegeId, paymentId, studentId: 'student', provider: 'razorpay',
    razorpayOrderId: orderId, amount: 90.01, currency: 'INR', status: 'created' }])
  return store
}
const settle = (override = {}) => settleCapturedPayment(collegeId, paymentId, orderId, { ...capture, ...override })

test('gateway endpoints match the browser region; unconfigured is an explicit offline option', async () => {
  setup()
  for (const endpoint of [createFeePaymentOrder, verifyFeePayment, razorpayWebhook]) {
    assert.deepEqual(endpoint.__endpoint.region, ['asia-south1'])
  }
  delete process.env.RAZORPAY_KEY_ID
  assert.deepEqual(await createFeePaymentOrder.run(request()), { configured: false })
  await assert.rejects(verifyFeePayment.run(request()))
})

for (const first of ['checkout', 'webhook', 'concurrent']) {
  test(`settlement: ${first} first, one ledger entry and stable receipt on every verified replay`, async (t) => {
    const store = setup()
    process.env.RAZORPAY_KEY_ID = 'demo'
    process.env.RAZORPAY_KEY_SECRET = 'test'
    t.mock.method(globalThis, 'fetch', async () => Response.json(capture))
    const verify = () => verifyFeePayment.run(request())
    const results = first === 'concurrent' ? await Promise.all([verify(), settle(), settle(), verify()])
      : first === 'webhook' ? [await settle(), await verify()] : [await verify(), await settle()]
    for (const result of results) assert.deepEqual(result, { status: 'paid', receiptNo: `RCP-${orderId}`, transactionId: gatewayPaymentId })
    const ledger = await store.db.collection(`${feeBase}/${paymentId}/transactions`).get()
    assert.equal(ledger.size, 1)
    assert.equal(ledger.docs[0].data().amount, 90.01)
    assert.equal((await store.db.doc(`${feeBase}/${paymentId}`).get()).data()?.paidAmount, 110)
    assert.equal((await store.db.doc(`${orderBase}/${orderId}`).get()).data()?.status, 'paid')
    assert.equal(store.writes, 4)
    await assert.rejects(verifyFeePayment.run(request({ signature: 'invalid' })))
    await assert.rejects(settle({ id: 'different' }))
    assert.equal(store.writes, 4)
  })
}

test('settlement rejects a changed balance, invalid capture or orphan without any automatic correction', async () => {
  const store = setup()
  for (const patch of [{ amount: 1 }, { currency: 'USD' }, { captured: false }, { status: 'authorized' }, { order_id: 'other' }]) {
    await assert.rejects(settle(patch))
  }
  assert.equal(store.writes, 0)
  await store.db.doc(`${feeBase}/${paymentId}`).update({ paidAmount: 23 })
  await assert.rejects(settle())
  await store.db.doc(`${feeBase}/${paymentId}`).update({ paidAmount: 19.99 })
  await store.db.doc(`${orderBase}/${orderId}`).update({ status: 'paid' })
  await assert.rejects(settle())
  assert.equal(store.writes, 3)
})
