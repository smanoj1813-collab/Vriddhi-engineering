// functions/src/index.ts
// Main entry point — V2 HTTPS + Callable functions

import './globalOptions'
import { onRequest } from 'firebase-functions/v2/https'
import * as logger from 'firebase-functions/logger'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { apiCorsOptions } from './middleware/cors'

// ─── Load .env BEFORE anything else ───
import * as dotenv from 'dotenv'
dotenv.config()

// ─── Initialize Firebase Admin ───
import * as admin from 'firebase-admin'
admin.initializeApp()

// ─── Import routes ───
import { router as aiQuestionsRouter } from './routes/ai-questions'
import { router as aiChatRouter } from './routes/ai-chat'
import { router as prepRouter } from './routes/prep'
import { router as questionsRouter } from './routes/questions'
import { router as papersRouter } from './routes/papers'
import { router as configRouter } from './routes/config'
import { router as resumeRouter } from './routes/resume'
import { generalLimiter } from './middleware/rateLimit'
import { applyTrustProxy } from './middleware/trustProxy'
import { router as admissionIntakeRouter } from './routes/admissionIntake'
import { router as questionImportRouter } from './routes/questionImport'

// ═══════ Student Auth callable functions ═══════
import {
  syncStudentsToAuth,
  createStudentAuth,
  bulkCreateStudentAccounts,
} from './studentAuth'
import { provisionUser } from './userProvisioning'
import { grantUserRole, diagnoseIdentity } from './roleManagement'
import { manageOfficeStaff } from './officeStaff'
import { bulkProvisionStaff } from './staffAuth'
import { updateFacultyBranches } from './facultyManagement'
import { bulkUpdateStudentAcademicFields } from './studentManagement'
import { bulkUpdateStudentAccess, getAccessMis } from './accessProducts'
import { resetUserPassword, syncIdentityClaims, clearMyMustChangePassword } from './accountManagement'
import { auditAndRepairIdentities } from './identityRepair'
import { syncMyIdentity } from './selfIdentity'
import { saveMyStaffAttendance } from './staffAttendanceWrites'
import { resetCollegeData } from './collegeCleanup'
import { relinkFacultyToCollege } from './collegeLinks'
import { createFeePaymentOrder, verifyFeePayment, razorpayWebhook } from './payments'
import {
  beginMyAssignmentSubmission,
  cancelMyAssignmentSubmission,
  cleanupExpiredAssignmentSubmissionDrafts,
  finalizeMyAssignmentSubmission,
  getMyAssignments,
  gradeAssignmentSubmission,
  updateMyStudentProfile,
  listMentorDirectory,
  createFacultyAssignment,
  updateFacultyAssignment,
  transitionFacultyAssignment,
  deleteFacultyAssignmentDraft,
  getAssignmentSubmissionDownload,
} from './studentPortal'
import { runStudentCode } from './codeRunner'
import { judgeCodingSubmissions, runAssessmentCode } from './codingJudge'
import { checkCodeRunnerSetup } from './codeRunnerPreflight'
import {
  getMyStudentTests,
  getMyTestInstructions,
  startMyStudentTest,
  getMyActiveStudentTest,
  autosaveMyStudentTest,
  submitMyStudentTest,
  logMyStudentTestEvent,
  getMyStudentTestResult,
  getAssessmentTestReport,
  suggestAssessmentGrading,
  getAssessmentConfig,
  saveAssessmentConfig,
  listManagedAssessmentTests,
  scheduleAssessmentTest,
  checkPaperScheduling,
  publishAssessmentTest,
  releaseAssessmentResults,
  cancelAssessmentTest,
  gradeStudentAssessmentSubmission,
  listPendingAssessmentSubmissions,
  autoSubmitExpiredStudentTests,
} from './studentAssessments'
import { aiModelCanary } from './aiModelCanary'
import { refreshPlatformStats } from './platformStats'
import {
  backfillAttendanceSummaries,
  onAttendanceRecordWrite,
  reconcileAttendanceSummaries,
} from './attendanceSummary'
import {
  listManagedGradeRecords,
  saveDraftGradeRecords,
  publishGradeRecords,
  deleteDraftGradeRecords,
} from './gradeRecords'
import { savePaper, reviewPaper, submitPaperForReview, reopenPaperForEditing, getPaperFileDownload, deletePaper } from './paperWorkflow'
import { parsePaperFile, confirmPaperStructure } from './paperParsing'
// ─── Slice 2 "Delivery Spine" — timetable → class sessions ───
import {
  generateClassSessions,
  cancelWeeklySchedule,
  rescheduleClass,
  ensureClassSession,
  completeClassSession,
  getCurriculumProgress,
} from './classSchedule'
// ─── Auto curriculum ↔ faculty mapping (preview + apply) ───
import { autoMapCurriculum, applyAutoMapping } from './autoCurriculumMapping'
// ─── Bulk schedule import: validate → clash-check → (optional) write ───
import { bulkImportWeeklySchedules } from './scheduleImport'
// ─── University scheme packs: custom packs + college assignment (G1) ───
import { saveSchemePack, assignCollegeSchemePack } from './schemePacks'
// ─── OBE attainment: mapping authorship + trusted compute (Slice 2) ───
import { saveObeMapping, publishObeMapping, archiveObeMapping, computeObeAttainment, previewObeScoresFromTests } from './obe'
// ─── OBE indirect attainment: survey rounds + response folding (Slice 5) ───
import { saveObeSurvey, previewObeSurveyScores } from './obeSurvey'
// ─── Auto slot scheduler: day×period grid placement + coverage (G4) ───
import { autoGenerateWeeklySchedule } from './autoSchedule'
// ─── Academic calendar: holidays, fests, exam windows (Auto-Scheduler v2) ────
import { saveCalendarEvent, deleteCalendarEvent } from './calendar'
// ─── Timetable approval: ops drafts, HOD approves, principal fallback ───
import {
  saveTimetableDraft,
  copyLiveToDraft,
  submitTimetable,
  reviewTimetable,
  markLegacyTimetablesApproved,
  upsertDraftSlot,
  deleteDraftSlot,
} from './timetableApproval'
import { verifyCurriculumList, reviewCurriculumApproval } from './curriculumApproval'
// ─── Assignment completion analytics (course/module/batch/division) ───
import { getAssignmentAnalytics } from './assignmentAnalytics'
import { getAcademicInsights } from './academicInsights'
import { createBranch } from './branchRegistry'
// ─── Announcements: server-authoritative targeting + per-recipient reads ───
import {
  sendAnnouncement,
  listCollegeAnnouncements,
  deleteAnnouncement,
  setAnnouncementPinned,
  getMyNotifications,
  markMyNotificationRead,
  markAllMyNotificationsRead,
} from './notifications'
// ─── Student journey: real CGPA, cohort standing, readiness ───
import { getMyAcademicJourney } from './studentJourney'
import { getMyCurriculum } from './studentCurriculum'
import { getMyStudentAcademicContext, getFacultyAcademicContext, getPaperAcademicContext } from './academic/contextCallables'
// ─── Admission Center: the funnel before a student record exists ───
import {
  saveAdmissionApplication,
  transitionAdmissionStage,
  listAdmissionApplications,
  deleteAdmissionApplication,
  exportAdmittedApplicants,
  markAdmissionExported,
  getAdmissionConfig,
  saveAdmissionConfig,
  rotateAdmissionIngestToken,
  disableAdmissionIntake,
} from './admissions'

const app = express()

// Behind Cloud Run: one proxy hop, so req.ip is the caller and express-rate-limit
// can key on it. See middleware/trustProxy.ts — without this the app-wide
// generalLimiter throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR on real traffic.
applyTrustProxy(app)

// Security headers for a cross-origin JSON API: keep HSTS / frameguard /
// nosniff, but leave resource-sharing to the CORS config below — the hosting
// app and preview environments call this function cross-origin, so helmet's
// same-origin CORP default would block legitimate frontend reads.
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}))

// CORS allow-list (middleware/cors): prod hosting origins, preview channels
// and localhost. Auth is Bearer-token based, but reflecting any origin with
// credentials is unnecessary exposure — the preflight handler uses the same
// options so a denied origin fails closed on OPTIONS too.
app.use(cors(apiCorsOptions()))

app.options('*', cors(apiCorsOptions()))
app.use(express.json({ limit: '10mb' }))
app.use(generalLimiter)

const healthHandler = (req: any, res: any) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.2.0',
    environment: 'firebase-functions',
  })
}
app.get('/api/health', healthHandler)
app.get('/health', healthHandler)
app.get('/', healthHandler)

// ─── Mount routes ───
// Support both /api/* and /* paths because Firebase Functions v2 strips the function name
// from the URL. Calling https://.../api/ai/generate-questions arrives as /ai/generate-questions
app.use('/api/ai-chat', aiChatRouter)
app.use('/ai-chat', aiChatRouter)
app.use('/api/ai-questions', aiQuestionsRouter)
app.use('/ai-questions', aiQuestionsRouter)
app.use('/api/ai', aiChatRouter)
app.use('/ai', aiChatRouter)
app.use('/api/ai', aiQuestionsRouter)
app.use('/ai', aiQuestionsRouter)
app.use('/api/questions', questionsRouter)
app.use('/questions', questionsRouter)
app.use('/api/papers', papersRouter)
app.use('/papers', papersRouter)
app.use('/api/prep', prepRouter)
app.use('/prep', prepRouter)
app.use('/api/config', configRouter)
// Resume Builder add-on (student editor, PDF credits, college settings).
app.use('/api/resume', resumeRouter)
app.use('/resume', resumeRouter)

// Bulk question-paper import (PYQ corpus → question bank drafts). Mounted on its
// own prefix so it can never shadow /questions/:id style routes.
app.use('/api/question-import', questionImportRouter)
app.use('/question-import', questionImportRouter)

// Public Google Form intake — token-gated, no Firebase auth.
app.use(['/api/admissions', '/admissions'], admissionIntakeRouter)
app.use('/config', configRouter)

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found', path: req.path })
})

app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error('Global error:', err)
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
  })
})

// ─── Express API export (v2) ───
// FIX: Removed secrets array to avoid overlap error "Secret env var overlaps non-secret env var"
// GEMINI_API_KEY etc should be set via regular env vars (.env file) or Firebase env config
// If you want to use Secret Manager, set them ONLY as secrets and remove from .env
// Item 4.4: back to 512MiB. The three routes that launch headless Chrome now
// live in their own `pdf` function (routes/pdf.ts, re-exported below), so
// ordinary API traffic no longer pays for a Chrome-sized instance. The PDF
// routes stay mounted HERE for one release as well: an older deployed bundle
// still calls <api>/papers/:id/pdf, and that must keep working until the next
// release removes the old mounts.
export const api = onRequest(
  {
    region: 'asia-south1',
    memory: '512MiB',
    timeoutSeconds: 60,
    minInstances: 0,
    maxInstances: 10,
  },
  app
)

// The Chrome-sized half of the API (item 4.4). See routes/pdf.ts for the mount
// contract and the one-release overlap with `api`.
export { pdf } from './routes/pdf'

// Vriddhi platform employees (global academic staff assigned to colleges).
export {
  assignEmployeeColleges,
  setEmployeeActiveCollege,
  getMyEmployeeAccess,
  listPlatformEmployees,
  suspendPlatformEmployee,
} from './employeeAccess'

// ═══════ Callable functions exports ═══════
export {
  syncStudentsToAuth,
  createStudentAuth,
  bulkCreateStudentAccounts,
  provisionUser,
  bulkProvisionStaff,
  updateFacultyBranches,
  bulkUpdateStudentAcademicFields,
  bulkUpdateStudentAccess,
  getAccessMis,
  resetUserPassword,
  syncIdentityClaims,
  clearMyMustChangePassword,
  grantUserRole,
  manageOfficeStaff,
  diagnoseIdentity,
  auditAndRepairIdentities,
  syncMyIdentity,
  saveMyStaffAttendance,
  resetCollegeData,
  relinkFacultyToCollege,
  createFeePaymentOrder,
  verifyFeePayment,
  razorpayWebhook,
  updateMyStudentProfile,
  runStudentCode,
  judgeCodingSubmissions,
  runAssessmentCode,
  checkCodeRunnerSetup,
  listMentorDirectory,
  getMyAssignments,
  beginMyAssignmentSubmission,
  finalizeMyAssignmentSubmission,
  cancelMyAssignmentSubmission,
  gradeAssignmentSubmission,
  cleanupExpiredAssignmentSubmissionDrafts,
  createFacultyAssignment,
  updateFacultyAssignment,
  transitionFacultyAssignment,
  deleteFacultyAssignmentDraft,
  getAssignmentSubmissionDownload,
  getMyStudentTests,
  getMyTestInstructions,
  startMyStudentTest,
  getMyActiveStudentTest,
  autosaveMyStudentTest,
  submitMyStudentTest,
  logMyStudentTestEvent,
  getMyStudentTestResult,
  getAssessmentTestReport,
  suggestAssessmentGrading,
  getAssessmentConfig,
  saveAssessmentConfig,
  listManagedAssessmentTests,
  scheduleAssessmentTest,
  checkPaperScheduling,
  publishAssessmentTest,
  releaseAssessmentResults,
  cancelAssessmentTest,
  gradeStudentAssessmentSubmission,
  listPendingAssessmentSubmissions,
  autoSubmitExpiredStudentTests,
  aiModelCanary,
  refreshPlatformStats,
  onAttendanceRecordWrite,
  reconcileAttendanceSummaries,
  backfillAttendanceSummaries,
  listManagedGradeRecords,
  saveDraftGradeRecords,
  publishGradeRecords,
  deleteDraftGradeRecords,
  savePaper,
  reviewPaper,
  submitPaperForReview,
  reopenPaperForEditing,
  getPaperFileDownload,
  deletePaper,
  parsePaperFile,
  confirmPaperStructure,
  generateClassSessions,
  cancelWeeklySchedule,
  rescheduleClass,
  ensureClassSession,
  completeClassSession,
  getCurriculumProgress,
  autoMapCurriculum,
  applyAutoMapping,
  bulkImportWeeklySchedules,
  saveSchemePack,
  assignCollegeSchemePack,
  saveObeMapping,
  publishObeMapping,
  archiveObeMapping,
  computeObeAttainment,
  previewObeScoresFromTests,
  saveObeSurvey,
  previewObeSurveyScores,
  autoGenerateWeeklySchedule,
  saveCalendarEvent,
  deleteCalendarEvent,
  getAssignmentAnalytics,
  getAcademicInsights,
  createBranch,
  sendAnnouncement,
  listCollegeAnnouncements,
  deleteAnnouncement,
  setAnnouncementPinned,
  getMyNotifications,
  markMyNotificationRead,
  markAllMyNotificationsRead,
  saveTimetableDraft,
  copyLiveToDraft,
  submitTimetable,
  reviewTimetable,
  markLegacyTimetablesApproved,
  upsertDraftSlot,
  deleteDraftSlot,
  verifyCurriculumList,
  reviewCurriculumApproval,
  getMyAcademicJourney,
  getMyCurriculum,
  getMyStudentAcademicContext,
  getFacultyAcademicContext,
  getPaperAcademicContext,
  saveAdmissionApplication,
  transitionAdmissionStage,
  listAdmissionApplications,
  deleteAdmissionApplication,
  exportAdmittedApplicants,
  markAdmissionExported,
  getAdmissionConfig,
  saveAdmissionConfig,
  rotateAdmissionIngestToken,
  disableAdmissionIntake,
}

export { uploadPrivateFile, getFeeProofDownload } from './privateUploads'
export { listAssessmentScorePage } from './assessmentScores'
