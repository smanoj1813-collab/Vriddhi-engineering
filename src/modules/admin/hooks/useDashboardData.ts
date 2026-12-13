// src/hooks/useDashboardData.ts
// React hook for dashboard data — one-time fetch, manual refresh
// Re-exports types from dashboardApi for convenience

export type { Student, AttendanceRecord, Assessment, AssessmentScore, Activity, DashboardStats } from '../api/dashboardApi'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  fetchStudents,
  fetchAttendanceRecords,
  fetchAssessments,
  fetchScores,
  fetchActivities,
  fetchDashboardCounts,
  getStudentCount,
  getAttendanceRate,
  getWeeklyAttendanceByDay,
  getBranchAttendanceTotals,
  getPerformanceTrend,
  getTopPerformers,
  getActiveAssessmentsCount,
  getPassRate,
  Student,
  AttendanceRecord,
  Assessment,
  AssessmentScore,
  Activity,
  DashboardStats,
} from '../api/dashboardApi'
import { useAuth } from '@/modules/auth/context/AuthContext'

export interface DashboardFilters {
  studentBranch: string
  studentBatch: string
  attendanceBranch: string
  attendanceBatch: string
}

export interface DashboardDataOptions {
  /**
   * When set (HOD/admin portal), students — and the attendance/scores that
   * belong to them — are filtered to this department. Principal and other
   * college-wide viewers simply omit the option.
   */
  department?: string | null
}

export function useDashboardData(options?: DashboardDataOptions) {
  const { user } = useAuth()
  const department = options?.department ?? (['admin', 'hod'].includes(user?.role || '') ? user?.department : null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState<DashboardFilters>({
    studentBranch: 'all',
    studentBatch: 'all',
    attendanceBranch: 'all',
    attendanceBatch: 'all',
  })

  const [students, setStudents] = useState<Student[]>([])
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [assessments, setAssessments] = useState<Assessment[]>([])
  const [scores, setScores] = useState<AssessmentScore[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [stats, setStats] = useState<DashboardStats | null>(null)

  const loadedRef = useRef(false)

  // ─── FETCH ALL DATA ──────────────────────────────────
  const fetchAllData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (user?.role === 'hod' && !department?.trim()) throw new Error('A department assignment is required.')
      const scope = (department || '').trim()
      // Do not blend college-wide aggregates with department results.
      const counts = scope ? {} : await fetchDashboardCounts()
      const [studentsData, attendanceData, assessmentsData, scoresData, activitiesData] = await Promise.all([
        fetchStudents(),
        fetchAttendanceRecords(),
        fetchAssessments(),
        fetchScores(),
        scope ? [] : fetchActivities(),
      ])

      const studentsOut = scope ? studentsData.filter(s => s.department === scope) : studentsData
      const ids = new Set(studentsOut.map(s => s.id))
      const attendanceOut = scope ? attendanceData.filter(r => ids.has(r.studentId)) : attendanceData
      const scoresOut = scope ? scoresData.filter(s => ids.has(s.studentId)) : scoresData
      const testIds = new Set(scoresOut.map(s => s.assessmentId))
      const tests = scope ? assessmentsData.filter(t => t.course === scope || testIds.has(t.id)) : assessmentsData
      setStudents(studentsOut)
      setAttendanceRecords(attendanceOut)
      setAssessments(tests)
      setScores(scoresOut)
      setActivities(activitiesData)
      setStats({
        totalStudents: studentsOut.length, totalAssessments: tests.length, totalScores: scoresOut.length,
        avgAttendance: getAttendanceRate(attendanceOut), passRate: getPassRate(scoresOut),
        activeAssessments: getActiveAssessmentsCount(tests), ...counts,
      })
      loadedRef.current = true
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Dashboard data unavailable. Check permissions and retry.')
    } finally {
      setLoading(false)
    }
  }, [department, user?.role])

  useEffect(() => {
    if (!loadedRef.current) {
      fetchAllData()
    }
  }, [fetchAllData])

  // ─── FILTERED COMPUTED DATA ──────────────────────────
  const filteredStudentCount = useMemo(() =>
    getStudentCount(students, { course: filters.studentBranch, batch: filters.studentBatch }),
    [students, filters.studentBranch, filters.studentBatch]
  )

  const attendanceRate = useMemo(() =>
    getAttendanceRate(attendanceRecords, { course: filters.attendanceBranch, batch: filters.attendanceBatch }),
    [attendanceRecords, filters.attendanceBranch, filters.attendanceBatch]
  )

  const weeklyAttendance = useMemo(() =>
    getWeeklyAttendanceByDay(attendanceRecords),
    [attendanceRecords]
  )

  const branchTotals = useMemo(() =>
    getBranchAttendanceTotals(attendanceRecords),
    [attendanceRecords]
  )

  const performanceTrend = useMemo(() =>
    getPerformanceTrend(scores, assessments),
    [scores, assessments]
  )

  const topPerformers = useMemo(() =>
    getTopPerformers(students, scores, assessments, 5),
    [students, scores, assessments]
  )

  const activeAssessments = useMemo(() =>
    getActiveAssessmentsCount(assessments),
    [assessments]
  )

  const passRate = useMemo(() =>
    getPassRate(scores),
    [scores]
  )

  // ─── ACTIONS ─────────────────────────────────────────
  const updateFilters = useCallback((newFilters: Partial<DashboardFilters>) => {
    setFilters(prev => ({ ...prev, ...newFilters }))
  }, [])

  const refreshData = useCallback(() => {
    loadedRef.current = false
    fetchAllData()
  }, [fetchAllData])

  return {
    loading, error,
    filters,
    filteredStudentCount,
    attendanceRate,
    weeklyAttendance,
    branchTotals,
    performanceTrend,
    topPerformers,
    activeAssessments,
    passRate,
    students,
    attendanceRecords,
    assessments,
    scores,
    activities,
    stats,
    updateFilters,
    refreshData,
  }
}