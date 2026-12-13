// src/modules/admin/api/resultImportApi.ts
// University Result Importer API - BCU, BNU, Davangere, Rani Channamma

import * as XLSX from '@e965/xlsx';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/Firebase/config';
import { calculateSGPA } from '@/shared/utils/bcuCompliance';
import { getCourseWeightage } from '@/shared/utils/engineeringScheme';
import {
  checkSchemePassCriteria,
  getSchemeGradeFromMarks,
  DEFAULT_SCHEME_PACK,
  type UniversitySchemePack,
} from '@/shared/utils/schemeEngine';
import { getCollegeSchemePack } from './schemePackApi';
import { normalizeSchemePackScopeValue, type SchemePackContext } from '@/shared/utils/schemePackResolution';
import type { ResultImportRow, ResultImportPreview, ParsedResult } from '../types/resultImport';

/** Pack resolutions are cached per college/programme/branch/batch for an import session. */
const packMemo = new Map<string, Promise<Awaited<ReturnType<typeof getCollegeSchemePack>>>>();
async function resolveSchemePack(context: SchemePackContext = {}) {
  let collegeId = '';
  try { collegeId = getCollegeId(); } catch { /* fall through to default */ }
  if (!collegeId) {
    return { pack: DEFAULT_SCHEME_PACK, schemePackId: null, origin: 'preset' as const, resolution: 'platform' as const };
  }
  const key = [collegeId, context.programId, context.branchId, context.admissionBatch]
    .map(normalizeSchemePackScopeValue)
    .join('|');
  if (!packMemo.has(key)) {
    packMemo.set(key, getCollegeSchemePack(collegeId, context).catch(() => ({
      pack: DEFAULT_SCHEME_PACK,
      schemePackId: null,
      origin: 'preset' as const,
      resolution: 'platform' as const,
    })));
  }
  return packMemo.get(key)!;
}

function getCollegeId(): string {
  const id = localStorage.getItem('vriddhi_college_id');
  if (!id) throw new Error('No college ID found');
  return id;
}

function numeric(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toString(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

// Parse Excel/CSV file for result import
export async function parseResultFile(file: File): Promise<ResultImportPreview> {
  getCollegeId();
  packMemo.clear();
  const fallbackPack = await resolveSchemePack();
  let primaryPack: UniversitySchemePack | undefined;
  const schemePacks: Record<string, UniversitySchemePack> = {};
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as any[][];

  if (jsonData.length < 2) {
    throw new Error('File is empty or has no data rows. Need header + at least 1 data row.');
  }

  const headers = (jsonData[0] as string[]).map(h => String(h).trim().toLowerCase().replace(/\s+/g, ''));
  const rows: ResultImportRow[] = [];
  const errors: Array<{ rowNumber: number; message: string }> = [];
  const warnings: Array<{ rowNumber: number; message: string }> = [];

  // Map header indices
  const headerMap: Record<string, number> = {};
  headers.forEach((h, idx) => {
    headerMap[h] = idx;
    // Aliases
    if (h === 'usn' || h === 'registrationno' || h === 'registrationnumber') headerMap['regno'] = idx;
    if (h === 'studentname' || h === 'name') headerMap['name'] = idx;
    if (h === 'subjectcode' || h === 'code' || h === 'coursecode') headerMap['subjectcode'] = idx;
    if (h === 'subjectname' || h === 'subject' || h === 'coursename') headerMap['subjectname'] = idx;
    if (h === 'internalmarks' || h === 'ia' || h === 'internal') headerMap['internal'] = idx;
    if (h === 'externalmarks' || h === 'external' || h === 'university' || h === 'ue') headerMap['external'] = idx;
    if (h === 'totalmarks' || h === 'total' || h === 'marks') headerMap['total'] = idx;
    if (['course', 'program', 'programme', 'degree', 'courseprogram'].includes(h)) headerMap['program'] = idx;
    if (['branch', 'department', 'dept', 'specialization'].includes(h)) headerMap['branch'] = idx;
    if (['admissionbatch', 'batch', 'academicyear'].includes(h)) headerMap['batch'] = idx;
    if (['coursetype', 'subjecttype', 'classification'].includes(h)) headerMap['coursetype'] = idx;
  });

  const requiredHeaders = ['regno', 'subjectcode', 'subjectname', 'semester', 'credits', 'internal', 'external'];
  const missingHeaders = requiredHeaders.filter(h => headerMap[h] === undefined);
  if (missingHeaders.length > 0) {
    throw new Error(`Missing required columns: ${missingHeaders.join(', ')}. Found: ${headers.join(', ')}. Expected: regNo, name, semester, subjectCode, subjectName, internal, external, total, credits, grade etc.`);
  }

  for (let i = 1; i < jsonData.length; i++) {
    const rowData = jsonData[i] as any[];
    if (!rowData || rowData.length === 0 || rowData.every(cell => cell == null || String(cell).trim() === '')) {
      continue; // Skip empty rows
    }

    const get = (key: string): string => {
      const idx = headerMap[key];
      if (idx === undefined) return '';
      return toString(rowData[idx]);
    };

    const getNum = (key: string): number | undefined => {
      const val = get(key);
      if (!val) return undefined;
      const num = Number(val);
      return Number.isFinite(num) ? num : undefined;
    };

    const regNo = get('regno') || get('usn');
    const subjectCode = get('subjectcode');
    const subjectName = get('subjectname');

    if (!regNo || !subjectCode) {
      errors.push({ rowNumber: i + 1, message: `Missing regNo or subjectCode at row ${i + 1}` });
      continue;
    }

    const course = get('program') || get('course');
    const branch = get('branch');
    const batch = get('batch') || get('academicyear');
    const courseType = get('coursetype') || 'theory';
    const resolvedPack = await resolveSchemePack({ programId: course, branchId: branch, admissionBatch: batch });
    const pack = resolvedPack.pack;
    primaryPack ??= pack;
    schemePacks[pack.code] = pack;
    const weightage = getCourseWeightage(courseType, pack);

    const internal = getNum('internal');
    const external = getNum('external');
    let total = getNum('total');
    const credits = getNum('credits');
    const semester = getNum('semester') ?? 0;
    const maxMarks = getNum('maxmarks') || (weightage.internal + weightage.external) || 100;

    // Auto-calculate total if not provided but internal+external present
    if (total === undefined && internal !== undefined && external !== undefined) {
      total = internal + external;
    }

    // Validate marks
    const rowErrors: string[] = [];
    const rowWarnings: string[] = [];
    if (!subjectName || !Number.isInteger(semester) || semester < 1 || semester > 20 || credits == null || credits < 0 || credits > 30) {
      rowErrors.push('A subject, valid semester and explicit credits are required');
    }
    if (internal == null || external == null || total == null || Math.abs(total - internal - external) > 0.01 || maxMarks <= 0) {
      rowErrors.push('Verify internal, external and total marks');
    }
    if (['total', 'gradepoint', 'maxmarks'].some(key => get(key) && getNum(key) == null)) rowErrors.push('Invalid numeric column');

    if (internal !== undefined && (internal < 0 || internal > weightage.internal)) {
      rowErrors.push(`Internal ${internal} out of expected 0-${weightage.internal} range for ${courseType} under ${pack.code}`);
    }
    if (external !== undefined && (external < 0 || external > weightage.external)) {
      rowErrors.push(`External ${external} out of expected 0-${weightage.external} range for ${courseType} under ${pack.code}`);
    }
    if (total !== undefined && (total < 0 || total > maxMarks)) {
      rowErrors.push(`Total ${total} out of 0-${maxMarks} range`);
    }

    // Check pass criteria against the cohort-resolved scheme pack.
    const passCheck = external !== undefined && total !== undefined
      ? checkSchemePassCriteria(
          {
            semesterEndMarks: external,
            internalMarks: internal || 0,
            maxSemesterEndMarks: weightage.external,
            maxInternalMarks: weightage.internal,
          },
          pack,
        )
      : null;
    if (passCheck && !passCheck.isPass) {
      rowWarnings.push(`Fail per ${pack.code}: ${passCheck.remarks}`);
    }

    const autoGrade = total === undefined ? undefined : getSchemeGradeFromMarks(total, maxMarks, pack);
    const grade = get('grade') || autoGrade?.grade;
    const gradePoint = getNum('gradepoint') ?? autoGrade?.gradePoint;
    const resultRaw = get('result').toUpperCase();
    let result: 'P' | 'F' | 'A' | 'W' | 'PASS' | 'FAIL' = passCheck ? (passCheck.isPass ? 'P' : 'F') : 'P';
    if (resultRaw && !['P', 'PASS', 'PASSED', 'F', 'FAIL', 'FAILED'].includes(resultRaw)) rowErrors.push('Absent, withheld or unknown results require registrar review');
    if (resultRaw) {
      if (['F', 'FAIL', 'FAILED'].includes(resultRaw)) result = 'F';
      else if (['A', 'ABSENT'].includes(resultRaw)) result = 'A';
      else if (['W', 'WITHHELD'].includes(resultRaw)) result = 'W';
      else result = passCheck && !passCheck.isPass ? 'F' : 'P';
    }

    if (result === 'F' && ((get('grade') && get('grade').toUpperCase() !== 'F') || (getNum('gradepoint') ?? 0) !== 0)) {
      rowErrors.push('The supplied grade conflicts with a failing outcome');
    }
    if (result === 'P' && grade?.toUpperCase() === 'F') rowErrors.push('Fail grade conflicts with passing outcome');
    rows.push({
      rowNumber: i + 1,
      regNo,
      usn: get('usn') || regNo,
      name: get('name') || get('studentname') || 'Unknown',
      email: get('email'),
      course,
      branch,
      batch,
      courseType,
      schemePack: pack,
      schemePackId: resolvedPack.schemePackId,
      schemePackResolution: resolvedPack.resolution,
      semester,
      subjectCode,
      subjectName,
      credits,
      internal,
      external,
      total,
      maxMarks,
      grade: result === 'F' ? 'F' : grade,
      gradePoint: result === 'F' ? 0 : gradePoint,
      result,
      sgpa: getNum('sgpa'),
      cgpa: getNum('cgpa'),
      marksCardNo: get('markscardno'),
      isValid: rowErrors.length === 0,
      errors: rowErrors,
      warnings: rowWarnings,
    });

    if (rowErrors.length > 0) {
      errors.push({ rowNumber: i + 1, message: rowErrors.join('; ') });
    }
    if (rowWarnings.length > 0) {
      rowWarnings.forEach(w => warnings.push({ rowNumber: i + 1, message: w }));
    }
  }

  // Summary
  const uniqueStudents = new Set(rows.map(r => r.regNo)).size;
  const totalSubjects = rows.length;
  const passCount = rows.filter(r => r.result === 'P' || r.result === 'PASS').length;
  const failCount = rows.filter(r => r.result === 'F' || r.result === 'FAIL').length;
  const totalMarks = rows.reduce((sum, r) => sum + (r.total || 0), 0);
  const averageMarks = rows.length > 0 ? totalMarks / rows.length : 0;

  const gradeDistribution: Record<string, number> = {};
  rows.forEach(r => {
    if (r.grade) {
      gradeDistribution[r.grade] = (gradeDistribution[r.grade] || 0) + 1;
    }
  });

  return {
    rows,
    schemePack: primaryPack ?? fallbackPack.pack,
    schemePacks,
    summary: {
      totalStudents: uniqueStudents,
      totalSubjects,
      uniqueStudents,
      averageMarks,
      passCount,
      failCount,
      passPercentage: totalSubjects > 0 ? (passCount / totalSubjects) * 100 : 0,
      gradeDistribution,
    },
    errors,
    warnings,
  };
}

// Group rows by student for SGPA calculation
export function groupResultsByStudent(
  rows: ResultImportRow[],
  pack: UniversitySchemePack = DEFAULT_SCHEME_PACK,
): ParsedResult[] {
  const byStudent = new Map<string, ResultImportRow[]>();

  rows.forEach(row => {
    const key = JSON.stringify([row.regNo, row.semester]);
    if (!byStudent.has(key)) byStudent.set(key, []);
    byStudent.get(key)!.push(row);
  });

  const results: ParsedResult[] = [];

  byStudent.forEach((studentRows) => {
    const first = studentRows[0];
    const { regNo } = first;
    
    const subjects = studentRows.map(r => {
      const rowPack = r.schemePack || pack;
      const weightage = getCourseWeightage(r.courseType || 'theory', rowPack);
      const internal = r.internal || 0;
      const external = r.external || 0;
      const total = r.total ?? (internal + external);
      const maxMarks = r.maxMarks || weightage.internal + weightage.external || 100;

      // Auto grade if not provided, using this student's resolved cohort pack.
      let grade = r.grade;
      let gradePoint = r.gradePoint;
      let isPass = r.result === 'P' || r.result === 'PASS';

      if (!grade || gradePoint === undefined) {
        const gradeInfo = getSchemeGradeFromMarks(total, maxMarks, rowPack);
        grade = grade || gradeInfo.grade;
        gradePoint = gradePoint ?? gradeInfo.gradePoint;
        isPass = gradeInfo.grade !== 'F';
      }

      // Each course type may carry its own internal/external denominator.
      const passCheck = checkSchemePassCriteria(
        {
          semesterEndMarks: external,
          internalMarks: internal,
          maxSemesterEndMarks: weightage.external,
          maxInternalMarks: weightage.internal,
        },
        rowPack,
      );
      if (!passCheck.isPass) isPass = false;

      return {
        subjectCode: r.subjectCode,
        subjectName: r.subjectName,
        credits: r.credits ?? 0,
        courseType: r.courseType,
        internal,
        external,
        total,
        maxMarks,
        grade: grade || 'F',
        gradePoint: gradePoint || 0,
        result: isPass ? 'P' as const : 'F' as const,
        isPass,
      };
    });

    const totalMarks = subjects.reduce((sum, s) => sum + s.total, 0);
    const maxTotalMarks = subjects.reduce((sum, s) => sum + s.maxMarks, 0);
    const percentage = maxTotalMarks > 0 ? (totalMarks / maxTotalMarks) * 100 : 0;
    
    const sgpa = calculateSGPA(subjects.map(s => ({ credits: s.credits, gradePoint: s.gradePoint })));
    const creditsEarned = subjects.filter(s => s.isPass).reduce((sum, s) => sum + s.credits, 0);
    const totalCredits = subjects.reduce((sum, s) => sum + s.credits, 0);
    
    const failedSubjects = subjects.filter(s => !s.isPass).length;
    let result: 'PASS' | 'FAIL' | 'ATKT' = 'PASS';
    if (failedSubjects > 0) {
      result = failedSubjects <= 2 ? 'ATKT' : 'FAIL'; // ATKT if 1-2 subjects failed (BCU)
    }

    results.push({
      studentId: undefined, // Will be resolved
      studentName: first.name,
      regNo,
      usn: first.usn,
      semester: first.semester,
      course: first.course,
      branch: first.branch,
      batch: first.batch,
      schemePackId: first.schemePackId,
      schemePackCode: first.schemePack?.code || pack.code,
      schemePackResolution: first.schemePackResolution,
      subjects,
      totalMarks,
      maxTotalMarks,
      percentage,
      sgpa,
      result,
      creditsEarned,
      totalCredits,
    });
  });

  return results;
}

// One file = one audited draft transaction. Never write an official grade,
// publication, notification, or profile CGPA directly from the browser.
export async function importResults(
  parsedResults: ParsedResult[], academicYear: string, examType: 'regular', scheme: string,
) {
  const records = parsedResults.flatMap(student => student.subjects.map(subject => ({
    regNo: student.regNo, semester: student.semester, subject: subject.subjectName, code: subject.subjectCode,
    internal: subject.internal, external: subject.external, total: subject.total, maxMarks: subject.maxMarks,
    credits: subject.credits, grade: subject.grade, gradePoint: subject.gradePoint, result: subject.result,
  })));
  if (!records.length || records.length > 200) throw new Error('Import 1–200 subject rows per file. No rows were submitted.');
  const save = httpsCallable<Record<string, unknown>, { saved: number; unchanged: number }>(functions, 'saveDraftGradeRecords');
  const response = await save({ collegeId: getCollegeId(), source: 'university', academicYear, examType, scheme, records });
  if (response.data.saved + response.data.unchanged !== records.length) throw new Error('Incomplete response. Check Grade Records before retrying.');
  return response.data;
}

export function downloadResultTemplate() {
  const headers = ['regNo', 'name', 'semester', 'subjectCode', 'subjectName', 'credits', 'internal', 'external', 'total', 'grade', 'gradePoint', 'result', 'course', 'batch', 'sgpa'];
  const sampleRows = [
    ['BCU2024BCA001', 'Ramesh Kumar', '3', 'BCA301', 'Data Structures', '4', '18', '65', '83', 'A+', '9', 'P', 'BCA', '2024-25', '8.5'],
    ['BCU2024BCA001', 'Ramesh Kumar', '3', 'BCA302', 'DBMS', '4', '16', '58', '74', 'A', '8', 'P', 'BCA', '2024-25', '8.5'],
    ['BCU2024BCA002', 'Priya S', '3', 'BCA301', 'Data Structures', '4', '15', '35', '50', 'B', '6', 'P', 'BCA', '2024-25', '6.5'],
  ];

  const csvContent = [headers.join(','), ...sampleRows.map(row => row.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bcu_result_import_template.csv';
  a.click();
  URL.revokeObjectURL(url);
}
