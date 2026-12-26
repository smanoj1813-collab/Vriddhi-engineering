import { buildEeeCatalog } from './eeeSeedHelpers'
import { EEE_SEMESTERS_2026 } from './eee2026Seed'

/**
 * 2026 candidate B.Tech EEE curriculum — AICTE-VTU-CBCS-2026 (college sheet).
 *
 * 46 EEE-relevant courses across 8 semesters (230 five-module study units).
 * Course names, semesters and module names are verbatim from the college sheet;
 * the overviews, subtopics, worked examples and practice items are authored
 * candidate outline-level content — NOT a verified college syllabus.
 * Per-course hours, total marks, credits and course codes are college-specific
 * and deliberately not surfaced — see docs/PREP_EEE_CONTENT_SCOPE.md.
 * Uniform candidate status: see docs/PREP_EEE_CONTENT_SCOPE.md.
 */
export const EEE_COURSE_SEEDS = EEE_SEMESTERS_2026

const EEE_CATALOG = buildEeeCatalog(EEE_COURSE_SEEDS)

export const EEE_SUBJECTS = EEE_CATALOG.subjects
export const SEEDED_EEE_TOPICS = EEE_CATALOG.topics
export const SEEDED_EEE_QUESTIONS = EEE_CATALOG.questions
