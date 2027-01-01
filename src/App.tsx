import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { UnitsProvider } from './lib/units'
import { configured } from './lib/supabase'
import { Shell } from './components/Shell'
import { DashboardSkeleton, Loader } from './components/UI'
import { Login, StaffLogin } from './pages/Login'

// Route-level code splitting for faster initial load & CDN caching
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Tasks = lazy(() => import('./pages/Tasks'))
const TaskDetails = lazy(() => import('./pages/Tasks').then((m) => ({ default: m.TaskDetails })))
const Users = lazy(() => import('./pages/Users'))
const Units = lazy(() => import('./pages/Units'))
const Calendar = lazy(() => import('./pages/Calendar'))
const Recurring = lazy(() => import('./pages/Recurring'))
const TimeTracking = lazy(() => import('./pages/TimeTracking'))
const Attendance = lazy(() => import('./pages/Attendance'))
const Messages = lazy(() => import('./pages/Messages'))
const SuperAdmin = lazy(() => import('./pages/SuperAdmin'))
const WorkPlanning = lazy(() => import('./pages/WorkPlanning'))
const HolidayManagement = lazy(() => import('./pages/HolidayManagement'))
const Projects = lazy(() => import('./pages/Projects'))
const ProjectDetails = lazy(() => import('./pages/ProjectDetails'))
const Followups = lazy(() => import('./pages/Followups'))
const Notices = lazy(() => import('./pages/Notices'))
const Reports = lazy(() => import('./pages/Reports'))
const Payroll = lazy(() => import('./pages/Payroll'))
const Documents = lazy(() => import('./pages/Documents'))
const Notes = lazy(() => import('./pages/Notes'))
const WorkUpdates = lazy(() => import('./pages/WorkUpdates'))
const TeamOverview = lazy(() => import('./pages/TeamOverview'))
const ActivityLog = lazy(() => import('./pages/Other').then((m) => ({ default: m.ActivityLog })))
const Settings = lazy(() => import('./pages/Other').then((m) => ({ default: m.Settings })))

function Protected({ children, roles, fallback }: { children: React.ReactNode; roles?: string[]; fallback?: React.ReactNode }) {
  const { loading, profile } = useAuth()
  if (loading) return <Loader />
  if (!profile) return <Navigate replace to="/login" />
  if (roles && !roles.includes(profile.role)) return <Navigate replace to="/dashboard" />
  return <Shell><Suspense fallback={fallback || <Loader />}>{children}</Suspense></Shell>
}

function RoutesImpl() {
  const { profile } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={profile ? <Navigate to="/dashboard" /> : <Login />} />
      <Route path="/u/:token" element={<StaffLogin />} />
      <Route path="/dashboard" element={<Protected fallback={<DashboardSkeleton />}><Dashboard /></Protected>} />
      <Route path="/tasks" element={<Protected><Tasks /></Protected>} />
      <Route path="/tasks/:id" element={<Protected><TaskDetails /></Protected>} />
      <Route path="/work-updates" element={<Protected roles={['admin', 'manager']}><WorkUpdates /></Protected>} />
      <Route path="/team" element={<Protected roles={['manager']}><TeamOverview /></Protected>} />
      <Route path="/users" element={<Protected roles={['admin']}><Users /></Protected>} />
      <Route path="/units" element={<Protected roles={['admin']}><Units /></Protected>} />
      <Route path="/calendar" element={<Protected><Calendar /></Protected>} />
      <Route path="/planning" element={<Protected roles={['admin', 'manager']}><WorkPlanning /></Protected>} />
      <Route path="/holidays" element={<Protected roles={['admin']}><HolidayManagement /></Protected>} />
      <Route path="/time" element={<Protected><TimeTracking /></Protected>} />
      <Route path="/attendance" element={<Protected><Attendance /></Protected>} />
      <Route path="/messages" element={<Protected><Messages /></Protected>} />
      <Route path="/super-admin" element={<Protected roles={['admin']}><SuperAdmin /></Protected>} />
      <Route path="/recurring" element={<Protected roles={['admin']}><Recurring /></Protected>} />
      <Route path="/projects" element={<Protected><Projects /></Protected>} />
      <Route path="/projects/:id" element={<Protected><ProjectDetails /></Protected>} />
      <Route path="/followups" element={<Protected><Followups /></Protected>} />
      <Route path="/notices" element={<Protected><Notices /></Protected>} />
      <Route path="/reports" element={<Protected roles={['admin', 'manager']}><Reports /></Protected>} />
      <Route path="/payroll" element={<Protected><Payroll /></Protected>} />
      <Route path="/documents" element={<Protected><Documents /></Protected>} />
      <Route path="/notes" element={<Protected><Notes /></Protected>} />
      <Route path="/activity" element={<Protected roles={['admin']}><ActivityLog /></Protected>} />
      <Route path="/settings" element={<Protected><Settings /></Protected>} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

export default function App() {
  if (!configured) {
    return (
      <div className="setup-warning">
        <div className="brandmark">GE</div>
        <h1>Global Era TaskMS</h1>
        <p>Backend configuration missing.</p>
      </div>
    )
  }
  return <AuthProvider><UnitsProvider><RoutesImpl /></UnitsProvider></AuthProvider>
}
