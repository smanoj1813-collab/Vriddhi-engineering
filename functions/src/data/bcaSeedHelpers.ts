import {
  buildEngineeringCatalog,
  type EngineeringCatalog,
  type EngineeringCourseSeed,
  type EngineeringModuleSeed,
  type EngineeringPackProfile,
  type EngineeringQuestionSeed,
} from './engineeringSeedHelpers'

// BCA (Bachelor of Computer Applications) reuses the shared engineering builder.
// The application-computing curriculum has the same shape as CSE — courses with
// five modules, curated subtopic briefs and one tagged practice item per module —
// so it needs no builder of its own. See docs/PREP_BCA_CONTENT_SCOPE.md for the
// evidence base and the explicit scope limitations.
export type BcaQuestionSeed = EngineeringQuestionSeed
export type BcaModuleSeed = EngineeringModuleSeed
export type BcaCourseSeed = EngineeringCourseSeed
export type BcaCatalog = EngineeringCatalog

const BCA_PROFILE: EngineeringPackProfile = {
  program: 'bca',
  label: 'BCA',
  stream: 'computing',
  icon: 'AppWindow',
  publishedAt: '2026-12-12T09:00:00.000Z',
  schemeTag: 'candidate-bca-map',
}

/**
 * Turn the compact, curator-authored BCA curriculum map into the same content
 * contract used by the other Prep catalogues: an explanation, key model,
 * exam tip, solve method, granular subtopic briefs and a tagged practice item.
 *
 * The `courseCode` field is OPTIONAL for BCA on purpose. The VTU BCA scheme was
 * not reachable while this pack was authored, so courses are identified by
 * semester and title rather than by an unverified paper code. Where a code is
 * present it was taken from a published college syllabus; see the scope doc.
 */
export function buildBcaCatalog(courses: BcaCourseSeed[]): BcaCatalog {
  return buildEngineeringCatalog(courses, BCA_PROFILE)
}
