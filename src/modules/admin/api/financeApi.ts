// src/modules/admin/api/financeApi.ts
//
// Per-college finance configuration: discount rules, discount stacking policy,
// late-fine policy and payment terms, stored at colleges/{id}/config/finance
// (staff-read / admin-write per Firestore rules). Plus a pure helper to resolve
// the academic score a score-based discount reads from.

import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/Firebase/config'
import { stripUndefined } from '@/shared/utils/firestoreClean'
import type {
  DiscountPolicy,
  DiscountRule,
  LateFinePolicy,
  PaymentTerms,
} from '../utils/financeRules'
import type { PaymentMode } from './feeApi'
import {
  DEFAULT_GUEST_BILLING_SETTINGS,
  type GuestBillingSettings,
} from '../utils/guestBilling'
import {
  DEFAULT_CERTIFICATE_SETTINGS,
  DEFAULT_PAYROLL_SETTINGS,
  type PayrollSettings,
} from '../utils/payrollEngine'

export const ALL_PAYMENT_MODES: PaymentMode[] = ['cash', 'upi', 'card', 'netbanking', 'cheque', 'dd']

// The letterhead module moved to `@/shared/api/brandingApi` — the staff shell
// and ID cards need it on the boot path, and financeApi would drag feeApi /
// payrollEngine / guestBilling along with it. Re-exported here so the finance
// pages that already import it from this file keep working.
export {
  DEFAULT_BRANDING,
  fetchBranding,
  saveBranding,
  type BrandingSettings,
} from '@/shared/api/brandingApi'

export interface FinanceRulesDoc {
  discountRules: DiscountRule[]
  discountPolicy: DiscountPolicy
  lateFinePolicy: LateFinePolicy
  terms: PaymentTerms
  /** Payment modes the finance office accepts at the counter. */
  enabledPaymentModes: PaymentMode[]
  guestBilling: GuestBillingSettings
  payroll: PayrollSettings
  updatedAt?: string
}

export const DEFAULT_FINANCE_RULES: FinanceRulesDoc = {
  discountRules: [],
  discountPolicy: { stack: 'best_of' },
  lateFinePolicy: { enabled: false, graceDays: 0, type: 'per_day_flat', rate: 0 },
  terms: { termsText: '', installments: [] },
  enabledPaymentModes: ALL_PAYMENT_MODES,
  guestBilling: DEFAULT_GUEST_BILLING_SETTINGS,
  payroll: DEFAULT_PAYROLL_SETTINGS,
}

function resolveCollegeId(collegeId?: string | null): string {
  const id = (collegeId && collegeId.trim()) || localStorage.getItem('vriddhi_college_id')
  if (!id) throw new Error('No college to scope finance settings to. Sign out and back in.')
  return id
}

function financeRef(collegeId?: string | null) {
  return doc(db, 'colleges', resolveCollegeId(collegeId), 'config', 'finance')
}

function mergeObject<T extends object>(defaults: T, raw: unknown): T {
  return raw && typeof raw === 'object' ? { ...defaults, ...(raw as Partial<T>) } : { ...defaults }
}

/** Load the college's finance rules, falling back to sane defaults. */
export async function fetchFinanceRules(collegeId?: string | null): Promise<FinanceRulesDoc> {
  const snap = await getDoc(financeRef(collegeId))
  if (!snap.exists()) return DEFAULT_FINANCE_RULES
  const raw = snap.data() as Record<string, unknown>
  return {
    discountRules: Array.isArray(raw.discountRules) ? (raw.discountRules as DiscountRule[]) : [],
    discountPolicy: (raw.discountPolicy as DiscountPolicy) || DEFAULT_FINANCE_RULES.discountPolicy,
    lateFinePolicy: (raw.lateFinePolicy as LateFinePolicy) || DEFAULT_FINANCE_RULES.lateFinePolicy,
    terms: (raw.terms as PaymentTerms) || DEFAULT_FINANCE_RULES.terms,
    enabledPaymentModes: Array.isArray(raw.enabledPaymentModes) && raw.enabledPaymentModes.length
      ? (raw.enabledPaymentModes as PaymentMode[]).filter(m => ALL_PAYMENT_MODES.includes(m))
      : ALL_PAYMENT_MODES,
    guestBilling: mergeObject(DEFAULT_GUEST_BILLING_SETTINGS, raw.guestBilling),
    payroll: normalizePayroll(raw.payroll),
  }
}

function normalizePayroll(raw: unknown): PayrollSettings {
  const merged = mergeObject(DEFAULT_PAYROLL_SETTINGS, raw)
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    ...merged,
    // Old colleges may have stored false before the mandatory principal-review
    // workflow. Ignore that legacy value so no client can skip approval.
    requireApproval: true,
    components: Array.isArray(r.components) ? (r.components as PayrollSettings['components']) : DEFAULT_PAYROLL_SETTINGS.components,
    certificate: mergeObject(DEFAULT_CERTIFICATE_SETTINGS, r.certificate),
  }
}

/** Persist the college's finance rules (admin only — enforced by Firestore). */
export async function saveFinanceRules(
  rules: FinanceRulesDoc,
  collegeId?: string | null,
  options: { preservePayroll?: boolean } = {},
): Promise<void> {
  const ref = financeRef(collegeId)
  if (options.preservePayroll) {
    // Principal may update general finance settings, but payroll calculation
    // policy belongs to accounts. Omit the payroll map entirely so it cannot
    // be overwritten as a side effect of saving another finance tab.
    const { payroll: _payroll, ...financeOnly } = stripUndefined(rules)
    const payload = { ...financeOnly, updatedAt: serverTimestamp() }
    const existing = await getDoc(ref)
    if (existing.exists()) await updateDoc(ref, payload)
    else await setDoc(ref, payload)
    return
  }
  await setDoc(
    ref,
    // Full overwrite (not merge): a merge would deep-merge maps, so a removed
    // key (e.g. a per-employment-type rate) could never be deleted.
    { ...stripUndefined(rules), updatedAt: serverTimestamp() },
  )
}

export interface ScoreSourceStudent {
  cgpa?: number
  academicScore?: number
  latestPercentage?: number
}

/**
 * Pure: resolve the academic score for a score-based discount from the chosen
 * source. 'manual' returns undefined so the caller can supply it per case.
 */
export function resolveAcademicScore(
  student: ScoreSourceStudent | null | undefined,
  source: 'profile' | 'assessment' | 'manual' = 'profile',
): number | undefined {
  if (source === 'manual') return undefined
  if (!student) return 0
  const raw = source === 'assessment'
    ? (student.latestPercentage ?? student.academicScore ?? student.cgpa)
    : (student.academicScore ?? student.cgpa)
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}
