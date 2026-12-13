// src/shared/api/brandingApi.ts
//
// College letterhead (name, logo, cover image, receipt wording).
//
// This lives outside `modules/admin/api/financeApi` on purpose: the letterhead
// is needed by the *shell* — the staff layout header, ID cards, library
// letterheads — so it sits on the critical path for every signed-in page.
// financeApi pulls in feeApi, payrollEngine, guestBilling and financeRules
// (six figures of source) for pages most visitors never open. Branding is two
// document reads and no finance logic, so it gets its own module and the shell
// imports only this.
//
// Stored at colleges/{id}/config/branding, readable by every member of the
// college (the finance rules doc stays staff-only).

import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/Firebase/config'
import { stripUndefined } from '@/shared/utils/firestoreClean'

export interface BrandingSettings {
  collegeName: string
  collegeCode: string
  address: string
  phone: string
  email: string
  website: string
  /** Optional tax / affiliation line printed under the address (e.g. GSTIN, affiliation no.). */
  registrationLine: string
  receiptTitle: string
  receiptPrefix: string
  receiptFooter: string
  signatoryName: string
  signatoryDesignation: string
  /** Print "Balance due" on fee receipts. */
  showBalanceOnReceipt: boolean
  /** College logo (Storage download URL) — header, ID cards, letterheads. */
  logoUrl: string
  /** College campus photo / cover image. */
  coverImageUrl: string
}

export const DEFAULT_BRANDING: BrandingSettings = {
  collegeName: '',
  collegeCode: '',
  address: '',
  phone: '',
  email: '',
  website: '',
  registrationLine: '',
  receiptTitle: 'FEE PAYMENT RECEIPT',
  receiptPrefix: 'RCP',
  receiptFooter: 'This is a computer-generated receipt.',
  signatoryName: '',
  signatoryDesignation: 'Accounts Officer',
  showBalanceOnReceipt: true,
  logoUrl: '',
  coverImageUrl: '',
}

function resolveCollegeId(collegeId?: string | null): string {
  const id = (collegeId && collegeId.trim()) || localStorage.getItem('vriddhi_college_id')
  if (!id) throw new Error('No college to scope branding to. Sign out and back in.')
  return id
}

function brandingRef(collegeId?: string | null) {
  return doc(db, 'colleges', resolveCollegeId(collegeId), 'config', 'branding')
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v == null ? fallback : String(v)
}

/**
 * Load the college letterhead. Falls back to the college profile document
 * (name / code / address) so receipts are never titled just "College".
 */
export async function fetchBranding(collegeId?: string | null): Promise<BrandingSettings> {
  const id = resolveCollegeId(collegeId)
  const [brandSnap, collegeSnap] = await Promise.all([
    getDoc(brandingRef(id)).catch(() => null),
    getDoc(doc(db, 'colleges', id)).catch(() => null),
  ])
  const college = (collegeSnap && collegeSnap.exists() ? collegeSnap.data() : {}) as Record<string, unknown>
  const raw = (brandSnap && brandSnap.exists() ? brandSnap.data() : {}) as Record<string, unknown>
  const merged: BrandingSettings = { ...DEFAULT_BRANDING }
  for (const key of Object.keys(DEFAULT_BRANDING) as (keyof BrandingSettings)[]) {
    if (raw[key] != null) (merged as unknown as Record<string, unknown>)[key] = raw[key]
  }
  if (!merged.collegeName) merged.collegeName = str(college.name || college.collegeName)
  if (!merged.collegeCode) merged.collegeCode = str(college.code || college.collegeCode)
  if (!merged.address) {
    const addr = college.address
    merged.address = typeof addr === 'string'
      ? addr
      : addr && typeof addr === 'object'
        ? Object.values(addr as Record<string, unknown>).filter(v => typeof v === 'string' && v).join(', ')
        : [college.city, college.state].filter(Boolean).map(String).join(', ')
  }
  if (!merged.phone) merged.phone = str(college.phone || college.contactPhone)
  if (!merged.email) merged.email = str(college.email || college.contactEmail)
  return merged
}

/** Persist the letterhead (admin only — enforced by Firestore). */
export async function saveBranding(branding: BrandingSettings, collegeId?: string | null): Promise<void> {
  await setDoc(brandingRef(collegeId), { ...stripUndefined(branding), updatedAt: serverTimestamp() })
}
