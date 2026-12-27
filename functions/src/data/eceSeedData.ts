import { buildEceCatalog } from './eceSeedHelpers'
import { ECE_SEMESTERS_2026 } from './ece2026Seed'

/**
 * 2026 candidate B.Tech ECE curriculum — AICTE-VTU-CBCS-2026 (college sheet).
 *
 * 46 ECE-relevant courses across 8 semesters (230 five-module study units).
 * Course names, semesters and module names are verbatim from the college sheet;
 * the overviews, subtopics, worked examples and practice items are authored
 * candidate outline-level content — NOT a verified college syllabus.
 * Per-course hours, total marks, credits and course codes are college-specific
 * and deliberately not surfaced — see docs/PREP_ECE_CONTENT_SCOPE.md.
 * Uniform candidate status: see docs/PREP_ECE_CONTENT_SCOPE.md.
 */
export const ECE_COURSE_SEEDS = ECE_SEMESTERS_2026

const ECE_CATALOG = buildEceCatalog(ECE_COURSE_SEEDS)

export const ECE_SUBJECTS = ECE_CATALOG.subjects
export const SEEDED_ECE_TOPICS = ECE_CATALOG.topics
export const SEEDED_ECE_QUESTIONS = ECE_CATALOG.questions
