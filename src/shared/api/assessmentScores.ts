import { functions } from '@/Firebase/config'
import { httpsCallable } from 'firebase/functions'

interface Score {
  id: string
  studentId: string
  assessmentId: string
  title: string
  subject: string
  submittedAt: string
  percentage: number
  marksObtained: number
  grade: string
  status: 'pass' | 'fail'
}

export async function fetchAssessmentScores(collegeId: string) {
  const list = httpsCallable<{ collegeId: string; afterId?: string }, { rows: Score[]; nextCursor: string | null; complete: boolean }>(
    functions, 'listAssessmentScorePage',
  )
  const rows: Score[] = []
  let afterId: string | undefined
  for (let page = 0; page < 50; page++) {
    const { data } = await list({ collegeId, afterId })
    rows.push(...data.rows)
    if (data.complete) return rows
    if (!data.nextCursor || data.nextCursor === afterId) break
    afterId = data.nextCursor
  }
  throw new Error('Incomplete score history. Request a scoped report.')
}
