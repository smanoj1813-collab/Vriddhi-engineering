import { getFirestore, FieldPath } from 'firebase-admin/firestore'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { resolveStaff } from './studentAssessments'

// Admin, HOD and mentor dashboards need scores, never answer sheets, judge
// cases, integrity logs, or a separate Firestore query for every student.
export const listAssessmentScorePage = onCall({ region: 'asia-south1', maxInstances: 20 }, async ({ auth, data }) => {
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in to view assessment scores')
  const staff = await resolveStaff(auth.uid, auth.token, 'reports')
  const { collegeId, afterId } = data || {}
  if (typeof collegeId !== 'string' || !collegeId || (staff.role !== 'superadmin' && staff.collegeId !== collegeId)
      || (staff.role === 'hod' && !staff.department)) throw new HttpsError('permission-denied', 'Invalid college or department')
  if (afterId != null && (typeof afterId !== 'string' || !afterId || afterId.includes('/'))) {
    throw new HttpsError('invalid-argument', 'Invalid cursor')
  }
  const db = getFirestore('default')
  let query = db.collection('studentAssessments').where('collegeId', '==', collegeId).where('status', '==', 'graded')
    .orderBy(FieldPath.documentId()).select('studentId', 'testId', 'assessmentId', 'title', 'subject', 'percentage',
      'grade', 'submittedAt', 'marksObtained', 'needsManualGrading', 'judgeStatus')
  if (afterId) query = query.startAfter(afterId)
  const page = await query.limit(201).get()
  const docs = page.docs.slice(0, 200)
  const nextCursor = page.size > docs.length ? docs[docs.length - 1].id : null
  const permitted = new Set<string>()
  if (staff.department && docs.length) {
    const ids = [...new Set(docs.map(doc => String(doc.data().studentId || '')).filter(id => id && !id.includes('/')))]
    if (ids.length) {
      const students = await db.getAll(...ids.map(id => db.collection('students').doc(id)), { fieldMask: ['collegeId', 'department'] })
      students.forEach(doc => {
        const s = doc.data()
        if (s?.collegeId === collegeId && s?.department === staff.department) permitted.add(doc.id)
      })
    }
  }
  const rows = docs.flatMap(doc => {
    const row = doc.data()
    if (staff.department && !permitted.has(row.studentId)) return []
    if (!row.studentId || typeof row.percentage !== 'number' || !Number.isFinite(row.percentage) || !row.grade
        || row.needsManualGrading || row.judgeStatus === 'pending') {
      throw new HttpsError('failed-precondition', 'Incomplete graded results. Request an academic review.')
    }
    return [{
      id: doc.id, studentId: String(row.studentId), assessmentId: String(row.testId || row.assessmentId || ''),
      percentage: row.percentage, marksObtained: row.marksObtained, grade: String(row.grade), status: row.grade === 'F' ? 'fail' : 'pass',
      title: String(row.title || 'Assessment'), subject: String(row.subject || ''),
      submittedAt: row.submittedAt?.toDate?.().toISOString() || String(row.submittedAt || ''),
    }]
  })
  return { rows, nextCursor, complete: nextCursor === null }
})
