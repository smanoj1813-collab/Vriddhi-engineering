import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
if (!getApps().length) initializeApp();
import admin from 'firebase-admin'
import * as logger from 'firebase-functions/logger'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { freezeDelivery, candidateAccess } from './assessmentPolicy'
import { scheduleAudience, testTargetsStudent } from './assessmentAudience'
import { requireEmployeeGrant, type EmployeeGrant } from './employeeGrants'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import {
  gradeAssessmentPaper,
  gradeFromPercentageForScheme,
  summarizePaperOutcome,
  type SchemeGradingSnapshot,
  type ServerAnswer,
  type ServerQuestion,
} from './assessmentGrading'
import cseRubrics from './cseRubrics.json'
import { canonicalQuestionType, findSchedulingProblem } from './questionTypes'
import {
  MAX_CODING_SOURCE_CHARS,
  normalizeCodingLanguage,
  parseCodingConfig,
} from './codingAssessmentCore'
import {
  buildCodingJudgeJob,
  codingJudgeJobId,
} from './codingJudgeQueue'
import { materializeCases, studentCaseSeed } from './codingVariants'
import { scoredFullMarks, summarizeIntegrity } from './assessmentIntegrityCore'
import { resolveSchemePackForCollege } from './schemePacks'
import { geminiClient, openaiClient, deepseekClient } from './config/aiProviders'
import { generateWithGeminiFallback, primaryGeminiModel } from './config/aiModels'
import { maybeTrace, traceRequested } from './assessmentCostTrace'

const VISIBLE_TEST_STATUSES = ['published', 'ongoing', 'completed']
const STARTABLE_TEST_STATUSES = ['published', 'ongoing']
const MAX_QUESTIONS = 400
const MAX_ANSWER_TEXT = 20_000
// Frozen public question snapshots are deliberately small: this keeps each
// Firestore document comfortably below the 1 MiB limit even when a question
// contains long case text, images and matching metadata.
const FROZEN_QUESTION_CHUNK_SIZE = 25
const MAX_FROZEN_CHUNK_BYTES = 750_000
const MAX_PROCTOR_DETAILS_BYTES = 4_000
// Bounded size of the compact answer index (400 q x ~10 options). Larger indexes
// move to a studentAssessments/{id}/meta/answerIndex subdocument.
const MAX_ANSWER_INDEX_BYTES = 200_000
// Caps for the proctor-event batching path.
const MAX_BATCH_PROCTOR_EVENTS = 100
const MAX_STORED_PROCTOR_EVENTS = 500
const MAX_LOGGED_BATCH_EVENTS = 50

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export interface StudentIdentity {
  uid: string
  id: string
  collegeId: string
  name: string
  regNo: string
  program: string
  branch: string
  batch: string
  division: string
  section: string
  semester: number
}

interface StaffIdentity {
  department?: string
  uid: string
  role: string
  collegeId: string
  name: string
}

function timestampToDate(value: unknown): Date | null {
  if (!value) return null
  const Timestamp = admin.firestore.Timestamp
  if (Timestamp && value instanceof Timestamp) return value.toDate()
  if (value instanceof Date) return value
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const converted = (value as { toDate: () => Date }).toDate()
    return converted instanceof Date ? converted : null
  }
  const parsed = new Date(String(value))
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function iso(value: unknown): string {
  return timestampToDate(value)?.toISOString() || ''
}

function parseRequiredDate(value: unknown, field: string): Date {
  const parsed = timestampToDate(value)
  if (!parsed) throw new HttpsError('invalid-argument', `${field} must be a valid date`)
  return parsed
}

export async function resolveStudent(uid: string, token: Record<string, unknown>): Promise<StudentIdentity> {
  const db = getFirestore(admin.app(), 'default')
  const [userDoc, students] = await Promise.all([
    db.collection('users').doc(uid).get(),
    db.collection('students').where('userId', '==', uid).limit(2).get(),
  ])
  const user = userDoc.data()
  if (!userDoc.exists || user?.role !== 'student' || token.role !== 'student' || token.mustChangePassword === true || user.disabled === true
      || ['disabled', 'suspended', 'inactive'].includes(String(user.status))) {
    throw new HttpsError('permission-denied', 'A linked student account is required')
  }
  if (students.size !== 1) {
    throw new HttpsError(
      'failed-precondition',
      students.empty
        ? 'Your account is not linked to a student profile. Contact your college administrator.'
        : 'Multiple student profiles are linked to this account. Contact your college administrator.'
    )
  }
  const studentDoc = students.docs[0]
  const student = studentDoc.data()
  const collegeId = String(token.collegeId || user?.collegeId || '')
  if (!collegeId || token.collegeId !== collegeId || student.collegeId !== collegeId || user.collegeId !== collegeId
      || (user.studentDocId && user.studentDocId !== studentDoc.id) || student.disabled === true
      || ['disabled', 'suspended', 'inactive'].includes(String(student.status))) {
    throw new HttpsError('failed-precondition', 'Student account tenant linkage is invalid')
  }
  return {
    uid,
    id: studentDoc.id,
    collegeId,
    name: String(student.name || user?.name || ''),
    regNo: String(student.regNo || student.registrationNumber || ''),
    program: String(student.programId || student.program || student.course || student.courseName || ''),
    branch: String(student.branch || student.department || ''),
    batch: String(student.batch || student.academicYear || ''),
    division: String(student.division || student.section || ''),
    section: String(student.section || student.division || ''),
    semester: Number(student.semester) || 0,
  }
}

function requireAssessmentManager(staff: StaffIdentity, readOnly = false): void {
  if (readOnly && staff.role === 'principal') return
  if (!['superadmin', 'admin', 'employee', 'hod', 'faculty'].includes(staff.role)) {
    throw new HttpsError('permission-denied', 'Assessment management access is required')
  }
}

export async function resolveStaff(uid: string, token: Record<string, unknown>, grant: EmployeeGrant = 'assessments'): Promise<StaffIdentity> {
  const userDoc = await getFirestore(admin.app(), 'default').collection('users').doc(uid).get()
  const user = userDoc.data()
  const role = String(token.role || '')
  const collegeId = String(token.collegeId || user?.collegeId || '')
  if (
    !userDoc.exists
    || !['superadmin', 'admin', 'principal', 'hod', 'faculty', 'mentor', 'employee'].includes(role)
    || user?.role !== role || user?.disabled === true || token.mustChangePassword === true
    || (role !== 'superadmin' && (token.collegeId !== collegeId || user?.collegeId !== collegeId))
    || (['admin', 'hod'].includes(role) && user?.department && token.department !== user.department)
    || user?.employeeStatus === 'suspended'
    || ['disabled', 'suspended', 'inactive'].includes(String(user?.status))
    || token.employeeStatus === 'suspended'
    || (role !== 'superadmin' && !collegeId)
  ) {
    throw new HttpsError('permission-denied', 'Academic staff access is required')
  }
  if (role === 'employee') {
    if (token.collegeId !== collegeId) throw new HttpsError('permission-denied', 'Select an active college first')
    await requireEmployeeGrant(uid, collegeId, grant)
  }
  const department = ['hod', 'admin'].includes(role) ? String(token.department || user?.department || '').trim() : ''
  return { uid, role, collegeId, department, name: String(user?.name || '') }
}

// canonicalQuestionType now lives in ./questionTypes (single source of truth
// shared with the paper pipeline); it is imported above.

export function normalizeQuestion(data: admin.firestore.DocumentData, id: string, order: number): ServerQuestion {
  // AI-generated papers store embedded questions as { questionId, question }
  // wrappers — unwrap so text/options/type normalise from the inner object
  // (bank documents and editor papers are flat and are unaffected).
  const raw = (data?.question && typeof data.question === 'object' && !Array.isArray(data.question))
    ? (data.question as admin.firestore.DocumentData)
    : data
  const questionType = canonicalQuestionType(raw.type || raw.questionType)
  let options = Array.isArray(raw.options)
    ? raw.options.map((option: unknown, index: number) => {
        if (typeof option === 'string') {
          return { id: `opt-${index}`, text: option }
        }
        const value = (option || {}) as Record<string, unknown>
        return {
          id: String(value.id || value.key || `opt-${index}`),
          text: String(value.text ?? value.label ?? ''),
          ...(value.isCorrect === undefined ? {} : { isCorrect: Boolean(value.isCorrect) }),
        }
      })
    : []
  if (questionType === 'assertion_reason' && options.length === 0) {
    options = [
      { id: 'A', text: 'Both Assertion and Reason are true and Reason is the correct explanation' },
      { id: 'B', text: 'Both Assertion and Reason are true but Reason is not the correct explanation' },
      { id: 'C', text: 'Assertion is true but Reason is false' },
      { id: 'D', text: 'Assertion is false but Reason is true' },
    ]
  }
  const questionId = String(data.questionId || raw.questionId || raw.id || id)
  // Question figures reach this normaliser in two shapes: editor papers carry a
  // flat `imageUrl`, while the question bank stores `images: [{url, altText,
  // storagePath}]` (src/shared/utils/questionImage.ts). The player renders
  // `imageUrl` (QuestionRenderer), so resolve both here rather than teaching
  // every reader about two shapes.
  const rawImages = Array.isArray(raw.images) ? raw.images : []
  const firstImageUrl = rawImages.length > 0 && rawImages[0] && typeof rawImages[0] === 'object'
    ? String((rawImages[0] as Record<string, unknown>).url || '')
    : ''
  const imageUrl = String(raw.imageUrl || firstImageUrl || '')
  // A coding question carries its languages, starter code, public samples and
  // HIDDEN test cases. Only a coding-typed question gets the field, so a stray
  // `coding` key on an MCQ cannot turn it into one.
  // `raw.coding` may be a public payload (frozen chunk) as well as a question
  // document — both shapes carry `placeholders`, so the resume path re-derives
  // the same seed instead of falling back to "everyone gets the same tests".
  const coding = questionType === 'coding'
    ? parseCodingConfig(raw.coding ?? {
        languages: raw.languages,
        starterCode: raw.starterCode,
        sampleCases: raw.sampleCases,
        testCases: raw.testCases ?? raw.hiddenTestCases,
        timeLimitSeconds: raw.timeLimitSeconds,
      })
    : null
  return {
    id,
    questionId,
    order: Number(raw.order) || order,
    text: String(raw.text || raw.questionText || raw.content || ''),
    type: questionType,
    marks: Math.max(0, Number(raw.marks) || 1),
    negativeMarks: Math.max(0, Number(raw.negativeMarks) || 0),
    options,
    ...(raw.correctAnswer === undefined ? {} : { correctAnswer: raw.correctAnswer }),
    ...(raw.tolerance === undefined ? {} : { tolerance: Math.max(0, Number(raw.tolerance) || 0) }),
    ...(raw.explanation ? { explanation: String(raw.explanation) } : {}),
    ...(raw.sectionId ? { sectionId: String(raw.sectionId) } : {}),
    ...(raw.sectionName ? { sectionName: String(raw.sectionName) } : {}),
    ...(raw.difficulty ? { difficulty: String(raw.difficulty) } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(raw.caseText ? { caseText: String(raw.caseText) } : {}),
    ...(Array.isArray(raw.matchPairs) ? { matchPairs: raw.matchPairs } : {}),
    ...(coding ? { coding } : {}),
  }
}

export interface FrozenQuestionChunk {
  chunkId: string
  ordinal: number
  questions: ReturnType<typeof publicQuestion>[]
}

/**
 * Builds bounded, answer-key-free snapshots. The size check is based on the
 * JSON representation because Firestore's 1 MiB limit applies to the encoded
 * document, not to the number of questions alone.
 */
function frozenPublicQuestion(question: ServerQuestion): ReturnType<typeof publicQuestion> {
  // `publicQuestion` is also used for callable responses, where undefined
  // fields are harmless. Firestore rejects undefined values in chunk docs, so
  // strip them before materialising the immutable snapshot.
  return JSON.parse(JSON.stringify(publicQuestion(question))) as ReturnType<typeof publicQuestion>
}

/**
 * The frozen chunks are written once per TEST and shared by every student, so
 * they must stay template-shaped: materialising a student's numbers into them
 * would hand those numbers to the whole batch.
 */
export function buildFrozenQuestionChunks(questions: ServerQuestion[]): FrozenQuestionChunk[] {
  const chunks: FrozenQuestionChunk[] = []
  let current: ReturnType<typeof publicQuestion>[] = []
  let ordinal = 0
  const flush = () => {
    if (current.length === 0) return
    chunks.push({ chunkId: `chunk-${String(ordinal).padStart(3, '0')}`, ordinal, questions: current })
    ordinal += 1
    current = []
  }
  if (questions.length > MAX_QUESTIONS) throw new HttpsError('failed-precondition', `Maximum ${MAX_QUESTIONS} questions`)
  questions.forEach((question) => {
    const snapshot = frozenPublicQuestion(question)
    const candidate = [...current, snapshot]
    const candidateBytes = Buffer.byteLength(JSON.stringify({ questions: candidate }), 'utf8')
    if (current.length > 0 && (current.length >= FROZEN_QUESTION_CHUNK_SIZE || candidateBytes > MAX_FROZEN_CHUNK_BYTES)) flush()
    current.push(snapshot)
  })
  flush()
  return chunks
}

async function loadFrozenQuestionChunks(testId: string): Promise<ReturnType<typeof publicQuestion>[] | null> {
  const snapshot = await getFirestore(admin.app(), 'default')
    .collection('scheduledTests').doc(testId).collection('questionChunks')
    .orderBy('ordinal').get()
  if (snapshot.empty) return null
  const questions = snapshot.docs.flatMap((doc) => {
    const value = doc.data().questions
    return Array.isArray(value) ? value : []
  })
  return questions.length > 0 ? questions : null
}

async function writeFrozenQuestionChunks(
  testId: string,
  questions: ServerQuestion[]
): Promise<void> {
  const db = getFirestore(admin.app(), 'default')
  const chunks = buildFrozenQuestionChunks(questions)
  if (chunks.length === 0) return
  const batch = db.batch()
  chunks.forEach((chunk) => {
    batch.set(db.collection('scheduledTests').doc(testId).collection('questionChunks').doc(chunk.chunkId), {
      version: 1,
      ordinal: chunk.ordinal,
      questions: chunk.questions,
      questionCount: chunk.questions.length,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: false })
  })
  await batch.commit()
}

/**
 * The ids among `requested` that a targeted load did not find — the decision
 * that makes a cheap read safe. Missing even one means the caller falls back to
 * the full loader rather than scoring a question it does not understand.
 * Pure, so the fallback rule is unit-tested (functions/test/codingReadCost.test.ts).
 */
export function missingQuestionIds(requested: readonly string[], found: Iterable<string>): string[] {
  const have = new Set(found);
  return [...new Set(requested)].filter((id) => id && !have.has(id));
}

/**
 * Loads ONLY the named questions (1 read per 10 ids), for the paths that know
 * exactly which ones they need: the code judge and the in-test sample run.
 *
 * Why this exists: `loadTestQuestions` reads the whole
 * `scheduledTests/{id}/assessmentQuestions` collection — correct for starting a
 * paper, wasteful for "run my code against one question", which a student may
 * click a dozen times. On a 40-question paper that is 40 reads per click versus
 * 1. The caller falls back to the full loader when this returns short
 * (`missingQuestionIds`), so the cheap path can never quietly score a question
 * it failed to load.
 */
export async function loadQuestionsByIds(
  testId: string,
  questionIds: readonly string[]
): Promise<Map<string, ServerQuestion>> {
  const unique = missingQuestionIds(questionIds, []) // dedupe + drop blanks
  const found = new Map<string, ServerQuestion>()
  if (unique.length === 0) return found
  const db = getFirestore(admin.app(), 'default')
  for (let index = 0; index < unique.length; index += 10) {
    const chunk = unique.slice(index, index + 10)
    const snapshot = await db
      .collection('scheduledTests')
      .doc(testId)
      .collection('assessmentQuestions')
      .where(FieldPath.documentId(), 'in', chunk)
      .get()
    snapshot.docs.forEach((doc, position) => {
      const question = normalizeQuestion(doc.data(), doc.id, position + 1)
      found.set(question.id, question)
      if (question.questionId) found.set(question.questionId, question)
    })
  }
  return found
}

export async function loadTestQuestions(
  testId: string,
  test: admin.firestore.DocumentData
): Promise<ServerQuestion[]> {
  const db = getFirestore(admin.app(), 'default')
  const snapshot = await db
    .collection('scheduledTests')
    .doc(testId)
    .collection('assessmentQuestions')
    .get()
  if (!snapshot.empty) {
    if (snapshot.size > MAX_QUESTIONS) throw new HttpsError('failed-precondition', `Maximum ${MAX_QUESTIONS} questions`)
    return snapshot.docs
      .map((question, index) => normalizeQuestion(question.data(), question.id, index + 1))
      .sort((left, right) => left.order - right.order)
  }

  // Legacy fallback runs only on the trusted server. Answer-bearing paper and
  // question documents are never returned directly to the student.
  if (Array.isArray(test.questions) && test.questions.length > 0) {
    if (test.questions.length > MAX_QUESTIONS) throw new HttpsError('failed-precondition', `Maximum ${MAX_QUESTIONS} questions`)
    return test.questions
      .map((question: admin.firestore.DocumentData, index: number) =>
        normalizeQuestion(question, String(question.id || question.questionId || `q-${index + 1}`), index + 1)
      )
  }
  const paperId = String(test.paperId || '')
  if (!paperId) return []
  const paperDoc = await db.collection('papers').doc(paperId).get()
  const paper = paperDoc.data()
  if (!paperDoc.exists || !paper || paper.collegeId !== test.collegeId) return []
  return resolvePaperSchedulableQuestions(paper)
}

export function publicQuestion(question: ServerQuestion, variantSeed?: number) {
  return {
    id: question.id,
    questionId: question.questionId,
    order: question.order,
    marks: question.marks,
    text: question.text,
    type: question.type,
    difficulty: question.difficulty || 'medium',
    options: question.options.map(({ id, text }) => ({ id, text })),
    hasImage: Boolean(question.imageUrl),
    imageUrl: question.imageUrl,
    sectionId: question.sectionId,
    sectionName: question.sectionName,
    negativeMarks: question.negativeMarks || undefined,
    caseText: question.caseText,
    matchPairs: question.type === 'matching'
      ? question.matchPairs?.map(({ left }) => ({ left, right: '' }))
      : undefined,
    questionText: question.text,
    questionType: question.type,
    // Coding questions: the languages, the starter code and the PUBLIC sample
    // cases reach the player. `testCases` deliberately does not — the hidden
    // tests are what stop one student's correct answer from being another
    // student's answer, and `caseCount` is all the browser is told about them.
    ...(question.coding
      ? {
          coding: {
            languages: question.coding.languages,
            starterCode: question.coding.starterCode,
            // Sample cases are materialised for THIS student when a seed is
            // given (see studentCaseSeed). The frozen question chunks are
            // shared by every student of a test, so this is the only place the
            // per-student numbers can be applied — and it is applied to the
            // public samples only; the hidden cases never leave the server.
            sampleCases: variantSeed === undefined
              ? question.coding.sampleCases
              : materializeCases(question.coding.sampleCases, question.coding.placeholders, variantSeed).cases,
            timeLimitSeconds: question.coding.timeLimitSeconds,
            // `question.coding` may be the SERVER shape (a question document, with
            // its hidden testCases) or the PUBLIC shape (a frozen chunk on the
            // resume path, without them), so both fields are read defensively.
            caseCount: question.coding.testCases?.length ?? 0,
            dryRunLimit: question.coding.dryRunLimit ?? 0,
            variesByStudent: (question.coding.placeholders ?? []).length > 0,
            // The RANGES, not the values. A resumed attempt is rebuilt from the
            // frozen chunks (shared by the whole batch, so they hold templates),
            // and this is what lets that path draw the same student's numbers
            // again. Ranges are harmless in the browser: the student already
            // sees their own materialised samples.
            ...((question.coding.placeholders ?? []).length > 0
              ? { placeholders: question.coding.placeholders }
              : {}),
          },
        }
      : {}),
  }
}

async function resolveOwnTest(
  routeId: string,
  student: StudentIdentity
): Promise<{ testId: string; testRef: FirebaseFirestore.DocumentReference; test: admin.firestore.DocumentData }> {
  if (!routeId || routeId.includes('/')) throw new HttpsError('invalid-argument', 'A valid test ID is required')
  const db = getFirestore(admin.app(), 'default')
  let testRef = db.collection('scheduledTests').doc(routeId)
  let testDoc = await testRef.get()
  if (!testDoc.exists) {
    const rowDoc = await db.collection('studentAssessments').doc(routeId).get()
    const row = rowDoc.data()
    if (!rowDoc.exists || row?.studentId !== student.id) throw new HttpsError('not-found', 'Test not found')
    const linkedId = String(row.testId || row.assessmentId || '')
    if (!linkedId) throw new HttpsError('not-found', 'Test not found')
    testRef = db.collection('scheduledTests').doc(linkedId)
    testDoc = await testRef.get()
  }
  const test = testDoc.data()
  if (!testDoc.exists || !test || !testTargetsStudent(test, student)) {
    throw new HttpsError('permission-denied', 'This test is not assigned to your account')
  }
  return { testId: testDoc.id, testRef, test }
}

export function rowRef(testId: string, studentId: string): FirebaseFirestore.DocumentReference {
  return getFirestore(admin.app(), 'default').collection('studentAssessments').doc(`${testId}_${studentId}`)
}

/**
 * Compact per-question validation data frozen on the attempt at start:
 * `{ [key]: { id, optionIds, type } }` where key is the canonical question id
 * (plus the `questionId` alias when it differs). Autosave validates deltas
 * against this instead of loading all N question documents.
 */
export interface AnswerIndexEntry {
  id: string
  optionIds: string[]
  type: string
  /**
   * Language allowlist, present only for coding questions. The autosave path
   * validates deltas against this index instead of loading the question
   * documents, so without it a coding answer could not be checked there.
   */
  codingLanguages?: string[]
}

export function questionsToIndex(questions: ServerQuestion[]): Record<string, AnswerIndexEntry> {
  const index: Record<string, AnswerIndexEntry> = {}
  questions.forEach((question) => {
    const entry: AnswerIndexEntry = {
      id: question.id,
      optionIds: question.options.map((option) => option.id),
      type: question.type,
      ...(question.coding ? { codingLanguages: question.coding.languages } : {}),
    }
    index[question.id] = entry
    if (question.questionId && question.questionId !== question.id) index[question.questionId] = entry
  })
  return index
}

function buildSanitizedAnswer(
  canonicalId: string,
  input: Record<string, unknown>,
  optionIds: string[],
  codingLanguages: string[] | null = null
): ServerAnswer {
  const optionIdSet = new Set(optionIds)
  const selectedOptionId = input.selectedOptionId && optionIdSet.has(String(input.selectedOptionId))
    ? String(input.selectedOptionId)
    : undefined
  const selectedOptionIds = Array.isArray(input.selectedOptionIds)
    ? [...new Set(input.selectedOptionIds.map(String).filter((id) => optionIdSet.has(id)))].slice(0, optionIdSet.size)
    : undefined
  const textAnswer = typeof input.textAnswer === 'string'
    ? input.textAnswer.trim().slice(0, MAX_ANSWER_TEXT)
    : undefined
  const numeric = input.numericalAnswer === undefined ? undefined : Number(input.numericalAnswer)
  const numericalAnswer = numeric !== undefined && Number.isFinite(numeric) ? numeric : undefined
  const matchedPairs = Array.isArray(input.matchedPairs)
    ? input.matchedPairs.slice(0, 100).map((pair: unknown) => {
        const value = (pair || {}) as Record<string, unknown>
        return { left: String(value.left || '').slice(0, 500), right: String(value.right || '').slice(0, 500) }
      })
    : undefined
  // A coded answer: an allowed language and bounded source. Anything else is
  // dropped here rather than sent to a sandbox, and whitespace-only code is not
  // an attempt (it must not reserve marks the student never earned).
  const rawCoding = input.coding && typeof input.coding === 'object' && !Array.isArray(input.coding)
    ? (input.coding as Record<string, unknown>)
    : null
  let coding: ServerAnswer['coding']
  if (rawCoding && codingLanguages) {
    const language = normalizeCodingLanguage(rawCoding.language)
    const code = typeof rawCoding.code === 'string'
      ? rawCoding.code.replace(/\r\n?/g, '\n').slice(0, MAX_CODING_SOURCE_CHARS)
      : ''
    if (language && (codingLanguages.length === 0 || codingLanguages.includes(language)) && code.trim()) {
      coding = { language, code }
    }
  }
  return {
    questionId: canonicalId,
    ...(coding ? { coding } : {}),
    ...(selectedOptionId ? { selectedOptionId } : {}),
    ...(selectedOptionIds?.length ? { selectedOptionIds } : {}),
    ...(textAnswer ? { textAnswer } : {}),
    ...(numericalAnswer === undefined ? {} : { numericalAnswer }),
    ...(matchedPairs?.length ? { matchedPairs } : {}),
    isFlagged: Boolean(input.isFlagged),
  }
}

export function sanitizeAnswers(value: unknown, questions: ServerQuestion[]): ServerAnswer[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const source = value as Record<string, unknown>
  const knownQuestions = new Map<string, ServerQuestion>()
  questions.forEach((question) => {
    knownQuestions.set(question.id, question)
    knownQuestions.set(question.questionId, question)
  })
  const answers: ServerAnswer[] = []
  const seen = new Set<string>()

  Object.entries(source).forEach(([mapId, raw]) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
    const input = raw as Record<string, unknown>
    const question = knownQuestions.get(String(input.questionId || mapId))
    if (!question || seen.has(question.id)) return
    seen.add(question.id)
    answers.push(buildSanitizedAnswer(
      question.id,
      input,
      question.options.map((option) => option.id),
      question.coding ? question.coding.languages : null,
    ))
  })
  return answers
}

/**
 * Validates answers against the compact answer index stored on the attempt.
 * Output is byte-identical to `sanitizeAnswers` for the same input, so grades
 * are unaffected — it just avoids the question-document reads.
 */
export function sanitizeAnswersWithIndex(
  value: unknown,
  index: Record<string, AnswerIndexEntry>
): ServerAnswer[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const source = value as Record<string, unknown>
  const answers: ServerAnswer[] = []
  const seen = new Set<string>()

  Object.entries(source).forEach(([mapId, raw]) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
    const input = raw as Record<string, unknown>
    const entry = index[String(input.questionId || mapId)]
    if (!entry || seen.has(entry.id)) return
    seen.add(entry.id)
    answers.push(buildSanitizedAnswer(entry.id, input, entry.optionIds, entry.codingLanguages ?? null))
  })
  return answers
}

/** Merges incoming answers into the stored set keyed by questionId (latest wins). */
export function mergeAnswers(existing: ServerAnswer[], incoming: ServerAnswer[]): ServerAnswer[] {
  const byQuestion = new Map<string, ServerAnswer>()
  existing.forEach((answer) => {
    if (answer?.questionId) byQuestion.set(answer.questionId, answer)
  })
  incoming.forEach((answer) => {
    if (answer?.questionId) byQuestion.set(answer.questionId, answer)
  })
  return [...byQuestion.values()]
}

interface SanitizedProctorEvent {
  type: string
  at: string
  details: Record<string, unknown>
}

/** Bounds each client-provided proctor event before it is stored on the attempt. */
export function sanitizeProctorEvents(value: unknown): SanitizedProctorEvent[] {
  if (!Array.isArray(value)) return []
  const events: SanitizedProctorEvent[] = []
  for (const raw of value.slice(0, MAX_BATCH_PROCTOR_EVENTS)) {
    if (!isPlainObject(raw)) continue
    const type = String(raw.type || '').slice(0, 80)
    if (!type) continue
    const details = isPlainObject(raw.details) ? raw.details : {}
    const boundedDetails = Buffer.byteLength(JSON.stringify(details), 'utf8') > MAX_PROCTOR_DETAILS_BYTES
      ? {}
      : details
    events.push({ type, at: String(raw.at || '').slice(0, 40), details: boundedDetails })
  }
  return events
}

/**
 * Reads the compact answer index for an attempt: inline field on the row, or
 * the meta/answerIndex subdocument for oversized indexes. Null for attempts
 * started before the index existed (caller falls back to the question load).
 */
async function readAnswerIndex(
  assessmentId: string,
  row: admin.firestore.DocumentData
): Promise<Record<string, AnswerIndexEntry> | null> {
  const inline = row.answerIndex
  if (isPlainObject(inline) && Object.keys(inline).length > 0) {
    return inline as Record<string, AnswerIndexEntry>
  }
  if (row.answerIndexRef) {
    const sub = await getFirestore(admin.app(), 'default')
      .collection('studentAssessments')
      .doc(assessmentId)
      .collection('meta')
      .doc(String(row.answerIndexRef))
      .get()
    const index = sub.data()?.index
    if (isPlainObject(index) && Object.keys(index).length > 0) {
      return index as Record<string, AnswerIndexEntry>
    }
  }
  return null
}

/**
 * One-time heal: persist the answer index on an attempt that started before
 * the fast path existed. Without it, EVERY autosave re-loads the paper and
 * all N question documents to validate a delta — one 20-minute session with
 * a noisy-focus client produced ~30k reads this way. Best-effort: a failed
 * heal must never break the autosave itself.
 */
async function healAnswerIndex(
  assessmentRef: FirebaseFirestore.DocumentReference,
  assessmentId: string,
  index: Record<string, AnswerIndexEntry>
): Promise<void> {
  if (!isPlainObject(index) || Object.keys(index).length === 0) return
  const db = getFirestore(admin.app(), 'default')
  if (Buffer.byteLength(JSON.stringify(index), 'utf8') > MAX_ANSWER_INDEX_BYTES) {
    await db
      .collection('studentAssessments')
      .doc(assessmentId)
      .collection('meta')
      .doc('answerIndex')
      .set({ index, updatedAt: admin.firestore.FieldValue.serverTimestamp() })
    await assessmentRef.update({ answerIndexRef: 'meta/answerIndex' })
  } else {
    await assessmentRef.update({ answerIndex: index, answerIndexRef: null })
  }
}

function answerText(question: ServerQuestion, answer: ServerAnswer | undefined): string {
  if (!answer) return ''
  // A coded answer is shown to the faculty member exactly as written, fenced so
  // the grading screens keep the line breaks.
  if (answer.coding) return ['```' + answer.coding.language, answer.coding.code, '```'].join('\n')
  if (answer.selectedOptionId) {
    return question.options.find((option) => option.id === answer.selectedOptionId)?.text || ''
  }
  if (answer.selectedOptionIds?.length) {
    return answer.selectedOptionIds
      .map((id) => question.options.find((option) => option.id === id)?.text || '')
      .filter(Boolean)
      .join(', ')
  }
  if (answer.numericalAnswer !== undefined) return String(answer.numericalAnswer)
  if (answer.textAnswer) return answer.textAnswer
  if (answer.matchedPairs?.length) return answer.matchedPairs.map((pair) => `${pair.left}: ${pair.right}`).join(', ')
  return ''
}

function correctAnswerText(question: ServerQuestion): string {
  const options = question.options.filter((option) => option.isCorrect).map((option) => option.text)
  if (options.length > 0) return options.join(', ')
  if (Array.isArray(question.correctAnswer)) return question.correctAnswer.join(', ')
  return question.correctAnswer === undefined ? '' : String(question.correctAnswer)
}

function testWindow(test: admin.firestore.DocumentData) {
  const start = timestampToDate(test.startDateTime || test.scheduledAt)
  const end = timestampToDate(test.endDateTime)
  const duration = Math.max(1, Math.min(480, Number(test.durationMinutes || test.duration) || 60))
  if (!start || !end || end <= start) {
    throw new HttpsError('failed-precondition', 'Test schedule is invalid')
  }
  return { start, end, duration }
}

export function deriveStudentAssessmentLifecycle(input: {
  studentStatus: string
  startMs: number
  endMs: number
  nowMs: number
  resultReleased?: boolean
}): { status: string; canStart: boolean; canResume: boolean } {
  const { studentStatus, startMs, endMs, nowMs } = input
  let status = 'upcoming'
  if (input.resultReleased) status = 'graded'
  else if (studentStatus === 'graded' || studentStatus === 'submitted') status = 'completed'
  else if (studentStatus === 'in_progress') status = nowMs > endMs ? 'completed' : 'ongoing'
  else if (nowMs > endMs) status = 'missed'
  else if (nowMs >= startMs) status = 'available'
  return {
    status,
    canStart: studentStatus === 'not_started' && status === 'available',
    canResume: studentStatus === 'in_progress' && status === 'ongoing',
  }
}

export function effectiveManagedAssessmentStatus(
  storedStatus: string,
  startMs: number,
  endMs: number,
  nowMs = Date.now()
): string {
  if (['cancelled', 'completed'].includes(storedStatus)) return storedStatus
  if (['published', 'ongoing'].includes(storedStatus) && nowMs > endMs) return 'completed'
  if (['published', 'ongoing'].includes(storedStatus) && nowMs >= startMs) return 'ongoing'
  return storedStatus
}

function serializeCard(
  testId: string,
  test: admin.firestore.DocumentData,
  row?: admin.firestore.DocumentData
) {
  const { start, end, duration } = testWindow(test)
  const now = Date.now()
  const studentStatus = String(row?.status || 'not_started')
  const releaseAt = timestampToDate(test.resultPublishDate) || end
  const resultReleased = candidateAccess(test, studentStatus === 'graded', releaseAt, now).released
  const lifecycle = deriveStudentAssessmentLifecycle({
    studentStatus,
    startMs: start.getTime(),
    endMs: end.getTime(),
    nowMs: now,
    resultReleased,
  })

  return {
    id: testId,
    assessmentId: testId,
    testId,
    title: String(test.title || test.paperTitle || 'Assessment'),
    subject: String(test.subject || test.subjectName || ''),
    totalMarks: Number(test.totalMarks) || 0,
    duration,
    startDateTime: start.toISOString(),
    endDateTime: end.toISOString(),
    status: lifecycle.status,
    studentStatus,
    canStart: lifecycle.canStart,
    canResume: lifecycle.canResume,
    marksObtained: resultReleased ? Number(row?.marksObtained) || 0 : undefined,
    percentage: resultReleased ? Number(row?.percentage) || 0 : undefined,
    grade: resultReleased ? String(row?.grade || '') : undefined,
    timeSpent: Number(row?.timeSpent) || 0,
    submittedAt: iso(row?.submittedAt) || undefined,
    totalQuestions: Number(test.totalQuestions) || 0,
    needsManualGrading: Boolean(row?.needsManualGrading),
    resultReleased,
  }
}

/** Fetch one bounded page at a time. Firestore adds document ID as the
 * tie-breaker; a snapshot cursor also handles identical timestamps. */
async function readAssessmentPages<T>(
  query: FirebaseFirestore.Query,
  project: (doc: FirebaseFirestore.QueryDocumentSnapshot) => T,
): Promise<T[]> {
  const rows: T[] = []
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined
  for (;;) {
    const page = await (cursor ? query.startAfter(cursor) : query).limit(200).get()
    rows.push(...page.docs.map(project))
    if (page.size < 200) return rows
    cursor = page.docs[page.size - 1]
  }
}

export const getMyStudentTests = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const student = await resolveStudent(uid, request.auth?.token || {})
    const db = getFirestore(admin.app(), 'default')
    const [tests, rows] = await Promise.all([
      readAssessmentPages(db.collection('scheduledTests')
        .where('collegeId', '==', student.collegeId)
        .where('status', 'in', VISIBLE_TEST_STATUSES), (doc) => doc),
      readAssessmentPages(db.collection('studentAssessments').where('studentId', '==', student.id)
        .select('collegeId', 'testId', 'assessmentId', 'status', 'marksObtained', 'percentage', 'grade',
          'timeSpent', 'submittedAt', 'needsManualGrading'), (doc) => doc.data()),
    ])
    const byTest = new Map<string, admin.firestore.DocumentData>()
    rows.forEach((value) => {
      const testId = String(value.testId || value.assessmentId || '')
      if (testId && value.collegeId === student.collegeId) byTest.set(testId, value)
    })
    // A student's own attempt must never vanish from their dashboard: also
    // load the test documents referenced by their attempt rows when the
    // test's stored status put it outside the visible set (e.g. cancelled
    // after the student had already submitted). Submitted tests always
    // surface as "completed / test attended".
    const visibleTestDocs = new Map<string, admin.firestore.DocumentData>()
    tests.forEach((testDoc) => visibleTestDocs.set(testDoc.id, testDoc.data() || {}))
    const missingTestIds = [...byTest.keys()].filter((id) => !visibleTestDocs.has(id) && !id.includes('/'))
    for (let i = 0; i < missingTestIds.length; i += 100) {
      const extra = await db.getAll(...missingTestIds.slice(i, i + 100).map((id) => db.collection('scheduledTests').doc(id)))
      extra.forEach((testDoc) => {
        if (testDoc.exists) visibleTestDocs.set(testDoc.id, testDoc.data() || {})
      })
    }
    const cards = [...visibleTestDocs.entries()]
      .filter(([, data]) => testTargetsStudent(data, student))
      .map(([id, data]) => serializeCard(id, data, byTest.get(id)))
      .sort((left, right) => left.startDateTime.localeCompare(right.startDateTime))
    return { tests: cards, complete: true }
  }
)

export const getMyTestInstructions = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const student = await resolveStudent(uid, request.auth?.token || {})
    const resolved = await resolveOwnTest(String(request.data?.testId || ''), student)
    if (!VISIBLE_TEST_STATUSES.includes(String(resolved.test.status || ''))) {
      throw new HttpsError('failed-precondition', 'Test is not published')
    }
    const questions = await loadTestQuestions(resolved.testId, resolved.test)
    if (questions.length === 0) throw new HttpsError('failed-precondition', 'Test has no published questions')
    const row = await rowRef(resolved.testId, student.id).get()
    const rowData = row.data()
    const { start, end, duration } = testWindow(resolved.test)
    const resultReleaseAt = timestampToDate(resolved.test.resultPublishDate) || end
    const resultReleased = candidateAccess(resolved.test, rowData?.status === 'graded', resultReleaseAt).released
    return {
      testId: resolved.testId,
      studentAssessmentId: row.exists ? row.id : null,
      title: String(resolved.test.title || resolved.test.paperTitle || 'Assessment'),
      subject: String(resolved.test.subject || resolved.test.subjectName || ''),
      totalMarks: Number(resolved.test.totalMarks) || questions.reduce((sum, question) => sum + question.marks, 0),
      totalQuestions: questions.length,
      duration,
      instructions: Array.isArray(resolved.test.instructions)
        ? resolved.test.instructions.map(String)
        : resolved.test.instructions ? [String(resolved.test.instructions)] : [],
      negativeMarking: questions.some((question) => question.negativeMarks > 0),
      enableProctoring: resolved.test.enableProctoring === true,
      maxTabSwitches: Number(resolved.test.maxTabSwitches) || 0,
      shuffleQuestions: resolved.test.shuffleQuestions === true,
      shuffleOptions: resolved.test.shuffleOptions === true,
      shuffleSections: resolved.test.shuffleSections === true,
      questionTypes: [...new Set(questions.map((question) => question.type))],
      studentStatus: String(rowData?.status || 'not_started'),
      startedAt: iso(rowData?.startedAt) || undefined,
      endsAt: iso(rowData?.endsAt) || end.toISOString(),
      submittedAt: iso(rowData?.submittedAt) || undefined,
      marksObtained: resultReleased ? Number(rowData?.marksObtained) || 0 : undefined,
      grade: resultReleased ? String(rowData?.grade || '') : undefined,
      needsManualGrading: Boolean(rowData?.needsManualGrading),
      resultReleased,
      scheduledStart: start.toISOString(),
    }
  }
)

export const startMyStudentTest = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const costTrace = traceRequested(request.data)
    const student = await resolveStudent(uid, request.auth?.token || {})
    const resolved = await resolveOwnTest(String(request.data?.testId || ''), student)
    const { start, end, duration } = testWindow(resolved.test)
    const now = new Date()
    if (!STARTABLE_TEST_STATUSES.includes(String(resolved.test.status || ''))) {
      throw new HttpsError('failed-precondition', 'Test is not open')
    }
    if (now < start) throw new HttpsError('failed-precondition', 'Test has not started yet')
    if (now > end) throw new HttpsError('deadline-exceeded', 'Test window has closed')
    const questions = await loadTestQuestions(resolved.testId, resolved.test)
    if (questions.length === 0) throw new HttpsError('failed-precondition', 'Test has no published questions')
    if (questions.some((question) => question.type === 'coding' && /^builtin-cse-8[1-5]$/.test(question.questionId))) {
      throw new HttpsError('failed-precondition', 'This retired diagnostic needs faculty review before a new attempt.')
    }
    const frozenChunkCount = buildFrozenQuestionChunks(questions).length

    // Materialise the answer-key-free snapshot once. Resume reads this bounded
    // collection instead of one assessmentQuestions document per question;
    // legacy tests simply continue through loadTestQuestions below.
    if (Number(resolved.test.questionChunksVersion || 0) < 1) {
      await writeFrozenQuestionChunks(resolved.testId, questions)
    }

    const assessmentRef = rowRef(resolved.testId, student.id)
    // Compact validation data frozen at start so autosave never has to load
    // the N question documents. Oversized indexes go to a meta subdocument.
    const answerIndex = questionsToIndex(questions)
    const answerIndexExternal = Buffer.byteLength(JSON.stringify(answerIndex), 'utf8') > MAX_ANSWER_INDEX_BYTES
    const answerIndexSubRef = answerIndexExternal
      ? assessmentRef.collection('meta').doc('answerIndex')
      : null
    const writeAnswerIndex = (transaction: FirebaseFirestore.Transaction) => {
      if (answerIndexExternal && answerIndexSubRef) {
        transaction.set(answerIndexSubRef, {
          index: answerIndex,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        })
      }
    }
    const result = await getFirestore(admin.app(), 'default').runTransaction(async (transaction) => {
      const [freshTest, existingRow] = await Promise.all([
        transaction.get(resolved.testRef),
        transaction.get(assessmentRef),
      ])
      const freshTestData = freshTest.data()
      if (!freshTestData || !STARTABLE_TEST_STATUSES.includes(String(freshTestData.status || ''))) {
        throw new HttpsError('failed-precondition', 'Test is no longer open')
      }
      if (!testTargetsStudent(freshTestData, student)) throw new HttpsError('permission-denied', 'Test audience changed')
      const row = existingRow.data()
      if (row?.status === 'submitted' || row?.status === 'graded') {
        throw new HttpsError('already-exists', 'This test has already been submitted')
      }
      if (row?.status === 'in_progress') {
        // One-time heal for attempts started before the answer index existed:
        // the fast autosave path becomes available from the next save onward.
        const hasIndex = (isPlainObject(row?.answerIndex) && Object.keys(row.answerIndex).length > 0)
          || Boolean(row?.answerIndexRef)
        if (!hasIndex) {
          writeAnswerIndex(transaction)
          transaction.update(assessmentRef, {
            ...(answerIndexExternal ? { answerIndexRef: 'meta/answerIndex' } : { answerIndex }),
            ...(Number(resolved.test.questionChunksVersion || 0) >= 1 ? { questionChunksVersion: 1 } : {}),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          })
        }
        return {
          startedAt: iso(row.startedAt),
          endsAt: iso(row.endsAt),
          resumed: true,
        }
      }

      const endsAt = new Date(Math.min(now.getTime() + duration * 60_000, end.getTime()))
      const attemptData = {
        testId: resolved.testId,
        assessmentId: resolved.testId,
        collegeId: student.collegeId,
        studentId: student.id,
        studentUid: student.uid,
        studentName: student.name,
        regNo: student.regNo,
        // Denormalised once at start so completion-report exports (Excel)
        // never need to re-read student documents.
        branch: student.branch,
        section: student.section,
        semester: student.semester,
        batch: student.batch,
        program: String(freshTestData.program || ''),
        courseType: String(freshTestData.courseType || 'theory'),
        schemePackId: String(freshTestData.schemePackId || ''),
        schemePackCode: String(freshTestData.schemePackCode || ''),
        schemePackResolution: String(freshTestData.schemePackResolution || 'platform'),
        schemePackSnapshot: freshTestData.schemePackSnapshot || null,
        title: String(freshTestData.title || freshTestData.paperTitle || ''),
        subject: String(freshTestData.subject || freshTestData.subjectName || ''),
        totalMarks: Number(freshTestData.totalMarks) || questions.reduce((sum, question) => sum + question.marks, 0),
        totalQuestions: questions.length,
        duration,
        status: 'in_progress',
        questionChunksVersion: 1,
        answers: [],
        ...(answerIndexExternal ? { answerIndexRef: 'meta/answerIndex' } : { answerIndex }),
        startedAt: admin.firestore.Timestamp.fromDate(now),
        endsAt: admin.firestore.Timestamp.fromDate(endsAt),
        autoSubmitAt: admin.firestore.Timestamp.fromDate(
          freshTestData.allowLateSubmission === true ? end : endsAt
        ),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }
      writeAnswerIndex(transaction)
      if (existingRow.exists) {
        transaction.update(assessmentRef, attemptData)
      } else {
        transaction.create(assessmentRef, {
          ...attemptData,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        })
      }
      transaction.update(resolved.testRef, {
        ...(!existingRow.exists
          ? { totalRegistered: admin.firestore.FieldValue.increment(1) }
          : {}),
        totalStarted: admin.firestore.FieldValue.increment(1),
        status: 'ongoing',
        ...(Number(resolved.test.questionChunksVersion || 0) < 1 ? { questionChunksVersion: 1 } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      })
      return { startedAt: now.toISOString(), endsAt: endsAt.toISOString(), resumed: false }
    })

    const response = {
      studentAssessmentId: assessmentRef.id,
      testId: resolved.testId,
      ...result,
    }
    return maybeTrace(costTrace, response, {
      operation: 'startMyStudentTest',
      path: 'start-with-frozen-chunks',
      reads: 2 + 1 + questions.length + 2,
      writes: (Number(resolved.test.questionChunksVersion || 0) < 1 ? frozenChunkCount : 0) + 2 + (answerIndexExternal ? 1 : 0),
      notes: ['identity=2', 'scheduledTest=1', 'assessmentQuestions=query', 'transaction=2']
    })
  }
)

export const getMyActiveStudentTest = onCall(
  { region: 'asia-south1', memory: '512MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const costTrace = traceRequested(request.data)
    const student = await resolveStudent(uid, request.auth?.token || {})
    const resolved = await resolveOwnTest(String(request.data?.testId || ''), student)
    if (resolved.test.status === 'cancelled') {
      throw new HttpsError('failed-precondition', 'This test has been cancelled')
    }
    const assessment = await rowRef(resolved.testId, student.id).get()
    const row = assessment.data()
    if (!assessment.exists || row?.status !== 'in_progress') {
      throw new HttpsError('failed-precondition', 'Start the test before loading questions')
    }
    // New attempts have immutable public chunks; old attempts retain the
    // legacy question-document fallback until they are next started/resumed.
    const frozenQuestions = Number(row.questionChunksVersion || 0) >= 1
      ? await loadFrozenQuestionChunks(resolved.testId)
      : null
    const questions = frozenQuestions
      ? frozenQuestions as unknown as ServerQuestion[]
      : await loadTestQuestions(resolved.testId, resolved.test)
    const savedAnswers = Array.isArray(row.answers) ? row.answers : []
    const answers: Record<string, ServerAnswer> = {}
    savedAnswers.forEach((answer: ServerAnswer) => { if (answer.questionId) answers[answer.questionId] = answer })
    const response = {
      studentAssessmentId: assessment.id,
      assessmentId: resolved.testId,
      testId: resolved.testId,
      paperId: String(resolved.test.paperId || ''),
      title: String(resolved.test.title || resolved.test.paperTitle || ''),
      subject: String(resolved.test.subject || resolved.test.subjectName || ''),
      totalMarks: Number(row.totalMarks) || 0,
      duration: Number(row.duration) || 0,
      startedAt: iso(row.startedAt),
      endsAt: iso(row.endsAt),
      questions: questions.map((question) => publicQuestion(
        question,
        question.coding
          ? studentCaseSeed({ testId: resolved.testId, studentId: student.id, questionId: question.id })
          : undefined,
      )),
      flaggedQuestions: savedAnswers.filter((answer: ServerAnswer) => answer.isFlagged).map((answer: ServerAnswer) => answer.questionId),
      instructions: Array.isArray(resolved.test.instructions)
        ? resolved.test.instructions.map(String)
        : resolved.test.instructions ? [String(resolved.test.instructions)] : [],
      negativeMarking: questions.some((question) => question.negativeMarks > 0),
      collegeId: student.collegeId,
      totalQuestions: questions.length,
      studentStatus: 'in_progress',
      answers,
      resumed: true,
      enableProctoring: resolved.test.enableProctoring === true,
      allowResume: true,
      maxTabSwitches: Number(resolved.test.maxTabSwitches) || 0,
      shuffleQuestions: resolved.test.shuffleQuestions === true,
      shuffleOptions: resolved.test.shuffleOptions === true,
      shuffleSections: resolved.test.shuffleSections === true,
      scheduledStart: iso(resolved.test.startDateTime || resolved.test.scheduledAt),
    }
    return maybeTrace(costTrace, response, {
      operation: 'getMyActiveStudentTest', path: frozenQuestions ? 'frozen-chunks' : 'legacy-questions',
      reads: 2 + 1 + 1 + (frozenQuestions ? Math.ceil(questions.length / 25) : questions.length),
      writes: 0,
      notes: ['identity=2', 'scheduledTest=1', 'attempt=1']
    })
  }
)

/**
 * Identity check for autosave/log: the attempt row already carries `studentUid`
 * (written at start), so the common path costs 1 read instead of the
 * resolveStudent pair. Rows predating that field fall back to the legacy lookup.
 */
async function assertAttemptOwnership(
  uid: string,
  token: Record<string, unknown>,
  row: admin.firestore.DocumentData
): Promise<{ legacyStudentId: string | null }> {
  if (row.studentUid) {
    if (String(row.studentUid) !== uid || row.status !== 'in_progress') {
      throw new HttpsError('permission-denied', 'Active attempt not found')
    }
    return { legacyStudentId: null }
  }
  const student = await resolveStudent(uid, token)
  if (row.studentId !== student.id || row.status !== 'in_progress') {
    throw new HttpsError('permission-denied', 'Active attempt not found')
  }
  return { legacyStudentId: student.id }
}

/**
 * Saves answer deltas (or, for pre-deploy clients, the full keyed map) plus
 * batched proctor events.
 *
 * Cost profile per call:
 *  - fast path (attempt has an answerIndex): 1 attempt read + 1 txn read + 1
 *    write (+1 write for the proctoringLogs summary when the batch is non-empty).
 *    No scheduledTests read, no question reads, no resolveStudent pair.
 *  - legacy path (attempt predates the answer index, or an old client sends
 *    the full `answers` map): same as before — test + N question reads.
 */
export const autosaveMyStudentTest = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const costTrace = traceRequested(request.data)
    const assessmentId = String(request.data?.studentAssessmentId || '')
    if (!assessmentId || assessmentId.includes('/')) throw new HttpsError('invalid-argument', 'Invalid attempt ID')
    const db = getFirestore(admin.app(), 'default')
    const assessmentRef = db.collection('studentAssessments').doc(assessmentId)
    const assessment = await assessmentRef.get()
    const row = assessment.data()
    if (!assessment.exists || !row) throw new HttpsError('permission-denied', 'Active attempt not found')
    const { legacyStudentId } = await assertAttemptOwnership(uid, request.auth?.token || {}, row)

    const proctorEvents = sanitizeProctorEvents(request.data?.proctorEvents)
    const deltaRaw = request.data?.delta
    const legacyRaw = request.data?.answers
    const hasDelta = isPlainObject(deltaRaw)
    const hasLegacy = isPlainObject(legacyRaw)

    let validated: ServerAnswer[] = []
    let replaceAll = false
    if (hasDelta) {
      const index = await readAnswerIndex(assessmentId, row)
      if (index) {
        validated = sanitizeAnswersWithIndex(deltaRaw, index)
      } else {
        // Attempt started before the answer index existed: fall back to the
        // question load so validation stays authoritative — then persist the
        // index so this expensive path runs at most ONCE per attempt.
        const testRef = db.collection('scheduledTests').doc(String(row.testId || ''))
        const test = await testRef.get()
        const testData = test.data()
        if (!test.exists || !testData) throw new HttpsError('failed-precondition', 'Scheduled test not found')
        if (testData.status === 'cancelled') throw new HttpsError('failed-precondition', 'This test has been cancelled')
        const questions = await loadTestQuestions(test.id, testData)
        const index = questionsToIndex(questions)
        validated = sanitizeAnswersWithIndex(deltaRaw, index)
        void healAnswerIndex(assessmentRef, assessmentId, index).catch(() => undefined)
      }
    } else if (hasLegacy) {
      // Pre-deploy client sends the full keyed answer map: unchanged semantics
      // (full replace, validated against the live questions).
      const testRef = db.collection('scheduledTests').doc(String(row.testId || ''))
      const test = await testRef.get()
      const testData = test.data()
      if (!test.exists || !testData) throw new HttpsError('failed-precondition', 'Scheduled test not found')
      if (testData.status === 'cancelled') throw new HttpsError('failed-precondition', 'This test has been cancelled')
      const questions = await loadTestQuestions(test.id, testData)
      validated = sanitizeAnswers(legacyRaw, questions)
      replaceAll = true
    }

    const startedAt = timestampToDate(row.startedAt)
    const timeSpent = startedAt ? Math.max(0, Math.floor((Date.now() - startedAt.getTime()) / 1000)) : 0
    await db.runTransaction(async (transaction) => {
      const freshAttempt = await transaction.get(assessmentRef)
      const freshRow = freshAttempt.data()
      if (!freshAttempt.exists || !freshRow || freshRow.status !== 'in_progress') {
        throw new HttpsError('failed-precondition', 'Attempt is no longer active')
      }
      if (legacyStudentId
        ? freshRow.studentId !== legacyStudentId
        : String(freshRow.studentUid || '') !== uid) {
        throw new HttpsError('failed-precondition', 'Attempt is no longer active')
      }
      const existing = Array.isArray(freshRow.answers) ? (freshRow.answers as ServerAnswer[]) : []
      const update: admin.firestore.DocumentData = {
        answers: replaceAll ? validated : mergeAnswers(existing, validated),
        timeSpent,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }
      if (proctorEvents.length > 0) {
        const stored = Array.isArray(freshRow.proctorEvents) ? (freshRow.proctorEvents as unknown[]) : []
        update.proctorEvents = [...stored, ...proctorEvents].slice(-MAX_STORED_PROCTOR_EVENTS)
      }
      transaction.update(assessmentRef, update)
    })

    // Blur-only batches are focus noise (a screen recorder or extension
    // stealing focus fires them continuously): they still ride along in the
    // row's proctorEvents, but they do not earn their own summary document.
    const meaningfulEvents = proctorEvents.filter((event) => event.type !== 'window_blur')
    if (proctorEvents.length > 0 && meaningfulEvents.length > 0) {
      // One summary doc per flush (was: one doc per event). `proctoringLogs`
      // has no readers today; the `kind` marker keeps future queries able to
      // tell batches apart from the high-severity direct-log docs.
      await db.collection('proctoringLogs').add({
        kind: 'autosave_batch',
        collegeId: String(row.collegeId || ''),
        testId: String(row.testId || ''),
        studentAssessmentId: assessmentId,
        studentId: String(row.studentId || ''),
        studentUid: uid,
        count: proctorEvents.length,
        events: proctorEvents.slice(0, MAX_LOGGED_BATCH_EVENTS),
        firstOccurredAt: proctorEvents[0]?.at || '',
        lastOccurredAt: proctorEvents[proctorEvents.length - 1]?.at || '',
        receivedAt: admin.firestore.FieldValue.serverTimestamp(),
      })
    }
    return maybeTrace(costTrace, { success: true, savedAt: new Date().toISOString(), timeSpent }, {
      operation: 'autosaveMyStudentTest',
      path: hasDelta && !legacyStudentId ? 'indexed-fast-path' : 'legacy-fallback',
      reads: hasDelta && !legacyStudentId ? 2 : 2 + (hasLegacy ? 1 : 0),
      writes: 1 + (proctorEvents.length > 0 && meaningfulEvents.length > 0 ? 1 : 0),
      notes: ['attempt=1', 'transaction=1', 'answerIndex-inline-or-meta']
    })
  }
)

function outcome(row: admin.firestore.DocumentData) {
  return {
    studentAssessmentId: String(row.id || ''),
    testId: String(row.testId || ''),
    status: row.status,
    autoScore: Number(row.autoScore) || 0,
    autoMax: Number(row.autoMax) || 0,
    manualMax: Number(row.manualMax) || 0,
    needsManualGrading: Boolean(row.needsManualGrading),
    marksObtained: row.status === 'graded' ? Number(row.marksObtained) || 0 : null,
    percentage: row.status === 'graded' ? Number(row.percentage) || 0 : null,
    grade: row.status === 'graded' ? String(row.grade || '') : null,
    correctCount: Number(row.objectiveCorrectCount) || 0,
    incorrectCount: Number(row.objectiveIncorrectCount) || 0,
    unattemptedCount: Number(row.unattemptedCount) || 0,
    answeredCount: Number(row.answeredCount) || 0,
    timeSpent: Number(row.timeSpent) || 0,
  }
}

/** Both callers lock the test and the in-progress attempt before entering.
 * No counter, grade or judge job may be committed independently of the others. */
function finalizeSubmission({
  transaction, assessmentRef, testRef, row, freshTest, questions, answers, submittedMs, isLate, autoSubmitted, expired,
}: {
  transaction: FirebaseFirestore.Transaction
  assessmentRef: FirebaseFirestore.DocumentReference
  testRef: FirebaseFirestore.DocumentReference
  row: FirebaseFirestore.DocumentData
  freshTest: FirebaseFirestore.DocumentData
  questions: ServerQuestion[]
  answers: ServerAnswer[]
  submittedMs: number
  isLate: boolean
  autoSubmitted: boolean
  expired: boolean
}) {
  const studentId = String(row.studentId || '')
  const collegeId = String(row.collegeId || '')
  if (!studentId || !collegeId || collegeId !== freshTest.collegeId || (row.testId || row.assessmentId) !== testRef.id) {
    throw new HttpsError('failed-precondition', 'Attempt linkage is invalid')
  }
  const graded = gradeAssessmentPaper(questions, answers)
  const latePenaltyPercentage = isLate
    ? Math.max(0, Math.min(100, Number(freshTest.lateSubmissionPenalty) || 0))
    : 0
  const startedAt = timestampToDate(row.startedAt)
  const timeSpent = startedAt ? Math.max(0, Math.floor((submittedMs - startedAt.getTime()) / 1000)) : 0
  const totalMarks = Number(row.totalMarks)
    || questions.reduce((sum, question) => sum + question.marks, 0)
  // "Objective" now also means "the sandbox has finished". A coded answer
  // is still pending at this instant, so the attempt stays `submitted` and
  // the code judge finalises it (gradingBreakdown entries are `pending_judge`
  // until then, and every read path is marks-first, so a half-judged paper
  // never reads as a result).
  const fullyObjective = !graded.needsManualGrading && !graded.needsJudge
  const marksBeforePenalty = Math.max(0, graded.autoScore)
  const marksObtained = fullyObjective
    ? Math.round(marksBeforePenalty * (1 - latePenaltyPercentage / 100) * 100) / 100
    : null
  const percentage = marksObtained === null || totalMarks <= 0
    ? null
    : Math.round((marksObtained / totalMarks) * 10_000) / 100
  const finalGrade = percentage === null
    ? null
    : gradeFromPercentageForScheme(
        percentage,
        (row.schemePackSnapshot || freshTest.schemePackSnapshot) as SchemeGradingSnapshot | undefined,
      )
  const status: 'graded' | 'submitted' = fullyObjective ? 'graded' : 'submitted'
  const submittedAt = admin.firestore.FieldValue.serverTimestamp()
  const answerIds = new Set(answers.map((answer) => answer.questionId))
  const pendingManualIds = new Set(
    graded.perQuestion
      .filter((item) => item.status === 'pending_manual')
      .map((item) => item.questionId)
  )
  const manualGradeableMax = questions
    .filter((question) => pendingManualIds.has(question.id))
    .reduce((sum, question) => sum + question.marks, 0)
  // Denormalise the manual questions' text + the student's rendered answer
  // onto the row at submit time: the faculty grading queue then renders
  // without re-reading the paper's question documents on every load
  // (was N question reads per pending test per queue open).
  const answerMap = new Map(answers.map((answer) => [answer.questionId, answer]))
  const manualQuestionSnippets = questions
    .filter((question) => pendingManualIds.has(question.id))
    .map((question) => ({
      questionId: question.id,
      text: String(question.text || '').slice(0, 2000),
      marks: Number(question.marks) || 0,
      answerText: answerText(question, answerMap.get(question.id)).slice(0, 4000),
    }))
  const update: admin.firestore.DocumentData = {
    status,
    answers,
    timeSpent,
    submittedAt,
    updatedAt: submittedAt,
    autoScore: graded.autoScore,
    autoMax: graded.autoMax,
    manualMax: graded.manualMax,
    manualGradeableMax,
    manualQuestionSnippets,
    // Coding questions that are still with the sandbox are NOT manual work;
    // a faculty member is only handed one if the judge could not run it
    // (the worker flips it to `pending_manual` with the reason).
    needsManualGrading: graded.needsManualGrading,
    judgeMax: graded.judgeMax,
    judgeStatus: graded.needsJudge ? 'pending' : 'done',
    schemePackId: String(row.schemePackId || freshTest.schemePackId || ''),
    schemePackCode: String(row.schemePackCode || freshTest.schemePackCode || ''),
    schemePackResolution: String(row.schemePackResolution || freshTest.schemePackResolution || ''),
    objectiveCorrectCount: graded.correctCount,
    objectiveIncorrectCount: graded.incorrectCount,
    unattemptedCount: questions.filter((question) => !answerIds.has(question.id)).length,
    answeredCount: answers.length,
    gradingBreakdown: graded.perQuestion,
    autoSubmitted: autoSubmitted,
    isLateSubmission: isLate,
    latePenaltyPercentage,
  }
  if (fullyObjective && finalGrade) {
    Object.assign(update, {
      marksObtained,
      percentage,
      grade: finalGrade.grade,
      gradePoint: finalGrade.gradePoint,
      gradeMethod: finalGrade.method,
      isPass: finalGrade.grade !== 'F',
      gradedAt: submittedAt,
      gradedBy: expired ? 'server-expiry-grader' : 'server-auto-grader',
    })
  }
  // No separate audit doc: the attempt row itself is the durable record
  // (answers, scores, times, proctor events) — the old studentSubmissions
  // write had no readers, so it was pure write cost.
  transaction.update(assessmentRef, update)
  // The judge job is written in the SAME transaction as the submission: an
  // attempt whose code will never be scored is worse than a submission that
  // failed outright, and the trigger fires on this document's creation.
  if (graded.needsJudge) {
    transaction.create(
      getFirestore(admin.app(), 'default')
        .collection('codingJudgeJobs')
        .doc(codingJudgeJobId(testRef.id, studentId)),
      buildCodingJudgeJob({
        testId: testRef.id,
        studentId,
        collegeId,
        attemptId: assessmentRef.id,
      }),
    )
  }
  transaction.update(testRef, {
    totalSubmitted: admin.firestore.FieldValue.increment(1),
    // Fully objective papers are graded at submission time.
    ...(fullyObjective ? { totalGraded: admin.firestore.FieldValue.increment(1) } : {}),
    updatedAt: submittedAt,
  })
  return { ...update, status }
}

export const submitMyStudentTest = onCall(
  { region: 'asia-south1', memory: '512MiB', timeoutSeconds: 60, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const student = await resolveStudent(uid, request.auth?.token || {})
    const routeId = String(request.data?.testId || request.data?.studentAssessmentId || '')
    const resolved = await resolveOwnTest(routeId, student)
    const questions = await loadTestQuestions(resolved.testId, resolved.test)
    if (questions.length === 0) throw new HttpsError('failed-precondition', 'Test has no questions')
    const answers = sanitizeAnswers(request.data?.answers, questions)
    const assessmentRef = rowRef(resolved.testId, student.id)

    const result = await getFirestore(admin.app(), 'default').runTransaction(async (transaction) => {
      const [attempt, freshTestDoc] = await Promise.all([
        transaction.get(assessmentRef),
        transaction.get(resolved.testRef),
      ])
      const row = attempt.data()
      const freshTest = freshTestDoc.data()
      if (!attempt.exists || row?.studentId !== student.id) {
        throw new HttpsError('failed-precondition', 'Active attempt not found')
      }
      if (!freshTest || !testTargetsStudent(freshTest, student) || row.collegeId !== student.collegeId) {
        throw new HttpsError('permission-denied', 'This test is not assigned to your account')
      }
      if (row.status === 'submitted' || row.status === 'graded') {
        return outcome({ id: attempt.id, ...row })
      }
      if (row.status !== 'in_progress') throw new HttpsError('failed-precondition', 'Attempt is not active')
      if (!freshTestDoc.exists || !freshTest || freshTest.status === 'cancelled') {
        throw new HttpsError('failed-precondition', 'Test is no longer accepting submissions')
      }

      const nowMs = Date.now()
      const attemptEnd = timestampToDate(row.endsAt)
      const scheduleEnd = timestampToDate(freshTest.endDateTime)
      const isLate = Boolean(attemptEnd && nowMs > attemptEnd.getTime() + 120_000)
      if (isLate && (
        freshTest.allowLateSubmission !== true
        || !scheduleEnd
        || nowMs > scheduleEnd.getTime()
      )) {
        throw new HttpsError('deadline-exceeded', 'The submission deadline has passed')
      }
      const update = finalizeSubmission({
        transaction, assessmentRef, testRef: resolved.testRef, row, freshTest, questions, answers,
        submittedMs: nowMs, isLate, autoSubmitted: Boolean(request.data?.autoSubmitted), expired: false,
      })
      return outcome({ id: assessmentRef.id, testId: resolved.testId, ...row, ...update })
    })

    logger.info('[StudentAssessments] Test submitted', {
      uid,
      studentId: student.id,
      testId: resolved.testId,
      status: result.status,
    })
    const releaseAt = timestampToDate(resolved.test.resultPublishDate)
      || timestampToDate(resolved.test.endDateTime)
    const access = candidateAccess(resolved.test, result.status === 'graded', releaseAt)
    return {
      ...result,
      ...(!access.released ? { marksObtained: null, percentage: null, grade: null } : {}),
      ...(!access.stats ? { autoScore: null, correctCount: null, incorrectCount: null } : {}),
    }
  }
)

/**
 * Direct log for severity-high proctor events (fullscreen_exit, auto_submit,
 * fullscreen_denied) — the faculty live view reads these. All other event
 * types are batched into autosave. Cost: 1 attempt read + 1 write.
 */
export const logMyStudentTestEvent = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 15, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const assessmentId = String(request.data?.studentAssessmentId || '')
    const type = String(request.data?.event?.type || '').slice(0, 80)
    const details = request.data?.event?.details
    if (!assessmentId || assessmentId.includes('/') || !type) {
      throw new HttpsError('invalid-argument', 'Attempt and event type are required')
    }
    const serializedDetails = JSON.stringify(details || {})
    if (Buffer.byteLength(serializedDetails, 'utf8') > MAX_PROCTOR_DETAILS_BYTES) {
      throw new HttpsError('invalid-argument', 'Event details are too large')
    }
    const attempt = await getFirestore(admin.app(), 'default').collection('studentAssessments').doc(assessmentId).get()
    const row = attempt.data()
    if (!attempt.exists || !row) {
      throw new HttpsError('permission-denied', 'Active attempt not found')
    }
    await assertAttemptOwnership(uid, request.auth?.token || {}, row)
    await getFirestore(admin.app(), 'default').collection('proctoringLogs').add({
      collegeId: String(row.collegeId || ''),
      testId: String(row.testId || ''),
      studentAssessmentId: assessmentId,
      studentId: String(row.studentId || ''),
      studentUid: uid,
      eventType: type,
      details: JSON.parse(serializedDetails),
      clientOccurredAt: String(request.data?.event?.at || '').slice(0, 40),
      receivedAt: admin.firestore.FieldValue.serverTimestamp(),
    })
    return { success: true }
  }
)

export const getMyStudentTestResult = onCall(
  { region: 'asia-south1', memory: '512MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const student = await resolveStudent(uid, request.auth?.token || {})
    const resolved = await resolveOwnTest(String(request.data?.testId || ''), student)
    const attempt = await rowRef(resolved.testId, student.id).get()
    const row = attempt.data()
    if (!attempt.exists || !['submitted', 'graded'].includes(String(row?.status || ''))) {
      throw new HttpsError('failed-precondition', 'A submitted attempt was not found')
    }
    const questions = await loadTestQuestions(resolved.testId, resolved.test)
    const answers = Array.isArray(row?.answers) ? row.answers as ServerAnswer[] : []
    const answerMap = new Map(answers.map((answer) => [answer.questionId, answer]))
    const publishDate = timestampToDate(resolved.test.resultPublishDate)
    const endDate = timestampToDate(resolved.test.endDateTime)
    const access = candidateAccess(resolved.test, row?.status === 'graded', publishDate || endDate)
    const reviewReleased = access.answers
    if (row?.status === 'graded' && !access.released) {
      throw new HttpsError('failed-precondition', 'Result has been graded but is not released yet')
    }
    // The outcome of every question is derived from the marks each grader
    // actually awarded (`gradingBreakdown`), not from the objective-only
    // counters written at submit time. A paper containing descriptive
    // questions is graded by faculty as "manual_graded + marks", so counting
    // by status label alone reported 0 correct — and therefore 0/0/0 in the
    // overview — on a paper that scored 15/20.
    const paperOutcome = summarizePaperOutcome({
      questions,
      answers,
      gradingBreakdown: Array.isArray(row?.gradingBreakdown) ? row.gradingBreakdown : [],
      applyMarks: row?.status === 'graded',
    })
    const outcomeByQuestion = new Map(paperOutcome.perQuestion.map((item) => [item.questionId, item]))
    // Per-question grading rows, so a coded answer can show WHICH hidden tests
    // passed. `judge` carries pass/fail, time and the student's own output for
    // the cases that failed — never the expected output of a case.
    const breakdownByQuestion = new Map(
      (Array.isArray(row?.gradingBreakdown) ? row.gradingBreakdown : [])
        .map((item: admin.firestore.DocumentData) => [String(item?.questionId || ''), item]),
    )
    const questionResults = questions.map((question) => {
      const answer = answerMap.get(question.id)
      const outcome = outcomeByQuestion.get(question.id)
      return {
        questionId: question.id,
        questionText: question.text,
        questionType: question.type,
        marks: question.marks,
        options: reviewReleased ? question.options.map((option) => option.text) : undefined,
        correctAnswer: reviewReleased ? correctAnswerText(question) : undefined,
        studentAnswer: reviewReleased ? answerText(question, answer) : undefined,
        isCorrect: reviewReleased && outcome?.status === 'correct',
        isAttempted: outcome?.isAttempted ?? Boolean(answerText(question, answer)),
        explanation: access.explanations ? question.explanation : undefined,
        status: outcome?.status || 'unattempted',
        marksObtained: row?.status === 'graded' ? outcome?.marksObtained ?? null : null,
        sectionName: outcome?.sectionName || question.sectionName || 'General',
        ...(question.type === 'coding' && reviewReleased && breakdownByQuestion.get(question.id)?.judge
          ? { coding: breakdownByQuestion.get(question.id)?.judge }
          : {}),
      }
    })
    const sectionScores = paperOutcome.sections.map((section) => ({
      sectionName: section.sectionName,
      total: section.total,
      correct: section.correct,
      partial: section.partial,
      incorrect: section.incorrect,
      unattempted: section.unattempted,
      pending: section.pending,
      score: section.score,
      totalMarks: section.totalMarks,
      correctMarks: section.correctMarks,
      percentage: section.percentage,
      timeTaken: section.timeTaken,
      accuracy: section.accuracy,
    }))
    const totalMarks = Number(row?.totalMarks) || 0
    const marksObtained = row?.status === 'graded' ? Number(row.marksObtained) || 0 : 0
    const storedPassingPercentage = Number(resolved.test.passingPercentage)
    const snapshotPassingPercentage = Number(
      (resolved.test.schemePackSnapshot as SchemeGradingSnapshot | undefined)?.assessmentPassPercentage,
    )
    const legacyPassingMarks = Number(resolved.test.passingMarks)
    const legacyPassingPercentage = totalMarks > 0 && legacyPassingMarks > 0
      ? Math.min(100, Math.round((legacyPassingMarks / totalMarks) * 10_000) / 100)
      : 0
    const passingPercentage = [storedPassingPercentage, snapshotPassingPercentage, legacyPassingPercentage]
      .find((value) => Number.isFinite(value) && value > 0) ?? 40
    return {
      studentAssessmentId: attempt.id,
      assessmentId: resolved.testId,
      title: String(row?.title || resolved.test.title || 'Assessment'),
      subject: String(row?.subject || resolved.test.subject || resolved.test.subjectName || ''),
      totalMarks,
      marksObtained,
      percentage: row?.status === 'graded' ? Number(row.percentage) || 0 : 0,
      grade: row?.status === 'graded' ? String(row.grade || '') : '',
      gradePoint: row?.status === 'graded' ? Number(row.gradePoint) || 0 : 0,
      timeSpent: Number(row?.timeSpent) || 0,
      totalQuestions: questions.length,
      answeredCount: paperOutcome.answeredCount,
      ...(access.stats ? {
        correctCount: paperOutcome.correctCount,
        partialCount: paperOutcome.partialCount,
        incorrectCount: paperOutcome.incorrectCount,
        unattemptedCount: paperOutcome.unattemptedCount,
        pendingCount: paperOutcome.pendingCount,
        correctMarks: paperOutcome.correctMarks,
        awardedMarks: paperOutcome.awardedMarks,
      } : {}),
      statsReleased: access.stats,
      sectionScores: access.stats ? sectionScores : [],
      questionResults: access.answers ? questionResults : access.explanations
        ? questionResults.map(({ questionId, questionText, explanation }) => ({ questionId, questionText, explanation }))
        : [],
      leaderboard: [],
      rank: 0,
      totalStudents: 0,
      facultyFeedback: access.released && row?.facultyFeedback ? String(row.facultyFeedback) : undefined,
      submittedAt: iso(row?.submittedAt),
      gradedAt: iso(row?.gradedAt) || undefined,
      passingPercentage,
      percentile: 0,
      completedAt: iso(row?.submittedAt),
      flaggedCount: answers.filter((answer) => answer.isFlagged).length,
      pendingManualGrading: row?.status !== 'graded',
      autoScore: access.stats ? Number(row?.autoScore) || 0 : undefined,
      autoMax: Number(row?.autoMax) || 0,
      manualPending: Boolean(row?.needsManualGrading),
      reviewReleased,
    }
  }
)

export const listManagedAssessmentTests = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {}, 'assessments')
    requireAssessmentManager(staff, true)
    const requestedCollege = String(request.data?.collegeId || '')
    const collegeId = staff.role === 'superadmin' ? requestedCollege : staff.collegeId
    if (!collegeId) throw new HttpsError('invalid-argument', 'collegeId is required')
    // Every assessment manager (faculty, hod, principal, admin) sees the
    // college-wide list — "My tests" is shared, not creator-only.
    const tests = await readAssessmentPages(getFirestore(admin.app(), 'default').collection('scheduledTests')
      .where('collegeId', '==', collegeId).orderBy('createdAt', 'desc'), (doc) => doc)
    const now = Date.now()
    return {
      complete: true,
      tests: tests.map((test) => {
        const data = test.data()
        const start = timestampToDate(data.startDateTime || data.scheduledAt)
        const end = timestampToDate(data.endDateTime)
        const status = start && end
          ? effectiveManagedAssessmentStatus(String(data.status || ''), start.getTime(), end.getTime(), now)
          : String(data.status || '')
        return {
          id: test.id,
          ...data,
          // Never trust a stale persisted lifecycle label in the staff UI.
          // The scheduled cleanup still heals storage, while this read is
          // immediately correct even if that scheduler has not run/deployed.
          status,
          startDateTime: iso(data.startDateTime),
          endDateTime: iso(data.endDateTime),
          resultPublishDate: iso(data.resultPublishDate) || null,
          createdAt: iso(data.createdAt),
          updatedAt: iso(data.updatedAt),
        }
      }),
    }
  }
)

/**
 * Resolve the questions a paper would actually schedule: embedded `sections`
 * first (the Confirm pipeline stores the reviewed structure there), otherwise
 * the linked question-bank documents, in the paper's own order. Mirrors the
 * resolution order `loadTestQuestions` uses at schedule time, so a "check"
 * and a real schedule can never disagree about which questions are in play.
 */
export async function resolvePaperSchedulableQuestions(paper: admin.firestore.DocumentData): Promise<ServerQuestion[]> {
  let bytes = 0
  const prepare = (data: FirebaseFirestore.DocumentData, id: string, order: number): ServerQuestion => {
    const raw = isPlainObject(data.question) ? data.question : data
    const marks = Number(raw.marks)
    if (!Number.isFinite(marks) || marks <= 0) {
      throw new HttpsError('failed-precondition', `Question ${order} requires positive marks`)
    }
    const question = normalizeQuestion(data, id, order)
    // The section-local order restarts at 1 in each template section.
    question.order = order
    if (data.sectionId) question.sectionId = String(data.sectionId)
    if (data.sectionName) question.sectionName = String(data.sectionName)
    const size = Buffer.byteLength(JSON.stringify(question), 'utf8')
    bytes += size
    if (size > MAX_FROZEN_CHUNK_BYTES || bytes > 8 * 1024 * 1024) {
      throw new HttpsError('failed-precondition', 'The paper is too large to freeze safely. Split the paper or reduce question size.')
    }
    if (question.type !== 'coding') return question
    const rubricId = raw.coding?.rubricId
    if (/^builtin-cse-8[1-5]$/.test(question.questionId || '')) {
      throw new HttpsError('failed-precondition', 'Retired CSE rubric. Duplicate the current diagnostic before scheduling.')
    }
    if (rubricId === undefined) return question
    if (!question.coding || rubricId !== question.questionId || !Object.prototype.hasOwnProperty.call(cseRubrics, rubricId)) {
      throw new HttpsError('failed-precondition', 'Unknown or mismatched coding rubric')
    }
    // The frozen question gets its own copy: future rubric versions must not
    // change a live exam. Neither the student player nor the template has it.
    question.coding.testCases = cseRubrics[rubricId as keyof typeof cseRubrics].map((item) => ({ ...item }))
    return question
  }
  const embedded: ServerQuestion[] = []
  if (Array.isArray(paper.sections)) {
    paper.sections.forEach((section: admin.firestore.DocumentData) => {
      if (!section || (section.questions !== undefined && !Array.isArray(section.questions))) {
        throw new HttpsError('failed-precondition', 'A paper section has invalid questions')
      }
      if (!section.questions) return
      section.questions.forEach((question: admin.firestore.DocumentData) => {
        if (!isPlainObject(question)) throw new HttpsError('failed-precondition', 'Malformed question')
        if (embedded.length >= MAX_QUESTIONS) throw new HttpsError('failed-precondition', `Maximum ${MAX_QUESTIONS} questions`)
        embedded.push(prepare(
          {
            ...question,
            sectionId: question.sectionId || section.id,
            sectionName: question.sectionName || section.name || section.title,
          },
          String(question.id || question.questionId || `q-${embedded.length + 1}`),
          embedded.length + 1
        ))
      })
    })
  }
  if (embedded.length > 0) {
    if (Number(paper.totalQuestions) > 0 && Number(paper.totalQuestions) !== embedded.length) {
      throw new HttpsError('failed-precondition', 'The question count does not match the saved paper. Review and save it again.')
    }
    return embedded
  }

  const questionIds = Array.isArray(paper.linkedQuestionIds)
    ? paper.linkedQuestionIds
    : Array.isArray(paper.questionIds) ? paper.questionIds : []
  if (questionIds.length > MAX_QUESTIONS) throw new HttpsError('failed-precondition', `Maximum ${MAX_QUESTIONS} questions`)
  if (!questionIds.length) return []

  const db = getFirestore(admin.app(), 'default')
  if (questionIds.some((id: unknown) => typeof id !== 'string' || !id || id.includes('/'))) {
    throw new HttpsError('failed-precondition', 'A linked question ID is invalid')
  }
  const refs = questionIds.map((id: unknown) => db.collection('questions').doc(String(id)))
  const out: ServerQuestion[] = []
  for (let i = 0; i < refs.length; i += 100) {
    const docs = await db.getAll(...refs.slice(i, i + 100))
    docs.forEach((snap) => {
      if (!snap.exists || snap.data()?.collegeId !== paper.collegeId) {
        throw new HttpsError('failed-precondition', 'A linked question is missing or belongs to another college')
      }
      out.push(prepare(snap.data() || {}, snap.id, out.length + 1))
    })
  }
  return out
}

/** Approved papers are a college-scoped reusable template, never a consumable record. */
export function isApprovedPaperReusableByCollegeStaff(
  paper: Record<string, unknown>,
  collegeId: string
): boolean {
  if (String(paper.collegeId || '') !== collegeId) return false
  if (['approved', 'published'].includes(String(paper.status || ''))) return true
  // Create Test templates are rules-locked to status='draft'; their own
  // lifecycle is testStatus. A ready template is schedulable like an approved paper.
  return String(paper.docKind || '') === 'test_template' && String(paper.testStatus || '') === 'ready'
}

export const checkPaperScheduling = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {})
    requireAssessmentManager(staff)
    const input = (request.data || {}) as Record<string, unknown>
    const collegeId = staff.role === 'superadmin' ? String(input.collegeId || '') : staff.collegeId
    const paperId = String(input.paperId || '')
    if (!collegeId) throw new HttpsError('invalid-argument', 'collegeId is required')
    if (!paperId || paperId.includes('/')) throw new HttpsError('invalid-argument', 'paperId is required')

    const paperDoc = await getFirestore(admin.app(), 'default').collection('papers').doc(paperId).get()
    const paper = paperDoc.data()
    if (!paperDoc.exists || !paper || paper.collegeId !== collegeId) {
      throw new HttpsError('not-found', 'Paper was not found in this college')
    }
    if (!isApprovedPaperReusableByCollegeStaff(paper as Record<string, unknown>, collegeId)) {
      const isTemplate = String((paper as Record<string, unknown>).docKind || '') === 'test_template'
      throw new HttpsError(
        'failed-precondition',
        isTemplate
          ? 'Test template must be Ready before scheduling'
          : 'Paper must be approved before scheduling',
      )
    }

    // The SAME validator and the SAME resolution order as the schedule-time
    // gate, run read-only — so what the scheduler warns about is exactly
    // what a real schedule would accept, with the same per-question wording.
    freezeDelivery(paper, input)
    const questions = await resolvePaperSchedulableQuestions(paper)
    const issues: string[] = []
    for (const question of questions) {
      const problem = findSchedulingProblem(question)
      if (problem !== null) issues.push(problem)
    }
    return {
      ok: questions.length >= 1 && issues.length === 0,
      questionCount: questions.length,
      issueCount: issues.length,
      firstIssue: issues[0] || null,
      issues: issues.slice(0, 5),
    }
  }
)

export const scheduleAssessmentTest = onCall(
  { region: 'asia-south1', memory: '512MiB', timeoutSeconds: 60, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {})
    requireAssessmentManager(staff)
    const input = (request.data || {}) as Record<string, unknown>
    const collegeId = staff.role === 'superadmin' ? String(input.collegeId || '') : staff.collegeId
    const title = String(input.title || '').trim()
    const paperId = String(input.paperId || '')
    const start = parseRequiredDate(input.startDateTime || input.scheduledAt, 'startDateTime')
    const end = parseRequiredDate(input.endDateTime, 'endDateTime')
    const duration = Number(input.durationMinutes || input.duration)
    if (!collegeId || title.length < 2 || title.length > 200 || !paperId || paperId.includes('/')) {
      throw new HttpsError('invalid-argument', 'College, title, and paper are required')
    }
    if (end <= start || end.getTime() <= Date.now()) {
      throw new HttpsError('invalid-argument', 'Test end time must be in the future and after start time')
    }
    if (
      !Number.isInteger(duration)
      || duration < 1
      || duration > 480
      || duration * 60_000 > end.getTime() - start.getTime()
    ) {
      throw new HttpsError('invalid-argument', 'Duration must be 1–480 minutes and fit inside the test window')
    }

    const db = getFirestore(admin.app(), 'default')
    const paperDoc = await db.collection('papers').doc(paperId).get()
    const paper = paperDoc.data()
    if (!paperDoc.exists || !paper || paper.collegeId !== collegeId) {
      throw new HttpsError('not-found', 'Paper was not found in this college')
    }
    if (!isApprovedPaperReusableByCollegeStaff(paper, collegeId)) {
      const isTemplate = String(paper.docKind || '') === 'test_template'
      throw new HttpsError(
        'failed-precondition',
        isTemplate
          ? 'Test template must be Ready before scheduling'
          : 'Paper must be approved before scheduling',
      )
    }
    // Do not restrict by `createdBy`: approval promotes the paper into the
    // college's reusable paper library. Every schedule freezes its own question
    // snapshot below, so using it for another department/test cannot mutate or
    // consume the source paper.

    const testRef = db.collection('scheduledTests').doc()
    const questions = await resolvePaperSchedulableQuestions(paper)
    if (questions.length < 1 || questions.length > MAX_QUESTIONS) {
      throw new HttpsError('failed-precondition', `Paper must contain between 1 and ${MAX_QUESTIONS} questions`)
    }
    // The schedulable set is the SAME one the paper pipeline's Confirm uses
    // (functions/src/questionTypes.ts), and the message now names the exact
    // defect instead of the old blanket "incomplete or unsupported" text that
    // left faculty guessing which question and why.
    let problemMessage: string | null = null
    for (const question of questions) {
      const problem = findSchedulingProblem(question)
      if (problem !== null) {
        problemMessage = problem
        break
      }
    }
    if (problemMessage) {
      throw new HttpsError('failed-precondition', problemMessage)
    }
    const audience = scheduleAudience(input, paper)
    const { targetSections, targetStudents } = audience
    for (let offset = 0; offset < targetStudents.length; offset += 100) {
      const refs = targetStudents.slice(offset, offset + 100).map((id) => db.collection('students').doc(id))
      const selected = await db.getAll(...refs)
      if (selected.some((doc) => !doc.exists || doc.data()?.collegeId !== collegeId)) {
        throw new HttpsError('invalid-argument', 'Select only current student records in this college')
      }
    }
    const totalMarks = questions.reduce((sum, question) => sum + question.marks, 0)
    const uniqueTargetValue = (key: 'program' | 'branch' | 'batch'): string => {
      const distinct = new Map<string, string>()
      for (const target of targetSections) {
        const value = String(target[key] || '').trim().replace(/\s+/g, ' ')
        if (value) distinct.set(value.toLocaleLowerCase(), distinct.get(value.toLocaleLowerCase()) || value)
      }
      return distinct.size === 1 ? [...distinct.values()][0] : ''
    }
    const hasInputScope = (key: string) => Object.prototype.hasOwnProperty.call(input, key)
    const program = String(
      input.programId
      || input.program
      || uniqueTargetValue('program')
      || (hasInputScope('programId') || hasInputScope('program')
        ? ''
        : paper.programId || paper.program || paper.programName || ''),
    ).trim().slice(0, 100)
    const branch = String(
      input.branch
      || uniqueTargetValue('branch')
      || (hasInputScope('branch') ? '' : paper.branch || ''),
    ).trim().slice(0, 100)
    const admissionBatch = String(
      input.batch
      || uniqueTargetValue('batch')
      || (hasInputScope('batch') ? '' : paper.batch || ''),
    ).trim().slice(0, 80)
    const courseType = String(input.courseType || paper.courseType || 'theory').trim().slice(0, 50) || 'theory'
    const schemePack = await resolveSchemePackForCollege(collegeId, {
      programId: program,
      branchId: branch,
      admissionBatch,
    })
    const schemeGradeSnapshot: SchemeGradingSnapshot = {
      ...(Array.isArray(schemePack.gradeTable) ? { gradeTable: schemePack.gradeTable } : {}),
      ...(schemePack.passCriteria ? { passCriteria: schemePack.passCriteria } : {}),
      ...(schemePack.engineering?.grading
        ? { engineering: { grading: schemePack.engineering.grading } }
        : {}),
    }
    const schemeCourseType = schemePack.engineering?.courseTypes?.[courseType]
      ?? schemePack.engineering?.courseTypes?._default
      ?? {
        internal: schemePack.internalAssessment?.totalMarks ?? 0,
        external: schemePack.semesterEndExam?.defaultMaxMarks ?? 0,
      }
    const rawSchemePassPercentage = Number(schemePack.passCriteria?.aggregatePassPercentage ?? 40)
    const schemePassPercentage = Number.isFinite(rawSchemePassPercentage) ? rawSchemePassPercentage : 40
    const schemePassMarks = Math.ceil(totalMarks * schemePassPercentage / 100)
    const configuredPassingMarks = Number(paper.passingMarks)
    const passingMarks = Math.max(
      schemePassMarks,
      Number.isFinite(configuredPassingMarks) && configuredPassingMarks > 0 ? configuredPassingMarks : 0,
    )
    const assessmentPassPercentage = totalMarks > 0
      ? Math.max(schemePassPercentage, Math.round((passingMarks / totalMarks) * 10_000) / 100)
      : schemePassPercentage
    schemeGradeSnapshot.assessmentPassPercentage = assessmentPassPercentage
    const delivery = freezeDelivery(paper, input)
    const earliest = delivery.candidateReport.when === 'immediately' ? start : end
    const resultPublishDate = input.resultPublishDate
      ? parseRequiredDate(input.resultPublishDate, 'resultPublishDate')
      : earliest
    if (resultPublishDate < earliest) {
      throw new HttpsError('invalid-argument', 'Result publication is earlier than the author’s release policy')
    }

    const batch = db.batch()
    batch.create(testRef, {
      title,
      description: String(input.description || input.instructions || '').slice(0, 10_000),
      ...delivery,
      paperId,
      subject: String(input.subject || input.subjectName || paper.subject || ''),
      subjectName: String(input.subjectName || input.subject || paper.subject || ''),
      subjectId: String(input.subjectId || paper.subjectId || ''),
      collegeId,
      schemePackId: schemePack.id,
      schemePackCode: schemePack.code,
      schemePackResolution: schemePack.resolution,
      schemePackSnapshot: {
        ...schemeGradeSnapshot,
        id: schemePack.id,
        code: schemePack.code,
        resolution: schemePack.resolution,
        courseType,
        courseWeightage: schemeCourseType,
      },
      facultyId: uid,
      facultyName: staff.name,
      // These are report labels only. The frozen audience controls access.
      program,
      branch,
      batch: admissionBatch,
      courseType,
      startDateTime: admin.firestore.Timestamp.fromDate(start),
      scheduledAt: admin.firestore.Timestamp.fromDate(start),
      endDateTime: admin.firestore.Timestamp.fromDate(end),
      duration,
      durationMinutes: duration,
      ...audience,
      allowLateSubmission: Boolean(input.allowLateSubmission),
      lateSubmissionPenalty: Math.max(0, Math.min(100, Number(input.lateSubmissionPenalty) || 0)),
      enableProctoring: Boolean(input.enableProctoring),
      requireFaceVerification: Boolean(input.requireFaceVerification),
      resultPublishDate: admin.firestore.Timestamp.fromDate(resultPublishDate),
      showResultImmediately: delivery.candidateReport.enabled && delivery.candidateReport.when === 'immediately' && !input.resultPublishDate,
      passingMarks,
      passingPercentage: assessmentPassPercentage,
      totalMarks,
      totalQuestions: questions.length,
      // Freeze the section structure at schedule time so the completion
      // report can compute section-wise student scores without ever
      // re-reading the question documents.
      sections: [...new Map(
        questions
          .filter((question) => question.sectionId)
          .map((question) => [
            String(question.sectionId),
            { id: String(question.sectionId), name: String(question.sectionName || question.sectionId || '') },
          ])
      ).values()].map((section, index) => {
        const members = questions.filter((question) => String(question.sectionId) === section.id)
        return { ...section, order: index + 1, questionCount: members.length, totalMarks: members.reduce((sum, question) => sum + (question.marks || 0), 0) }
      }),
      questionSections: questions.map((question, index) => ({
        id: `q-${String(index + 1).padStart(4, '0')}`,
        sectionId: String(question.sectionId || ''),
        sectionName: String(question.sectionName || ''),
      })),
      status: 'scheduled',
      totalRegistered: 0,
      totalStarted: 0,
      totalSubmitted: 0,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })
    questions.forEach((question, index) => {
      const questionRef = testRef.collection('assessmentQuestions').doc(`q-${String(index + 1).padStart(4, '0')}`)
      batch.create(questionRef, { ...question, id: questionRef.id, order: index + 1 })
    })
    await batch.commit()
    logger.info('[StudentAssessments] Test scheduled', {
      testId: testRef.id,
      paperId,
      collegeId,
      facultyId: uid,
      questionCount: questions.length,
    })
    return { id: testRef.id, status: 'scheduled' }
  }
)

export const publishAssessmentTest = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {})
    requireAssessmentManager(staff)
    const testId = String(request.data?.testId || '')
    if (!testId || testId.includes('/')) throw new HttpsError('invalid-argument', 'A valid testId is required')
    const testRef = getFirestore(admin.app(), 'default').collection('scheduledTests').doc(testId)
    const testDoc = await testRef.get()
    const test = testDoc.data()
    if (!testDoc.exists || !test) throw new HttpsError('not-found', 'Test not found')
    if (staff.role !== 'superadmin' && test.collegeId !== staff.collegeId) {
      throw new HttpsError('permission-denied', 'Test belongs to another college')
    }
    if (staff.role === 'faculty' && test.facultyId !== uid) {
      throw new HttpsError('permission-denied', 'Faculty may publish only their own tests')
    }
    if (String(test.status) !== 'scheduled') throw new HttpsError('failed-precondition', 'Only scheduled tests can be published')
    const end = timestampToDate(test.endDateTime)
    if (!end || end.getTime() <= Date.now()) throw new HttpsError('failed-precondition', 'Test window has already ended')
    const questions = await testRef.collection('assessmentQuestions').select('questionId').limit(MAX_QUESTIONS + 1).get()
    if (questions.size > MAX_QUESTIONS || (test.totalQuestions && test.totalQuestions !== questions.size)
      || questions.docs.some((question) => /^builtin-cse-8[1-5]$/.test(question.data().questionId))) {
      throw new HttpsError('failed-precondition', 'Incomplete or retired snapshot. Schedule from an updated paper instead.')
    }
    if (questions.empty) throw new HttpsError('failed-precondition', 'Test has no frozen question snapshot')
    await testRef.update({
      status: 'published',
      publishedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })
    return { success: true }
  }
)

/** Manual release is separate from publishing the test itself. */
export const releaseAssessmentResults = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {})
    requireAssessmentManager(staff)
    const id = String(request.data?.testId || '')
    if (!id || id.includes('/')) throw new HttpsError('invalid-argument', 'Invalid test ID')
    const db = getFirestore(admin.app(), 'default')
    const ref = db.collection('scheduledTests').doc(id)
    return db.runTransaction(async (transaction) => {
      const test = (await transaction.get(ref)).data()
      if (!test || (staff.role !== 'superadmin' && test.collegeId !== staff.collegeId)
        || (staff.role === 'faculty' && test.facultyId !== uid)) {
        throw new HttpsError('permission-denied', 'You cannot release this test')
      }
      const earliest = timestampToDate(test.resultPublishDate || test.endDateTime)
      if (test.candidateReport?.when !== 'manual' || !test.candidateReport.enabled
        || !VISIBLE_TEST_STATUSES.includes(test.status) || !earliest || Date.now() < earliest.getTime()) {
        throw new HttpsError('failed-precondition', 'This test is not due for manual release')
      }
      if (!test.resultsReleasedAt) transaction.update(ref, {
        resultsReleasedAt: admin.firestore.FieldValue.serverTimestamp(), resultsReleasedBy: uid,
      })
      return { success: true }
    })
  }
)

export const cancelAssessmentTest = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {})
    requireAssessmentManager(staff)
    const testId = String(request.data?.testId || '')
    const reason = String(request.data?.reason || '').trim()
    if (!testId || testId.includes('/') || reason.length < 3 || reason.length > 1000) {
      throw new HttpsError('invalid-argument', 'A valid test and cancellation reason are required')
    }
    const testRef = getFirestore(admin.app(), 'default').collection('scheduledTests').doc(testId)
    const testDoc = await testRef.get()
    const test = testDoc.data()
    if (!testDoc.exists || !test) throw new HttpsError('not-found', 'Test not found')
    if (staff.role !== 'superadmin' && test.collegeId !== staff.collegeId) {
      throw new HttpsError('permission-denied', 'Test belongs to another college')
    }
    if (staff.role === 'faculty' && test.facultyId !== uid) {
      throw new HttpsError('permission-denied', 'Faculty may cancel only their own tests')
    }
    if (['completed', 'cancelled'].includes(String(test.status))) {
      throw new HttpsError('failed-precondition', 'Test can no longer be cancelled')
    }
    await testRef.update({
      status: 'cancelled',
      cancellationReason: reason,
      cancelledBy: uid,
      cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })
    return { success: true }
  }
)

export const gradeStudentAssessmentSubmission = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {}, 'grading')
    requireAssessmentManager(staff)
    const assessmentId = String(request.data?.studentAssessmentId || '')
    const requestedManualScore = request.data?.manualScore === undefined
      ? null
      : Number(request.data.manualScore)
    const requestedFinalMarks = request.data?.marksObtained === undefined
      ? null
      : Number(request.data.marksObtained)
    const feedback = String(request.data?.feedback || '').trim()
    // Optional per-question manual marks (from the grading queue's
    // per-question quick-mark UI). The sum must equal the manual total;
    // per-question caps are validated against the denormalised snippets
    // when the row carries them.
    const rawManualMarks: Array<Record<string, unknown>> | null = Array.isArray(request.data?.manualMarks)
      ? (request.data.manualMarks as Array<Record<string, unknown>>)
      : null
    const manualMarks = rawManualMarks
      ? rawManualMarks
          .filter((entry) => Boolean(entry) && typeof entry === 'object')
          .map((entry) => ({
            questionId: String(entry.questionId || ''),
            marks: Number(entry.marks),
          }))
          .filter((entry) => entry.questionId.length > 0 && Number.isFinite(entry.marks) && entry.marks >= 0)
      : null
    if (manualMarks !== null && (manualMarks.length === 0 || manualMarks.length > 400 || manualMarks.length !== rawManualMarks?.length
      || new Set(manualMarks.map((mark) => mark.questionId)).size !== manualMarks.length)) {
      throw new HttpsError('invalid-argument', 'Per-question marks list is invalid')
    }
    if (
      !assessmentId
      || assessmentId.includes('/')
      || (requestedManualScore === null && requestedFinalMarks === null)
      || (requestedManualScore !== null && !Number.isFinite(requestedManualScore))
      || (requestedFinalMarks !== null && !Number.isFinite(requestedFinalMarks))
      || feedback.length > 5000
    ) {
      throw new HttpsError('invalid-argument', 'Attempt, score, or feedback is invalid')
    }
    const db = getFirestore(admin.app(), 'default')
    const assessmentRef = db.collection('studentAssessments').doc(assessmentId)
    const result = await db.runTransaction(async (transaction) => {
      const assessmentDoc = await transaction.get(assessmentRef)
      const row = assessmentDoc.data()
      if (!assessmentDoc.exists || !row) throw new HttpsError('not-found', 'Student assessment not found')
      if (staff.role !== 'superadmin' && row.collegeId !== staff.collegeId) {
        throw new HttpsError('permission-denied', 'Attempt belongs to another college')
      }
      if (row.judgeStatus === 'pending' || row.gradingBreakdown?.some((q: { status?: string }) => q.status === 'pending_judge')) {
        throw new HttpsError('failed-precondition', 'Wait for coding evaluation before assigning final marks')
      }
      if (row.status !== 'submitted' || !row.needsManualGrading) {
        throw new HttpsError('failed-precondition', 'Attempt is not awaiting manual grading')
      }
      const testRef = db.collection('scheduledTests').doc(String(row.testId || row.assessmentId || ''))
      const testDoc = await transaction.get(testRef)
      const test = testDoc.data()
      if (!testDoc.exists || !test || test.collegeId !== row.collegeId) throw new HttpsError('failed-precondition', 'Scheduled test not found')
      if (staff.role === 'faculty' && test.facultyId !== uid) {
        throw new HttpsError('permission-denied', 'Faculty may grade only their own tests')
      }
      const manualMax = row.manualGradeableMax === undefined
        ? Number(row.manualMax) || 0
        : Number(row.manualGradeableMax) || 0
      const totalMarks = Number(row.totalMarks) || Number(test.totalMarks) || 0
      const autoScore = Number(row.autoScore) || 0
      const penalty = Math.max(0, Math.min(100, Number(row.latePenaltyPercentage) || 0))
      const penaltyFactor = 1 - penalty / 100
      const manualScore = requestedManualScore !== null
        ? requestedManualScore
        : (penaltyFactor > 0 ? Number(requestedFinalMarks) / penaltyFactor : 0) - autoScore
      if (manualScore < 0 || manualScore > manualMax) {
        throw new HttpsError('invalid-argument', `Final score is inconsistent with the objective score; manual component must be between 0 and ${manualMax}`)
      }
      let manualMarksByQuestion: Map<string, number> | null = null
      if (manualMarks !== null) {
        const perQuestionMax = new Map<string, number>()
        if (Array.isArray(row.manualQuestionSnippets)) {
          for (const snippet of row.manualQuestionSnippets) {
            perQuestionMax.set(String(snippet.questionId || ''), Number(snippet.marks) || 0)
          }
        }
        const sum = manualMarks.reduce((acc, entry) => acc + entry.marks, 0)
        if (Math.abs(sum - manualScore) > 0.01) {
          throw new HttpsError('invalid-argument', 'Per-question marks do not add up to the manual total')
        }
        if (perQuestionMax.size > 0) {
          for (const entry of manualMarks) {
            const max = perQuestionMax.get(entry.questionId)
            if (max !== undefined && entry.marks > max + 0.001) {
              throw new HttpsError('invalid-argument', `Marks for one question exceed its maximum of ${max}`)
            }
          }
        }
        manualMarksByQuestion = new Map(manualMarks.map((entry) => [entry.questionId, entry.marks]))
      }
      const rawMarks = Math.max(0, autoScore + manualScore)
      const marksObtained = Math.round(rawMarks * penaltyFactor * 100) / 100
      const percentage = totalMarks > 0
        ? Math.round((Math.min(marksObtained, totalMarks) / totalMarks) * 10_000) / 100
        : 0
      const derived = gradeFromPercentageForScheme(
        percentage,
        (row.schemePackSnapshot || test.schemePackSnapshot) as SchemeGradingSnapshot | undefined,
      )
      transaction.update(assessmentRef, {
        status: 'graded',
        manualScore,
        marksObtained,
        percentage,
        grade: derived.grade,
        gradePoint: derived.gradePoint,
        gradeMethod: derived.method,
        isPass: derived.grade !== 'F',
        schemePackId: String(row.schemePackId || test.schemePackId || ''),
        schemePackCode: String(row.schemePackCode || test.schemePackCode || ''),
        schemePackResolution: String(row.schemePackResolution || test.schemePackResolution || ''),
        facultyFeedback: feedback,
        gradingBreakdown: Array.isArray(row.gradingBreakdown)
          ? row.gradingBreakdown.map((item: admin.firestore.DocumentData) => {
              if (item.status !== 'pending_manual') return item
              const manualMarksValue = manualMarksByQuestion
                ? manualMarksByQuestion.get(String(item.questionId)) ?? 0
                : null
              return { ...item, status: 'manual_graded', marksObtained: manualMarksValue }
            })
          : [],
        needsManualGrading: false,
        gradedAt: admin.firestore.FieldValue.serverTimestamp(),
        gradedBy: uid,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      })
      // Keep the faculty list's "graded" counter current (self-maintained,
      // no extra reads anywhere else).
      transaction.update(testRef, {
        totalGraded: admin.firestore.FieldValue.increment(1),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      })
      return { marksObtained, percentage, grade: derived.grade, gradePoint: derived.gradePoint }
    })
    return { success: true, ...result }
  }
)

export const listPendingAssessmentSubmissions = onCall(
  { region: 'asia-south1', memory: '512MiB', timeoutSeconds: 60, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {}, 'grading')
    requireAssessmentManager(staff, true)
    const requestedCollege = String(request.data?.collegeId || '')
    const collegeId = staff.role === 'superadmin' ? requestedCollege : staff.collegeId
    if (!collegeId) throw new HttpsError('invalid-argument', 'collegeId is required')
    const db = getFirestore(admin.app(), 'default')
    const submitted = await readAssessmentPages(db.collection('studentAssessments')
      .where('collegeId', '==', collegeId).where('status', '==', 'submitted'), (doc) => doc)
    const candidates = submitted.filter((attempt) => {
      const row = attempt.data()
      return row.needsManualGrading === true && row.judgeStatus !== 'pending'
    })
    const testIds = [...new Set(candidates.map((attempt) => String(attempt.data().testId || ''))
      .filter((id) => id && !id.includes('/')))]
    const tests = new Map<string, FirebaseFirestore.DocumentData>()
    for (let i = 0; i < testIds.length; i += 100) {
      const docs = await db.getAll(...testIds.slice(i, i + 100).map((id) => db.collection('scheduledTests').doc(id)))
      for (const doc of docs) {
        const test = doc.data()
        if (test && test.collegeId === collegeId) tests.set(doc.id, test)
      }
    }
    const visibleCandidates = candidates.filter((attempt) => {
      const test = tests.get(String(attempt.data().testId || ''))
      return test && (staff.role !== 'faculty' || test.facultyId === uid)
    })
    // New rows carry denormalised manual-question snippets (question text +
    // rendered answer) written at submit time, so their tests need NO question
    // reads. Only tests with legacy rows (submitted before snippets existed)
    // pay the old question-document reads.
    const legacyTestIds = new Set(
      visibleCandidates
        .filter((attempt) => !Array.isArray(attempt.data().manualQuestionSnippets))
        .map((attempt) => String(attempt.data().testId || ''))
        .filter(Boolean)
    )
    const questionCache = new Map<string, ServerQuestion[]>()
    await Promise.all([...legacyTestIds].map(async (testId) => {
      const test = tests.get(testId)
      if (test) questionCache.set(testId, await loadTestQuestions(testId, test))
    }))

    return {
      submissions: visibleCandidates.map((attempt) => {
        const row = attempt.data()
        const testId = String(row.testId || '')
        const snippets = Array.isArray(row.manualQuestionSnippets) && row.manualQuestionSnippets.length > 0
          ? row.manualQuestionSnippets as Array<{ questionId?: unknown; text?: unknown; marks?: unknown; answerText?: unknown }>
          : null
        const questions = questionCache.get(testId) || []
        const answers = new Map(
          (Array.isArray(row.answers) ? row.answers : [])
            .map((answer: ServerAnswer) => [answer.questionId, answer])
        )
        const manualIds = new Set(
          (Array.isArray(row.gradingBreakdown) ? row.gradingBreakdown : [])
            .filter((item: admin.firestore.DocumentData) => item.isObjective === false)
            .map((item: admin.firestore.DocumentData) => String(item.questionId))
        )
        return {
          id: attempt.id,
          testId,
          title: String(row.title || tests.get(testId)?.title || 'Assessment'),
          subject: String(row.subject || tests.get(testId)?.subject || ''),
          studentId: String(row.studentId || ''),
          studentName: String(row.studentName || ''),
          regNo: String(row.regNo || ''),
          autoScore: Number(row.autoScore) || 0,
          autoMax: Number(row.autoMax) || 0,
          manualMax: row.manualGradeableMax === undefined
            ? Number(row.manualMax) || 0
            : Number(row.manualGradeableMax) || 0,
          manualPaperMax: Number(row.manualMax) || 0,
          totalMarks: Number(row.totalMarks) || 0,
          submittedAt: iso(row.submittedAt),
          isLateSubmission: Boolean(row.isLateSubmission),
          latePenaltyPercentage: Number(row.latePenaltyPercentage) || 0,
          responses: snippets
            ? snippets.map((snippet) => ({
                questionId: String(snippet.questionId || ''),
                questionText: String(snippet.text || ''),
                type: 'manual',
                marks: Number(snippet.marks) || 0,
                answer: String(snippet.answerText || ''),
              }))
            : questions
              .filter((question) => manualIds.has(question.id))
              .map((question) => ({
                questionId: question.id,
                questionText: question.text,
                type: question.type,
                marks: question.marks,
                answer: answerText(question, answers.get(question.id)),
              })),
          aiSuggestion: (row.aiGradingSuggestion as Record<string, unknown> | undefined) || null,
        }
      }),
    }
  }
)

/**
 * Faculty test report: summary aggregates + per-student outcomes for one
 * scheduled test. One indexed query over the attempt rows (deterministic doc
 * ids, testId filter) with field selection keeps it cheap even for large
 * batches. All report totals are computed from attempts, never written back on read.
 */
export const getAssessmentTestReport = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {}, 'reports')
    requireAssessmentManager(staff, true)
    const testId = String(request.data?.testId || '')
    if (!testId) throw new HttpsError('invalid-argument', 'testId is required')
    const db = getFirestore(admin.app(), 'default')
    const testRef = db.collection('scheduledTests').doc(testId)
    const testDoc = await testRef.get()
    const test = testDoc.data()
    if (!testDoc.exists || !test) throw new HttpsError('not-found', 'Scheduled test not found')
    // Any assessment manager of the test's college may open the report
    // (faculty, hod, principal, admin; superadmin for any college).
    if (staff.role !== 'superadmin' && test.collegeId !== staff.collegeId) {
      throw new HttpsError('permission-denied', 'Test belongs to another college')
    }

    // Section-wise scores: the test document froze the section structure at
    // schedule time (sections + questionSections), so this is pure in-memory
    // aggregation over the gradingBreakdown already read — no extra queries.
    const sectionOrder: string[] = []
    const sectionNames = new Map<string, string>()
    const sectionMaxMarks = new Map<string, number>()
    if (Array.isArray(test.sections)) {
      for (const section of test.sections) {
        const id = String(section.id || '')
        if (!id || sectionNames.has(id)) continue
        sectionNames.set(id, String(section.name || id))
        sectionMaxMarks.set(id, Number(section.totalMarks) || 0)
        sectionOrder.push(id)
      }
    }
    const questionToSection = new Map<string, string>()
    if (Array.isArray(test.questionSections)) {
      for (const entry of test.questionSections) {
        const id = String(entry.id || '')
        const sectionId = String(entry.sectionId || '')
        if (id && sectionId) questionToSection.set(id, sectionId)
      }
    }
    const round2 = (value: number) => Math.round(value * 100) / 100
    const studentSectionScores = (row: Record<string, unknown>): Array<{ sectionId: string; sectionName: string; score: number; max: number }> | null => {
      if (!Array.isArray(row.gradingBreakdown) || sectionOrder.length === 0) return null
      const scoreBySection = new Map<string, number>()
      for (const item of row.gradingBreakdown as Array<Record<string, unknown>>) {
        const sectionId = questionToSection.get(String(item.questionId || ''))
        if (!sectionId) continue
        scoreBySection.set(sectionId, (scoreBySection.get(sectionId) || 0) + (typeof item.marksObtained === 'number' ? item.marksObtained : 0))
      }
      return sectionOrder
        .filter((sectionId) => scoreBySection.has(sectionId))
        .map((sectionId) => ({
          sectionId,
          sectionName: sectionNames.get(sectionId) || sectionId,
          score: round2(scoreBySection.get(sectionId) || 0),
          max: sectionMaxMarks.get(sectionId) || 0,
        }))
    }

    const rows = await readAssessmentPages(db.collection('studentAssessments')
      .where('testId', '==', testId)
      .where('collegeId', '==', test.collegeId)
      .select(
        'studentId', 'studentName', 'regNo', 'status',
        'totalMarks', 'autoScore', 'autoMax', 'manualMax', 'manualScore',
        'marksObtained', 'percentage', 'grade', 'timeSpent',
        'submittedAt', 'gradedAt', 'isLateSubmission', 'latePenaltyPercentage',
        'autoSubmitted', 'needsManualGrading',
        'branch', 'section', 'semester', 'batch', 'gradingBreakdown', 'proctorEvents'
      ), (doc): FirebaseFirestore.DocumentData => {
        // Reduce evidence to the bounded reporting shape before fetching the
        // next page. Never send source code, raw event details or answer keys.
        const row = doc.data()
        const { gradingBreakdown, proctorEvents, ...compact } = row
        return {
          ...compact,
          integrity: summarizeIntegrity(proctorEvents, {
            scoredFullMarks: scoredFullMarks(row), autoSubmitted: row.autoSubmitted === true,
          }),
          sectionScores: studentSectionScores({ gradingBreakdown }),
        }
      })

    let submitted = 0
    let graded = 0
    let pendingManual = 0
    let inProgress = 0
    let notStarted = 0
    let lateSubmissions = 0
    let autoSubmittedCount = 0
    const percentages: number[] = []
    const marksObtainedList: number[] = []
    rows.forEach((row) => {
      const status = String(row.status || 'not_started')
      if (status === 'submitted' || status === 'graded') {
        submitted += 1
        if (row.isLateSubmission === true) lateSubmissions += 1
        if (row.autoSubmitted === true) autoSubmittedCount += 1
        if (typeof row.marksObtained === 'number') marksObtainedList.push(row.marksObtained)
        if (status === 'graded') {
          graded += 1
          if (typeof row.percentage === 'number') percentages.push(row.percentage)
        } else if (row.needsManualGrading === true) {
          pendingManual += 1
        }
      } else if (status === 'in_progress') {
        inProgress += 1
      } else {
        notStarted += 1
      }
    })
    const round1 = (value: number) => Math.round(value * 10) / 10
    const avgPercentage = percentages.length > 0 ? round1(percentages.reduce((a, b) => a + b, 0) / percentages.length) : null
    const maxPercentage = percentages.length > 0 ? round1(Math.max(...percentages)) : null
    const minPercentage = percentages.length > 0 ? round1(Math.min(...percentages)) : null
    const avgMarksObtained = marksObtainedList.length > 0 ? round1(marksObtainedList.reduce((a, b) => a + b, 0) / marksObtainedList.length) : null

    // Report reads never mutate counters. Derive totals from the full projection.
    return {
      complete: true,
      test: {
        id: testId,
        title: String(test.title || ''),
        subject: String(test.subject || ''),
        facultyId: String(test.facultyId || ''),
        facultyName: String(test.facultyName || ''),
        branch: String(test.branch || ''),
        batch: String(test.batch || ''),
        status: String(test.status || 'scheduled'),
        startDateTime: iso(test.startDateTime),
        endDateTime: iso(test.endDateTime),
        resultPublishDate: iso(test.resultPublishDate) || null,
        totalQuestions: Number(test.totalQuestions) || 0,
        totalMarks: Number(test.totalMarks) || 0,
        enableProctoring: Boolean(test.enableProctoring),
        maxTabSwitches: Number(test.maxTabSwitches) || 0,
        shuffleQuestions: test.shuffleQuestions === true,
        shuffleOptions: test.shuffleOptions === true,
        shuffleSections: test.shuffleSections === true,
        totalRegistered: Number(test.totalRegistered) || 0,
        totalStarted: Number(test.totalStarted) || 0,
        totalSubmitted: submitted,
        totalGraded: graded,
        sections: Array.isArray(test.sections)
          ? (test.sections as Array<Record<string, unknown>>).map((section) => ({
              id: String(section.id || ''),
              name: String(section.name || ''),
              questionCount: Number(section.questionCount) || 0,
              totalMarks: Number(section.totalMarks) || 0,
            }))
          : [],
      },
      summary: {
        totalScheduled: Number(test.totalRegistered) || 0,
        submitted,
        graded,
        pendingManual,
        inProgress,
        notStarted,
        lateSubmissions,
        autoSubmittedCount,
        avgPercentage,
        maxPercentage,
        minPercentage,
        avgMarksObtained,
      },
      students: rows.map((row) => ({
        studentId: String(row.studentId || ''),
        studentName: String(row.studentName || 'Student'),
        regNo: String(row.regNo || ''),
        status: String(row.status || 'not_started'),
        branch: String(row.branch || ''),
        section: String(row.section || ''),
        semester: Number(row.semester) || 0,
        batch: String(row.batch || ''),
        totalMarks: Number(row.totalMarks) || 0,
        autoScore: row.autoScore === undefined ? null : Number(row.autoScore) || 0,
        marksObtained: row.marksObtained === undefined || row.marksObtained === null ? null : Number(row.marksObtained),
        percentage: row.percentage === undefined || row.percentage === null ? null : Number(row.percentage),
        grade: row.grade === undefined || row.grade === null ? null : String(row.grade),
        timeSpent: row.timeSpent === undefined ? null : Number(row.timeSpent) || 0,
        submittedAt: row.submittedAt === undefined || row.submittedAt === null ? null : iso(row.submittedAt),
        integrity: row.integrity,
        isLateSubmission: row.isLateSubmission === true,
        latePenaltyPercentage: Number(row.latePenaltyPercentage) || 0,
        autoSubmitted: row.autoSubmitted === true,
        needsManualGrading: row.needsManualGrading === true,
        sectionScores: row.sectionScores,
      })),
    }
  }
)

async function finalizeExpiredAttempt(
  attemptDoc: FirebaseFirestore.QueryDocumentSnapshot
): Promise<'submitted' | 'graded' | 'skipped'> {
  const db = getFirestore(admin.app(), 'default')
  const initialRow = attemptDoc.data()
  const testId = String(initialRow.testId || initialRow.assessmentId || '')
  if (!testId) return 'skipped'
  const testRef = db.collection('scheduledTests').doc(testId)
  const testDoc = await testRef.get()
  const test = testDoc.data()
  if (!testDoc.exists || !test || test.status === 'cancelled') return 'skipped'
  const questions = await loadTestQuestions(testId, test)
  if (questions.length === 0) return 'skipped'

  return db.runTransaction(async (transaction) => {
    const [freshAttemptDoc, freshTestDoc] = await Promise.all([
      transaction.get(attemptDoc.ref),
      transaction.get(testRef),
    ])
    const row = freshAttemptDoc.data()
    const freshTest = freshTestDoc.data()
    const autoSubmitAt = timestampToDate(row?.autoSubmitAt || row?.endsAt)
    if (
      !freshAttemptDoc.exists
      || !row
      || row.status !== 'in_progress'
      || !autoSubmitAt
      || autoSubmitAt.getTime() > Date.now()
      || !freshTestDoc.exists
      || !freshTest
      || freshTest.status === 'cancelled'
    ) return 'skipped'

    const storedAnswers = Array.isArray(row.answers) ? row.answers as ServerAnswer[] : []
    const answerObject = Object.fromEntries(storedAnswers.map((answer) => [answer.questionId, answer]))
    const answers = sanitizeAnswers(answerObject, questions)
    const attemptEnd = timestampToDate(row.endsAt)
    const submittedMs = autoSubmitAt.getTime()
    const isLate = Boolean(attemptEnd && submittedMs > attemptEnd.getTime() + 120_000)
    return finalizeSubmission({
      transaction, assessmentRef: attemptDoc.ref, testRef, row, freshTest, questions, answers,
      submittedMs, isLate, autoSubmitted: true, expired: true,
    }).status
  })
}

/** Finalizes attempts whose browser disconnected before its own timer submitted. */
export const autoSubmitExpiredStudentTests = onSchedule(
  {
    region: 'asia-south1',
    schedule: 'every 5 minutes',
    timeZone: 'Asia/Kolkata',
    memory: '512MiB',
    timeoutSeconds: 300,
    maxInstances: 1,
  },
  async () => {
    const now = admin.firestore.Timestamp.now()
    const collectionRef = getFirestore(admin.app(), 'default').collection('studentAssessments')
    const [modern, legacy] = await Promise.all([
      collectionRef
        .where('status', '==', 'in_progress')
        .where('autoSubmitAt', '<=', now)
        .limit(100)
        .get(),
      collectionRef
        .where('status', '==', 'in_progress')
        .where('endsAt', '<=', now)
        .limit(100)
        .get(),
    ])
    const attempts = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>()
    modern.docs.forEach((attempt) => attempts.set(attempt.id, attempt))
    legacy.docs.forEach((attempt) => {
      if (!attempt.data().autoSubmitAt) attempts.set(attempt.id, attempt)
    })
    const outcomes = await Promise.allSettled([...attempts.values()].map(finalizeExpiredAttempt))
    const failures = outcomes.filter((outcome) => outcome.status === 'rejected')
    if (failures.length > 0) {
      logger.error('[StudentAssessments] Some expired attempts could not be finalized', {
        scanned: attempts.size,
        failures: failures.length,
      })
    } else if (attempts.size > 0) {
      logger.info('[StudentAssessments] Expired attempts finalized', { scanned: attempts.size })
    }

    // Close out tests whose window has ended: published/ongoing → completed.
    // Nothing else ever moved the stored status, so a test whose window had
    // passed kept showing "ongoing" in the scheduler forever.
    // Query each live status separately and check the timestamp in memory.
    // The old `status in (...) + endDateTime <= now` query requires a composite
    // index that normal `deploy:all` does not deploy, so production cleanup
    // could fail forever and leave tests labelled ongoing.
    const liveTestSnapshots = await Promise.all(
      ['published', 'ongoing'].map((status) => getFirestore(admin.app(), 'default').collection('scheduledTests')
        .where('status', '==', status)
        .limit(250)
        .get())
    )
    const endedTests = liveTestSnapshots
      .flatMap((snapshot) => snapshot.docs)
      .filter((testDoc) => {
        const end = timestampToDate(testDoc.data().endDateTime)
        return Boolean(end && end.getTime() <= now.toMillis())
      })
    const completions = await Promise.allSettled(endedTests.map((testDoc) =>
      testDoc.ref.update({
        status: 'completed',
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      })
    ))
    const completionFailures = completions.filter((outcome) => outcome.status === 'rejected').length
    if (completionFailures > 0) {
      logger.error('[StudentAssessments] Some ended tests could not be completed', {
        scanned: endedTests.length,
        failures: completionFailures,
      })
    } else if (endedTests.length > 0) {
      logger.info('[StudentAssessments] Ended tests marked completed', { scanned: endedTests.length })
    }
  }
)

// ─────────────────────────────────────────────────────────────────────────────
// AI-assisted manual grading suggestion
//
// Faculty time is the bottleneck for descriptive papers: a 20-question
// language test with 100 students means 2,000 answers to read and score by
// hand. This callable lets the grading queue ask a model to propose
// per-question marks + feedback for ONE student's pending manual questions in
// a single call. The suggestion is cached on the attempt row
// (aiGradingSuggestion) so repeated queue opens never re-pay the API cost,
// and the faculty member stays in full control: the suggestion only becomes a
// grade when they press "Publish" via gradeStudentAssessmentSubmission.
// ─────────────────────────────────────────────────────────────────────────────

// The Gemini entry comes from the quality tier (config/aiModels.ts) so a retired
// model id falls through to the next one instead of killing grading; `model` is
// recorded on the stored suggestion so every cached grade says which model
// proposed the marks.
const AI_GRADING_MODELS: Record<string, string> = {
  gemini: primaryGeminiModel('quality'),
  openai: 'gpt-4o-mini',
  deepseek: 'deepseek-chat',
}
const MAX_AI_GRADED_QUESTIONS = 50
const AI_QUESTION_TEXT_CAP = 2000
const AI_ANSWER_TEXT_CAP = 4000

interface AiQuestionItem {
  questionId: string
  text: string
  marks: number
  answer: string
}

export function extractFirstJsonObject(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
  const start = cleaned.indexOf('{')
  if (start === -1) throw new Error('no JSON object in model response')
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < cleaned.length; i += 1) {
    const char = cleaned[i]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}' && --depth === 0) {
      return JSON.parse(cleaned.slice(start, i + 1))
    }
  }
  throw new Error('unbalanced JSON object in model response')
}

async function requestAiGradingRaw(
  prompt: string,
  preferred: string
): Promise<{ raw: string; provider: string; model: string }> {
  const order = [preferred, 'gemini', 'openai', 'deepseek'].filter(
    (value, index, list) => list.indexOf(value) === index && value !== ''
  )
  let lastError: unknown = null
  for (const provider of order) {
    try {
      if (provider === 'gemini') {
        const client = geminiClient()
        if (!client) continue
        const generated = await generateWithGeminiFallback('quality', (modelId) =>
          client
            .getGenerativeModel({
              model: modelId,
              generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
            })
            .generateContent({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
            }),
        {
          onFallback: ({ failedModel, nextModel, error }) =>
            logger.warn('[AiGrading] Gemini model unavailable, trying next tier entry', {
              failedModel,
              nextModel,
              error: (error as Error)?.message,
            }),
        },
        )
        return { raw: generated.result.response.text(), provider, model: generated.model }
      }
      const client = provider === 'openai' ? openaiClient() : deepseekClient()
      if (!client) continue
      const completion = await client.chat.completions.create({
        model: AI_GRADING_MODELS[provider],
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
      })
      return { raw: completion.choices[0]?.message?.content || '', provider, model: AI_GRADING_MODELS[provider] }
    } catch (err) {
      lastError = err
      logger.warn(`[AiGrading] provider ${provider} failed`, err)
    }
  }
  void lastError
  throw new HttpsError(
    'failed-precondition',
    'AI grading is unavailable right now (no configured provider responded). Grade manually or try again shortly.'
  )
}

export const suggestAssessmentGrading = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 90, minInstances: 0, maxInstances: 10 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {}, 'grading')
    requireAssessmentManager(staff)
    const assessmentId = String(request.data?.studentAssessmentId || '')
    const requestedProvider = ['gemini', 'openai', 'deepseek'].includes(String(request.data?.provider))
      ? String(request.data.provider)
      : 'gemini'
    const refresh = Boolean(request.data?.refresh)
    if (!assessmentId || assessmentId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Attempt id is required')
    }
    const db = getFirestore(admin.app(), 'default')
    const attemptRef = db.collection('studentAssessments').doc(assessmentId)
    const attemptDoc = await attemptRef.get()
    const row = attemptDoc.data()
    if (!attemptDoc.exists || !row) throw new HttpsError('not-found', 'Student assessment not found')
    if (staff.role !== 'superadmin' && row.collegeId !== staff.collegeId) {
      throw new HttpsError('permission-denied', 'Attempt belongs to another college')
    }
    const testId = String(row.testId || row.assessmentId || '')
    const testDoc = testId ? await db.collection('scheduledTests').doc(testId).get() : null
    const testForPolicy = testDoc?.data()
    if (staff.role === 'faculty' && testForPolicy?.facultyId !== uid) {
      throw new HttpsError('permission-denied', 'Faculty may grade only their own tests')
    }
    if (row.status !== 'submitted' || !row.needsManualGrading) {
      throw new HttpsError('failed-precondition', 'Attempt is not awaiting manual grading')
    }
    const cached = row.aiGradingSuggestion as Record<string, unknown> | undefined
    if (cached && !refresh) {
      return { success: true, cached: true, suggestion: cached }
    }

    // Manual questions to grade: prefer the denormalised snippets written at
    // submit time (zero extra reads); legacy rows fall back to the paper's
    // question documents.
    let items: AiQuestionItem[] = []
    const snippets = Array.isArray(row.manualQuestionSnippets)
      ? row.manualQuestionSnippets
      : null
    if (snippets && snippets.length > 0) {
      items = snippets
        .slice(0, MAX_AI_GRADED_QUESTIONS)
        .map((snippet) => ({
          questionId: String(snippet.questionId || ''),
          text: String(snippet.text || '').slice(0, AI_QUESTION_TEXT_CAP),
          marks: Number(snippet.marks) || 0,
          answer: String(snippet.answerText || '').slice(0, AI_ANSWER_TEXT_CAP),
        }))
        .filter((item) => item.questionId)
    } else {
      const questions = await loadTestQuestions(testId, testForPolicy || {})
      const answers = new Map(
        (Array.isArray(row.answers) ? row.answers : []).map((answer: ServerAnswer) => [answer.questionId, answer])
      )
      const manualIds = new Set(
        (Array.isArray(row.gradingBreakdown) ? row.gradingBreakdown : [])
          .filter((item: admin.firestore.DocumentData) => item.isObjective === false)
          .map((item: admin.firestore.DocumentData) => String(item.questionId))
      )
      items = questions
        .filter((question) => manualIds.has(question.id))
        .slice(0, MAX_AI_GRADED_QUESTIONS)
        .map((question) => ({
          questionId: question.id,
          text: String(question.text || '').slice(0, AI_QUESTION_TEXT_CAP),
          marks: Number(question.marks) || 0,
          answer: answerText(question, answers.get(question.id)).slice(0, AI_ANSWER_TEXT_CAP),
        }))
    }
    if (items.length === 0) {
      throw new HttpsError('invalid-argument', 'This attempt has no manual questions to suggest grades for')
    }

    const subject = String(row.subject || testForPolicy?.subject || '')
    const title = String(row.title || testForPolicy?.title || 'Scheduled test')
    const questionBlock = items
      .map((item, index) =>
        [
          `[${index + 1}] questionId: ${item.questionId} (maximum ${item.marks} marks)`,
          `Question: ${item.text}`,
          `Student answer: ${item.answer || '(not answered)'}`,
        ].join('\n')
      )
      .join('\n\n')
    const prompt = [
      'You are an experienced exam invigilator marking short-answer and long-answer questions for a college test.',
      'Award partial credit for partially correct, relevant or well-structured answers. Reserve full marks for answers that are clearly correct and complete.',
      `Mark each question below from this test: "${title}"${subject ? ` (subject: ${subject})` : ''}.`,
      'Respond with STRICT JSON only (no markdown, no commentary) in exactly this shape:',
      '{"suggestions":[{"questionId":"<id>","marks":<number>,"feedback":"<one short sentence, max 20 words>"}],"overallFeedback":"<1-2 sentences for the student>"}',
      '"marks" must be a number between 0 and the question maximum, in steps of 0.5.',
      '',
      questionBlock,
    ].join('\n')

    const { raw, provider, model: gradingModel } = await requestAiGradingRaw(prompt, requestedProvider)
    let parsed: unknown
    try {
      parsed = extractFirstJsonObject(raw)
    } catch {
      throw new HttpsError('internal', 'The AI response could not be read. Try again.')
    }
    const suggestionList = Array.isArray((parsed as { suggestions?: unknown[] })?.suggestions)
      ? (parsed as { suggestions: unknown[] }).suggestions
      : []
    const byId = new Map(items.map((item) => [item.questionId, item]))
    const perQuestion = suggestionList
      .filter((entry) => Boolean(entry) && typeof entry === 'object')
      .map((entry) => {
        const record = entry as Record<string, unknown>
        const questionId = String(record.questionId || '')
        const item = byId.get(questionId)
        if (!item) return null
        const rawMarks = Number(record.marks)
        const marks = Number.isFinite(rawMarks)
          ? Math.min(item.marks, Math.max(0, Math.round(rawMarks * 2) / 2))
          : 0
        const feedback = String(record.feedback || '').slice(0, 300)
        return { questionId, marks, feedback }
      })
      .filter((entry): entry is { questionId: string; marks: number; feedback: string } => entry !== null)
    if (perQuestion.length === 0) {
      throw new HttpsError('internal', 'The AI response contained no usable suggestions. Try again.')
    }
    const totalMarks = Math.round(perQuestion.reduce((sum, entry) => sum + entry.marks, 0) * 100) / 100
    const overallFeedback = String((parsed as { overallFeedback?: unknown }).overallFeedback || '').slice(0, 1000)
    const suggestion = {
      perQuestion,
      totalMarks,
      overallFeedback,
      provider,
      // The model that actually answered (not the tier's first choice).
      model: gradingModel,
      generatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }
    await attemptRef.update({ aiGradingSuggestion: suggestion })
    return { success: true, cached: false, suggestion }
  }
)

// ─────────────────────────────────────────────────────────────────────────────
// College assessment-report configuration
//
// The pass-status categories used on test reports and Excel exports
// ("Good to Go ≥ 70%", "Needs Improvement 50–69%", …) are a COLLEGE decision,
// not a product constant. They live in assessmentConfigs/{collegeId} and are
// editable by college administrators; when a college has not customised them,
// the defaults below apply.
// ─────────────────────────────────────────────────────────────────────────────

interface PerformanceCategory {
  label: string
  minPercent: number
}

const DEFAULT_PERFORMANCE_CATEGORIES: PerformanceCategory[] = [
  { label: 'Good to Go', minPercent: 70 },
  { label: 'Needs Improvement', minPercent: 50 },
  { label: 'Needs Training', minPercent: 0 },
]

export function parsePerformanceCategories(input: unknown): PerformanceCategory[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 6) {
    throw new HttpsError('invalid-argument', 'Provide between 1 and 6 status categories')
  }
  const categories: PerformanceCategory[] = input.map((entry, index) => {
    const record = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
    const label = String(record.label || '').trim().slice(0, 40)
    const minPercent = Number(record.minPercent)
    if (!label) throw new HttpsError('invalid-argument', `Category ${index + 1} needs a label`)
    if (!Number.isFinite(minPercent) || minPercent < 0 || minPercent > 100) {
      throw new HttpsError('invalid-argument', `Category ${index + 1}: minimum percent must be between 0 and 100`)
    }
    return { label, minPercent }
  })
  for (let index = 1; index < categories.length; index += 1) {
    if (categories[index].minPercent >= categories[index - 1].minPercent) {
      throw new HttpsError('invalid-argument', 'Category minimums must be strictly decreasing — list the highest range first')
    }
  }
  return categories
}

export const getAssessmentConfig = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {})
    const collegeId = staff.role === 'superadmin' ? String(request.data?.collegeId || '') : staff.collegeId
    if (!collegeId) throw new HttpsError('invalid-argument', 'collegeId is required')
    const doc = await getFirestore(admin.app(), 'default').collection('assessmentConfigs').doc(collegeId).get()
    const data = doc.data()
    const customised = Array.isArray(data?.performanceCategories) && (data.performanceCategories as unknown[]).length > 0
    return {
      performanceCategories: customised ? data.performanceCategories : DEFAULT_PERFORMANCE_CATEGORIES,
      customised,
    }
  }
)

export const saveAssessmentConfig = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30, minInstances: 0, maxInstances: 20 },
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required')
    const staff = await resolveStaff(uid, request.auth?.token || {})
    if (!['superadmin', 'admin', 'principal', 'hod'].includes(staff.role)) {
      throw new HttpsError('permission-denied', 'Only college administrators can change report settings')
    }
    if (!staff.collegeId) {
      throw new HttpsError('invalid-argument', 'Select a college first, then save the report settings')
    }
    const categories = parsePerformanceCategories(request.data?.performanceCategories)
    await getFirestore(admin.app(), 'default').collection('assessmentConfigs').doc(staff.collegeId).set({
      collegeId: staff.collegeId,
      performanceCategories: categories,
      updatedBy: staff.name,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true })
    return { success: true, performanceCategories: categories }
  }
)
