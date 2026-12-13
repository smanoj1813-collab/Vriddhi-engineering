// src/pages/Journey.tsx
// Journey page with College, Faculty, and Student tabs
// Uses useJourney hooks — NO direct Firestore calls. NO onSnapshot.

import React, { useState, useMemo, useEffect } from 'react'
import {
  GraduationCap, Users, Building2, Award, Calendar, CheckCircle, Circle,
  TrendingUp, AlertTriangle, Target, ArrowRight, BookOpen, Star,
  MapPin, Zap, BarChart3, Clock, Trophy, Lightbulb,
  TrendingDown, Minus, User, Layers, Activity, Loader2
} from 'lucide-react'
import { useDashboardData } from '../../admin/hooks/useDashboardData'
import { useCollegeJourney, useFacultyJourney, useStudentJourney, useFacultyTimeline, useStudentTimeline } from '../hooks/useJourney'
import PWAInstallCard from '@/shared/components/PWAInstallCard'

// ─── Helper Components ──────────────────────────────────

type MilestoneStatus = 'completed' | 'active' | 'upcoming' | 'warning'

const StatusBadge = ({ status }: { status: MilestoneStatus }) => {
  const styles = {
    completed: 'bg-emerald-100 dark:bg-emerald-900/30 text-green-400 border-green-500/30',
    active: 'bg-amber-100 dark:bg-amber-900/30 text-amber-400 border-amber-500/30',
    upcoming: 'bg-slate-500/20 text-slate-600 dark:text-slate-400 border-slate-500/30',
    warning: 'bg-red-500/20 text-red-400 border-red-500/30',
  }
  const labels = { completed: 'Completed', active: 'In Progress', upcoming: 'Upcoming', warning: 'At Risk' }
  return <span className={`text-xs px-2.5 py-1 rounded-full border ${styles[status]}`}>{labels[status]}</span>
}

const StatusIcon = ({ status }: { status: MilestoneStatus }) => {
  const styles = {
    completed: 'bg-emerald-100 dark:bg-emerald-900/30 border-green-500 text-green-400',
    active: 'bg-amber-100 dark:bg-amber-900/30 border-amber-500 text-amber-400',
    upcoming: 'bg-slate-700 border-slate-600 text-slate-400',
    warning: 'bg-red-500/20 border-red-500 text-red-400',
  }
  return (
    <div className={`absolute left-0 w-9 h-9 rounded-full flex items-center justify-center border-2 ${styles[status]}`}>
      {status === 'completed' ? <CheckCircle className="w-4 h-4" /> :
       status === 'active' ? <TrendingUp className="w-4 h-4" /> :
       status === 'warning' ? <AlertTriangle className="w-4 h-4" /> :
       <Circle className="w-4 h-4" />}
    </div>
  )
}

const TrendIcon = ({ trend }: { trend: 'up' | 'down' | 'stable' }) => {
  if (trend === 'up') return <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
  if (trend === 'down') return <TrendingDown className="w-4 h-4 text-red-600 dark:text-red-400" />
  return <Minus className="w-4 h-4 text-slate-400" />
}

interface Suggestion {
  type: 'strength' | 'warning' | 'opportunity'
  title: string
  description: string
  action?: string
}

const SuggestionCard = ({ suggestion }: { suggestion: Suggestion }) => {
  const styles = {
    strength: 'border-green-500/30 bg-green-500/5',
    warning: 'border-red-500/30 bg-red-500/5',
    opportunity: 'border-amber-500/30 bg-amber-500/5',
  }
  const icons = {
    strength: <Zap className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
    warning: <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />,
    opportunity: <Target className="w-5 h-5 text-amber-600 dark:text-amber-400" />,
  }
  const labels = { strength: 'Strength', warning: 'Warning', opportunity: 'Opportunity' }

  return (
    <div className={`p-4 rounded-xl border ${styles[suggestion.type]} flex items-start gap-3`}>
      <div className="mt-0.5">{icons[suggestion.type]}</div>
      <div className="flex-1">
        <div className="flex items-center gap-2 mb-1">
          <span className={`text-xs font-semibold uppercase tracking-wider ${
            suggestion.type === 'strength' ? 'text-green-400' :
            suggestion.type === 'warning' ? 'text-red-400' : 'text-amber-400'
          }`}>{labels[suggestion.type]}</span>
        </div>
        <h4 className="font-semibold text-slate-900 dark:text-white text-sm mb-1">{suggestion.title}</h4>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-2">{suggestion.description}</p>
        {suggestion.action && (
          <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/50 px-2.5 py-1.5 rounded-lg w-fit">
            <ArrowRight className="w-3 h-3" /><span>{suggestion.action}</span>
          </div>
        )}
      </div>
    </div>
  )
}

interface Milestone {
  id: string
  title: string
  date: string
  status: MilestoneStatus
  description: string
  metric?: string
}

const Timeline = ({ milestones }: { milestones: Milestone[] }) => (
  <div className="relative">
    <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-slate-700" />
    <div className="space-y-6">
      {milestones.map((m) => (
        <div key={m.id} className="relative flex items-start gap-4 pl-12">
          <StatusIcon status={m.status} />
          <div className="flex-1 p-4 rounded-xl glass-card/50">
            <div className="flex items-center justify-between mb-1">
              <h4 className="font-semibold text-slate-900 dark:text-white">{m.title}</h4>
              <StatusBadge status={m.status} />
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-1">{m.description}</p>
            <div className="flex items-center gap-4">
              <span className="text-xs text-slate-500 flex items-center gap-1"><Calendar className="w-3 h-3" /> {m.date}</span>
              {m.metric && <span className="text-xs text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded">{m.metric}</span>}
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
)

const StatCard = ({ label, value, icon, color }: { label: string; value: string | number; icon: React.ReactNode; color: string }) => (
  <div className="glass-card p-4">
    <div className="flex items-center gap-3 mb-2">
      <div className={color}>{icon}</div>
      <span className="text-slate-600 dark:text-slate-400 text-sm">{label}</span>
    </div>
    <p className="text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
  </div>
)

// ─── College Journey ────────────────────────────────────

const CollegeJourney = () => {
  const { filteredStudentCount, attendanceRate, activeAssessments, passRate, topPerformers, weeklyAttendance, students, loading, error } = useDashboardData()
  const { milestones, loading: milestonesLoading } = useCollegeJourney()
  if (error) return <p role="alert">College data unavailable: {error}</p>

  const stats = [
    { label: 'Active Students', value: filteredStudentCount, icon: <Users className="w-5 h-5" />, color: 'text-blue-400' },
    { label: 'Attendance Rate', value: `${attendanceRate}%`, icon: <CheckCircle className="w-5 h-5" />, color: 'text-emerald-400' },
    { label: 'Active Assessments', value: activeAssessments, icon: <BookOpen className="w-5 h-5" />, color: 'text-purple-400' },
    { label: 'Pass Rate', value: `${passRate}%`, icon: <TrendingUp className="w-5 h-5" />, color: 'text-green-400' },
  ]

  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const maxAttendance = Math.max(...weeklyAttendance.map(d => d.total), 1)

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-sm">
        <p className="font-bold text-teal-800 dark:text-teal-200">Connected Timeline — Real Data Sources</p>
        <p className="text-teal-700 dark:text-teal-300 text-xs mt-1">Auto-generates milestones from: Exam Sessions, University Notifications (Uniclare-style alerts), Fee Payments, Challans (BCU/BNU), Grade Records, Attendance, UUCMS Sync. Previously milestones subcollection was empty — now connected.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {stats.map((stat, i) => <StatCard key={i} {...stat} />)}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 glass-card p-6">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-6 flex items-center gap-2"><MapPin className="w-5 h-5 text-blue-600 dark:text-blue-400" />Institutional Timeline</h3>
          {milestonesLoading ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-slate-500" /></div>
          ) : milestones.length === 0 ? (
            <p className="text-slate-500 text-center py-10">No milestones recorded yet</p>
          ) : (
            <Timeline milestones={milestones} />
          )}
        </div>

        <div className="space-y-6">
          <div className="glass-card p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><BarChart3 className="w-5 h-5 text-blue-600 dark:text-blue-400" />Current Standing</h3>
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50"><p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Total Students</p><p className="text-slate-900 dark:text-white font-medium">{students.length}</p></div>
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50"><p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Top Performer</p><p className="text-slate-900 dark:text-white font-medium">{topPerformers[0]?.name || 'N/A'}</p><p className="text-xs text-blue-600 dark:text-blue-400">{topPerformers[0]?.avg || 0}% avg</p></div>
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50"><p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Programs Offered</p><p className="text-slate-900 dark:text-white font-medium">{Array.from(new Set(students.map(s => s.course))).join(', ') || 'N/A'}</p></div>
              <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/20">
                <p className="text-xs text-green-400 mb-1">Weekly Attendance</p>
                <div className="flex items-end gap-1 h-16 mt-2">
                  {weeklyAttendance.map((d, i) => (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1">
                      <div className="w-full bg-slate-700 rounded-t overflow-hidden relative" style={{ height: `${(d.present / maxAttendance) * 100}%` }}>
                        <div className="absolute bottom-0 w-full bg-green-500 rounded-t" style={{ height: `${d.total > 0 ? (d.present / d.total) * 100 : 0}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">{days[i]}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="glass-card p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><Award className="w-5 h-5 text-amber-600 dark:text-amber-400" />Key Achievements</h3>
            <div className="space-y-3">
              {milestones.filter(m => m.status === 'completed').slice(0, 4).map((m, i) => (
                <div key={i} className="flex items-start gap-3 p-3 rounded-lg glass-card/30">
                  <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center flex-shrink-0 text-amber-600 dark:text-amber-400"><Award className="w-5 h-5" /></div>
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white text-sm">{m.title}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{m.description}</p>
                    <span className="text-xs text-slate-500 mt-0.5">{m.date}</span>
                  </div>
                </div>
              ))}
              {milestones.filter(m => m.status === 'completed').length === 0 && (
                <p className="text-slate-500 text-sm text-center py-4">No achievements recorded yet</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Faculty Journey ────────────────────────────────────

const FacultyJourney = () => {
  const { data, loading } = useFacultyJourney()
  const facultyEmail = (() => {
    try {
      const raw = localStorage.getItem('vriddhi_user')
      return raw ? JSON.parse(raw).email || '' : ''
    } catch { return '' }
  })()
  const facultyName = data?.faculty.name || ''
  const { milestones: facultyMilestones, loading: timelineLoading } = useFacultyTimeline(facultyEmail, facultyName)

  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-slate-500" /></div>
  }

  if (!data) {
    return <div className="glass-card p-8 text-center"><p className="text-slate-600 dark:text-slate-400">No faculty data available. Please check your profile settings.</p></div>
  }

  const stats = [
    { label: 'Years of Service', value: data.yearsOfService ?? 0, icon: <Clock className="w-5 h-5" />, color: 'text-purple-400' },
    { label: 'Students Mentored', value: data.totalStudents ?? 0, icon: <Users className="w-5 h-5" />, color: 'text-blue-400' },
    { label: 'Avg Student Score', value: `${data.avgStudentScore ?? 0}%`, icon: <BarChart3 className="w-5 h-5" />, color: 'text-amber-400' },
    { label: 'Classes This Week', value: data.classesThisWeek ?? 0, icon: <BookOpen className="w-5 h-5" />, color: 'text-emerald-400' },
  ]

  // "Expected Promotion: Professor by 2027", "12 papers by 2026", "3 new
  // faculty hires" with 85/78/72/65% confidence were pure invention — nothing in
  // the system tracks promotions, publications or hiring plans. Replaced with
  // figures the records actually support.
  const covered = data.topicsCovered
  const totalTopics = data.topicsCovered + data.topicsPending
  const facts = [
    {
      label: 'Syllabus coverage',
      value: totalTopics > 0 ? `${covered} of ${totalTopics} topics` : 'No topics mapped',
      detail: totalTopics > 0 ? `${Math.round((covered / totalTopics) * 100)}% of the mapped syllabus delivered` : 'Map the syllabus to track coverage',
    },
    {
      label: 'Mentee outcomes',
      value: data.totalStudents > 0 ? `${data.avgStudentScore}% average` : 'No mentees',
      detail: data.totalStudents > 0
        ? `${data.goodStudentsCount} strong · ${data.studentPerformanceDistribution.average} average · ${data.weakStudentsCount} needing support`
        : 'No students are assigned to this mentor',
    },
    {
      label: 'Class attendance',
      value: data.avgAttendance > 0 ? `${data.avgAttendance}%` : 'Not marked',
      detail: data.avgAttendance > 0
        ? `${data.classesThisWeek} class${data.classesThisWeek === 1 ? '' : 'es'} per week on average`
        : 'No attendance marked for these classes',
    },
  ]

  const pieData = [
    { label: 'Good', value: data.studentPerformanceDistribution.good, color: 'bg-green-500' },
    { label: 'Average', value: data.studentPerformanceDistribution.average, color: 'bg-amber-500' },
    { label: 'Weak', value: data.studentPerformanceDistribution.weak, color: 'bg-red-500' },
  ]
  const totalStudents = data.studentPerformanceDistribution.good + data.studentPerformanceDistribution.average + data.studentPerformanceDistribution.weak

  return (
    <div className="space-y-6">
      <div className="glass-card p-6">
        <div className="flex items-center gap-4 mb-4">
          <div className="w-14 h-14 rounded-xl bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center"><User className="w-7 h-7 text-purple-600 dark:text-purple-400" /></div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{data.faculty.title} {data.faculty.name}</h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm">{data.faculty.department} Department · {data.yearsOfService} years of service</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {stats.map((stat, i) => <StatCard key={i} {...stat} />)}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 glass-card p-6">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-6 flex items-center gap-2"><MapPin className="w-5 h-5 text-purple-600 dark:text-purple-400" />Career Timeline — Connected to Real Data</h3>
          {timelineLoading ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-slate-500" /></div>
          ) : facultyMilestones.length === 0 ? (
            <p className="text-slate-500 text-center py-10">No faculty activity yet. Create assessments, papers to see timeline.</p>
          ) : (
            <Timeline milestones={facultyMilestones} />
          )}
        </div>

        <div className="space-y-6">
          <div className="glass-card p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><Users className="w-5 h-5 text-purple-600 dark:text-purple-400" />Student Performance</h3>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex-1 h-3 bg-slate-700 rounded-full overflow-hidden flex">
                  {pieData.map((d, i) => (
                    <div key={i} className={`${d.color} h-full`} style={{ width: `${totalStudents > 0 ? (d.value / totalStudents) * 100 : 0}%` }} />
                  ))}
                </div>
              </div>
              <div className="flex justify-between text-xs">
                {pieData.map((d, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <div className={`w-2 h-2 rounded-full ${d.color}`} />
                    <span className="text-slate-600 dark:text-slate-400">{d.label}: <span className="text-slate-900 dark:text-white">{d.value}</span></span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4">
                <div className="p-2 rounded-lg bg-green-500/10 text-center"><p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{data.goodStudentsCount}</p><p className="text-[10px] text-slate-600 dark:text-slate-400">Good</p></div>
                <div className="p-2 rounded-lg bg-amber-500/10 text-center"><p className="text-lg font-bold text-amber-600 dark:text-amber-400">{data.studentPerformanceDistribution.average}</p><p className="text-[10px] text-slate-600 dark:text-slate-400">Average</p></div>
                <div className="p-2 rounded-lg bg-red-500/10 text-center"><p className="text-lg font-bold text-red-600 dark:text-red-400">{data.weakStudentsCount}</p><p className="text-[10px] text-slate-600 dark:text-slate-400">Weak</p></div>
              </div>
            </div>
          </div>

          <div className="glass-card p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><Target className="w-5 h-5 text-amber-600 dark:text-amber-400" />Teaching Record</h3>
            <div className="space-y-3">
              {facts.map((item) => (
                <div key={item.label} className="p-3 rounded-lg glass-card/30">
                  <span className="text-xs text-slate-600 dark:text-slate-400">{item.label}</span>
                  <p className="text-slate-900 dark:text-white font-medium text-sm mt-1">{item.value}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-card p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><Layers className="w-5 h-5 text-emerald-400" />Teaching Progress</h3>
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50">
                <div className="flex justify-between mb-1"><span className="text-xs text-slate-600 dark:text-slate-400">Topics Covered</span><span className="text-xs text-emerald-400">{data.topicsCovered}/{data.topicsCovered + data.topicsPending}</span></div>
                <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden"><div className="h-full bg-emerald-500 rounded-full" style={{ width: `${(data.topicsCovered + data.topicsPending) > 0 ? (data.topicsCovered / (data.topicsCovered + data.topicsPending)) * 100 : 0}%` }} /></div>
              </div>
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50">
                <div className="flex justify-between mb-1"><span className="text-xs text-slate-600 dark:text-slate-400">Papers Uploaded</span><span className="text-xs text-blue-600 dark:text-blue-400">{data.papersUploaded}</span></div>
                <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden"><div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.min(data.papersUploaded * 20, 100)}%` }} /></div>
              </div>
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50">
                <div className="flex justify-between mb-1"><span className="text-xs text-slate-600 dark:text-slate-400">Avg Attendance</span><span className="text-xs text-purple-600 dark:text-purple-400">{data.avgAttendance}%</span></div>
                <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden"><div className="h-full bg-purple-500 rounded-full" style={{ width: `${data.avgAttendance}%` }} /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Student Journey ────────────────────────────────────

const StudentJourney = () => {
  const { students, loading: studentsLoading, error } = useDashboardData()
  const [selectedStudentId, setSelectedStudentId] = useState<string>('')
  const { data: studentData, allStudents, loading } = useStudentJourney(selectedStudentId)
  const { milestones: studentTimeline, loading: studentTimelineLoading } = useStudentTimeline(selectedStudentId)

  useEffect(() => {
    if (students.length > 0 && !selectedStudentId) {
      setSelectedStudentId(students[0].id)
    }
  }, [students, selectedStudentId])

  // Hooks must run in the same order on every render: this memo lives above
  // the loading/empty-state returns below.
  const suggestions: Suggestion[] = useMemo(() => {
    const result: Suggestion[] = []
    if (!studentData) return result
    if (studentData.assessmentsTaken > 0 && studentData.avgScore >= 80) {
      result.push({ type: 'strength', title: 'Excellent Academic Performance', description: `Maintaining ${studentData.avgScore}% average across ${studentData.assessmentsTaken} graded assessment${studentData.assessmentsTaken === 1 ? '' : 's'}.`, action: 'Apply for merit scholarships' })
    }
    if (studentData.attendance < 75) {
      result.push({ type: 'warning', title: 'Low Attendance Alert', description: `Current attendance is ${studentData.attendance}%, below the 75% threshold.`, action: 'Meet your mentor immediately' })
    }
    if (studentData.currentGPA === null) {
      result.push({ type: 'opportunity', title: 'No Published Grades Yet', description: 'CGPA cannot be calculated until grade records are published for this student.', action: 'Publish grade records' })
    }
    if (studentData.assessmentsTaken === 0) {
      result.push({ type: 'opportunity', title: 'No Graded Assessments', description: 'This student has no graded assessment attempts on record.', action: 'Schedule an assessment' })
    }
    if (result.length === 0) {
      result.push({ type: 'strength', title: 'On Track', description: 'You are maintaining good academic standing.', action: 'Keep up the good work' })
    }
    return result
  }, [studentData])

  if (error) return <p role="alert">Student data unavailable: {error}</p>
  if (studentsLoading || loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-slate-500" /></div>
  }

  if (!studentData) {
    return <div className="glass-card p-8 text-center"><p className="text-slate-600 dark:text-slate-400">No student data available. Please check the data source.</p></div>
  }

  const stats = [
    {
      label: 'CGPA',
      value: studentData.currentGPA !== null ? studentData.currentGPA : '—',
      icon: <Star className="w-5 h-5" />,
      color: 'text-amber-400',
      suffix: studentData.currentGPA !== null ? '/10' : '',
    },
    {
      label: 'Class Rank',
      value: studentData.rank !== null ? `#${studentData.rank}` : '—',
      icon: <Trophy className="w-5 h-5" />,
      color: 'text-purple-400',
      suffix: studentData.rank !== null ? `/${studentData.totalStudents}` : '',
    },
    { label: 'Attendance', value: `${studentData.attendance}%`, icon: <CheckCircle className="w-5 h-5" />, color: 'text-emerald-400', suffix: '' },
    {
      label: studentData.assessmentsTaken > 0 ? 'Avg Score' : 'Avg Score',
      value: studentData.assessmentsTaken > 0 ? `${studentData.avgScore}%` : '—',
      icon: <TrendingUp className="w-5 h-5" />,
      color: 'text-blue-400',
      suffix: '',
    },
  ]

  // Standing is read from the student's real cohort position. The previous
  // version inferred "Top 5%" / "Top 25%" from a GPA threshold alone, so it
  // labelled a student top-5% with no comparison to their classmates at all.
  const percentile =
    studentData.rank !== null && studentData.totalStudents > 1
      ? Math.round(((studentData.totalStudents - studentData.rank) / (studentData.totalStudents - 1)) * 100)
      : null

  const getEndGoal = () => {
    if (percentile === null) {
      return {
        standing: 'Not yet ranked',
        outcome: studentData.currentGPA !== null ? 'Awaiting cohort results' : 'Awaiting published grades',
        path: 'Grades must be published before standing can be measured',
        color: 'slate',
      }
    }
    if (percentile >= 95) return { standing: `Top ${100 - percentile}% of cohort`, outcome: 'First Class with Distinction', path: 'Honors → Internship → Placement', color: 'green' }
    if (percentile >= 75) return { standing: `Top ${100 - percentile}% of cohort`, outcome: 'First Class', path: 'Good Internship → Placement', color: 'blue' }
    if (percentile >= 50) return { standing: `Top ${100 - percentile}% of cohort`, outcome: 'Second Class', path: 'Regular Placement → Higher Studies', color: 'amber' }
    if (percentile >= 25) return { standing: `Lower ${100 - percentile}% of cohort`, outcome: 'Pass Class', path: 'Remedial → Pass → Rebuild', color: 'orange' }
    return { standing: `Bottom ${100 - percentile}% of cohort`, outcome: 'Backlog / Repeat Year', path: 'Remedial → Counseling → Recovery', color: 'red' }
  }

  const endGoal = getEndGoal()

  // Previously this showed a "Projected GPA" of currentGPA * 1.05 with fixed
  // 78% / 82% / 90% "confidence" bars. There is no model behind those numbers
  // — they were decorative fiction presented as measurement, so they are gone.
  // What remains is computed from records that actually exist.
  const cgpa = studentData.currentGPA
  const facts = [
    {
      label: 'Published CGPA',
      value: cgpa !== null ? `${cgpa} / 10` : 'Not published',
      detail: cgpa !== null ? `${studentData.creditsEarned} credits on transcript` : 'Awaiting grade records',
    },
    {
      label: 'Cohort position',
      value:
        studentData.rank !== null && percentile !== null
          ? `Rank ${studentData.rank} of ${studentData.totalStudents}`
          : 'Not ranked',
      detail: percentile !== null ? `Top ${100 - percentile}% of the ranked cohort` : 'Needs cohort results',
    },
    {
      label: 'Attendance gate',
      value: `${studentData.attendance}%`,
      detail:
        studentData.attendance >= 75
          ? 'Meets the 75% requirement'
          : `${Math.round(75 - studentData.attendance)}% short of the 75% requirement`,
    },
  ]

  // Earned from records only. "Consistent Performer" used to be awarded
  // unconditionally with a hardcoded 2026 date, so every student in the college
  // held the same badge regardless of their results.
  const achievements = [
    ...(studentData.assessmentsTaken >= 3 && studentData.avgScore >= 75
      ? [{ title: 'Consistent Performer', description: `Above 75% across ${studentData.assessmentsTaken} graded assessments` }]
      : []),
    ...(percentile !== null && percentile >= 90
      ? [{ title: "Dean's List", description: `Top ${100 - percentile}% of the ranked cohort` }]
      : []),
    ...(studentData.attendance >= 95 && studentData.assessmentsTaken > 0
      ? [{ title: 'Attendance Record', description: `${studentData.attendance}% attendance` }]
      : []),
  ]

  return (
    <div className="space-y-6">
      <div className="glass-card p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{studentData.student.name}</h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm">Reg No: {studentData.student.regNo} · {studentData.student.course} · Batch {studentData.student.batch}</p>
          </div>
          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-blue-500"
          >
            {allStudents.map(s => <option key={s.id} value={s.id}>{s.name} ({s.regNo})</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {stats.map((stat, i) => (
          <div key={i} className="glass-card p-4">
            <div className="flex items-center gap-3 mb-2"><div className={stat.color}>{stat.icon}</div><span className="text-slate-600 dark:text-slate-400 text-sm">{stat.label}</span></div>
            <p className="text-2xl font-bold text-slate-900 dark:text-white">{stat.value}<span className="text-sm text-slate-500 ml-1">{stat.suffix}</span></p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 glass-card p-6">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-6 flex items-center gap-2"><MapPin className="w-5 h-5 text-emerald-400" />Academic Timeline — Connected (Fees, Challans, Hall Tickets, Results)</h3>
          {studentTimelineLoading ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-slate-500" /></div>
          ) : studentTimeline.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-slate-500">No timeline yet. Timeline auto-connects from:</p>
              <div className="flex flex-wrap gap-2 justify-center mt-3">
                {['Fee Payments','Challans','Hall Tickets','Grade Records','Assessments'].map(t => (
                  <span key={t} className="text-xs px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">{t}</span>
                ))}
              </div>
            </div>
          ) : (
            <Timeline milestones={studentTimeline} />
          )}
        </div>

        <div className="space-y-6">
          <div className="glass-card p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><GraduationCap className="w-5 h-5 text-emerald-400" />Current Status</h3>
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50"><p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Program</p><p className="text-slate-900 dark:text-white font-medium">{studentData.student.course} - Batch {studentData.student.batch}</p></div>
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50"><p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Branch</p><p className="text-slate-900 dark:text-white font-medium">{studentData.student.branch}</p></div>
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/50"><p className="text-xs text-slate-600 dark:text-slate-400 mb-1">CGPA</p><p className="text-2xl font-bold text-amber-600 dark:text-amber-400">{studentData.cgpa !== null ? studentData.cgpa : '—'}</p></div>
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                <p className="text-xs text-emerald-400 mb-1">Assessments</p>
                <p className="text-slate-900 dark:text-white font-medium">{studentData.assessmentsTaken} graded attempt{studentData.assessmentsTaken === 1 ? '' : 's'}</p>
                <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden mt-2"><div className="h-full bg-emerald-500 rounded-full" style={{ width: `${studentData.assessmentsTaken > 0 ? 100 : 0}%` }} /></div>
              </div>
            </div>
          </div>

          <div className="glass-card p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><Target className="w-5 h-5 text-amber-600 dark:text-amber-400" />Measured Standing</h3>
            <div className="space-y-3">
              {facts.map((item) => (
                <div key={item.label} className="p-3 rounded-lg glass-card/30">
                  <span className="text-xs text-slate-600 dark:text-slate-400">{item.label}</span>
                  <p className="text-slate-900 dark:text-white font-medium text-sm mt-1">{item.value}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-card p-6">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><Award className="w-5 h-5 text-amber-600 dark:text-amber-400" />Achievements</h3>
            <div className="space-y-3">
              {achievements.map((a, i) => (
                <div key={i} className="flex items-start gap-3 p-3 rounded-lg glass-card/30">
                  <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center flex-shrink-0 text-amber-600 dark:text-amber-400"><Award className="w-5 h-5" /></div>
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white text-sm">{a.title}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{a.description}</p>
                    <span className="text-xs text-slate-500 mt-0.5">From published records</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {studentData.scoreTrend.length > 1 && (
        <div className="glass-card p-6">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4 flex items-center gap-2"><Activity className="w-5 h-5 text-blue-600 dark:text-blue-400" />Performance Trend</h3>
          <div className="flex items-end gap-2 h-32">
            {studentData.scoreTrend.map((score, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <div className="w-full bg-slate-700 rounded-t overflow-hidden relative" style={{ height: '100%' }}>
                  <div className={`absolute bottom-0 w-full rounded-t ${score >= 80 ? 'bg-green-500' : score >= 60 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ height: `${score}%` }} />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">T{i + 1}</span>
                <span className="text-[10px] text-slate-600 dark:text-slate-400">{score}%</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="glass-card p-6">
        <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-2 flex items-center gap-2"><Lightbulb className="w-5 h-5 text-amber-600 dark:text-amber-400" />AI-Powered Insights & Path Forward</h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">Based on assessment scores, attendance, and overall metrics — here's where you stand and where you can reach.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {suggestions.map((s, i) => <SuggestionCard key={i} suggestion={s} />)}
        </div>
        <div className="mt-6 p-6 rounded-xl bg-gradient-to-r from-slate-100 to-slate-50 dark:from-slate-800/80 dark:to-slate-800/40 border border-slate-200 dark:border-slate-700/50">
          <h4 className="text-slate-900 dark:text-white font-semibold mb-4 flex items-center gap-2"><Target className="w-5 h-5 text-emerald-400" />Your End Goal & Path</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/30">
              <p className="text-xs text-slate-500 mb-2 uppercase tracking-wider">Current Standing</p>
              <p className="text-slate-900 dark:text-white font-medium">{endGoal.standing}</p>
              <div className="mt-2 flex items-center gap-2"><div className={`w-2 h-2 rounded-full bg-${endGoal.color}-400`} /><span className={`text-xs text-${endGoal.color}-400`}>CGPA: {studentData.currentGPA !== null ? studentData.currentGPA : '—'} | Rank: {studentData.rank !== null ? `#${studentData.rank}/${studentData.totalStudents}` : '—'}</span></div>
            </div>
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/30">
              <p className="text-xs text-slate-500 mb-2 uppercase tracking-wider">Projected Outcome</p>
              <p className="text-slate-900 dark:text-white font-medium">{endGoal.outcome}</p>
              <div className="mt-2 flex items-center gap-2"><TrendingUp className={`w-4 h-4 text-${endGoal.color}-400`} /><span className={`text-xs text-${endGoal.color}-400`}>{percentile === null ? 'Publish grades to measure outcome' : percentile >= 75 ? 'On track for honors' : 'Recovery possible with effort'}</span></div>
            </div>
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/30">
              <p className="text-xs text-slate-500 mb-2 uppercase tracking-wider">Next Path</p>
              <p className="text-slate-900 dark:text-white font-medium">{endGoal.path}</p>
              <div className="mt-2 flex items-center gap-2"><ArrowRight className="w-4 h-4 text-blue-600 dark:text-blue-400" /><span className="text-xs text-blue-600 dark:text-blue-400">{percentile === null ? 'Awaiting published results' : percentile >= 75 ? 'Apply for summer internships' : percentile >= 40 ? 'Focus on weak subjects' : 'Meet mentor immediately'}</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Main Journey Page ──────────────────────────────────

export default function Journey() {
  const [activeTab, setActiveTab] = useState<'college' | 'faculty' | 'student'>('student')

  const tabs = [
    { id: 'college' as const, label: 'College Journey', icon: <Building2 className="w-4 h-4" /> },
    { id: 'faculty' as const, label: 'Faculty Journey', icon: <GraduationCap className="w-4 h-4" /> },
    { id: 'student' as const, label: 'Student Journey', icon: <Users className="w-4 h-4" /> },
  ]

  return (
    <div className="page-container">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-1">Journey — College, Faculty, Student Connected</h1>
        <p className="text-slate-600 dark:text-slate-400">Track progress across real data: exam sessions, UUCMS sync, fee collection, challans, hall tickets, results, assessments — all connected now</p>
      </div>

      <PWAInstallCard variant="banner" />

      

      <div className="flex gap-2 mb-6">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium transition-all ${
              activeTab === tab.id
                ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-400 border border-blue-500/30 shadow-lg shadow-blue-500/10'
                : 'text-slate-600 hover:text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800/50 border border-transparent'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'college' && <CollegeJourney />}
      {activeTab === 'faculty' && <FacultyJourney />}
      {activeTab === 'student' && <StudentJourney />}
    </div>
  )
}