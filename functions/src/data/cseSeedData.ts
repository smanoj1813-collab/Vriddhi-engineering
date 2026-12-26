import { buildCseCatalog } from './cseSeedHelpers'
import { CSE_SEMESTERS_2026 } from './cse2026Seed'

/**
 * 2026 candidate B.Tech CSE curriculum — AICTE-VTU-CBCS-2026 (college sheet).
 *
 * 31 CSE-relevant courses across 8 semesters (155 five-module study units).
 * Course codes, names, semesters, credits and module names are verbatim from the
 * college sheet; the overviews, subtopics, worked examples and practice items are
 * authored candidate outline-level content — NOT a verified college syllabus.
 * Uniform candidate status: see docs/PREP_CSE_CONTENT_SCOPE.md.
 */
export const CSE_COURSE_SEEDS = CSE_SEMESTERS_2026

const CSE_CATALOG = buildCseCatalog(CSE_COURSE_SEEDS)

export const CSE_SUBJECTS = CSE_CATALOG.subjects
export const SEEDED_CSE_TOPICS = CSE_CATALOG.topics
export const SEEDED_CSE_QUESTIONS = CSE_CATALOG.questions
