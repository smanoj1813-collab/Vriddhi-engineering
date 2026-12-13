// src/modules/superadmin/api/superAdminApi.ts
// Cleaned - No mock data. Connects to Firebase Firestore.
// All types imported from ../types/superAdmin.ts (single source of truth)

import { auth, db, functions } from '@/Firebase/config';
import { httpsCallable } from 'firebase/functions';
import { readAllPages } from '@/shared/utils/firestorePagination';
import { filterStudentRows } from '@/shared/utils/studentFilters';
import {
  DEPLOY_COMMAND,
  describeIdentityError,
  identityBackendMismatch,
  type CredentialDelivery,
} from '@/shared/services/identityBackend';
import {
  IMPORT_BATCH_SIZE,
  IMPORT_BATCH_TIMEOUT_MS,
  runInBatches,
  type BatchMeta,
  type BatchedOutcome,
} from '@/shared/utils/batchedImport';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  query,
  where,
  orderBy,
  limit,
  getCountFromServer,
  Timestamp,
  serverTimestamp,
  writeBatch,
  DocumentData,
  QueryDocumentSnapshot,
  Query,
  type QueryConstraint,
} from "firebase/firestore";

import {
  SuperAdminApiError,
  type PaginatedResult,
  type College,
  type CreateCollegeInput,
  type ListCollegesOptions,
  type Admin,
  type AdminRole,
  type CreateAdminInput,
  type ListAdminsOptions,
  type Student,
  type ListStudentsOptions,
  type UpdateStudentInput,
  type BulkStudentAcademicUpdateInput,
  type BulkStudentAcademicUpdateResult,
  type ImportUsersInput,
  type ImportResult,
  type FacultyImportPayload,
  type CreateFacultyInput,
  type CreateFacultyResult,
  type Faculty,
  type ListFacultyOptions,
  type UpdateFacultyInput,
  type DashboardStats,
  type RecentActivity,
  type TopCollege,
  type ComparisonFilter,
  type CollegeMetric,
  type ComparisonResult,
  type BenchmarkData,
  type SubscriptionPlan,
  type PlanType,
  type BillingCycle,
  type CollegeSubscription,
  type PaymentStatus,
  type PaymentHistory,
  type RenewalAlert,
  type SystemHealthStatus,
  type SlowQuery,
  type ErrorLog,
  type PerformanceMetric,
  type HealthStatus,
  type ServiceHealth,
  type HealthAlert,
  type EmploymentType,
  type SystemConfig,
  type SystemAuditLog,
} from "../types/superAdmin";

export {
  SuperAdminApiError,
  type PaginatedResult,
  type College,
  type CreateCollegeInput,
  type Admin,
  type Student,
  type BulkStudentAcademicUpdateInput,
  type BulkStudentAcademicUpdateResult,
  type ImportResult,
  type Faculty,
  type CreateFacultyInput,
  type CreateFacultyResult,
  type UpdateFacultyInput,
  type DashboardStats,
  type RecentActivity,
  type TopCollege,
  type ComparisonFilter,
  type CollegeMetric,
  type ComparisonResult,
  type BenchmarkData,
  type SubscriptionPlan,
  type PlanType,
  type BillingCycle,
  type CollegeSubscription,
  type PaymentStatus,
  type PaymentHistory,
  type RenewalAlert,
  type SystemHealthStatus,
  type SlowQuery,
  type ErrorLog,
  type PerformanceMetric,
  type HealthStatus,
  type ServiceHealth,
  type HealthAlert,
  type EmploymentType,
  type SystemConfig,
  type SystemAuditLog,
};

// ═══════════════════════════════════════════════════════════════════════
// FIREBASE HELPERS
// ═══════════════════════════════════════════════════════════════════════

function docToCollege(docSnap: QueryDocumentSnapshot<DocumentData>): College {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    name: data.name || "",
    code: data.code || "",
    shortName: data.shortName,
    address: data.address,
    city: data.city,
    state: data.state,
    country: data.country,
    location: data.location,
    phone: data.phone,
    email: data.email,
    website: data.website,
    status: data.status || "active",
    plan: data.plan || "standard",
    billingCycle: data.billingCycle || "monthly",
    createdAt: data.createdAt?.toDate?.().toISOString() || new Date().toISOString(),
    updatedAt: data.updatedAt?.toDate?.().toISOString() || new Date().toISOString(),
    studentCount: data.studentCount || data.currentStudents || 0,
    facultyCount: data.facultyCount || 0,
    adminCount: data.adminCount || 0,
    currentStudents: data.currentStudents,
    currentFaculty: data.currentFaculty,
    courses: data.courses,
    subscriptionEnd: data.subscriptionEnd,
    logo: data.logo,
    ...(data.pincode ? { pincode: data.pincode } : {}),
    ...(Array.isArray(data.assignedBranchIds) ? { assignedBranchIds: data.assignedBranchIds } : {}),
    ...(Array.isArray(data.branches) ? { branches: data.branches } : {}),
  } as College;
}

function docToAdmin(docSnap: QueryDocumentSnapshot<DocumentData>): Admin {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    name: data.name || "",
    email: data.email || "",
    role: data.role || "admin",
    collegeId: data.collegeId || "",
    collegeName: data.collegeName,
    collegeCode: data.collegeCode,
    status: data.status || "active",
    createdAt: data.createdAt?.toDate?.().toISOString() || new Date().toISOString(),
    lastLogin: data.lastLogin?.toDate?.().toISOString(),
    phone: data.phone,
    department: data.department,
  } as Admin;
}

function docToStudent(docSnap: QueryDocumentSnapshot<DocumentData>): Student {
  const data = docSnap.data();
  const branch = String(data.branch || data.department || "").trim();
  return {
    id: docSnap.id,
    name: data.name || "",
    email: data.email || "",
    regNo: data.regNo || "",
    collegeId: data.collegeId || "",
    collegeName: data.collegeName,
    batch: data.batch || "",
    division: data.division || "",
    section: data.section || undefined,
    mentor: data.mentor,
    branch,
    department: branch,
    status: data.status || "active",
    createdAt: data.createdAt?.toDate?.().toISOString() || new Date().toISOString(),
    updatedAt: data.updatedAt?.toDate?.().toISOString(),
    phone: data.phone,
    avatar: data.avatar,
    uid: data.uid,
    // Platform access (undefined on rows imported before products existed).
    accessProductId: data.accessProductId || undefined,
    accessProductName: data.accessProductName || undefined,
    accessDurationMonths: data.accessDurationMonths ? Number(data.accessDurationMonths) : undefined,
    accessPrice: data.accessPrice !== undefined ? Number(data.accessPrice) : undefined,
    accessCurrency: data.accessCurrency || undefined,
    accessStart: data.accessStart || undefined,
    accessEnd: data.accessEnd || undefined,
  };
}

function docToFaculty(docSnap: QueryDocumentSnapshot<DocumentData>): Faculty {
  const data = docSnap.data();
  const firstName = data.firstName || "";
  const lastName = data.lastName || "";
  const branches = Array.from(new Set(
    (Array.isArray(data.branches) && data.branches.length ? data.branches : [data.department])
      .map((value: unknown) => String(value || "").trim())
      .filter(Boolean)
  ));
  return {
    id: docSnap.id,
    facultyId: data.facultyId || docSnap.id,
    name: `${firstName} ${lastName}`.trim(),
    firstName,
    lastName,
    email: data.email || "",
    phone: data.phone || "",
    gender: data.gender || "",
    collegeId: data.collegeId || "",
    collegeName: data.collegeName || "",
    collegeCode: data.collegeCode || "",
    department: String(data.department || branches[0] || "").trim(),
    branches,
    designation: data.designation || "Assistant Professor",
    employmentType: data.employmentType || "FULL_TIME",
    ...(data.guestContract && typeof data.guestContract === 'object' ? { guestContract: data.guestContract as import('../types/superAdmin').GuestContract } : {}),
    joiningDate: data.joiningDate || "",
    qualification: data.qualification || "",
    specialization: data.specialization || "",
    subjectsUG: data.subjectsUG || [],
    subjectsPG: data.subjectsPG || [],
    experienceYears: data.experienceYears || 0,
    isHOD: data.isHOD || false,
    role: data.role || "faculty",
    status: data.status || "active",
    createdAt: data.createdAt?.toDate?.().toISOString() || new Date().toISOString(),
    updatedAt: data.updatedAt?.toDate?.().toISOString() || new Date().toISOString(),
    lastLogin: data.lastLogin?.toDate?.().toISOString(),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// STRIP UNDEFINED / NULL — prevents Firestore addDoc/updateDoc errors
// ═══════════════════════════════════════════════════════════════════════
function stripUndefined(obj: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([_, v]) => v !== undefined && v !== null)
  );
}

// ═══════════════════════════════════════════════════════════════════════
// FIREBASE AUTH REST API — create users without affecting current session
// ═══════════════════════════════════════════════════════════════════════

const FIREBASE_API_KEY = import.meta.env.VITE_FIREBASE_API_KEY;

export async function createFirebaseAuthUser(email: string, password: string): Promise<string> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const data = await res.json();
  if (!res.ok) {
    // Never silently adopt a pre-existing account: doing so returned the old
    // uid WITHOUT resetting its password, so the temp password the importer
    // displayed never worked. Bulk import reclaims such orphans server-side
    // (bulkProvisionStaff / bulkCreateStudentAccounts); single-account callers
    // must surface the conflict instead of masking it.
    if (data.error?.message === 'EMAIL_EXISTS') {
      throw new Error('EMAIL_EXISTS');
    }
    throw new Error(data.error?.message || 'Failed to create Firebase Auth user');
  }
  return data.localId;
}

function generateTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const bytes = new Uint8Array(14);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

// ═══════════════════════════════════════════════════════════════════════
// COLLEGE API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

export async function createCollege(input: CreateCollegeInput): Promise<College> {
  const now = Timestamp.now();

  // Two colleges with the same code is how faculty get imported into one
  // "Vriddhi Demo College" while the operator opens the other one. Codes are
  // the human key on every CSV, so they must be unique.
  const code = String(input.code || "").trim();
  if (code) {
    const dup = await getDocs(query(collection(db, "colleges"), where("code", "==", code), limit(1)));
    if (!dup.empty) {
      const existing = dup.docs[0].data();
      throw new SuperAdminApiError(
        `College code "${code}" is already used by "${existing.name || dup.docs[0].id}". ` +
        `Open that college instead of creating a duplicate, or choose a different code.`
      );
    }
  }

  const collegeData = {
    ...stripUndefined(input),
    plan: input.plan || "standard",
    billingCycle: input.billingCycle || "monthly",
    status: "active",
    createdAt: now,
    updatedAt: now,
    studentCount: 0,
    facultyCount: 0,
    adminCount: 0,
  };

  const docRef = await addDoc(collection(db, "colleges"), collegeData);

  return {
    id: docRef.id,
    ...collegeData,
    createdAt: now.toDate().toISOString(),
    updatedAt: now.toDate().toISOString(),
  } as College;
}

export async function listColleges(options: ListCollegesOptions = {}): Promise<PaginatedResult<College>> {
  try {
    // An explicit limit is a real one-page request; the default is the full
    // platform directory, not a silent first 100 colleges.
    if (options.limit || options.pageSize || options.lastDoc) {
      let q = query(collection(db, "colleges"), orderBy("createdAt", "desc"));
      q = query(q, limit(options.limit || options.pageSize || 100));
      const snapshot = await getDocs(q);
      let items = snapshot.docs.map(docToCollege);
      if (options.status && options.status !== "all") {
        items = items.filter(c => (!c.status && options.status === "active") || c.status === options.status);
      }
      if (options.search) {
        const searchLower = options.search.toLowerCase();
        items = items.filter(c => c.name.toLowerCase().includes(searchLower) || c.code.toLowerCase().includes(searchLower));
      }
      const lastDoc = snapshot.docs[snapshot.docs.length - 1];
      return {
        items,
        data: items,
        total: items.length,
        hasMore: snapshot.docs.length === (options.limit || options.pageSize || 100),
        lastDoc,
      };
    }

    const result = await readAllPages<College>({
      db,
      path: 'colleges',
      constraints: [orderBy('createdAt', 'desc')],
      pageSize: 200,
      maxPages: 25,
      map: (d) => docToCollege(d as QueryDocumentSnapshot<DocumentData>),
    });
    let items = result.rows;

    if (options.status && options.status !== "all") {
      items = items.filter(c => {
        const docStatus = c.status;
        if (!docStatus && options.status === "active") return true;
        return docStatus === options.status;
      });
    }

    if (options.search) {
      const searchLower = options.search.toLowerCase();
      items = items.filter(c =>
        c.name.toLowerCase().includes(searchLower) ||
        c.code.toLowerCase().includes(searchLower)
      );
    }

    const total = items.length;
    const hasMore = false;

    return { items, data: items, total, hasMore };
  } catch (error) {
    console.error("Error fetching colleges:", error);
    return { items: [], data: [], total: 0, hasMore: false };
  }
}

export async function getCollegeById(collegeId: string): Promise<College | null> {
  try {
    const docRef = doc(db, "colleges", collegeId);
    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) return null;
    return docToCollege(docSnap as QueryDocumentSnapshot<DocumentData>);
  } catch (error) {
    console.error("Error fetching college:", error);
    return null;
  }
}

export async function getCollegeDetailWithCounts(collegeId: string): Promise<College | null> {
  try {
    const college = await getCollegeById(collegeId);
    if (!college) return null;

    const [studentsSnap, facultySnap, adminsSnap] = await Promise.all([
      getDocs(query(collection(db, "students"), where("collegeId", "==", collegeId))),
      getDocs(query(collection(db, "faculty"), where("collegeId", "==", collegeId))),
      getDocs(query(collection(db, "admins"), where("collegeId", "==", collegeId))),
    ]);

    return {
      ...college,
      studentCount: studentsSnap.size,
      facultyCount: facultySnap.size,
      adminCount: adminsSnap.size,
      currentStudents: studentsSnap.size,
      currentFaculty: facultySnap.size,
    };
  } catch (error) {
    console.error("Error fetching college detail with counts:", error);
    return getCollegeById(collegeId);
  }
}

export async function updateCollege(collegeId: string, updates: Partial<College>): Promise<College> {
  try {
    const docRef = doc(db, "colleges", collegeId);
    const updateData = {
      ...stripUndefined(updates),
      updatedAt: Timestamp.now(),
    };
    await updateDoc(docRef, updateData);

    const updated = await getDoc(docRef);
    if (!updated.exists()) throw new SuperAdminApiError("College not found after update");
    return docToCollege(updated as QueryDocumentSnapshot<DocumentData>);
  } catch (error) {
    throw new SuperAdminApiError(error instanceof Error ? error.message : "Failed to update college");
  }
}

export async function deleteCollege(collegeId: string): Promise<void> {
  try {
    // A bare deleteDoc left every student/faculty/admin pointing at a college
    // id that no longer existed. Re-creating the college (new auto-id) then
    // produced the "faculty says Vriddhi Demo College, college page shows no
    // faculty" split. Refuse while people are still linked; the operator must
    // reset the college data first (Danger Zone) or relink the people.
    const [studentsSnap, facultySnap, adminsSnap] = await Promise.all([
      getDocs(query(collection(db, "students"), where("collegeId", "==", collegeId), limit(1))),
      getDocs(query(collection(db, "faculty"), where("collegeId", "==", collegeId), limit(1))),
      getDocs(query(collection(db, "admins"), where("collegeId", "==", collegeId), limit(1))),
    ]);
    const linked: string[] = [];
    if (!studentsSnap.empty) linked.push("students");
    if (!facultySnap.empty) linked.push("faculty");
    if (!adminsSnap.empty) linked.push("admins");
    if (linked.length) {
      throw new SuperAdminApiError(
        `This college still has ${linked.join(", ")} linked to it. Use "Reset College Data" on the college page first, ` +
        `otherwise those people become orphans that no college page can list.`
      );
    }
    await deleteDoc(doc(db, "colleges", collegeId));
  } catch (error) {
    if (error instanceof SuperAdminApiError) throw error;
    throw new SuperAdminApiError(error instanceof Error ? error.message : "Failed to delete college");
  }
}

export async function bulkUpdateCollegeStatus(
  collegeIds: string[],
  status: "active" | "inactive" | "suspended"
): Promise<void> {
  const batch = writeBatch(db);
  collegeIds.forEach(id => {
    const ref = doc(db, "colleges", id);
    batch.update(ref, { status, updatedAt: Timestamp.now() });
  });
  await batch.commit();
}

// ═══════════════════════════════════════════════════════════════════════
// ADMIN API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

/**
 * `createAdmin` returns the created profile plus the one-time credential facts
 * the caller has to surface. They live on the response only: nothing here is
 * written to Firestore, so a password cannot outlive the screen that showed it.
 */
export type CreateAdminResult = Admin & {
  /** Firebase Auth uid — equal to `id`; kept explicit because the profile
   *  document id and the uid are the same value only for freshly granted roles. */
  uid?: string;
  phone?: string;
  department?: string;
  temporaryPassword?: string;
  authVerified?: boolean;
  reauthenticateRequired?: boolean;
};

export async function createAdmin(input: CreateAdminInput): Promise<CreateAdminResult> {
  // Privileged accounts are created server-side via grantUserRole (Admin SDK)
  // so the Auth account is created with the correct custom CLAIMS (role +
  // collegeId). The old client REST path could not set claims, leaving a
  // created admin unable to perform any admin operation under the
  // claim-authoritative rules.
  const grant = httpsCallable<
    {
      email: string;
      name: string;
      role: string;
      collegeId: string | null;
      password?: string;
    },
    {
      success: boolean;
      uid: string;
      email: string;
      role: string;
      collegeId: string | null;
      created: boolean;
      temporaryPassword?: string;
      authVerified?: boolean;
      reauthenticateRequired?: boolean;
    }
  >(functions, "grantUserRole");

  const email = input.email.trim().toLowerCase();
  const result = await grant({
    email,
    name: input.name,
    role: input.role,
    collegeId: input.collegeId || null,
    // Required by grantUserRole for admin/hod (their rules scope needs an
    // exact tag); forwarded here so the callable's own message surfaces.
    ...(input.department ? { department: input.department } : {}),
    ...(input.password ? { password: input.password } : {}),
  });

  const data = result.data;
  const now = new Date().toISOString();

  return {
    id: data.uid,
    name: input.name,
    email: data.email || email,
    role: (data.role || input.role) as Admin["role"],
    collegeId: data.collegeId || input.collegeId,
    status: "active",
    createdAt: now,
    uid: data.uid,
    // The one-time credential, surfaced to the creating superadmin only.
    ...(data.temporaryPassword ? { temporaryPassword: data.temporaryPassword } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
    ...(input.department ? { department: input.department } : {}),
    ...(data.authVerified === false ? { authVerified: false } : {}),
    ...(data.reauthenticateRequired ? { reauthenticateRequired: true } : {}),
  };
}

export async function promoteToAdmin(payload: {
  uid: string;
  name: string;
  email: string;
  role: AdminRole;
  collegeId: string;
  phone?: string;
  department?: string;
}): Promise<Admin> {
  // Promotion must change the Auth custom CLAIMS (role), otherwise under the
  // claim-authoritative rules the promoted user keeps their old privileges.
  // grantUserRole rewires claims + the users/admins profile documents and
  // revokes refresh tokens so the new role takes effect on next sign-in.
  const grant = httpsCallable<
    { email: string; name: string; role: string; collegeId: string | null; department?: string },
    {
      success: boolean;
      uid: string;
      email: string;
      role: string;
      collegeId: string | null;
      reauthenticateRequired: boolean;
    }
  >(functions, "grantUserRole");

  const result = await grant({
    email: payload.email.trim().toLowerCase(),
    name: payload.name,
    role: payload.role,
    collegeId: payload.collegeId || null,
    // admin/HOD need an exact department tag for the scoped rules.
    ...(payload.department ? { department: payload.department } : {}),
  });
  const data = result.data;
  const now = new Date().toISOString();

  return {
    id: data.uid,
    uid: data.uid,
    name: payload.name,
    email: data.email || payload.email,
    role: (data.role || payload.role) as Admin["role"],
    collegeId: data.collegeId || payload.collegeId,
    status: "active",
    createdAt: now,
    updatedAt: now,
    reauthenticateRequired: data.reauthenticateRequired,
    ...(payload.phone ? { phone: payload.phone } : {}),
    ...(payload.department ? { department: payload.department } : {}),
  } as Admin;
}

export async function listAdmins(options: ListAdminsOptions = {}): Promise<PaginatedResult<Admin>> {
  try {
    const constraints: QueryConstraint[] = [];
    if (options.collegeId) constraints.push(where("collegeId", "==", options.collegeId));
    if (options.status && options.status !== "all") constraints.push(where("status", "==", options.status));
    if (!options.collegeId) constraints.push(orderBy("createdAt", "desc"));

    const result = await readAllPages<Admin>({
      db,
      path: 'admins',
      constraints,
      pageSize: 500,
      maxPages: 25,
      map: (d) => docToAdmin(d as QueryDocumentSnapshot<DocumentData>),
    });
    let items = result.rows;

    if (options.collegeId) {
      items = items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    // College office teams (accounts / operations) have no profile collection;
    // their identity lives in users/{uid} (written by grantUserRole).
    try {
      const officeResult = await readAllPages<Record<string, any>>({
        db,
        path: 'users',
        constraints: [where("role", "in", ["accounts", "operations"])],
        pageSize: 500,
        maxPages: 25,
        map: (d) => ({ id: d.id, ...d.data() }),
      });
      const office = officeResult.rows
        .map(d => {
          const r = d;
          const ts = r.createdAt as { toDate?: () => Date } | string | undefined;
          return {
            id: String(d.id),
            name: r.name || r.email || "",
            email: r.email || "",
            role: r.role as Admin["role"],
            collegeId: r.collegeId || "",
            status: r.status === "inactive" ? "inactive" : "active",
            createdAt: typeof ts === "string" ? ts : ts?.toDate ? ts.toDate().toISOString() : "",
          } as Admin;
        })
        .filter(a => (!options.collegeId || a.collegeId === options.collegeId) && (!options.status || options.status === "all" || a.status === options.status));
      items = [...items, ...office].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    } catch (officeErr) {
      console.warn("Office staff could not be listed:", officeErr);
    }
    if (options.role) items = items.filter(a => a.role === options.role);

    const collegesSnap = await getDocs(collection(db, "colleges"));
    const collegeMap: Record<string, string> = {};
    collegesSnap.docs.forEach(d => {
      const data = d.data();
      collegeMap[d.id] = data.name || "";
    });

    items = items.map(admin => ({
      ...admin,
      collegeName: admin.collegeName || collegeMap[admin.collegeId] || admin.collegeId,
    }));

    const total = items.length;
    const hasMore = false;

    return { items, data: items, total, hasMore };
  } catch (error) {
    console.error("Error fetching admins:", error);
    return { items: [], data: [], total: 0, hasMore: false };
  }
}

export async function updateAdminStatus(adminId: string, status: "active" | "inactive", role?: string): Promise<void> {
  if (role === "accounts" || role === "operations") {
    // Office staff: disable / re-enable sign-in in Firebase Auth (and the roster).
    const call = httpsCallable<{ action: string; uid: string }, { ok: boolean }>(functions, "manageOfficeStaff");
    await call({ action: status === "inactive" ? "deactivate" : "reactivate", uid: adminId });
    return;
  }
  await updateDoc(doc(db, "admins", adminId), { status, updatedAt: Timestamp.now() });
}

/**
 * Rotate an office-staff credential (accounts / operations) server-side.
 *
 * `manageOfficeStaff({ action: 'resetPassword' })` sets a fresh random
 * password in Firebase Auth, flags the account `mustChangePassword` and
 * returns the temporary password EXACTLY ONCE — it is never persisted
 * anywhere. The caller must show it immediately with a copy affordance.
 *
 * Why this exists: office staff created through the grant flow sign in with a
 * generated one-time password. If that password is lost there was previously
 * no UI path to reissue it (the bulk credential reset page only lists students
 * and faculty), which left the account locked out with `auth/invalid-credential`
 * despite a perfectly healthy identity.
 */
export async function resetOfficeStaffPassword(
  uid: string
): Promise<{ ok: boolean; uid: string; temporaryPassword: string }> {
  const call = httpsCallable<
    { action: string; uid: string },
    { ok: boolean; uid: string; temporaryPassword: string }
  >(functions, "manageOfficeStaff");

  let result;
  try {
    result = await call({ action: "resetPassword", uid });
  } catch (error) {
    throw new SuperAdminApiError(describeIdentityError(error, "manageOfficeStaff"));
  }

  const temporaryPassword = result.data?.temporaryPassword;
  if (!temporaryPassword) {
    throw new SuperAdminApiError("Password reset did not return a temporary password");
  }
  return { ok: true, uid, temporaryPassword };
}

// ═══════════════════════════════════════════════════════════════════════
// STUDENT API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

export async function listStudents(options: ListStudentsOptions = {}): Promise<PaginatedResult<Student>> {
  try {
    const constraints: QueryConstraint[] = [];
    if (options.collegeId) constraints.push(where("collegeId", "==", options.collegeId));
    // `batch` is NOT a server-side where() below: the same batch is recorded as
    // "2027", 2027 and " 2027 " by different importers, and exact-match would
    // hide the variants before the normalised filter could reconcile them.
    if (options.status && options.status !== "all") constraints.push(where("status", "==", options.status));
    if (!options.collegeId) constraints.push(orderBy("createdAt", "desc"));

    const [studentResult, collegesResult] = await Promise.all([
      readAllPages<Student>({
        db,
        path: 'students',
        constraints,
        pageSize: 500,
        maxPages: 25,
        map: (d) => docToStudent(d as QueryDocumentSnapshot<DocumentData>),
      }),
      readAllPages<Record<string, any>>({
        db,
        path: 'colleges',
        pageSize: 500,
        maxPages: 25,
        map: (d) => ({ id: d.id, ...d.data() }),
      }),
    ]);
    let items = studentResult.rows;

    if (options.collegeId) {
      items = items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    const collegeMap: Record<string, { name: string; code: string }> = {};
    collegesResult.rows.forEach(d => {
      const data = d;
      collegeMap[String(d.id)] = { name: data.name || "", code: data.code || "" };
    });

    items = items.map(s => ({
      ...s,
      collegeName: s.collegeName || collegeMap[s.collegeId]?.name || s.collegeId || "—",
    }));

    // The string-shaped cohort fields (`search`, `batch`, `branch`, `section`,
    // legacy `division`) cannot be matched with Firestore `where()` — importers
    // disagree on "BBA" vs "B.B.A", "2027" vs 2027, "A" vs "Div A" — so they
    // are applied here over the loaded rows with the same normalisers the
    // attendance roster uses. Previously `search` and `division` were accepted
    // by this API and silently ignored (the search box did nothing).
    items = filterStudentRows(items, {
      search: options.search,
      batch: options.batch,
      branch: options.branch,
      section: options.section ?? options.division,
    });

    const total = items.length;
    const hasMore = studentResult.truncated;
    return { items, data: items, total, hasMore };
  } catch (error) {
    throw new SuperAdminApiError(error instanceof Error ? error.message : 'Could not load the student roster.');
  }
}

export async function getStudentByIdSuperAdmin(studentId: string): Promise<Student | null> {
  try {
    const docRef = doc(db, "students", studentId);
    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) return null;
    return docToStudent(docSnap as QueryDocumentSnapshot<DocumentData>);
  } catch (error) {
    console.error("Error fetching student:", error);
    return null;
  }
}

export async function updateStudentSuperAdmin(studentId: string, updates: UpdateStudentInput): Promise<Student> {
  try {
    const docRef = doc(db, "students", studentId);
    const branch = updates.branch ?? updates.department;
    const normalizedUpdates = {
      ...stripUndefined(updates),
      ...(branch !== undefined
        ? { branch: String(branch).trim(), department: String(branch).trim() }
        : {}),
      updatedAt: Timestamp.now(),
    };
    await updateDoc(docRef, normalizedUpdates);

    const updated = await getDoc(docRef);
    if (!updated.exists()) throw new SuperAdminApiError("Student not found after update");
    return docToStudent(updated as QueryDocumentSnapshot<DocumentData>);
  } catch (error) {
    throw new SuperAdminApiError(error instanceof Error ? error.message : "Failed to update student");
  }
}

/**
 * Changes the cohort fields for a selected set of students. This goes through
 * an Admin SDK callable because every student has up to three representations
 * (`students`, `users`, and the college mirror) that must stay in sync.
 */
export async function bulkUpdateStudentAcademicFields(
  input: BulkStudentAcademicUpdateInput
): Promise<BulkStudentAcademicUpdateResult> {
  const studentIds = Array.from(new Set(input.studentIds.map((id) => id.trim()).filter(Boolean)));
  const batch = input.batch === undefined ? undefined : input.batch.trim();
  const branch = input.branch === undefined ? undefined : input.branch.trim();
  const semester = input.semester === undefined ? undefined : Number(input.semester);

  if (studentIds.length === 0) throw new SuperAdminApiError("Select at least one student");
  if (studentIds.length > 500) throw new SuperAdminApiError("Update at most 500 students at a time");
  if (batch === undefined && branch === undefined && semester === undefined) {
    throw new SuperAdminApiError("Choose a batch, branch and/or semester to update");
  }
  if (batch !== undefined && !batch) throw new SuperAdminApiError("Batch cannot be empty");
  if (branch !== undefined && !branch) throw new SuperAdminApiError("Branch cannot be empty");
  if (semester !== undefined && (!Number.isInteger(semester) || semester < 1 || semester > 12)) {
    throw new SuperAdminApiError("Semester must be a whole number between 1 and 12");
  }

  try {
    const updateAcademicFields = httpsCallable<
      BulkStudentAcademicUpdateInput,
      BulkStudentAcademicUpdateResult
    >(functions, "bulkUpdateStudentAcademicFields", { timeout: 120_000 });
    const result = await updateAcademicFields({ studentIds, batch, branch, semester });
    return result.data;
  } catch (error) {
    throw new SuperAdminApiError(
      describeIdentityError(error, "bulkUpdateStudentAcademicFields")
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════
// IMPORT API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

/**
 * Response shape of `bulkProvisionStaff`, shared by the mixed user import and
 * the dedicated faculty import so both stay in step with the callable.
 */
type StaffBatchData = {
  /** Present only on newer deployments; absent on the mixed-user call site. */
  total?: number;
  created: number;
  reclaimed: number;
  skipped?: number;
  failed: number;
  authVerified?: number;
  warnings?: string[];
  secretsStripped?: number;
  apiVersion?: string;
  errors: any[];
  staff: Array<{
    id: string;
    email: string;
    name: string;
    role: string;
    success: boolean;
    uid?: string;
    password?: string;
    reclaimed?: boolean;
    status?: 'created' | 'reclaimed' | 'skipped' | 'failed';
    facultyDocId?: string;
    authVerified?: boolean;
    delivery?: 'temp-password' | 'reset-link' | 'none';
    resetLink?: string;
    error?: string;
  }>;
};

export async function importUsers(input: ImportUsersInput): Promise<ImportResult> {
  // Separate students from other roles: students are provisioned by
  // bulkCreateStudentAccounts, staff by bulkProvisionStaff. Both run in the
  // Admin SDK so an Auth account, the custom claims, the users/{uid} lookup doc
  // and the profile document are written together and then VERIFIED.
  const students = input.users.filter(u => u.role === 'student');
  const nonStudents = input.users.filter(u => u.role !== 'student');

  const imported: ImportResult["imported"] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const failedStudents: NonNullable<ImportResult["failedStudents"]> = [];
  let studentCount = 0;
  let facultyCount = 0;
  let skipped = 0;
  let authVerified = 0;

  if (!input.collegeId) {
    throw new SuperAdminApiError("A college must be selected before importing users.");
  }

  // ── Students: use Cloud Function (creates Auth + Firestore) ──────────────
  //
  // Rows go up in batches. One `httpsCallable` request cannot be held open for
  // the minutes a full-size upload takes: the Firebase JS SDK abandons it
  // after 70 s (`FirebaseError: deadline-exceeded`) while the Cloud Function
  // carries on server-side, so the accounts are created but the response —
  // counts and every generated one-time password — is thrown away. Batching
  // keeps each request inside the deadline, makes progress visible, and means
  // one bad batch no longer costs the credentials already issued.
  if (students.length > 0) {
    type StudentBatchData = {
      success: boolean; total: number; created: number; reclaimed: number; failed: number;
      authVerified?: number; errors: any[]; students: any[]; warnings?: string[]; apiVersion?: string;
    };

    const payloads = students.map(s => ({
      regNo: s.regNo || '',
      name: s.name,
      email: s.email,
      phone: s.phone,
      department: s.department || '',
      batch: s.batch || '',
      division: s.division || '',
      semester: s.semester,
      dob: s.dob || '',
      gender: s.gender || '',
      address: s.address || '',
      mentorId: s.mentor || '',
    }));

    // Marker: proves the batched sender is the code actually running. If an
    // import fails without this line in the console, the deployed bundle is
    // stale and is still sending every row in a single 70 s-capped request.
    console.log(
      `[ImportUsers] batched sender: ${payloads.length} row(s) in ` +
      `${Math.ceil(payloads.length / IMPORT_BATCH_SIZE)} batch(es) of ${IMPORT_BATCH_SIZE}, ` +
      `${IMPORT_BATCH_TIMEOUT_MS / 1000}s per batch`
    );

    let outcome: BatchedOutcome<{ data: StudentBatchData; meta: BatchMeta }>;
    try {
      outcome = await runInBatches({
        items: payloads,
        batchSize: IMPORT_BATCH_SIZE,
        onProgress: input.onProgress,
        // A stale or missing deployment answers the same way for every batch,
        // so one verdict is enough. Report it as a hard error instead of
        // grinding through the upload and blaming every row.
        isFatal: (err: any) => err?.fatal === true,
        run: async (batch, meta) => {
          const bulkCreateFn = httpsCallable<
            {
              collegeId: string;
              students: any[];
              deliveryMode?: CredentialDelivery;
              /** Platform access (accessProducts/{id}) applied to every row. */
              productId?: string;
              accessStart?: string;
            },
            StudentBatchData
            // The explicit deadline is the whole point of batching: the SDK's
            // default is 70 s, which any real upload exceeds.
          >(functions, 'bulkCreateStudentAccounts', { timeout: IMPORT_BATCH_TIMEOUT_MS });

          const result = await bulkCreateFn({
            collegeId: input.collegeId,
            deliveryMode: input.deliveryMode,
            ...(input.productId ? { productId: input.productId, accessStart: input.accessStart } : {}),
            students: batch,
          });

          // Hard gate: if the deployed function predates the Auth-verification
          // contract, STOP and say so. Reporting "0 failures" against a stale
          // backend is what made this look like a rules problem for days.
          const mismatch = identityBackendMismatch(result.data, 'bulkCreateStudentAccounts');
          if (mismatch) throw Object.assign(new Error(mismatch.message), { fatal: true });

          return { data: result.data, meta };
        },
      });
    } catch (cfErr: any) {
      console.error('[ImportUsers] Cloud Function error:', cfErr);
      throw new SuperAdminApiError(describeIdentityError(cfErr, 'bulkCreateStudentAccounts'));
    }

    // Totals that only mean something once every batch has reported.
    let total = 0;
    let created = 0;
    let reclaimed = 0;
    let batchFailed = 0;
    let verified = 0;
    let stalledBatches = 0;

    for (const { data } of outcome.results) {
      total += data.total || 0;
      created += data.created || 0;
      reclaimed += data.reclaimed || 0;
      batchFailed += data.failed || 0;
      if (typeof data.authVerified === 'number') verified += data.authVerified;

      // The callable reports each failed row twice — once in `students` (with
      // success:false) and once in `errors`. Use `students` as the single
      // source of truth so the failed count isn't doubled.
      for (const student of data.students || []) {
        if (student.success) {
          if (student.authVerified) authVerified++;
          else warnings.push(`${student.email}: created but the Firebase Auth account could not be verified`);
          imported.push({
            id: student.uid || student.studentDocId || '',
            email: student.email,
            password: student.password,
            resetLink: student.resetLink,
            name: student.name,
            role: 'student',
            uid: student.uid,
            docId: student.studentDocId,
            status: student.reclaimed ? 'reclaimed' : 'created',
            authVerified: student.authVerified !== false,
            delivery: student.delivery,
          });
          studentCount++;
        } else {
          const reason = student.error || 'Unknown error';
          const name = String(student.name || '');
          const emailAddr = String(student.email || '');
          const regNo = String(student.regNo || '');
          failedStudents.push({ name, email: emailAddr, regNo, reason });
          errors.push(
            `${[name, emailAddr, regNo].filter(Boolean).join(' | ') || 'Row'} — ${reason}`
          );
        }
      }

      if (data.warnings?.length) warnings.push(...data.warnings);

      // Nothing created and nothing reported as failed means the batch never
      // ran at all (region/permissions/quota). Counted per batch, reported
      // once below, so a 12-batch import does not repeat it 12 times.
      if (data.total > 0 && data.created + data.reclaimed === 0 && data.failed === 0) {
        stalledBatches++;
      }
    }

    // Whole batches that never reached the backend. Identified by position
    // because the backend never saw enough to name them.
    for (const failure of outcome.failures) {
      errors.push(`Rows ${failure.fromRow}–${failure.toRow} — ${failure.message}`);
    }

    const batchTotal = outcome.results.length + outcome.failures.length;
    if (stalledBatches > 0) {
      errors.push(
        `${stalledBatches} of ${batchTotal} batch(es) reported no created and no failed rows — ` +
        `the Cloud Function did not process them. Verify the deployment: ${DEPLOY_COMMAND}`
      );
    }
    if (verified < created + reclaimed) {
      warnings.push(
        `${created + reclaimed - verified} student(s) have a profile but no verified Auth account. ` +
        'Run Superadmin → Access Control → Identity repair to close the gap.'
      );
    }

    console.log('[ImportUsers] Cloud Function result:', {
      total,
      created,
      reclaimed,
      authVerified: verified,
      failed: batchFailed,
      batches: batchTotal,
      failedBatches: outcome.failures.length,
    });
  }

  // ── Non-students (faculty / HOD / principal / admin): provision through the
  //    Admin SDK callable so an Auth account orphaned by a college reset is
  //    reclaimed (password reset + claims) instead of failing or being silently
  //    re-used with a stale password. The callable also writes the profile,
  //    the users/{uid} lookup doc and increments the college faculty counter.
  //
  //    Batched for the same reason as the students: provisioning is one row at
  //    a time server-side, so a single request outlives the SDK's 70 s default
  //    deadline and the credentials it already minted are lost with it.
  if (nonStudents.length > 0) {
    const payloads = nonStudents.map((u) => ({
      name: u.name,
      email: u.email,
      phone: (u as any).phone,
      department: (u as any).department || "",
      designation: (u as any).designation,
      role: (u as any).role,
      isHOD: (u as any).role === "hod",
      isPrincipal: (u as any).role === "principal",
    }));

    console.log(
      `[ImportUsers] batched sender (staff): ${payloads.length} row(s) in ` +
      `${Math.ceil(payloads.length / IMPORT_BATCH_SIZE)} batch(es) of ${IMPORT_BATCH_SIZE}`
    );

    let outcome: BatchedOutcome<{ data: StaffBatchData; meta: BatchMeta }>;
    try {
      outcome = await runInBatches({
        items: payloads,
        batchSize: IMPORT_BATCH_SIZE,
        onProgress: input.onProgress,
        isFatal: (err: any) => err?.fatal === true,
        run: async (batch, meta) => {
          const bulkProvision = httpsCallable<
            { collegeId: string; staff: any[]; deliveryMode?: CredentialDelivery; onExisting?: 'skip' | 'reset' },
            StaffBatchData
          >(functions, "bulkProvisionStaff", { timeout: IMPORT_BATCH_TIMEOUT_MS });

          const staffResult = await bulkProvision({
            collegeId: input.collegeId,
            deliveryMode: input.deliveryMode,
            onExisting: input.onExisting || 'skip',
            staff: batch,
          });

          // A stale deployment must not look like per-row failures.
          const mismatch = identityBackendMismatch(staffResult.data, 'bulkProvisionStaff');
          if (mismatch) throw Object.assign(new Error(mismatch.message), { fatal: true });

          return { data: staffResult.data, meta };
        },
      });
    } catch (staffErr: any) {
      console.error("[ImportUsers] Staff provisioning error:", staffErr);
      throw new SuperAdminApiError(describeIdentityError(staffErr, 'bulkProvisionStaff'));
    }

    let reclaimedTotal = 0;

    for (const { data } of outcome.results) {
      for (const member of data.staff || []) {
        if (member.success) {
          if (member.authVerified) authVerified++;
          if (member.status === 'skipped') skipped++;
          imported.push({
            id: member.id || member.uid || "",
            email: member.email,
            password: member.password,
            resetLink: member.resetLink,
            name: member.name,
            role: member.role,
            uid: member.uid,
            docId: member.facultyDocId || member.id,
            status: member.status || (member.reclaimed ? 'reclaimed' : 'created'),
            authVerified: member.authVerified !== false,
            delivery: member.delivery,
            error: member.error,
          });
          facultyCount++;
        } else {
          errors.push(`${member.name || member.email} — ${member.error || "Unknown error"}`);
        }
      }

      if (data.warnings?.length) warnings.push(...data.warnings);
      reclaimedTotal += data.reclaimed || 0;
    }

    // Whole batches that never reached the backend; named by position.
    for (const failure of outcome.failures) {
      errors.push(`Rows ${failure.fromRow}–${failure.toRow} — ${failure.message}`);
    }

    if (reclaimedTotal > 0) {
      warnings.push(`${reclaimedTotal} existing account(s) were reclaimed and their password was reset`);
    }
  }

  // College aggregate counts are maintained server-side by the callables.

  return {
    success: imported.length - skipped,
    skipped,
    failed: errors.length,
    errors,
    warnings,
    authVerified,
    imported,
    failedStudents,
    // Same rows under the generic name, so the export UI does not have to
    // know whether it is dealing with students or staff.
    failedRows: failedStudents,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// FACULTY IMPORT API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

export async function importFaculty(payload: FacultyImportPayload): Promise<ImportResult> {
  // Staff provisioning runs through the Admin SDK callable so that an Auth
  // account orphaned by a college reset is RECLAIMED (password reset + claims
  // re-issued) instead of either failing with "email already exists" or being
  // silently re-used with a stale password. The callable writes the faculty
  // profile, the users/{uid} lookup doc, the HOD doc and the college counter.
  //
  // Rows go up in batches. Provisioning is one row at a time server-side, so a
  // single request outlives the Firebase JS SDK's 70 s default deadline
  // (`FirebaseError: deadline-exceeded`) while the function keeps running
  // server-side — the accounts get created and the response carrying every
  // generated password is discarded. See `shared/utils/batchedImport.ts`.

  const staffPayloads = payload.faculty.map((f) => ({
    facultyId: f.facultyId,
    firstName: f.firstName,
    lastName: f.lastName,
    email: f.email,
    phone: f.phone,
    gender: f.gender,
    collegeName: f.collegeName,
    collegeCode: f.collegeCode,
    department: f.department || f.branches?.[0],
    branches: f.branches,
    designation: f.designation,
    employmentType: f.employmentType,
    joiningDate: f.joiningDate,
    qualification: f.qualification,
    specialization: f.specialization,
    subjectsUG: f.subjectsUG,
    subjectsPG: f.subjectsPG,
    experienceYears: f.experienceYears,
    guestContract: f.guestContract || undefined,
    isHOD: f.isHOD,
  }));

  // Marker: proves the batched sender is the code actually running.
  console.log(
    `[ImportFaculty] batched sender: ${staffPayloads.length} row(s) in ` +
    `${Math.ceil(staffPayloads.length / IMPORT_BATCH_SIZE)} batch(es) of ${IMPORT_BATCH_SIZE}, ` +
    `${IMPORT_BATCH_TIMEOUT_MS / 1000}s per batch`
  );

  let outcome: BatchedOutcome<{ data: StaffBatchData; meta: BatchMeta }>;
  try {
    outcome = await runInBatches({
      items: staffPayloads,
      batchSize: IMPORT_BATCH_SIZE,
      onProgress: payload.onProgress,
      isFatal: (err: any) => err?.fatal === true,
      run: async (batch, meta) => {
        const bulkProvision = httpsCallable<
          { collegeId: string; staff: any[]; deliveryMode?: CredentialDelivery; onExisting?: 'skip' | 'reset' },
          StaffBatchData
        >(functions, "bulkProvisionStaff", { timeout: IMPORT_BATCH_TIMEOUT_MS });

        const result = await bulkProvision({
          collegeId: payload.collegeId,
          deliveryMode: payload.deliveryMode,
          onExisting: payload.onExisting || 'skip',
          staff: batch,
        });

        // A stale or missing deployment must never look like per-row failures.
        const mismatch = identityBackendMismatch(result.data, 'bulkProvisionStaff');
        if (mismatch) throw Object.assign(new Error(mismatch.message), { fatal: true });

        return { data: result.data, meta };
      },
    });
  } catch (err: any) {
    // A missing/stale callable must never look like an empty-but-successful
    // import: that is exactly how faculty ended up with profiles and no login.
    throw new SuperAdminApiError(describeIdentityError(err, 'bulkProvisionStaff'));
  }

  const imported: ImportResult["imported"] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const failedRows: NonNullable<ImportResult["failedRows"]> = [];
  let skipped = 0;
  let authVerified = 0;

  // Totals that only mean something once every batch has reported.
  let total = 0;
  let created = 0;
  let reclaimed = 0;
  let failed = 0;
  let verified = 0;
  let secretsStripped = 0;
  let stalledBatches = 0;

  for (const { data } of outcome.results) {
    total += data.total || 0;
    created += data.created || 0;
    reclaimed += data.reclaimed || 0;
    failed += data.failed || 0;
    secretsStripped += data.secretsStripped || 0;
    if (typeof data.authVerified === 'number') verified += data.authVerified;

    // `staff` is the single source of truth (each failed row is also mirrored
    // in `errors`, so we do not append those separately to avoid double-counting).
    for (const member of data.staff || []) {
      if (member.success) {
        if (member.authVerified) authVerified++;
        if (member.status === 'skipped') skipped++;
        imported.push({
          id: member.id || member.uid || "",
          email: member.email,
          password: member.password,
          resetLink: member.resetLink,
          name: member.name,
          role: member.role,
          uid: member.uid,
          docId: member.facultyDocId || member.id,
          status: member.status || (member.reclaimed ? 'reclaimed' : 'created'),
          authVerified: member.authVerified !== false,
          delivery: member.delivery,
          error: member.error,
        });
      } else {
        const reason = member.error || "Unknown error";
        errors.push(`${member.name || member.email} — ${reason}`);
        failedRows.push({ name: member.name, email: member.email, reason });
      }
    }

    if (data.warnings?.length) warnings.push(...data.warnings);

    if ((data.total || 0) > 0 && data.created + data.reclaimed === 0 && data.failed === 0 && skipped === 0) {
      stalledBatches++;
    }
  }

  // Whole batches that never reached the backend; named by position.
  for (const failure of outcome.failures) {
    errors.push(`Rows ${failure.fromRow}–${failure.toRow} — ${failure.message}`);
  }

  const batchTotal = outcome.results.length + outcome.failures.length;
  if (reclaimed > 0) {
    warnings.push(`${reclaimed} existing account(s) were reclaimed and their password was reset`);
  }
  if (secretsStripped > 0) {
    warnings.push(`${secretsStripped} plaintext password field(s) were deleted from profile documents`);
  }
  if (verified < created + reclaimed) {
    warnings.push(
      `${created + reclaimed - verified} staff row(s) lack a verified Auth account — run Access Control → Identity repair`
    );
  }
  if (stalledBatches > 0) {
    errors.push(
      `No rows were created, skipped or failed in ${stalledBatches} of ${batchTotal} batch(es) — ` +
      `the Cloud Function did not process them. Verify the deployment: ${DEPLOY_COMMAND}`
    );
  }

  console.log('[ImportFaculty] Cloud Function result:', {
    total,
    created,
    reclaimed,
    authVerified: verified,
    failed,
    batches: batchTotal,
    failedBatches: outcome.failures.length,
  });

  return {
    success: imported.length - skipped,
    skipped,
    failed,
    imported,
    errors,
    warnings,
    authVerified,
    failedRows,
  };
}

/** Provision one faculty account and atomically link it to the selected college. */
export async function createFaculty(input: CreateFacultyInput): Promise<CreateFacultyResult> {
  const branches = Array.from(new Set(input.branches.map((value) => value.trim()).filter(Boolean)));
  if (!input.collegeId.trim()) throw new SuperAdminApiError("Select a college");
  if (!input.facultyId.trim()) throw new SuperAdminApiError("Faculty ID is required");
  if (input.facultyId.includes("/")) throw new SuperAdminApiError("Faculty ID cannot contain /");
  if (!input.firstName.trim()) throw new SuperAdminApiError("First name is required");
  if (!/^\S+@\S+\.\S+$/.test(input.email.trim())) {
    throw new SuperAdminApiError("Enter a valid email address");
  }
  if (branches.length === 0) throw new SuperAdminApiError("Add at least one branch");
  if (branches.length > 20 || branches.some((branch) => branch.length > 100)) {
    throw new SuperAdminApiError("Use at most 20 branches, each 100 characters or fewer");
  }

  const result = await importFaculty({
    collegeId: input.collegeId.trim(),
    deliveryMode: input.deliveryMode || "temp-password",
    onExisting: "skip",
    faculty: [{
      facultyId: input.facultyId.trim(),
      firstName: input.firstName.trim(),
      lastName: input.lastName?.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim(),
      gender: input.gender?.trim(),
      branches,
      department: branches[0],
      designation: input.designation?.trim() || "Assistant Professor",
      employmentType: input.employmentType || "FULL_TIME",
      joiningDate: input.joiningDate,
      qualification: input.qualification?.trim(),
      specialization: input.specialization?.trim(),
      experienceYears: input.experienceYears || 0,
      isHOD: !!input.isHOD,
      ...(input.employmentType && input.employmentType !== 'FULL_TIME' && input.guestContract
        ? { guestContract: input.guestContract }
        : {}),
    }],
  });

  const row = result.imported[0];
  if (!row || row.status === "skipped") {
    const message = row?.status === "skipped"
      ? "A faculty account with this email already exists in the selected college"
      : result.errors[0] || "Faculty account could not be created";
    throw new SuperAdminApiError(message);
  }

  return {
    facultyId: row.docId || row.id || input.facultyId.trim(),
    uid: row.uid,
    email: row.email,
    name: row.name || `${input.firstName} ${input.lastName || ""}`.trim(),
    temporaryPassword: row.password,
    resetLink: row.resetLink,
    delivery: row.delivery,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// DASHBOARD API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

// Item 2.4: the dashboard reads ONE document (`platform/stats`, refreshed every
// 15 minutes by the scheduled `refreshPlatformStats`) instead of four whole
// collections. If that document is missing or older than an hour — first deploy,
// paused scheduler — the client counts for itself with aggregation queries
// (`count()` is one read, not one per 1,000 documents). The return shape is
// unchanged apart from `updatedAt`/`source`, so every caller keeps working.
export const PLATFORM_STATS_MAX_AGE_MS = 60 * 60 * 1000;

export async function getDashboardStats(): Promise<{
  stats: DashboardStats;
  recentActivity: RecentActivity[];
  topColleges: TopCollege[];
  updatedAt?: string;
  source?: "snapshot" | "live";
  /** Item 4.1: AI content-cache hit/miss counters, from the same snapshot doc. */
  aiCache?: { hits: number; misses: number; tokensServedFromCache: number } | null;
}> {
  try {
    const snapshot = await readPlatformStats();
    if (snapshot) {
      return {
        stats: {
          totalColleges: snapshot.totalColleges,
          totalStudents: snapshot.totalStudents,
          totalFaculty: snapshot.totalFaculty,
          totalAdmins: snapshot.totalAdmins,
          activeColleges: snapshot.activeColleges,
          suspendedColleges: snapshot.suspendedColleges,
          newCollegesThisMonth: 0,
          revenueThisMonth: 0,
        },
        recentActivity: [],
        topColleges: (snapshot.topColleges || []).map((college) => ({
          id: college.id,
          name: college.name,
          code: college.code,
          studentCount: college.studentCount,
          facultyCount: college.facultyCount,
          students: college.studentCount,
          faculty: college.facultyCount,
          avgAttendance: 0,
          passRate: 0,
          score: 0,
          status: college.status,
        })),
        updatedAt: snapshot.updatedAt,
        source: "snapshot",
        aiCache: snapshot.aiCache ?? null,
      };
    }
    return await computeDashboardStatsLive();
  } catch (error) {
    console.error("Error fetching dashboard stats:", error);
    return emptyDashboardStats();
  }
}

interface PlatformStatsDoc {
  totalColleges: number;
  totalStudents: number;
  totalFaculty: number;
  totalAdmins: number;
  activeColleges: number;
  suspendedColleges: number;
  topColleges: Array<{
    id: string;
    name: string;
    code: string;
    studentCount: number;
    facultyCount: number;
    status: string;
  }>;
  updatedAt: string;
  aiCache?: { hits: number; misses: number; tokensServedFromCache: number } | null;
}

/** Reads `platform/stats`; returns null when it is missing or stale. */
async function readPlatformStats(): Promise<PlatformStatsDoc | null> {
  const snap = await getDoc(doc(db, "platform", "stats"));
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<PlatformStatsDoc> & { updatedAt?: string };
  const updatedAtMs = data.updatedAt ? Date.parse(data.updatedAt) : Number.NaN;
  if (!Number.isFinite(updatedAtMs) || Date.now() - updatedAtMs > PLATFORM_STATS_MAX_AGE_MS) return null;
  return {
    totalColleges: Number(data.totalColleges) || 0,
    totalStudents: Number(data.totalStudents) || 0,
    totalFaculty: Number(data.totalFaculty) || 0,
    totalAdmins: Number(data.totalAdmins) || 0,
    activeColleges: Number(data.activeColleges) || 0,
    suspendedColleges: Number(data.suspendedColleges) || 0,
    topColleges: Array.isArray(data.topColleges) ? data.topColleges : [],
    updatedAt: String(data.updatedAt),
    aiCache: data.aiCache
      ? {
          hits: Number(data.aiCache.hits) || 0,
          misses: Number(data.aiCache.misses) || 0,
          tokensServedFromCache: Number(data.aiCache.tokensServedFromCache) || 0,
        }
      : null,
  };
}

function emptyDashboardStats() {
  return {
    stats: {
      totalColleges: 0,
      totalStudents: 0,
      totalFaculty: 0,
      totalAdmins: 0,
      activeColleges: 0,
      suspendedColleges: 0,
      newCollegesThisMonth: 0,
      revenueThisMonth: 0,
    },
    recentActivity: [] as RecentActivity[],
    topColleges: [] as TopCollege[],
  };
}

/** The pre-2.4 computation, kept as the fallback — but with counts instead of row downloads. */
async function computeDashboardStatsLive(): Promise<{
  stats: DashboardStats;
  recentActivity: RecentActivity[];
  topColleges: TopCollege[];
  updatedAt?: string;
  source?: "snapshot" | "live";
}> {
  try {
    const [totalColleges, totalStudents, totalFaculty, totalAdmins, activeColleges, suspendedColleges] =
      await Promise.all([
        getCountFromServer(collection(db, "colleges")),
        getCountFromServer(collection(db, "students")),
        getCountFromServer(collection(db, "faculty")),
        getCountFromServer(collection(db, "admins")),
        getCountFromServer(query(collection(db, "colleges"), where("status", "==", "active"))),
        getCountFromServer(query(collection(db, "colleges"), where("status", "==", "suspended"))),
      ]);

    // Only the top-college strip needs row data, and it is five rows.
    let colleges: ReturnType<typeof docToCollege>[] = [];
    try {
      const topSnap = await getDocs(
        query(collection(db, "colleges"), orderBy("studentCount", "desc"), limit(10)),
      );
      colleges = topSnap.docs.map(docToCollege);
    } catch {
      const all = await readAllPages<College>({
        db,
        path: 'colleges',
        pageSize: 500,
        maxPages: 25,
        map: (d) => docToCollege(d as QueryDocumentSnapshot<DocumentData>),
      });
      colleges = all.rows;
    }

    const topColleges: TopCollege[] = colleges
      .sort((a, b) => (b.studentCount || 0) - (a.studentCount || 0))
      .slice(0, 5)
      .map(c => ({
        id: c.id,
        name: c.name,
        code: c.code,
        studentCount: c.studentCount || 0,
        facultyCount: c.facultyCount || 0,
        students: c.studentCount,
        faculty: c.facultyCount,
        avgAttendance: 0,
        passRate: 0,
        score: 0,
        status: c.status,
      }));

    return {
      stats: {
        totalColleges: totalColleges.data().count,
        totalStudents: totalStudents.data().count,
        totalFaculty: totalFaculty.data().count,
        totalAdmins: totalAdmins.data().count,
        activeColleges: activeColleges.data().count,
        suspendedColleges: suspendedColleges.data().count,
        newCollegesThisMonth: 0,
        revenueThisMonth: 0,
      },
      recentActivity: [],
      topColleges,
      updatedAt: new Date().toISOString(),
      source: "live",
    };
  } catch (error) {
    console.error("Error computing dashboard stats:", error);
    return emptyDashboardStats();
  }
}

// ═══════════════════════════════════════════════════════════════════════
// COMPARISON API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

export async function getCollegeComparison(collegeIds: string[]): Promise<ComparisonResult> {
  try {
    const colleges: CollegeMetric[] = [];

    for (const id of collegeIds) {
      const college = await getCollegeById(id);
      if (!college) continue;

      colleges.push({
        collegeId: college.id,
        collegeName: college.name,
        collegeCode: college.code,
        students: college.studentCount || 0,
        faculty: college.facultyCount || 0,
        avgAttendance: 0,
        avgScore: 0,
        passRate: 0,
        feeCollectionRate: 0,
        libraryUsage: 0,
        placementRate: 0,
        mentorRatio: 0,
        researchPapers: 0,
        trendAttendance: 0,
        trendScore: 0,
        trendPassRate: 0,
        percentileAttendance: 0,
        percentileScore: 0,
        percentilePassRate: 0,
      });
    }

    if (colleges.length < 2) {
      throw new SuperAdminApiError("At least 2 colleges required for comparison");
    }

    const values = colleges.map(c => c.avgAttendance);
    const average = values.reduce((a, b) => a + b, 0) / values.length || 0;
    const sorted = [...values].sort((a, b) => a - b);
    const median = sorted.length % 2 === 0
      ? (sorted[Math.floor(sorted.length / 2) - 1] + sorted[Math.floor(sorted.length / 2)]) / 2
      : sorted[Math.floor(sorted.length / 2)];
    const mean = average;
    const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / values.length || 0;
    const stdDev = Math.sqrt(variance);

    const best = colleges.reduce((max, c) => (c.avgAttendance > max.avgAttendance ? c : max), colleges[0]);
    const worst = colleges.reduce((min, c) => (c.avgAttendance < min.avgAttendance ? c : min), colleges[0]);

    return { colleges, average, median, stdDev, best, worst };
  } catch (error) {
    throw new SuperAdminApiError(error instanceof Error ? error.message : "Comparison failed");
  }
}

export async function getBenchmarkData(collegeId: string): Promise<BenchmarkData[]> {
  return [
    { metric: "attendance", collegeValue: 0, averageValue: 0, topValue: 0, percentile: 0 },
    { metric: "score", collegeValue: 0, averageValue: 0, topValue: 0, percentile: 0 },
    { metric: "passRate", collegeValue: 0, averageValue: 0, topValue: 0, percentile: 0 },
  ];
}

// ═══════════════════════════════════════════════════════════════════════
// SUBSCRIPTION API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

export async function getCollegeSubscriptions(): Promise<CollegeSubscription[]> {
  try {
    const snapshot = await getDocs(collection(db, "subscriptions"));
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toDate?.().toISOString() || new Date().toISOString(),
        updatedAt: data.updatedAt?.toDate?.().toISOString() || new Date().toISOString(),
      } as CollegeSubscription;
    });
  } catch (error) {
    console.error("Error fetching subscriptions:", error);
    return [];
  }
}

export async function getPaymentHistory(
  options?: { collegeId?: string; limit?: number; status?: PaymentStatus }
): Promise<PaginatedResult<PaymentHistory>> {
  try {
    let q = query(collection(db, "payments"), orderBy("createdAt", "desc"));

    if (options?.collegeId) {
      q = query(q, where("collegeId", "==", options.collegeId));
    }
    if (options?.status) {
      q = query(q, where("status", "==", options.status));
    }

    const snapshot = await getDocs(q);
    const items = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toDate?.().toISOString() || new Date().toISOString(),
      } as PaymentHistory;
    });

    return { items, data: items, total: items.length, hasMore: false };
  } catch (error) {
    console.error("Error fetching payments:", error);
    return { items: [], data: [], total: 0, hasMore: false };
  }
}

export async function getRenewalAlerts(): Promise<RenewalAlert[]> {
  try {
    const snapshot = await getDocs(collection(db, "subscriptions"));
    const now = new Date();

    return snapshot.docs
      .map(doc => {
        const data = doc.data();
        const nextDate = new Date(data.nextBillingDate);
        const daysUntilExpiry = Math.ceil((nextDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

        let status: "info" | "warning" | "urgent" = "info";
        if (daysUntilExpiry <= 7) status = "urgent";
        else if (daysUntilExpiry <= 30) status = "warning";

        return {
          id: `alert-${doc.id}`,
          collegeId: data.collegeId,
          collegeName: data.collegeName,
          planName: data.plan?.name || "",
          daysUntilExpiry,
          currentPlan: data.plan?.type || "standard",
          amount: data.plan?.price || 0,
          status,
          autoRenewEnabled: data.autoRenew || false,
        } as RenewalAlert;
      })
      .filter(alert => alert.daysUntilExpiry <= 30);
  } catch (error) {
    console.error("Error fetching renewal alerts:", error);
    return [];
  }
}

export async function updateSubscriptionPlan(
  collegeId: string,
  plan: PlanType,
  billingCycle: BillingCycle
): Promise<void> {
  await updateDoc(doc(db, "subscriptions", collegeId), {
    plan,
    billingCycle,
    updatedAt: Timestamp.now(),
  });
}

// ═══════════════════════════════════════════════════════════════════════
// SYSTEM HEALTH API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

function healthDate(value: unknown): string {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return value ? String(value) : new Date().toISOString();
}

async function readHealthCollection<T>(name: string, mapper: (id: string, data: DocumentData) => T, count = 20): Promise<T[]> {
  try {
    const snapshot = await getDocs(query(collection(db, name), limit(count)));
    return snapshot.docs.map(item => mapper(item.id, item.data()));
  } catch (error) {
    // Some installations do not have telemetry collections yet. A missing
    // collection is an empty result, not a fake "healthy" metric.
    console.warn(`[system-management] Could not read ${name}:`, error);
    return [];
  }
}

async function probeCollection(name: string, label: string): Promise<ServiceHealth> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const snapshot = await getDocs(query(collection(db, name), limit(1)));
    const elapsed = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started));
    return {
      name: label,
      status: 'operational',
      uptime: 100,
      responseTime: elapsed,
      errorRate: 0,
      requestsPerMinute: snapshot.size,
      incidents24h: 0,
      lastChecked: new Date().toISOString(),
    };
  } catch (error) {
    const elapsed = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started));
    console.warn(`[system-management] Probe failed for ${name}:`, error);
    return {
      name: label,
      status: 'down',
      uptime: 0,
      responseTime: elapsed,
      errorRate: 100,
      requestsPerMinute: 0,
      incidents24h: 1,
      lastChecked: new Date().toISOString(),
    };
  }
}

export async function getSystemHealth(): Promise<SystemHealthStatus> {
  const [services, metrics, alerts, recentErrors] = await Promise.all([
    Promise.all([
      probeCollection('colleges', 'Firestore · institutions'),
      probeCollection('users', 'Firestore · identity profiles'),
      probeCollection('systemConfig', 'Firestore · system config'),
      probeCollection('systemAuditLogs', 'Firestore · audit trail'),
    ]),
    getPerformanceMetrics(24),
    readHealthCollection<HealthAlert>('alerts', (id, data) => ({
      id,
      message: String(data.message || 'System alert'),
      severity: (data.severity || 'info') as HealthAlert['severity'],
      service: data.service ? String(data.service) : undefined,
      timestamp: healthDate(data.timestamp || data.createdAt),
      acknowledged: Boolean(data.acknowledged),
    })),
    readHealthCollection<ErrorLog>('errors', (id, data) => ({
      id,
      message: String(data.message || 'Unknown error'),
      endpoint: String(data.endpoint || data.path || '—'),
      method: String(data.method || '—'),
      statusCode: Number(data.statusCode || 500),
      count: Number(data.count || 1),
      firstSeen: healthDate(data.firstSeen || data.createdAt),
      lastSeen: healthDate(data.lastSeen || data.updatedAt || data.createdAt),
      stack: data.stack ? String(data.stack) : undefined,
      resolved: Boolean(data.resolved),
    })),
  ]);

  const failed = services.filter(service => service.status === 'down').length;
  const latestMetrics = metrics.slice(-24);
  const avgResponseTime = latestMetrics.length
    ? Math.round(latestMetrics.reduce((sum, item) => sum + item.responseTime, 0) / latestMetrics.length)
    : services.length ? Math.round(services.reduce((sum, item) => sum + item.responseTime, 0) / services.length) : 0;
  const totalRequests24h = latestMetrics.reduce((sum, item) => sum + item.requestsPerMinute, 0);
  const errorRate24h = latestMetrics.length
    ? latestMetrics.reduce((sum, item) => sum + item.errorRate, 0) / latestMetrics.length
    : 0;

  return {
    overallStatus: failed === 0 ? 'healthy' : failed < services.length ? 'degraded' : 'critical',
    uptime: failed === 0 ? 100 : ((services.length - failed) / services.length) * 100,
    uptime24h: failed === 0 ? 100 : ((services.length - failed) / services.length) * 100,
    errorRate24h,
    avgResponseTime,
    totalRequests24h,
    services,
    slowQueries: await getSlowQueries(20),
    recentErrors,
    alerts: alerts.filter(alert => !alert.acknowledged),
  };
}

export async function getSlowQueries(limitCount: number = 20): Promise<SlowQuery[]> {
  return readHealthCollection<SlowQuery>('slowQueries', (id, data) => ({
    id,
    query: String(data.query || data.description || '—'),
    endpoint: String(data.endpoint || data.path || '—'),
    duration: Number(data.duration || data.durationMs || 0),
    severity: (data.severity || 'medium') as SlowQuery['severity'],
    timestamp: healthDate(data.timestamp || data.createdAt),
  }), limitCount);
}

export async function getErrorLogs(
  options?: { severity?: string; resolved?: boolean; limit?: number }
): Promise<PaginatedResult<ErrorLog>> {
  const all = await readHealthCollection<ErrorLog>('errors', (id, data) => ({
    id,
    message: String(data.message || 'Unknown error'),
    endpoint: String(data.endpoint || data.path || '—'),
    method: String(data.method || '—'),
    statusCode: Number(data.statusCode || 500),
    count: Number(data.count || 1),
    firstSeen: healthDate(data.firstSeen || data.createdAt),
    lastSeen: healthDate(data.lastSeen || data.updatedAt || data.createdAt),
    stack: data.stack ? String(data.stack) : undefined,
    resolved: Boolean(data.resolved),
  }), options?.limit || 50);
  const filtered = all.filter(item => options?.resolved == null || item.resolved === options.resolved);
  return { items: filtered, data: filtered, total: filtered.length, hasMore: false };
}

export async function getPerformanceMetrics(hours: number = 24): Promise<PerformanceMetric[]> {
  const count = Math.max(1, Math.min(hours * 4, 200));
  const metrics = await readHealthCollection<PerformanceMetric>('performanceMetrics', (_id, data) => ({
    timestamp: healthDate(data.timestamp || data.createdAt),
    responseTime: Number(data.responseTime || data.responseTimeMs || 0),
    requestsPerMinute: Number(data.requestsPerMinute || 0),
    errorRate: Number(data.errorRate || 0),
    cpuUsage: Number(data.cpuUsage || 0),
    memoryUsage: Number(data.memoryUsage || 0),
  }), count);
  return metrics.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export async function resolveError(errorId: string): Promise<void> {
  await updateDoc(doc(db, "errors", errorId), { resolved: true, resolvedAt: Timestamp.now() });
}

// ═══════════════════════════════════════════════════════════════════════
// COLLEGE RESET API
//
// Delegated to the `resetCollegeData` Cloud Function so the reset can also
// remove data the client cannot touch safely: `users/{uid}` lookup docs,
// Firebase Auth accounts, hods, curriculum, curriculumFacultyMappings,
// weeklySchedules, college-scoped syllabusExtracts and the
// colleges/{collegeId} subcollections. The old client-side version only
// cleared top-level students/faculty/admins and left orphans behind.
// ═══════════════════════════════════════════════════════════════════════

export interface ResetCollegeDataResult {
  success: boolean;
  collegeId: string;
  totalDeleted: number;
  authUsersDeleted: number;
  deleted: Record<string, number>;
  errors: string[];
}

export async function resetCollegeData(
  collegeId: string,
  deleteAuthUsers = false
): Promise<ResetCollegeDataResult> {
  try {
    const resetFn = httpsCallable<
      { collegeId: string; deleteAuthUsers?: boolean },
      ResetCollegeDataResult
    >(functions, "resetCollegeData");

    // Auth accounts are NOT deleted unless the operator explicitly opts in:
    // deleting Firebase logins is the one irreversible action a reset can take,
    // and a re-import recreates them, so the default keeps them intact.
    const result = await resetFn({ collegeId, deleteAuthUsers });
    return result.data;
  } catch (error) {
    console.error("Error resetting college data:", error);
    throw new SuperAdminApiError(
      error instanceof Error ? error.message : "Failed to reset college data"
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════
// FACULTY ↔ COLLEGE LINK REPAIR
//
// The college page lists faculty by `collegeId`; the faculty page shows the
// stored `collegeName`. When they disagree a person is visible in one place
// and missing from the other. This callable finds faculty whose label points
// at a college but whose collegeId does not (deleted/re-created college,
// duplicate college, CSV code override) and — outside dry-run — rewrites the
// profile, users/{uid}, the Auth claim and the HOD directory together.
// ═══════════════════════════════════════════════════════════════════════

export interface RelinkCandidate {
  facultyDocId: string;
  facultyId: string;
  name: string;
  email: string;
  uid: string | null;
  department: string;
  previousCollegeId: string;
  previousCollegeName: string;
  previousCollegeCode: string;
  previousCollegeExists: boolean;
  reason: "orphaned-college" | "matching-code" | "matching-name" | "explicit";
}

export interface RelinkFacultyResult {
  apiVersion: string;
  dryRun: boolean;
  collegeId: string;
  collegeName: string;
  collegeCode: string;
  scanned: number;
  candidates: RelinkCandidate[];
  relinked: number;
  claimsUpdated: number;
  usersDocsUpdated: number;
  hodDocsMoved: number;
  facultyCount: number;
  errors: string[];
}

export async function relinkFacultyToCollege(input: {
  collegeId: string;
  facultyDocIds?: string[];
  dryRun?: boolean;
}): Promise<RelinkFacultyResult> {
  try {
    const fn = httpsCallable<
      { collegeId: string; facultyDocIds?: string[]; dryRun: boolean },
      RelinkFacultyResult
    >(functions, "relinkFacultyToCollege");
    const result = await fn({
      collegeId: input.collegeId,
      ...(input.facultyDocIds?.length ? { facultyDocIds: input.facultyDocIds } : {}),
      dryRun: input.dryRun !== false,
    });
    return result.data;
  } catch (error) {
    throw new SuperAdminApiError(
      error instanceof Error ? error.message : "Failed to relink faculty"
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════
// PLAN ID MAPPING HELPER
// ═══════════════════════════════════════════════════════════════════════
const PLAN_ID_MAP: Record<string, { plan: PlanType; billingCycle: BillingCycle }> = {
  "plan-1": { plan: "basic", billingCycle: "monthly" },
  "plan-2": { plan: "standard", billingCycle: "monthly" },
  "plan-3": { plan: "premium", billingCycle: "quarterly" },
  "plan-4": { plan: "enterprise", billingCycle: "yearly" },
};

export async function updateSubscriptionPlanById(
  collegeId: string,
  planId: string
): Promise<void> {
  const mapping = PLAN_ID_MAP[planId];
  if (!mapping) {
    throw new SuperAdminApiError(`Unknown plan ID: ${planId}`);
  }
  return updateSubscriptionPlan(collegeId, mapping.plan, mapping.billingCycle);
}

// ═══════════════════════════════════════════════════════════════════════
// ADDITIONAL EXPORTS
// ═══════════════════════════════════════════════════════════════════════
export async function getSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  try {
    const snapshot = await getDocs(collection(db, "subscriptionPlans"));
    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    } as SubscriptionPlan));
  } catch (error) {
    console.error("Error fetching subscription plans:", error);
    return [];
  }
}

export async function toggleAutoRenew(subscriptionId: string, enabled: boolean): Promise<void> {
  await updateDoc(doc(db, "subscriptions", subscriptionId), {
    autoRenew: enabled,
    updatedAt: Timestamp.now(),
  });
}

export async function sendRenewalReminder(collegeId: string): Promise<void> {
  throw new Error('Renewal delivery is not configured. No reminder was sent.');
}

export async function getHealthHistory(hours: number = 24): Promise<PerformanceMetric[]> {
  return getPerformanceMetrics(hours);
}

export async function acknowledgeAlert(alertId: string): Promise<void> {
  await updateDoc(doc(db, "alerts", alertId), { acknowledged: true, acknowledgedAt: Timestamp.now() });
}

const DEFAULT_SYSTEM_CONFIG: SystemConfig = {
  id: 'app',
  maintenanceMode: false,
  maintenanceMessage: 'Vriddhi is temporarily under maintenance. Please try again shortly.',
  allowCollegeOnboarding: true,
  defaultAcademicYear: new Date().getFullYear().toString(),
  feePolicy: {
    currency: 'INR',
    defaultLateFeePerDay: 0,
    gracePeriodDays: 7,
    enabledPaymentModes: ['cash', 'upi', 'card', 'netbanking', 'cheque', 'dd'],
  },
};

function mapSystemConfig(data: DocumentData): SystemConfig {
  return {
    ...DEFAULT_SYSTEM_CONFIG,
    ...data,
    id: 'app',
    feePolicy: { ...DEFAULT_SYSTEM_CONFIG.feePolicy, ...(data.feePolicy || {}) },
    updatedAt: data.updatedAt?.toDate?.().toISOString?.() || data.updatedAt,
    updatedBy: data.updatedBy ? String(data.updatedBy) : undefined,
  };
}

export async function getSystemConfig(): Promise<SystemConfig> {
  try {
    const snapshot = await getDoc(doc(db, 'systemConfig', 'app'));
    return snapshot.exists() ? mapSystemConfig(snapshot.data()) : DEFAULT_SYSTEM_CONFIG;
  } catch (error) {
    console.error('[system-management] failed to read configuration:', error);
    throw new SuperAdminApiError('System configuration could not be loaded. Check Firestore rules and connectivity.');
  }
}

export async function updateSystemConfig(
  updates: Partial<Omit<SystemConfig, 'id' | 'updatedAt' | 'updatedBy'>>
): Promise<void> {
  const actor = auth.currentUser?.displayName || auth.currentUser?.email || 'Super admin';
  const batch = writeBatch(db);
  batch.set(doc(db, 'systemConfig', 'app'), {
    ...updates,
    ...(updates.feePolicy ? { feePolicy: updates.feePolicy } : {}),
    updatedAt: serverTimestamp(),
    updatedBy: actor,
  }, { merge: true });
  batch.set(doc(collection(db, 'systemAuditLogs')), {
    action: 'system_config_updated',
    area: 'system-management',
    summary: 'Updated platform operational settings',
    actorName: actor,
    actorUid: auth.currentUser?.uid || '',
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function getSystemAuditLogs(limitCount = 30): Promise<SystemAuditLog[]> {
  try {
    const snapshot = await getDocs(query(collection(db, 'systemAuditLogs'), limit(limitCount)));
    return snapshot.docs.map(item => {
      const data = item.data();
      return {
        id: item.id,
        action: String(data.action || 'system_event'),
        area: String(data.area || 'system'),
        summary: String(data.summary || data.action || 'System event'),
        actorName: String(data.actorName || 'System'),
        actorUid: data.actorUid ? String(data.actorUid) : undefined,
        createdAt: healthDate(data.createdAt),
      };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    console.error('[system-management] failed to read audit log:', error);
    return [];
  }
}

export async function getCollegeComparisonTrend(
  collegeId: string | null,
  metric: string,
  timeRange: string
): Promise<Array<{ date: string; value: number }>> {
  return [];
}

// ═══════════════════════════════════════════════════════════════════════
// FACULTY API — REAL FIREBASE
// ═══════════════════════════════════════════════════════════════════════

export async function listFaculty(options: ListFacultyOptions = {}): Promise<PaginatedResult<Faculty>> {
  try {
    const constraints: QueryConstraint[] = [];
    if (options.collegeId) constraints.push(where("collegeId", "==", options.collegeId));
    if (options.status && options.status !== "all") constraints.push(where("status", "==", options.status));
    if (!options.collegeId) constraints.push(orderBy("createdAt", "desc"));

    const [facultyResult, collegesResult] = await Promise.all([
      readAllPages<Faculty>({
        db,
        path: 'faculty',
        constraints,
        pageSize: 500,
        maxPages: 25,
        map: (d) => docToFaculty(d as QueryDocumentSnapshot<DocumentData>),
      }),
      readAllPages<Record<string, any>>({
        db,
        path: 'colleges',
        pageSize: 500,
        maxPages: 25,
        map: (d) => ({ id: d.id, ...d.data() }),
      }),
    ]);
    let items = facultyResult.rows;

    const collegeMap: Record<string, { name: string; code: string }> = {};
    collegesResult.rows.forEach(d => {
      const data = d;
      collegeMap[String(d.id)] = { name: data.name || "", code: data.code || "" };
    });

    items = items.map(f => ({
      ...f,
      collegeName: f.collegeName || collegeMap[f.collegeId]?.name || f.collegeId || "—",
    }));

    if (options.collegeId) {
      items = items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    if (options.department) items = items.filter(f => f.branches.includes(options.department!));
    if (options.search) {
      const searchLower = options.search.toLowerCase();
      items = items.filter(f =>
        f.firstName.toLowerCase().includes(searchLower) ||
        f.lastName.toLowerCase().includes(searchLower) ||
        f.email.toLowerCase().includes(searchLower) ||
        f.branches.some((branch) => branch.toLowerCase().includes(searchLower)) ||
        f.designation.toLowerCase().includes(searchLower) ||
        f.facultyId.toLowerCase().includes(searchLower)
      );
    }
    return { items, data: items, total: items.length, hasMore: false };
  } catch (error) {
    console.error("Error fetching faculty:", error);
    return { items: [], data: [], total: 0, hasMore: false };
  }
}

export async function getFacultyById(facultyId: string): Promise<Faculty | null> {
  try {
    const docSnap = await getDoc(doc(db, "faculty", facultyId));
    if (!docSnap.exists()) return null;
    return docToFaculty(docSnap as QueryDocumentSnapshot<DocumentData>);
  } catch (error) {
    console.error("Error fetching faculty:", error);
    return null;
  }
}

export async function updateFaculty(facultyId: string, updates: UpdateFacultyInput): Promise<Faculty> {
  try {
    const docRef = doc(db, "faculty", facultyId);
    const directUpdates: UpdateFacultyInput = { ...updates };
    const requestedBranches = updates.branches
      ?? (updates.department !== undefined ? [updates.department] : undefined);

    // Branches also live on users/{uid} and (for HODs) hods/{college_branch}.
    // A callable updates all of those Admin-SDK-side; a client-only update would
    // leave the faculty login scoped to the old primary branch.
    let normalizedBranches: string[] | undefined;
    if (requestedBranches !== undefined) {
      normalizedBranches = Array.from(new Set(requestedBranches.map((value) => value.trim()).filter(Boolean)));
      if (normalizedBranches.length === 0) throw new SuperAdminApiError("Add at least one branch");
      delete directUpdates.branches;
      delete directUpdates.department;
    }

    if (Object.keys(stripUndefined(directUpdates)).length > 0) {
      await updateDoc(docRef, { ...stripUndefined(directUpdates), updatedAt: Timestamp.now() });
    }
    if (normalizedBranches) {
      const syncBranches = httpsCallable<
        { facultyId: string; branches: string[] },
        { success: boolean; branches: string[]; department: string }
      >(functions, "updateFacultyBranches");
      await syncBranches({ facultyId, branches: normalizedBranches });
    }
    const updated = await getDoc(docRef);
    if (!updated.exists()) throw new SuperAdminApiError("Faculty not found after update");
    return docToFaculty(updated as QueryDocumentSnapshot<DocumentData>);
  } catch (error) {
    if (error instanceof SuperAdminApiError) throw error;
    throw new SuperAdminApiError(error instanceof Error ? error.message : "Failed to update faculty");
  }
}

export async function deleteFaculty(facultyId: string): Promise<void> {
  try {
    const facultySnap = await getDoc(doc(db, "faculty", facultyId));
    if (facultySnap.exists()) {
      const collegeId = facultySnap.data().collegeId;
      await deleteDoc(doc(db, "faculty", facultyId));
      if (collegeId) {
        const collegeSnap = await getDoc(doc(db, "colleges", collegeId));
        if (collegeSnap.exists()) {
          await updateDoc(doc(db, "colleges", collegeId), {
            facultyCount: Math.max(0, (collegeSnap.data().facultyCount || 0) - 1),
            updatedAt: Timestamp.now(),
          });
        }
      }
    }
  } catch (error) {
    throw new SuperAdminApiError(error instanceof Error ? error.message : "Failed to delete faculty");
  }
}

/**
 * Hand a working credential to a student whose Auth account already exists.
 *
 * The students-side twin of `resetFacultyPassword`, and its absence was half of the
 * original complaint: a faculty password could at least be copied out of Firestore,
 * while a student's could not be recovered at all — the import had created the Auth
 * account and shown nobody the password. The credential is returned for one-time
 * display and is never written to Firestore; the profile flag carries no secret, it
 * only tells the app to ask for a change on next sign-in.
 */
/**
 * What a credential rotation actually changed. `email` and `uid` are read back from
 * Firebase Auth, so they name the account the new password works for — which is not
 * always the address on the profile row, and that difference is the whole story when a
 * reset "does nothing".
 */
export interface CredentialResetResult {
  temporaryPassword: string;
  email: string | null;
  uid: string;
  resetLink: string | null;
}

type ResetResponse = {
  success: boolean;
  uid: string;
  email: string | null;
  temporaryPassword: string;
  resetLink?: string | null;
};

export async function resetStudentPassword(
  studentId: string
): Promise<CredentialResetResult> {
  const resetFn = httpsCallable<
    { collection: "students"; docId: string },
    ResetResponse
  >(functions, "resetUserPassword");

  const result = await resetFn({ collection: "students", docId: studentId });
  const temp = result.data?.temporaryPassword;
  if (!temp) throw new Error("Password reset did not return a temporary password");

  try {
    await updateDoc(doc(db, "students", studentId), {
      passwordResetRequired: true,
      updatedAt: Timestamp.now(),
    });
  } catch {
    // Non-fatal: the Auth credential was already reset.
  }
  return {
    temporaryPassword: temp,
    email: result.data?.email ?? null,
    uid: result.data?.uid ?? "",
    resetLink: result.data?.resetLink ?? null,
  };
}

export async function toggleFacultyStatus(facultyId: string, status: "active" | "inactive"): Promise<void> {
  await updateDoc(doc(db, "faculty", facultyId), { status, updatedAt: Timestamp.now() });
}

export async function resetFacultyPassword(facultyId: string): Promise<CredentialResetResult> {
  // Password reset must happen server-side (Admin SDK) — the client cannot
  // update a Firebase Auth password for another user. The callable resets the
  // Auth credential, revokes existing sessions and returns the one-time
  // temporary password (never persisted to Firestore).
  const resetFn = httpsCallable<
    { collection: "faculty"; docId: string },
    ResetResponse
  >(functions, "resetUserPassword");

  const result = await resetFn({ collection: "faculty", docId: facultyId });
  const temp = result.data?.temporaryPassword;
  if (!temp) throw new Error("Password reset did not return a temporary password");

  // Best-effort: flag the profile so the user can be asked to change it on
  // next login. This carries no credential — it is a UI hint only.
  try {
    await updateDoc(doc(db, "faculty", facultyId), {
      passwordResetRequired: true,
      updatedAt: Timestamp.now(),
    });
  } catch {
    // Non-fatal: the Auth credential was already reset.
  }
  return {
    temporaryPassword: temp,
    email: result.data?.email ?? null,
    uid: result.data?.uid ?? "",
    resetLink: result.data?.resetLink ?? null,
  };
}
// ═══════════════════════════════════════════════════════════════════════
// BULK CREDENTIAL REGENERATION
//
// Why this exists: every run that timed out before the batched sender
// created accounts server-side and threw the passwords away. Re-importing
// does not recover them — students have no onExisting: 'reset' option, so
// the duplicate check reports "already exists" and returns no passwords.
// The fix is to rotate the credentials in place, using the same chunked
// runner that fixed the import timeout so a large college does not hit the
// 70 s SDK deadline again.
//
// Each row calls the existing `resetUserPassword` callable (60 s server
// timeout, 540 s is not needed here because a single reset is fast) and
// returns the one-time password for CSV export. The callable itself sets
// mustChangePassword and revokes sessions; we add a best-effort
// passwordResetRequired flag on the profile doc for UI hints.
// ═══════════════════════════════════════════════════════════════════════

export interface BulkResetItem {
  id: string;
  name: string;
  email: string;
}

export interface BulkResetResult {
  id: string;
  name: string;
  email: string;
  temporaryPassword?: string;
  resetLink?: string | null;
  uid?: string;
  success: boolean;
  error?: string;
}

export interface BulkResetOutcome {
  results: BulkResetResult[];
  failures: import('@/shared/utils/batchedImport').BatchFailure[];
  total: number;
  succeeded: number;
  failed: number;
}

function isFatalResetError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  const code = String(err?.code || '').toLowerCase();
  return (
    code.includes('permission-denied') ||
    code.includes('unauthenticated') ||
    code.includes('not-found') ||
    msg.includes('permission-denied') ||
    msg.includes('unauthenticated') ||
    msg.includes('api version') ||
    msg.includes('does not exist') ||
    msg.includes('deployment') ||
    err?.fatal === true
  );
}

async function bulkResetCollection(
  collectionName: 'students' | 'faculty',
  items: BulkResetItem[],
  onProgress?: (p: import('@/shared/utils/batchedImport').BatchProgress) => void
): Promise<BulkResetOutcome> {
  if (items.length === 0) {
    return { results: [], failures: [], total: 0, succeeded: 0, failed: 0 };
  }

  console.log(
    `[BulkReset] batched sender (${collectionName}): ${items.length} row(s) in ` +
      `${Math.ceil(items.length / IMPORT_BATCH_SIZE)} batch(es) of ${IMPORT_BATCH_SIZE}, ` +
      `${IMPORT_BATCH_TIMEOUT_MS / 1000}s per batch`
  );

  const resetFn = httpsCallable<
    { collection: 'students' | 'faculty'; docId: string },
    ResetResponse
  >(functions, 'resetUserPassword', { timeout: IMPORT_BATCH_TIMEOUT_MS });

  type BatchResult = BulkResetResult[];

  let outcome: BatchedOutcome<BatchResult>;
  try {
    outcome = await runInBatches<BulkResetItem, BatchResult>({
      items,
      batchSize: IMPORT_BATCH_SIZE,
      onProgress,
      isFatal: isFatalResetError,
      run: async (batch) => {
        const batchResults: BulkResetResult[] = [];
        for (const item of batch) {
          try {
            const result = await resetFn({ collection: collectionName, docId: item.id });
            const temp = result.data?.temporaryPassword;
            if (!temp) throw new Error('Password reset did not return a temporary password');

            try {
              await updateDoc(doc(db, collectionName, item.id), {
                passwordResetRequired: true,
                updatedAt: Timestamp.now(),
              });
            } catch {
              // Non-fatal: credential already rotated.
            }

            batchResults.push({
              id: item.id,
              name: item.name,
              email: result.data?.email || item.email,
              temporaryPassword: temp,
              resetLink: result.data?.resetLink ?? null,
              uid: result.data?.uid ?? '',
              success: true,
            });
          } catch (err: any) {
            const message = describeIdentityError(err, 'resetUserPassword');
            if (isFatalResetError(err) || isFatalResetError({ message })) {
              throw Object.assign(new Error(message), { fatal: true });
            }
            batchResults.push({
              id: item.id,
              name: item.name,
              email: item.email,
              success: false,
              error: message,
            });
          }
        }
        return batchResults;
      },
    });
  } catch (err: any) {
    throw new SuperAdminApiError(describeIdentityError(err, 'resetUserPassword'));
  }

  const flat = outcome.results.flat();
  const succeeded = flat.filter((r) => r.success).length;
  const failedFromBatches = outcome.failures.reduce((acc, f) => acc + (f.toRow - f.fromRow + 1), 0);
  const failed = flat.filter((r) => !r.success).length + failedFromBatches;

  const failureRows: BulkResetResult[] = [];
  for (const failure of outcome.failures) {
    for (let i = failure.fromRow; i <= failure.toRow; i++) {
      const item = items[i - 1];
      if (!item) continue;
      failureRows.push({
        id: item.id,
        name: item.name,
        email: item.email,
        success: false,
        error: failure.message,
      });
    }
  }

  return {
    results: [...flat, ...failureRows],
    failures: outcome.failures,
    total: items.length,
    succeeded,
    failed,
  };
}

export async function bulkResetStudentPasswords(
  items: BulkResetItem[],
  onProgress?: (p: import('@/shared/utils/batchedImport').BatchProgress) => void
): Promise<BulkResetOutcome> {
  return bulkResetCollection('students', items, onProgress);
}

export async function bulkResetFacultyPasswords(
  items: BulkResetItem[],
  onProgress?: (p: import('@/shared/utils/batchedImport').BatchProgress) => void
): Promise<BulkResetOutcome> {
  return bulkResetCollection('faculty', items, onProgress);
}
