// src/modules/admin/data/builtInPlatformTemplates.ts
//
// Built-in platform test templates bundled with the app.
// These appear in "Create from template" for every college without needing a
// Firestore publish step. They are merged (by testCode) with live platform
// templates from Firestore so a published copy can override a built-in one.

import type { TestSection, TestSectionQuestion, TestTemplate } from '@/shared/types/testTemplate';
import { defaultDeliverySettings } from '@/shared/types/testTemplate';
import { CODING_QUESTION_MARKS } from '@/shared/utils/testTemplate';
import { parseSeedCsv, SEED_CSE_PREASSESSMENT_CSV, type SeedRow } from '@/modules/superadmin/data/questionBankSeed';

const CSE_PREASSESSMENT_CODE = 'CSE-PREASSESS-85Q';

function mcqOptions(row: SeedRow): TestSectionQuestion['options'] {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  return row.options.map((text, i) => {
    const id = letters[i] ?? String(i + 1);
    return { id, text, isCorrect: row.correctAnswer.trim().toUpperCase() === id };
  });
}

function toMcqQuestion(row: SeedRow, order: number, marks: number): TestSectionQuestion {
  return {
    questionId: `builtin-cse-${order}`,
    order,
    marks,
    negativeMarks: 0,
    text: row.text,
    type: 'mcq',
    difficulty: row.difficulty,
    topic: row.subtopic || row.unit,
    options: mcqOptions(row),
    correctAnswer: row.correctAnswer.trim().toUpperCase(),
  };
}

interface CodingDef {
  title: string;
  description: string;
  sampleCases: Array<{ stdin: string; expectedOutput: string }>;
  testCases: Array<{ stdin: string; expectedOutput: string }>;
}

const CODING_DEFS: Record<string, CodingDef> = {
  'reverse an array': {
    title: 'Reverse an Array',
    description:
      'Given an array of N integers, print the elements in reverse order as space-separated values.\n\nInput:\n- Line 1: N\n- Line 2: N space-separated integers\n\nOutput:\n- Reversed array as space-separated integers.',
    sampleCases: [{ stdin: '5\n1 2 3 4 5', expectedOutput: '5 4 3 2 1' }],
    testCases: [
      { stdin: '5\n1 2 3 4 5', expectedOutput: '5 4 3 2 1' },
      { stdin: '1\n42', expectedOutput: '42' },
      { stdin: '3\n-1 0 2', expectedOutput: '2 0 -1' },
      { stdin: '4\n10 20 30 40', expectedOutput: '40 30 20 10' },
    ],
  },
  'palindrome string': {
    title: 'Palindrome String',
    description:
      'Given a string S, print YES if it is a palindrome, otherwise NO. The check is case-sensitive.\n\nInput:\n- A single line containing S\n\nOutput:\n- YES or NO',
    sampleCases: [
      { stdin: 'madam', expectedOutput: 'YES' },
      { stdin: 'hello', expectedOutput: 'NO' },
    ],
    testCases: [
      { stdin: 'madam', expectedOutput: 'YES' },
      { stdin: 'hello', expectedOutput: 'NO' },
      { stdin: 'a', expectedOutput: 'YES' },
      { stdin: 'AbBa', expectedOutput: 'NO' },
      { stdin: 'level', expectedOutput: 'YES' },
    ],
  },
  'two sum': {
    title: 'Two Sum',
    description:
      'Given an array of N integers and a target, return the two 0-based indices (ascending, space-separated) whose values add up to target. Exactly one solution exists.\n\nInput:\n- Line 1: N\n- Line 2: N space-separated integers\n- Line 3: target\n\nOutput:\n- Two indices in ascending order.',
    sampleCases: [{ stdin: '4\n2 7 11 15\n9', expectedOutput: '0 1' }],
    testCases: [
      { stdin: '4\n2 7 11 15\n9', expectedOutput: '0 1' },
      { stdin: '3\n3 2 4\n6', expectedOutput: '1 2' },
      { stdin: '2\n3 3\n6', expectedOutput: '0 1' },
      { stdin: '5\n1 5 3 7 2\n9', expectedOutput: '2 3' },
    ],
  },
  'valid parentheses': {
    title: 'Valid Parentheses',
    description:
      'Given a string S containing only ()[]{} characters, print YES if the string is valid, otherwise NO.\n\nA string is valid if open brackets are closed by the same type and in the correct order.\n\nInput:\n- A single line containing S\n\nOutput:\n- YES or NO',
    sampleCases: [
      { stdin: '()[]{}', expectedOutput: 'YES' },
      { stdin: '(]', expectedOutput: 'NO' },
    ],
    testCases: [
      { stdin: '()[]{}', expectedOutput: 'YES' },
      { stdin: '(]', expectedOutput: 'NO' },
      { stdin: '{[]}', expectedOutput: 'YES' },
      { stdin: '([)]', expectedOutput: 'NO' },
      { stdin: '((()))', expectedOutput: 'YES' },
    ],
  },
  'longest substring without repeating characters': {
    title: 'Longest Substring Without Repeating Characters',
    description:
      'Given a string S, print the length of the longest substring without repeating characters.\n\nInput:\n- A single line containing S\n\nOutput:\n- A single integer.',
    sampleCases: [
      { stdin: 'abcabcbb', expectedOutput: '3' },
      { stdin: 'bbbbb', expectedOutput: '1' },
    ],
    testCases: [
      { stdin: 'abcabcbb', expectedOutput: '3' },
      { stdin: 'bbbbb', expectedOutput: '1' },
      { stdin: 'pwwkew', expectedOutput: '3' },
      { stdin: 'dvdf', expectedOutput: '3' },
      { stdin: 'abcdef', expectedOutput: '6' },
    ],
  },
};

function codingDefForRow(row: SeedRow): CodingDef {
  const key = row.text.trim().toLowerCase();
  return (
    CODING_DEFS[key] ?? {
      title: row.text,
      description: row.text,
      sampleCases: [{ stdin: '', expectedOutput: row.correctAnswer || '' }],
      testCases: [{ stdin: '', expectedOutput: row.correctAnswer || '' }],
    }
  );
}

function toCodingQuestion(row: SeedRow, order: number): TestSectionQuestion {
  const def = codingDefForRow(row);
  return {
    questionId: `builtin-cse-${order}`,
    order,
    marks: CODING_QUESTION_MARKS,
    negativeMarks: 0,
    text: def.description,
    type: 'coding',
    difficulty: row.difficulty,
    topic: row.subtopic || row.unit || 'Programming',
    coding: {
      languages: ['c', 'cpp', 'java', 'python'],
      sampleCases: def.sampleCases,
      testCases: def.testCases,
      timeLimitSeconds: 5,
    },
  };
}

function section(
  id: string,
  order: number,
  name: string,
  type: TestSection['type'],
  durationMinutes: number,
  defaultCorrectMarks: number,
  questions: TestSectionQuestion[],
): TestSection {
  return {
    id,
    order,
    name,
    type,
    durationMinutes,
    instructions: '',
    defaultCorrectMarks,
    defaultPenalty: 0,
    plannedQuestions: questions.length,
    lockOnSubmit: false,
    questions,
  };
}

function buildCsePreAssessmentTemplate(): TestTemplate {
  const rows = parseSeedCsv(SEED_CSE_PREASSESSMENT_CSV);
  const quant = rows.filter((r) => r.subject === 'Quantitative Aptitude');
  const logical = rows.filter((r) => r.subject === 'Logical Reasoning');
  const verbal = rows.filter((r) => r.subject === 'Verbal Ability');
  const tech = rows.filter((r) => r.subject === 'Technical (CSE)');
  const dsa = tech.filter((r) => r.type === 'mcq' && r.unit === 'Technical (CSE) - DSA');
  const pseudo = tech.filter((r) => r.type === 'mcq' && r.unit === 'Technical (CSE) - Pseudocode');
  const coding = tech.filter((r) => r.type === 'long_answer');

  let n = 0;
  const next = () => ++n;

  return {
    id: 'builtin-cse-preassessment-v2',
    title: 'CSE Pre-Assessment (85Q)',
    testCode: CSE_PREASSESSMENT_CODE,
    kind: 'diagnostic',
    subject: 'CSE Pre-Assessment',
    program: 'B.Tech',
    branch: 'CSE',
    description:
      'CSE Pre-Assessment (85 questions, 205 minutes) to baseline a student’s readiness across aptitude, reasoning, verbal ability, core CS fundamentals, and hands-on coding. Structure: Quantitative Aptitude (20 MCQ), Logical Reasoning (20 MCQ), Verbal Ability (20 MCQ), Technical DSA (10 MCQ), Pseudocode (10 MCQ), Coding (5 problems).',
    instructions:
      'Read each question carefully before answering. Sections 1–5 are single-correct MCQs with no negative marking (1 mark each). Section 6 contains 5 coding problems to be solved in C, C++, Java, or Python; each coding problem is scored automatically against hidden test cases (100 marks per problem). Manage your time across sections (total 205 minutes). Do not switch tabs unnecessarily during the test. Submit only after reviewing your answers.',
    cohorts: [{ program: 'B.Tech', branch: 'CSE' }],
    delivery: { ...defaultDeliverySettings(), shuffleQuestions: false, shuffleOptions: false, shuffleSections: false, maxTabSwitches: 3 },
    sections: [
      section('builtin-cse-s1', 1, 'Quantitative Aptitude', 'mcq', 30, 1, quant.map((r) => toMcqQuestion(r, next(), 1))),
      section('builtin-cse-s2', 2, 'Logical Reasoning', 'mcq', 30, 1, logical.map((r) => toMcqQuestion(r, next(), 1))),
      section('builtin-cse-s3', 3, 'Verbal Ability', 'mcq', 25, 1, verbal.map((r) => toMcqQuestion(r, next(), 1))),
      section('builtin-cse-s4', 4, 'Technical — DSA', 'mcq', 15, 1, dsa.map((r) => toMcqQuestion(r, next(), 1))),
      section('builtin-cse-s5', 5, 'Technical — Pseudocode', 'mcq', 15, 1, pseudo.map((r) => toMcqQuestion(r, next(), 1))),
      section('builtin-cse-s6', 6, 'Coding', 'coding', 90, CODING_QUESTION_MARKS, coding.map((r) => toCodingQuestion(r, next()))),
    ],
    testStatus: 'ready',
    scope: 'platform',
    collegeId: 'platform',
    createdBy: 'system',
    createdByName: 'Vriddhi Assessment Team',
    templateNotes:
      'Built-in CSE pre-assessment (v2). Duplicate into your college to schedule or edit. Includes 20 Quant, 20 Logical, 20 Verbal, 10 DSA, 10 Pseudocode, 5 Coding.',
  };
}

export const CSE_PREASSESSMENT_TEMPLATE: TestTemplate = buildCsePreAssessmentTemplate();

export const BUILT_IN_PLATFORM_TEMPLATES: TestTemplate[] = [CSE_PREASSESSMENT_TEMPLATE];

export function mergeBuiltInPlatformTemplates(remote: TestTemplate[]): TestTemplate[] {
  const remoteCodes = new Set(remote.map((t) => t.testCode.trim().toUpperCase()));
  const extras = BUILT_IN_PLATFORM_TEMPLATES.filter((t) => !remoteCodes.has(t.testCode.trim().toUpperCase()));
  return [...extras, ...remote];
}

export function findBuiltInPlatformTemplateByCode(code: string): TestTemplate | null {
  const needle = code.trim().toUpperCase();
  if (!needle) return null;
  return BUILT_IN_PLATFORM_TEMPLATES.find((t) => t.testCode.trim().toUpperCase() === needle) ?? null;
}
