import { Link, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin } from 'lucide-react';
import { useAuth } from './contexts/AuthContext';
import { ProtectedRoute, WorkspaceLayout } from './components/ui';
import { AuthPage, HeatmapPage, LandingPage, LeaderboardPage } from './pages/PublicPages';
import { CitizenDashboard, CitizenIssuesPage, IssueDetailPage, ReportIssuePage } from './pages/CitizenPages';
import { OfficerQueuePage } from './pages/OfficerPages';
import { AdminAuditPage, AdminDashboardPage, AdminEscalationsPage, AdminResourcePage, AdminRulesPage, AdminUsersPage } from './pages/AdminPages';

function AdminResourceRoute() {
  const { resource } = useParams();
  const allowed = ['categories', 'wards', 'departments', 'sla-policies', 'escalation-rules'];
  if (resource === 'rules') return <AdminRulesPage />;
  if (!allowed.includes(resource)) return <Navigate to="/admin" replace />;
  return <AdminResourcePage resource={resource} />;
}

function NotFoundPage() {
  const { user } = useAuth();
  return <div className="not-found-page"><span className="not-found-icon"><MapPin size={24} /></span><span className="eyebrow">404 · WRONG TURN</span><h1>This page isn’t on the map.</h1><p>The page may have moved or the link might be out of date.</p><Link to={user ? user.role === 'admin' ? '/admin' : user.role === 'officer' ? '/officer' : '/citizen' : '/'} className="button button-primary"><ArrowLeft size={15} /> Head back</Link></div>;
}

export default function App() {
  return <Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/login" element={<AuthPage mode="login" />} />
    <Route path="/register" element={<AuthPage mode="register" />} />
    <Route path="/heatmap" element={<HeatmapPage />} />
    <Route path="/leaderboard" element={<LeaderboardPage />} />
    <Route element={<ProtectedRoute />}><Route element={<WorkspaceLayout />}><Route path="/issues/:id" element={<IssueDetailPage />} /></Route></Route>
    <Route element={<ProtectedRoute roles={['citizen']} />}><Route element={<WorkspaceLayout />}>
      <Route path="/citizen" element={<CitizenDashboard />} />
      <Route path="/citizen/issues" element={<CitizenIssuesPage />} />
      <Route path="/citizen/report" element={<ReportIssuePage />} />
    </Route></Route>
    <Route element={<ProtectedRoute roles={['officer']} />}><Route element={<WorkspaceLayout />}><Route path="/officer" element={<OfficerQueuePage />} /></Route></Route>
    <Route element={<ProtectedRoute roles={['admin']} />}><Route element={<WorkspaceLayout />}>
      <Route path="/admin" element={<AdminDashboardPage />} />
      <Route path="/admin/users" element={<AdminUsersPage />} />
      <Route path="/admin/escalations" element={<AdminEscalationsPage />} />
      <Route path="/admin/audit" element={<AdminAuditPage />} />
      <Route path="/admin/:resource" element={<AdminResourceRoute />} />
    </Route></Route>
    <Route path="*" element={<NotFoundPage />} />
  </Routes>;
}
