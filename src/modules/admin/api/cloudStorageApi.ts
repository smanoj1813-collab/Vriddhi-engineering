// src/modules/admin/api/cloudStorageApi.ts
// Universal question/paper storage API backed by Firestore.
// Replaces the earlier stubs so PaperBuilder preview and generation work.

import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  increment,
  Timestamp,
} from 'firebase/firestore';
import { db } from '@/Firebase/config';
import { readAllPages } from '@/shared/utils/firestorePagination';
import type {
  ApiResponse,
  QuestionContent,
  QuestionMetadata,
  QuestionReview,
  Paper,
  PaperTemplate,
  PaperGenerationConfig,
  PaperGenerationResult,
  PaperQuestionRef,
  CreatedBy,
  ReviewStatus,
  Visibility,
} from '../types/universalQuestionBank';

const META_COLLECTION = 'questionBank_meta';
const CONTENT_COLLECTION = 'questionBank_content';
const PAPERS_COLLECTION = 'papers_universal';
const TEMPLATES_COLLECTION = 'paperTemplates';

function toISOString(v: unknown, fallback: string): string {
  if (v instanceof Timestamp) return v.toDate().toISOString();
  return (v as string) || fallback;
}

function normalizeQuestionContent(data: any, id: string): QuestionContent {
  const now = new Date().toISOString();
  return {
    id,
    version: data.version ?? 1,
    questionText: data.questionText || data.text || data.content || '',
    options: (data.options || []) as QuestionContent['options'],
    correctAnswer: data.correctAnswer || '',
    explanation: data.explanation || '',
    hint: data.hint || '',
    topicId: data.topicId || '',
    subjectId: data.subjectId || '',
    subTopicId: data.subTopicId || '',
    difficulty: data.difficulty || 'medium',
    questionType: data.questionType || 'mcq',
    marks: data.marks ?? 1,
    language: data.language || 'en',
    tags: data.tags || [],
    images: data.images || [],
    hasImage: !!data.hasImage || !!data.imageUrl,
    createdBy: data.createdBy || {
      userId: data.createdByUserId || '',
      userName: data.createdByName || 'Unknown',
      collegeId: data.collegeId || null,
      collegeName: data.collegeName || '',
      role: (data.role as CreatedBy['role']) || 'faculty',
    },
    source: data.source || 'manual',
    status: data.status || 'pending',
    visibility: (data.visibility as Visibility) || 'college_only',
    sharedWith: data.sharedWith || [],
    quality: data.quality || { rating: 0, reviewCount: 0, flagged: false },
    usageStats: data.usageStats || { usedInPapers: 0, usedInAssessments: 0, collegesUsing: [] },
    versions: data.versions || [],
    storagePath: data.storagePath || `questionBank_content/${id}.json`,
    metadataDocId: data.metadataDocId || id,
    createdAt: toISOString(data.createdAt, now),
    updatedAt: toISOString(data.updatedAt, now),
  };
}

function buildPreviewText(text: string, maxLen = 160): string {
  if (!text) return '';
  return text.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function buildSearchKeywords(text: string, subjectId: string, topicId: string, tags: string[]): string[] {
  const tokens = new Set<string>();
  const add = (value: string) => {
    if (!value) return;
    value
      .toLowerCase()
      .split(/\s+/)
      .forEach((word) => {
        const cleaned = word.replace(/[^a-z0-9]/g, '');
        if (cleaned) tokens.add(cleaned.substring(0, 20));
        // also keep the raw lowercased word truncated (handles non-alphanumeric stripped cases)
        const raw = word.toLowerCase().substring(0, 20);
        if (raw && raw !== cleaned.substring(0, 20)) tokens.add(raw);
      });
  };
  add(text);
  add(subjectId);
  add(topicId);
  (tags || []).forEach((t) => add(t));
  // Also add bigrams? keep minimal. Dedupe done via Set.
  return Array.from(tokens).filter(Boolean);
}

function idFromStoragePath(path: string): string {
  if (!path) return '';
  const parts = path.split('/');
  const last = parts[parts.length - 1] || '';
  return last.replace(/\.json$/i, '');
}

/**
 * Visibility gate used everywhere questions are surfaced to a college.
 * A question is visible when it is:
 *   - public (platform-curated / free, shared with every college), or
 *   - college_only and authored by that same college, or
 *   - shared_with and the college id is listed in sharedWith.
 * Superadmin sees everything (collegeId omitted/empty).
 */
export function isVisibleToCollege(
  meta: Pick<QuestionMetadata, 'visibility' | 'sharedWith' | 'createdBy'>,
  collegeId?: string | null,
  isSuperadmin = false,
): boolean {
  if (isSuperadmin) return true;
  const vis = meta.visibility || 'college_only';
  if (vis === 'public') return true;
  if (!collegeId) return false;
  if (vis === 'college_only') return meta.createdBy?.collegeId === collegeId;
  if (vis === 'shared_with') return (meta.sharedWith || []).includes(collegeId);
  return false;
}

/**
 * Single derivation of the meta / content / review documents that make up one
 * question in the universal pool. Shared by `createQuestion` (the one-at-a-time
 * UI path) and `createQuestions` (bulk seeding) so both write identical shapes —
 * a seeded row must be indistinguishable from a submitted one.
 */
function buildQuestionDocs(
  input: {
    meta: Omit<QuestionMetadata, 'id' | 'createdAt' | 'updatedAt'>;
    content: Partial<QuestionContent> & { questionText: string };
  },
  withReview = true
): {
  id: string;
  meta: QuestionMetadata;
  content: QuestionContent;
  review: QuestionReview | null;
} {
  const now = new Date().toISOString();
  const id = doc(collection(db, META_COLLECTION)).id;

  const status: ReviewStatus = input.meta.status || 'pending';
  const createdBy = input.meta.createdBy || {
    userId: '',
    userName: 'Unknown',
    collegeId: null,
    collegeName: '',
    role: 'faculty',
  };
  const visibility: Visibility = input.meta.visibility || 'college_only';
  const source = input.meta.source || 'college';
  const tags = [...new Set([...(input.meta.tags || [])])];
  const subjectId = input.meta.subjectId || 'General';
  const topicId = input.meta.topicId || 'General';
  const questionType = input.meta.questionType || 'mcq';
  const difficulty = input.meta.difficulty || 'medium';
  const marks = input.meta.marks ?? 1;
  const language = input.meta.language || 'en';
  const questionText = input.content.questionText || '';
  const previewText = buildPreviewText(questionText);
  const searchKeywords = buildSearchKeywords(questionText, subjectId, topicId, tags);

  const meta = {
    ...input.meta,
    id,
    subjectId,
    topicId,
    questionType,
    difficulty,
    marks,
    language,
    tags,
    status,
    visibility,
    sharedWith: input.meta.sharedWith || [],
    source,
    createdBy,
    previewText,
    searchKeywords,
    createdAt: now,
    updatedAt: now,
  } as unknown as QuestionMetadata;

  const content: QuestionContent = {
    ...(input.content as Partial<QuestionContent>),
    id,
    version: input.content.version || 1,
    questionText: input.content.questionText,
    options: input.content.options || [],
    correctAnswer: input.content.correctAnswer || '',
    explanation: input.content.explanation || '',
    hint: input.content.hint || '',
    subjectId,
    topicId,
    subTopicId: input.content.subTopicId || input.meta.subTopicId || '',
    difficulty,
    questionType,
    marks,
    language,
    tags,
    images: input.content.images || [],
    hasImage: !!input.content.hasImage,
    createdBy,
    source,
    status,
    visibility,
    sharedWith: meta.sharedWith,
    quality: input.content.quality || { rating: 0, reviewCount: 0, flagged: false },
    usageStats: input.content.usageStats || { usedInPapers: 0, usedInAssessments: 0, collegesUsing: [] },
    versions: input.content.versions || [],
    storagePath: input.content.storagePath || `${CONTENT_COLLECTION}/${id}.json`,
    metadataDocId: id,
    createdAt: input.content.createdAt || now,
    updatedAt: now,
  };

  const review: QuestionReview | null = withReview
    ? {
        id: doc(collection(db, 'questionReviews')).id,
        questionId: id,
        submittedBy: createdBy,
        submittedAt: now,
        status,
        reviewedAt: status === 'approved' ? now : undefined,
        reviewerId: status === 'approved' ? createdBy.userId : undefined,
        reviewerName: status === 'approved' ? createdBy.userName : undefined,
        reviewComment: status === 'approved' ? 'Trusted platform submission (auto-approved).' : '',
        createdAt: now,
        updatedAt: now,
      }
    : null;

  return { id, meta, content, review };
}

export const questionStorageApi = {
  async downloadQuestion(storagePath: string): Promise<ApiResponse<QuestionContent>> {
    try {
      const id = idFromStoragePath(storagePath);
      if (!id) return { success: false, error: 'Invalid storagePath' };

      const docRef = doc(db, CONTENT_COLLECTION, id);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        return { success: true, data: normalizeQuestionContent(snap.data(), snap.id) };
      }

      // Fall back to the metadata document if content was never uploaded.
      const metaRef = doc(db, META_COLLECTION, id);
      const metaSnap = await getDoc(metaRef);
      if (metaSnap.exists()) {
        const meta = metaSnap.data() || {};
        return {
          success: true,
          data: normalizeQuestionContent(
            {
              ...meta,
              questionText: meta.questionText || meta.text || dataFromLegacy(meta) || '',
              storagePath: meta.storagePath || storagePath,
            },
            metaSnap.id,
          ),
        };
      }

      // Fall back to the college question bank document.
      const legacyRef = doc(db, 'questions', id);
      const legacySnap = await getDoc(legacyRef);
      if (legacySnap.exists()) {
        const legacy = legacySnap.data() || {};
        return {
          success: true,
          data: normalizeQuestionContent(
            {
              ...legacy,
              questionText: legacy.questionText || legacy.text || '',
              questionType: legacy.questionType || legacy.type || 'mcq',
              difficulty: legacy.difficulty || 'medium',
              marks: legacy.marks ?? legacy.marksPerQuestion ?? 1,
              tags: legacy.tags || [],
              storagePath: legacy.storagePath || storagePath,
              metadataDocId: legacySnap.id,
              status: legacy.status === 'active' ? 'approved' : legacy.status,
            },
            legacySnap.id,
          ),
        };
      }

      return { success: false, error: 'Question content not found' };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  },

  /**
   * Two-way input door: writes a question into the shared pool as THREE linked
   * documents (meta + content + review). Platform/superadmin writes are trusted
   * and land as `approved`; college/faculty writes land as `pending` and flow
   * through the ReviewQueue. Origin is tagged at the source (see design §6).
   */
  async createQuestion(input: {
    meta: Omit<QuestionMetadata, 'id' | 'createdAt' | 'updatedAt'>;
    content: Partial<QuestionContent> & { questionText: string };
  }): Promise<ApiResponse<{ id: string }>> {
    try {
      const { id, meta, content, review } = buildQuestionDocs(input, true);

      const batch = writeBatch(db);
      batch.set(doc(db, META_COLLECTION, id), meta);
      batch.set(doc(db, CONTENT_COLLECTION, id), content);
      if (review) batch.set(doc(db, 'questionReviews', review.id), review);
      await batch.commit();

      return { success: true, data: { id } };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  },

  /**
   * Batched sibling of `createQuestion` for seeding/importing many questions at
   * once (see `src/modules/superadmin/data/questionBankSeed.ts`).
   *
   * It builds each document with the exact same derivation as `createQuestion`
   * (previewText, searchKeywords, storagePath, review doc) so a seeded row is
   * indistinguishable from one submitted through the UI, then commits them in
   * chunks — a single Firestore batch is capped at 500 operations, and 3 writes
   * per question means the safe ceiling is ~166 questions. Chunking also lets a
   * partial failure report how much did land instead of losing everything.
   */
  async createQuestions(
    inputs: {
      meta: Omit<QuestionMetadata, 'id' | 'createdAt' | 'updatedAt'>;
      content: Partial<QuestionContent> & { questionText: string };
    }[],
    options?: {
      /** Write the paired questionReviews doc (default true, matching createQuestion). */
      writeReview?: boolean;
      /** Max questions per committed batch (default 150 → ≤450 writes). */
      chunkSize?: number;
      /** Invoked after each committed chunk with the running totals. */
      onProgress?: (done: number, total: number) => void;
    }
  ): Promise<ApiResponse<{ createdIds: string[]; created: number; failed: number; errors: string[] }>> {
    const createdIds: string[] = [];
    const errors: string[] = [];
    const total = inputs.length;
    if (!total) {
      return { success: true, data: { createdIds, created: 0, failed: 0, errors } };
    }

    const writeReview = options?.writeReview !== false;
    const chunkSize = Math.max(1, Math.min(options?.chunkSize || 150, writeReview ? 166 : 250));

    try {
      for (let start = 0; start < total; start += chunkSize) {
        const chunk = inputs.slice(start, start + chunkSize);
        const batch = writeBatch(db);
        const chunkIds: string[] = [];

        for (const input of chunk) {
          const built = buildQuestionDocs(input, writeReview);
          batch.set(doc(db, META_COLLECTION, built.id), built.meta);
          batch.set(doc(db, CONTENT_COLLECTION, built.id), built.content);
          if (built.review) batch.set(doc(db, 'questionReviews', built.review.id), built.review);
          chunkIds.push(built.id);
        }

        try {
          await batch.commit();
          createdIds.push(...chunkIds);
        } catch (chunkErr) {
          const message = (chunkErr as Error).message;
          errors.push(
            `Batch ${Math.floor(start / chunkSize) + 1} (${chunk.length} questions) failed: ${message}`
          );
        }

        options?.onProgress?.(Math.min(start + chunkSize, total), total);
      }

      return {
        // Success as long as the run completed; a partial failure is reported via
        // `failed` + `errors` so the caller can show exactly what landed.
        success: true,
        data: {
          createdIds,
          created: createdIds.length,
          failed: total - createdIds.length,
          errors,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: (error as Error).message,
        data: { createdIds, created: createdIds.length, failed: total - createdIds.length, errors },
      };
    }
  },
};

function dataFromLegacy(meta: any): string | undefined {
  return meta.questionText || meta.text || meta.content;
}

export const paperStorageApi = {
  async uploadPaper(paper: Paper): Promise<ApiResponse<{ storagePath: string }>> {
    try {
      const now = new Date().toISOString();
      const docRef = await addDoc(collection(db, PAPERS_COLLECTION), {
        ...paper,
        createdAt: paper.createdAt || now,
        updatedAt: paper.updatedAt || now,
      });
      return { success: true, data: { storagePath: `papers_universal/${docRef.id}` } };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  },
};

async function readPaper(paperId: string): Promise<Paper | null> {
  const universalRef = doc(db, PAPERS_COLLECTION, paperId);
  const universalSnap = await getDoc(universalRef);
  if (universalSnap.exists()) {
    const d = universalSnap.data();
    return { id: universalSnap.id, ...d } as Paper;
  }
  const legacyRef = doc(db, 'papers', paperId);
  const legacySnap = await getDoc(legacyRef);
  if (legacySnap.exists()) {
    const d = legacySnap.data();
    const createdBy = {
      userId: d.createdBy || '',
      userName: d.createdByName || 'Unknown',
      collegeId: d.collegeId || null,
      collegeName: d.collegeName || '',
      role: 'faculty',
    };
    const questionRefs: PaperQuestionRef[] = (d.questionIds || []).map((qid: string, i: number) => ({
      questionId: qid,
      order: i + 1,
      marks: 1,
      isRequired: true,
    }));
    return {
      id: legacySnap.id,
      title: d.title || '',
      description: d.description || '',
      subjectId: d.subjectId || d.subject || '',
      topicIds: d.topicIds || [],
      questions: questionRefs,
      totalQuestions: questionRefs.length,
      totalMarks: d.totalMarks || questionRefs.length,
      duration: d.duration || 60,
      difficultyDistribution: d.difficultyDistribution || { easy: 0, medium: 0, hard: 0 },
      topicDistribution: d.topicDistribution || {},
      createdBy: (typeof d.createdBy === 'object' && d.createdBy) ? d.createdBy : createdBy,
      visibility: d.visibility || 'college_only',
      sharedWith: d.sharedWith || [],
      isTemplate: !!d.isTemplate,
      status: d.status === 'published' ? 'published' : d.status === 'archived' ? 'archived' : 'draft',
      storagePath: d.storagePath || '',
      usageStats: d.usageStats || { timesUsed: 0, collegesUsing: [] },
      tags: d.tags || [],
      createdAt: toISOString(d.createdAt, new Date().toISOString()),
      updatedAt: toISOString(d.updatedAt, new Date().toISOString()),
    };
  }
  return null;
}

export const paperGeneratorApi = {
  async validateConfig(config: unknown): Promise<ApiResponse<{ isValid: boolean; errors: string[] }>> {
    const c = (config || {}) as Partial<PaperGenerationConfig>;
    const errors: string[] = [];
    if (!c.title) errors.push('Title is required');
    if (!c.subjectId) errors.push('Subject is required');
    if (!c.totalMarks || c.totalMarks <= 0) errors.push('Total marks must be positive');
    return { success: true, data: { isValid: errors.length === 0, errors } };
  },

  async generate(config: PaperGenerationConfig, createdBy: CreatedBy): Promise<ApiResponse<PaperGenerationResult>> {
    try {
      const baseConstraints: any[] = [where('status', '==', 'approved')];
      if (config.subjectId) baseConstraints.push(where('subjectId', '==', config.subjectId));

      const result = await readAllPages<QuestionMetadata>({
        db,
        path: META_COLLECTION,
        constraints: [...baseConstraints, orderBy('createdAt', 'desc')],
        pageSize: 200,
        maxPages: 25,
        map: (d) => ({ id: d.id, ...d.data() } as QuestionMetadata),
      });

      let candidates = result.rows;
      if (config.topicIds?.length) {
        candidates = candidates.filter((q) => config.topicIds!.includes(q.topicId));
      }
      if (config.excludeQuestionIds?.length) {
        candidates = candidates.filter((q) => !config.excludeQuestionIds!.includes(q.id));
      }
      // Enforce visibility so a college only ever pulls public questions plus
      // its own college_only / shared_with questions. See design §2/§6.
      candidates = candidates.filter((q) =>
        isVisibleToCollege(q, createdBy?.collegeId || null, createdBy?.role === 'superadmin'),
      );

      const shuffled = candidates.sort(() => Math.random() - 0.5);
      const needed = config.totalQuestions || config.totalMarks;
      const selected = shuffled.slice(0, Math.max(needed, 1));

      const now = new Date().toISOString();
      const refs: PaperQuestionRef[] = selected.map((q, i) => ({
        questionId: q.id,
        order: i + 1,
        marks: q.marks || Math.max(1, Math.floor(config.totalMarks / Math.max(selected.length, 1))),
        isRequired: true,
      }));

      const totalMarks = refs.reduce((sum, r) => sum + r.marks, 0);
      const distribution = { easy: 0, medium: 0, hard: 0 };
      const topicDistribution: Record<string, number> = {};
      selected.forEach((q) => {
        distribution[q.difficulty] = (distribution[q.difficulty] || 0) + 1;
        topicDistribution[q.topicId] = (topicDistribution[q.topicId] || 0) + 1;
      });

      const paper: Paper = {
        id: '',
        title: config.title,
        description: config.description || '',
        subjectId: config.subjectId,
        topicIds: config.topicIds || [],
        questions: refs,
        totalQuestions: refs.length,
        totalMarks: totalMarks || config.totalMarks,
        duration: config.duration,
        difficultyDistribution: config.difficultyDistribution || distribution,
        topicDistribution,
        createdBy,
        visibility: config.visibility || 'college_only',
        sharedWith: config.sharedWith || [],
        isTemplate: false,
        status: 'draft',
        storagePath: '',
        usageStats: { timesUsed: 0, collegesUsing: [] },
        tags: [],
        createdAt: now,
        updatedAt: now,
      };

      const upload = await paperStorageApi.uploadPaper(paper);
      if (!upload.success || !upload.data) {
        return { success: false, error: upload.error || 'Failed to save paper' };
      }
      paper.id = upload.data.storagePath.split('/')[1] || '';
      paper.storagePath = upload.data.storagePath;

      // Record usage on selected questions.
      const batch = writeBatch(db);
      for (const qid of selected.map((q) => q.id)) {
        batch.update(doc(db, META_COLLECTION, qid), {
          usageCount: increment(1),
        });
      }
      await batch.commit();

      return {
        success: true,
        data: {
          paper,
          warnings: selected.length < (config.totalQuestions || config.totalMarks)
            ? [`Only ${selected.length} approved questions were available.`]
            : [],
          excludedTopics: [],
          usedQuestionIds: selected.map((q) => q.id),
        },
      };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  },

  async generateFromTemplate(
    templateId: string,
    title: string,
    description: string,
    createdBy: CreatedBy,
    visibility: 'public' | 'college_only' | 'shared_with',
    sharedWith?: string[],
  ): Promise<ApiResponse<PaperGenerationResult>> {
    try {
      const templateSnap = await getDoc(doc(db, TEMPLATES_COLLECTION, templateId));
      if (!templateSnap.exists()) return { success: false, error: 'Template not found' };
      const t = templateSnap.data() as PaperTemplate;
      const config: PaperGenerationConfig = {
        templateId,
        title: title || t.name,
        description: description || t.description || '',
        subjectId: t.subjectId,
        topicIds: Object.keys(t.topicDistribution || {}),
        totalQuestions: t.totalMarks,
        totalMarks: t.totalMarks,
        duration: t.duration,
        difficultyDistribution: t.difficultyDistribution,
        randomizeOrder: true,
        randomizeOptions: true,
        visibility,
        sharedWith,
      };
      return this.generate(config, createdBy);
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  },
};

export const paperPreviewApi = {
  async getPaperWithContent(paperId: string): Promise<ApiResponse<{
    paper: Paper;
    questions: Array<{ questionId: string; order: number; marks: number; content: QuestionContent }>;
  }>> {
    try {
      const paper = await readPaper(paperId);
      if (!paper) return { success: false, error: 'Paper not found' };

      const questions: Array<{ questionId: string; order: number; marks: number; content: QuestionContent }> = [];
      for (const ref of paper.questions || []) {
        const res = await questionStorageApi.downloadQuestion(ref.questionId);
        if (res.success && res.data) {
          questions.push({ questionId: ref.questionId, order: ref.order, marks: ref.marks, content: res.data });
        }
      }
      return { success: true, data: { paper, questions } };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  },

  async getStudentPaper(paperId: string): Promise<ApiResponse<{
    paperId: string;
    title: string;
    duration: number;
    totalMarks: number;
    questions: Array<{
      order: number;
      marks: number;
      questionText: string;
      options: Array<{ id: string; text: string }>;
      hasImage: boolean;
      imageUrl?: string;
    }>;
  }>> {
    const preview = await this.getPaperWithContent(paperId);
    if (!preview.success || !preview.data) return { success: false, error: preview.error || 'Paper not found' };

    return {
      success: true,
      data: {
        paperId,
        title: preview.data.paper.title,
        duration: preview.data.paper.duration,
        totalMarks: preview.data.paper.totalMarks,
        questions: preview.data.questions.map((q) => ({
          order: q.order,
          marks: q.marks,
          questionText: q.content.questionText,
          options: q.content.options.map((o) => ({ id: o.id, text: o.text })),
          hasImage: q.content.hasImage,
          imageUrl: q.content.images?.[0]?.url,
        })),
      },
    };
  },
};
