import { buildBcaCatalog } from './bcaSeedHelpers'
import { BCA_SEMESTERS_1_TO_2 } from './bcaCoreSemesters1to2'
import { BCA_SEMESTERS_3_TO_4 } from './bcaCoreSemesters3to4'
import { BCA_SEMESTERS_5_TO_6 } from './bcaCoreSemesters5to6'
import { BCA_LABS_AND_SUPPLEMENT } from './bcaCoreLabsAndSupplement'

/**
 * Curator-authored BCA study-pack map.
 *
 * This is a candidate application-computing curriculum, NOT an officially
 * endorsed university scheme. The VTU BCA syllabus PDFs were not reachable
 * while this pack was authored, so no paper code is asserted for a course
 * whose code could not be confirmed from a published college syllabus.
 * See docs/PREP_BCA_CONTENT_SCOPE.md for the evidence base, the per-semester
 * map, what was deliberately omitted, and the verification the college must do.
 */
export const BCA_COURSE_SEEDS = [
  ...BCA_SEMESTERS_1_TO_2,
  ...BCA_SEMESTERS_3_TO_4,
  ...BCA_SEMESTERS_5_TO_6,
  ...BCA_LABS_AND_SUPPLEMENT,
]

const BCA_CATALOG = buildBcaCatalog(BCA_COURSE_SEEDS)

export const BCA_SUBJECTS = BCA_CATALOG.subjects
export const SEEDED_BCA_TOPICS = BCA_CATALOG.topics
export const SEEDED_BCA_QUESTIONS = BCA_CATALOG.questions
