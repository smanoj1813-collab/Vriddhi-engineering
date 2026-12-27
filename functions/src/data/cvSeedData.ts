import { buildCvCatalog } from './cvSeedHelpers'
import { CV_SEMESTERS_2026 } from './cv2026Seed'

/**
 * 2026 candidate B.Tech Civil curriculum — AICTE-VTU-CBCS-2026 (college sheet).
 *
 * 46 Civil Engineering-relevant courses across 8 semesters (230 five-module study units).
 * Course names, semesters and module names are verbatim from the college sheet;
 * the overviews, subtopics, worked examples and practice items are authored
 * candidate outline-level content — NOT a verified college syllabus.
 * Per-course hours, total marks, credits and course codes are college-specific
 * and deliberately not surfaced — see docs/PREP_CV_CONTENT_SCOPE.md.
 * Uniform candidate status: see docs/PREP_CV_CONTENT_SCOPE.md.
 */
export const CV_COURSE_SEEDS = CV_SEMESTERS_2026

const CV_CATALOG = buildCvCatalog(CV_COURSE_SEEDS)

export const CV_SUBJECTS = CV_CATALOG.subjects
export const SEEDED_CV_TOPICS = CV_CATALOG.topics
export const SEEDED_CV_QUESTIONS = CV_CATALOG.questions
