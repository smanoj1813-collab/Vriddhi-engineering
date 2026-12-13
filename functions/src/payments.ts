import { db } from './config/firebase'
// functions/src/payments.ts
//
// Online fee payments via a payment gateway (Razorpay by default).
//
// "Flow now, keys later": the whole flow is wired, but if RAZORPAY_KEY_ID /
// RAZORPAY_KEY_SECRET are not set, createFeePaymentOrder returns
// { configured: false } and the client falls back to offline recording / proof
// submission. Uses Razorpay's REST API + HMAC verification through Node's
// built-in fetch/crypto, so there is no extra dependency to install.

import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https'
import * as logger from 'firebase-functions/logger'
import * as admin from 'firebase-admin'
import crypto from 'crypto'

const region = 'asia-south1'
// Finance staff may act on any fee row of their college; everyone else only on
// their own. HODs/admins no longer hold finance access (accounts team does).
const STAFF_ROLES = ['superadmin', 'principal', 'accounts']

function gatewayConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID
  const keySecret = process.env.RAZORPAY_KEY_SECRET
  if (!keyId || !keySecret) return null
  return { keyId, keySecret }
}

async function createGatewayOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
  const cfg = gatewayConfig()
  if (!cfg) return null
  const auth = 'Basic ' + Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64')
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
  })
  if (!res.ok) {
    logger.error('Razorpay order creation failed', { status: res.status })
    throw new HttpsError('internal', 'Payment gateway rejected the order.')
  }
  const data = (await res.json()) as { id: string; amount: number; currency: string }
  return data
}

function validSignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex')
  const a = Buffer.from(expected)
  const b = Buffer.from(signature)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function callerCollege(request: { auth?: { token?: Record<string, unknown> } }): string {
  const collegeId = request.auth?.token?.collegeId
  if (typeof collegeId !== 'string' || !collegeId || collegeId.includes('/')) {
    throw new HttpsError('failed-precondition', 'This sign-in carries no college.')
  }
  return collegeId
}

export async function loadOwnedPayment(
  request: { auth?: { uid: string; token?: Record<string, unknown> } },
  collegeId: string,
  paymentId: string,
): Promise<admin.firestore.DocumentData> {
  if (!request.auth || !validId(collegeId) || !validId(paymentId)) {
    throw new HttpsError('invalid-argument', 'Invalid payment reference')
  }
  const uid = request.auth.uid
  const role = String(request.auth?.token?.role ?? '').toLowerCase()
  const account = (await db.doc(`users/${uid}`).get()).data()
  if (!account || !role || request.auth.token?.mustChangePassword === true || account.role !== role || account.disabled === true
      || ['inactive', 'disabled', 'suspended'].includes(account.status)
      || (role !== 'superadmin' && (callerCollege(request) !== collegeId || account.collegeId !== collegeId))) {
    throw new HttpsError('permission-denied', 'An active account in this college is required.')
  }
  const snap = await db.doc(`colleges/${collegeId}/feePayments/${paymentId}`).get()
  if (!snap.exists) throw new HttpsError('not-found', 'This fee record no longer exists.')
  const payment = snap.data()!
  if (STAFF_ROLES.includes(role)) return payment
  const owns = role === 'student' && (payment.studentId === uid
    || (account.studentDocId && payment.studentId === account.studentDocId))
  if (!owns) throw new HttpsError('permission-denied', 'You can only pay your own fees.')
  return payment
}

/** Net amount still owed, mirroring the client's discount-aware balance. */
function netOwed(payment: admin.firestore.DocumentData): number {
  const total = Number(payment.amount ?? 0) || 0
  const discount = Number(payment.discountTotal ?? 0) || 0
  return Math.max(0, total - Math.max(0, discount))
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id)
}

interface CapturedPayment {
  id: string
  order_id: string
  amount: number
  currency: string
  status: string
  captured: boolean
  method?: string
}

/** A signed checkout response proves the IDs, not capture or the amount. */
async function readCapture(id: string, cfg: NonNullable<ReturnType<typeof gatewayConfig>>) {
  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64')
  const response = await fetch(`https://api.razorpay.com/v1/payments/${id}`, {
    headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new HttpsError('unavailable', 'Cannot confirm payment yet. Check your receipt before retrying.')
  return await response.json() as CapturedPayment
}

/** One ledger transaction for both channels. All money comparisons use paise.
 * A historical paid order without this receipt is for human reconciliation,
 * never a reason to post another credit. */
export async function settleCapturedPayment(
  collegeId: string, paymentId: string, orderId: string, capture: CapturedPayment,
) {
  if (![collegeId, paymentId, orderId, capture?.id].every(validId)
      || capture.order_id !== orderId || capture.currency !== 'INR'
      || capture.status !== 'captured' || capture.captured !== true
      || !Number.isSafeInteger(capture.amount) || capture.amount <= 0) {
    throw new HttpsError('failed-precondition', 'This payment has not been confirmed as captured in INR.')
  }
  const feeRef = db.doc(`colleges/${collegeId}/feePayments/${paymentId}`)
  const orderRef = db.doc(`colleges/${collegeId}/paymentOrders/${orderId}`)
  const ledgerRef = feeRef.collection('transactions').doc(`razorpay_${orderId}`)
  const receiptRef = db.collection('gatewayReceipts').doc(`razorpay_${capture.id}`)
  const today = new Date().toISOString().slice(0, 10)
  return db.runTransaction(async (tx) => {
    const [orderDoc, feeDoc, ledgerDoc, receiptDoc] = await Promise.all([
      tx.get(orderRef), tx.get(feeRef), tx.get(ledgerRef), tx.get(receiptRef),
    ])
    const order = orderDoc.data()
    const fee = feeDoc.data()
    const ledger = ledgerDoc.data()
    const receipt = receiptDoc.data()
    if (!order || !fee || order.collegeId !== collegeId || order.paymentId !== paymentId
        || order.provider !== 'razorpay' || order.razorpayOrderId !== orderId
        || !order.studentId || order.studentId !== fee.studentId
        || order.currency !== capture.currency || Math.round(Number(order.amount) * 100) !== capture.amount) {
      throw new HttpsError('failed-precondition', 'Order details do not match. Contact the accounts team.')
    }
    const receiptNo = `RCP-${orderId}`
    const result = { status: 'paid', receiptNo, transactionId: capture.id }
    if (order.status === 'paid' && order.gatewayPaymentId === capture.id
        && receipt?.orderId === orderId && receipt.collegeId === collegeId && receipt.paymentId === paymentId
        && receipt.amountPaise === capture.amount && ledger?.receiptNo === receiptNo
        && ledger.transactionId === capture.id && ledger.amount === capture.amount / 100) return result
    const paid = Math.round(Number(fee.paidAmount ?? 0) * 100)
    const owed = Math.round(netOwed(fee) * 100)
    if (order.status !== 'created' || ledgerDoc.exists || receiptDoc.exists || ['waived', 'paid'].includes(fee.status)
        || !Number.isSafeInteger(paid) || paid < 0 || !Number.isSafeInteger(owed) || owed - paid !== capture.amount) {
      throw new HttpsError('failed-precondition', 'The balance or receipt changed. Contact accounts before paying again.')
    }
    const timestamp = admin.firestore.FieldValue.serverTimestamp()
    const fields = { paymentMode: capture.method || 'online', transactionId: capture.id, receiptNo }
    tx.create(receiptRef, { orderId, collegeId, paymentId, amountPaise: capture.amount, receiptNo, createdAt: timestamp })
    tx.create(ledgerRef, {
      ...fields, type: 'payment', amount: capture.amount / 100, paidOn: today,
      submissionStatus: 'recorded', performedBy: 'Online payment', createdAt: timestamp,
    })
    tx.update(feeRef, {
      ...fields, paidAmount: owed / 100, status: 'paid', paidDate: today,
      collectedBy: 'Online payment', bankReference: capture.id, updatedAt: timestamp,
    })
    tx.update(orderRef, { status: 'paid', gatewayPaymentId: capture.id, receiptNo, paidAt: timestamp, updatedAt: timestamp })
    return result
  })
}

/** Create a gateway order for a fee payment. Returns { configured:false } when unconfigured. */
export const createFeePaymentOrder = onCall({ region }, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required')
  const collegeId = callerCollege(request)
  const paymentId = String(request.data?.paymentId ?? '')
  if (!paymentId) throw new HttpsError('invalid-argument', 'paymentId is required')

  const payment = await loadOwnedPayment(request, collegeId, paymentId)
  const amount = Math.round((netOwed(payment) - (Number(payment.paidAmount ?? 0) || 0)) * 100) / 100
  if (!payment.studentId || payment.status === 'waived' || !Number.isFinite(amount) || amount <= 0) throw new HttpsError('failed-precondition', 'This fee is already fully paid.')

  const cfg = gatewayConfig()
  if (!cfg) {
    logger.info('createFeePaymentOrder: gateway not configured, returning offline fallback')
    return { configured: false }
  }

  const order = await createGatewayOrder(Math.round(amount * 100), `fee-${crypto.randomUUID()}`, {
    collegeId,
    paymentId,
    studentId: String(payment.studentId ?? ''),
  })
  if (!order) return { configured: false }

  if (!validId(order.id) || order.currency !== 'INR' || order.amount !== Math.round(amount * 100)) {
    throw new HttpsError('failed-precondition', 'Payment provider returned an unexpected order.')
  }
  await db.doc(`colleges/${collegeId}/paymentOrders/${order.id}`).create({
    collegeId,
    studentId: payment.studentId,
    paymentId,
    provider: 'razorpay',
    razorpayOrderId: order.id,
    amount,
    currency: order.currency,
    status: 'created',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  })

  return { configured: true, orderId: order.id, amount, currency: order.currency, keyId: cfg.keyId }
})

/** Verify a gateway payment signature and credit the fee. */
export const verifyFeePayment = onCall({ region }, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required')
  const collegeId = callerCollege(request)
  const { orderId, paymentId, gatewayPaymentId, signature } = request.data ?? {}
  if (!validId(orderId) || !validId(paymentId) || !validId(gatewayPaymentId) || typeof signature !== 'string' || !signature) {
    throw new HttpsError('invalid-argument', 'orderId, paymentId, gatewayPaymentId and signature are required.')
  }

  const cfg = gatewayConfig()
  if (!cfg) throw new HttpsError('failed-precondition', 'Payment gateway is not configured.')

  const orderRef = db.doc(`colleges/${collegeId}/paymentOrders/${orderId}`)
  const orderSnap = await orderRef.get()
  if (!orderSnap.exists || orderSnap.data()?.paymentId !== paymentId) {
    throw new HttpsError('not-found', 'Payment order not found.')
  }
  if (!validSignature(orderId, gatewayPaymentId, signature, cfg.keySecret)) {
    throw new HttpsError('permission-denied', 'Payment signature verification failed.')
  }
  await loadOwnedPayment(request, collegeId, paymentId)
  const capture = await readCapture(gatewayPaymentId, cfg)
  if (capture.id !== gatewayPaymentId) throw new HttpsError('failed-precondition', 'Payment ID mismatch.')
  return settleCapturedPayment(collegeId, paymentId, orderId, capture)
})

/** Razorpay webhook — a backup credit path when the client never calls verify. */
export const razorpayWebhook = onRequest({ region }, async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET
  if (!secret) {
    res.status(503).send('webhook not configured')
    return
  }
  if (req.method !== 'POST' || !req.rawBody?.length) { res.status(400).send('missing body'); return }
  const signature = String(req.get('x-razorpay-signature') ?? '')
  const expected = crypto.createHmac('sha256', secret).update(req.rawBody ?? '').digest('hex')
  const a = Buffer.from(expected)
  const b = Buffer.from(signature)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(400).send('invalid signature')
    return
  }
  try {
    const event = req.body?.event as string
    if (event === 'payment.captured' || event === 'order.paid') {
      const paymentEntity = req.body?.payload?.payment?.entity
      const orderEntity = req.body?.payload?.order?.entity
      const orderId = orderEntity?.id ?? paymentEntity?.order_id
      const gatewayPaymentId = paymentEntity?.id
      if (!validId(orderId) || !validId(gatewayPaymentId)) {
        res.status(400).send('incomplete payment')
        return
      }
      const orders = await db.collectionGroup('paymentOrders').where('razorpayOrderId', '==', orderId).limit(2).get()
      if (orders.size !== 1) {
        res.status(409).send('order needs reconciliation')
        return
      }
      const { collegeId, paymentId } = orders.docs[0].data()
      await settleCapturedPayment(collegeId, paymentId, orderId, paymentEntity)
    }
    res.status(200).send('ok')
  } catch (error) {
    logger.error('razorpayWebhook failed', error)
    res.status(500).send('error')
  }
})
