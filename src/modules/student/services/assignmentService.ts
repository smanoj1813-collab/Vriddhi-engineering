// src/modules/student/services/assignmentService.ts
// Server-authorized assignment submission with tracked Storage upload sessions.
import { uploadPrivateFile } from '@/shared/api/privateUploads';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/Firebase/config';
import type { AssignmentSubmission, SubmissionFile } from '../types/student';
import { validateDriveLink } from '@/shared/utils/driveLink';

export interface SubmitAssignmentOptions {
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

interface UploadedSubmissionFile {
  name: string;
  storagePath: string;
  contentType: string;
  size: number;
  /** Present only for Drive-link attachments. */
  kind?: 'file' | 'driveLink';
  url?: string;
}

/** A Google Drive file link submitted instead of (or alongside) an upload. */
export interface SubmissionDriveLink {
  /** Short label the student gives the link (shown to faculty). */
  name: string;
  /** Canonical https://drive.google.com/file/d/{id}/view URL. */
  url: string;
}

interface BeginSubmissionResponse {
  sessionId: string;
  studentId: string;
  uploadBase: string;
  expiresAt: string;
}

interface FinalizeSubmissionResponse {
  id: string;
  assignmentId: string;
  studentId: string;
  status: string;
  submittedAt: string;
  files: UploadedSubmissionFile[];
  remarks: string;
}

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 10;
const ALLOWED_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.txt',
  '.jpg', '.jpeg', '.png', '.gif', '.webp',
];
const ALLOWED_CONTENT_TYPES = /^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|text\/plain|image\/.*)$/;

const beginSubmission = httpsCallable<
  { assignmentId: string },
  BeginSubmissionResponse
>(functions, 'beginMyAssignmentSubmission');

const finalizeSubmission = httpsCallable<
  {
    assignmentId: string;
    sessionId: string;
    remarks: string;
    files: UploadedSubmissionFile[];
  },
  FinalizeSubmissionResponse
>(functions, 'finalizeMyAssignmentSubmission');

const cancelSubmission = httpsCallable<
  { sessionId: string },
  { success: boolean }
>(functions, 'cancelMyAssignmentSubmission');

export function validateFile(file: File): { valid: boolean; error?: string } {
  if (file.size < 1) {
    return { valid: false, error: `"${file.name}" is empty.` };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { valid: false, error: `"${file.name}" exceeds the 10 MB limit.` };
  }
  const lower = file.name.toLowerCase();
  const allowedExtension = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!allowedExtension || !ALLOWED_CONTENT_TYPES.test(file.type)) {
    return { valid: false, error: `"${file.name}" is not an allowed file type.` };
  }
  return { valid: true };
}

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export function getAllowedFileTypes(): string[] {
  return [...ALLOWED_EXTENSIONS];
}

export function isImageFile(fileName: string): boolean {
  return /\.(jpg|jpeg|png|gif|webp)$/i.test(fileName);
}

/**
 * Creates an expiring server-side upload session, uploads each validated file,
 * and asks the server to verify Storage metadata and transactionally finalize
 * exactly one submission. Failed sessions are cancelled and cleaned up.
 *
 * `links` are optional Google Drive attachments: no bytes are uploaded for
 * them (the file stays in the student's own Drive), so they cost nothing in
 * storage. The server accepts ONLY canonical drive.google.com file links.
 */
export async function submitAssignmentWithAttachments(
  assignmentId: string,
  studentId: string,
  files: File[],
  links: SubmissionDriveLink[],
  remarks: string,
  options: SubmitAssignmentOptions = {}
): Promise<AssignmentSubmission> {
  if (!assignmentId || !studentId) {
    throw new Error('Missing assignment or student profile.');
  }
  const attachmentCount = files.length + links.length;
  if (attachmentCount < 1 || attachmentCount > MAX_FILES) {
    throw new Error(`Attach between 1 and ${MAX_FILES} files or Drive links.`);
  }
  if (remarks.length > 2000) {
    throw new Error('Comments cannot exceed 2,000 characters.');
  }
  files.forEach((file) => {
    const result = validateFile(file);
    if (!result.valid) throw new Error(result.error);
  });
  links.forEach((link) => {
    if (!link.name.trim()) {
      throw new Error('Each Drive link needs a short label so your instructor knows what it is.');
    }
    const check = validateDriveLink(link.url);
    if (!check.valid) throw new Error(check.error || 'Invalid Drive link.');
  });

  let sessionId = '';

  try {
    if (options.signal?.aborted) throw new Error('Upload cancelled.');
    const session = (await beginSubmission({ assignmentId })).data;
    sessionId = session.sessionId;
    if (session.studentId !== studentId) {
      throw new Error('Your student profile changed. Refresh the page and try again.');
    }

    const uploaded: UploadedSubmissionFile[] = [];
    for (let index = 0; index < files.length; index++) {
      if (options.signal?.aborted) throw new Error('Upload cancelled.');
      const file = files[index];
      const storagePath = await uploadPrivateFile(file, { kind: 'assignment', assignmentId, sessionId, slot: index });
      uploaded.push({
        name: file.name,
        storagePath,
        contentType: file.type,
        size: file.size,
      });
      options.onProgress?.(
        files.length > 0 ? Math.round(((index + 1) / files.length) * 90) : 90
      );
    }

      const linkEntries: UploadedSubmissionFile[] = links.map((link) => ({
        name: link.name.trim().slice(0, 150),
        storagePath: '',
        contentType: '',
        size: 0,
        kind: 'driveLink',
        url: link.url,
      }));

      const finalized = (await finalizeSubmission({
        assignmentId,
        sessionId,
        remarks: remarks.trim(),
        files: [...uploaded, ...linkEntries],
      })).data;
    options.onProgress?.(100);

    const submissionFiles: SubmissionFile[] = finalized.files.map((file, index) => ({
      id: `${index}-${file.storagePath || file.url || file.name}`,
      name: file.name,
      url: file.url || '',
      type: file.contentType || (file.kind === 'driveLink' ? 'driveLink' : undefined),
      size: file.size,
      storagePath: file.storagePath || undefined,
      kind: file.kind,
    }));

    return {
      id: finalized.id,
      assignmentId: finalized.assignmentId,
      studentId: finalized.studentId,
      files: submissionFiles,
      remarks: finalized.remarks,
      status: finalized.status,
      submittedAt: finalized.submittedAt,
    };
  } catch (error) {
    // Never delete a completed submission on a lost finalization response.
    // The cleanup job retries any draft the cancellation could not reach.
    if (sessionId) await cancelSubmission({ sessionId }).catch(() => undefined);
    throw error;
  }
}

export async function submitAssignmentWithFiles(
  assignmentId: string,
  studentId: string,
  files: File[],
  remarks: string,
  options?: SubmitAssignmentOptions
): Promise<AssignmentSubmission> {
  return submitAssignmentWithAttachments(assignmentId, studentId, files, [], remarks, options);
}

export async function submitAssignment(
  assignmentId: string,
  studentId: string,
  files: File[],
  remarks?: string
): Promise<AssignmentSubmission> {
  return submitAssignmentWithAttachments(assignmentId, studentId, files, [], remarks || '');
}
