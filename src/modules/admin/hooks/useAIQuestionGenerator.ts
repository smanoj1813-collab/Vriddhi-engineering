// src/hooks/useAIQuestionGenerator.ts
// ─── AI Question Generator Hook (Fixed with Subject Validation & Bulk Save) ────────

import { useState, useCallback } from 'react';
import { useAuth } from '../../auth/context/AuthContext';
import {
  generateQuestionsWithAI,
  convertToQuestionData,
  convertAllToQuestionData,
} from '../api/aiQuestionApi';
import { createQuestion, bulkImportQuestions } from '../api/questionBankApi';
import type { AIQuestionConfig, AIGenerationResult } from '../types/aiQuestion';
import type { GeneratedQuestion, Question } from '../../admin/types/questionBank';

interface SaveResult {
  saved: Question[];
  failed: { question: GeneratedQuestion; error: string }[];
}

export function useAIQuestionGenerator() {
  const { user } = useAuth();
  // Fallback chain for collegeId — faculty docs often missing collegeId
  const collegeId = user?.collegeId || 
    localStorage.getItem('vriddhi_college_id') || 
    localStorage.getItem('collegeId') ||
    '';

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AIGenerationResult | null>(null);
  const [savedQuestions, setSavedQuestions] = useState<Question[]>([]);

  // ─── Generate ─────────────────────────────────────────
  const generate = useCallback(
    async (config: AIQuestionConfig): Promise<AIGenerationResult> => {
      setGenerating(true);
      setError(null);
      setResult(null);

      try {
        const data = await generateQuestionsWithAI(config);

        // Post-generation validation: ensure all questions have subject
        const missingSubject = data.questions.filter((q: GeneratedQuestion) => !q.subject);
        if (missingSubject.length > 0) {
          console.warn(
            '[useAIQuestionGenerator] Questions still missing subject after API:',
            missingSubject.map((q: GeneratedQuestion) => q.text?.substring(0, 50))
          );
          // Force-inject config subject as last resort
          data.questions = data.questions.map((q: GeneratedQuestion) => ({
            ...q,
            subject: q.subject || config.subject,
          }));
        }

        setResult(data);
        return data;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Generation failed';
        setError(msg);
        throw err;
      } finally {
        setGenerating(false);
      }
    },
    []
  );

  // ─── Save Single Question ─────────────────────────────
  const saveQuestion = useCallback(
    async (
      generated: GeneratedQuestion,
      batch: string,
      branch: string
    ): Promise<Question> => {
      const resolvedCollegeId = collegeId || localStorage.getItem('vriddhi_college_id') || '';
      if (!resolvedCollegeId) throw new Error('Not authenticated — collegeId missing');

      setSaving(true);
      try {
        if (!generated.subject) {
          throw new Error(
            `Cannot save question without subject: "${generated.text?.substring(0, 50)}..."`
          );
        }

        const questionData = convertToQuestionData(
          generated,
          resolvedCollegeId,
          (user as any)?.uid || (user as any)?.id || '',
          user?.name || user?.email || 'Unknown',
          batch,
          branch
        );

        const saved = await createQuestion(resolvedCollegeId, questionData);
        setSavedQuestions((prev) => [...prev, saved]);
        return saved;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save question';
        setError(msg);
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [collegeId, user]
  );

  // ─── Save All Questions (with partial failure handling) ─
  const saveAll = useCallback(
    async (
      generatedQuestions: GeneratedQuestion[],
      batch: string,
      branch: string
    ): Promise<Question[]> => {
      // Try to resolve collegeId with fallbacks
      let resolvedCollegeId = collegeId;
      if (!resolvedCollegeId) {
        try {
          const { db } = await import('@/Firebase/config');
          const { doc, getDoc } = await import('firebase/firestore');
          // Try faculty doc directly
          if (user) {
            const uid = (user as any).uid || (user as any).id;
            const facultyDoc = await getDoc(doc(db, 'faculty', uid));
            if (facultyDoc.exists()) {
              const data = facultyDoc.data() as any;
              resolvedCollegeId = data.collegeId || data.college_id || '';
              if (resolvedCollegeId) {
                console.log('[saveAll] Found collegeId from faculty doc:', resolvedCollegeId);
                localStorage.setItem('vriddhi_college_id', resolvedCollegeId);
              }
            }
          }
          // NOTE: there is deliberately no "first college in the colleges
          // collection" fallback here. A missing collegeId used to pick an
          // arbitrary college to save questions into, which is a cross-tenant
          // write footgun. The save below is still gated by the Firestore rules
          // on the caller's collegeId claim, so fail closed instead.
        } catch (e) {
          console.error('[saveAll] Failed to resolve collegeId:', e);
        }
      }

      if (!resolvedCollegeId) throw new Error('Not authenticated — collegeId missing. Please ensure faculty profile has collegeId field in Firestore > faculty collection.');

      setSaving(true);
      setError(null);

      try {
        // Pre-validate all questions
        const { valid, invalid } = convertAllToQuestionData(
          generatedQuestions,
          resolvedCollegeId,
          (user as any)?.uid || (user as any)?.id || '',
          user?.name || user?.email || 'Unknown',
          batch,
          branch
        );

        if (invalid.length > 0) {
          console.warn('[saveAll] Pre-validation failures:', invalid);
        }

        if (valid.length === 0) {
          throw new Error(
            `All ${generatedQuestions.length} questions failed validation. ` +
            `Errors: ${invalid.map((i) => i.error).join('; ')}`
          );
        }

        // ═══ FIX: Use bulkImportQuestions with correct BulkImportResult shape ═══
        console.log('[saveAll] Sending bulk payload:', {
          collegeId: resolvedCollegeId,
          questionCount: valid.length,
          firstQuestion: valid[0],
        });

        const bulkResult = await bulkImportQuestions(resolvedCollegeId, valid);

        console.log('[saveAll] Bulk result:', JSON.stringify(bulkResult, null, 2));
        console.log('[saveAll] Errors:', bulkResult.errors);

        // ═══ FIX: Use correct BulkImportResult properties ═══
        const savedCount = bulkResult.success || 0;
        const failedCount = bulkResult.failed || 0;
        const importedIds = bulkResult.importedIds || bulkResult.createdIds || [];

        if (failedCount > 0) {
          console.warn(`[saveAll] ${failedCount} questions failed in bulk save`, bulkResult.errors);
          // If bulk failed, try individual saves as fallback
          if (savedCount === 0) {
            console.log('[saveAll] Bulk failed completely, trying individual saves...');
            let individualSuccess = 0;
            const individualIds: string[] = [];
            for (let i = 0; i < valid.length; i++) {
              try {
                const single = await (await import('../api/questionBankApi')).createQuestion(resolvedCollegeId, valid[i] as any);
                individualIds.push(single.id);
                individualSuccess++;
                console.log(`[saveAll] Individual save ${i+1}/${valid.length} succeeded:`, single.id);
              } catch (e: any) {
                console.error(`[saveAll] Individual save ${i+1} failed:`, e.message);
              }
            }
            if (individualSuccess > 0) {
              // Use individual results
              const saved: Question[] = individualIds.map((id, idx) => ({
                id,
                text: valid[idx]?.text || '',
                type: valid[idx]?.type || 'mcq',
                difficulty: valid[idx]?.difficulty || 'medium',
                subject: valid[idx]?.subject || '',
                marks: valid[idx]?.marks || 1,
                tags: valid[idx]?.tags || [],
                createdBy: valid[idx]?.createdBy || '',
                createdByName: valid[idx]?.createdByName || '',
                collegeId: valid[idx]?.collegeId || '',
                status: 'active',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }));
              setSavedQuestions((prev) => [...prev, ...saved]);
              return saved;
            }
          }
          setError(`Saved ${savedCount}/${valid.length} questions. ${failedCount} failed. Errors: ${(bulkResult.errors || []).slice(0,3).join('; ')}`);
        }

        // Build minimal Question objects from importedIds for state update
        // (Backend doesn't return full Question objects in bulk response)
        const saved: Question[] = importedIds.map((id, idx) => ({
          id,
          text: valid[idx]?.text || '',
          type: valid[idx]?.type || 'mcq',
          difficulty: valid[idx]?.difficulty || 'medium',
          subject: valid[idx]?.subject || '',
          marks: valid[idx]?.marks || 1,
          tags: valid[idx]?.tags || [],
          createdBy: valid[idx]?.createdBy || '',
          createdByName: valid[idx]?.createdByName || '',
          collegeId: valid[idx]?.collegeId || '',
          status: 'active',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }));

        setSavedQuestions((prev) => [...prev, ...saved]);
        return saved;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save questions';
        console.error('[saveAll] Error:', msg);
        setError(msg);
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [collegeId, user]
  );

  // ─── Clear ────────────────────────────────────────────
  const clear = useCallback(() => {
    setResult(null);
    setError(null);
    setSavedQuestions([]);
  }, []);

  return {
    generating,
    saving,
    error,
    result,
    savedQuestions,
    generate,
    saveQuestion,
    saveAll,
    clear,
  };
}