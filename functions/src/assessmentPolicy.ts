import { HttpsError } from 'firebase-functions/v2/https'

const reportFields = ['score', 'answers', 'explanations', 'stats']
type RecordData = FirebaseFirestore.DocumentData

/** A template's release policy is not overridable by a browser scheduling it.
 * Existing papers without settings retain their end-of-window defaults. */
export function freezeDelivery(paper: RecordData, input: RecordData) {
  const settings = paper.delivery ?? {}
  const candidate = settings.candidateReport ?? { enabled: true, when: 'after_window', show: reportFields }
  if (typeof candidate.enabled !== 'boolean' || !['immediately', 'after_window', 'manual'].includes(candidate.when)
    || !Array.isArray(candidate.show) || candidate.show.some((field: string) => !reportFields.includes(field))
    || (candidate.enabled && !candidate.show.includes('score'))) {
    throw new HttpsError('failed-precondition', 'Review the candidate report settings. Enabled reports must include a score.')
  }
  const maxTabSwitches = Number(input.maxTabSwitches ?? settings.maxTabSwitches ?? 0)
  if (!Number.isInteger(maxTabSwitches) || maxTabSwitches < 0 || maxTabSwitches > 50) {
    throw new HttpsError('invalid-argument', 'The tab switch limit must be a whole number from 0 to 50')
  }
  return {
    deliveryVersion: 1,
    maxTabSwitches,
    shuffleQuestions: (input.shuffleQuestions ?? settings.shuffleQuestions) === true,
    shuffleOptions: (input.shuffleOptions ?? settings.shuffleOptions) === true,
    shuffleSections: (input.shuffleSections ?? settings.shuffleSections) === true,
    instructions: String(input.instructions ?? paper.instructions ?? input.description ?? '').slice(0, 10_000),
    candidateReport: { enabled: candidate.enabled, when: candidate.when, show: candidate.show },
  }
}

/** All result surfaces (including submit retries) must consult the same gate. */
export function candidateAccess(test: RecordData, graded: boolean, releaseAt: Date | null, now = Date.now()) {
  const policy = test.candidateReport
  const enabled = !policy || policy.enabled === true
  const released = enabled && graded && (
    policy?.when === 'manual'
      ? Boolean(test.resultsReleasedAt)
      : Boolean(releaseAt && now >= releaseAt.getTime())
  )
  const allows = (field: string) => released && (!policy || policy.show?.includes(field) === true)
  return {
    released: allows('score'), answers: allows('answers'),
    explanations: allows('explanations'), stats: allows('stats'),
  }
}
