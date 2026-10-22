import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AlertCircle, ArrowUpRight, Bell, Building2, CheckCheck, ChevronDown, CircleHelp, Clock3, FilePlus2, LayoutDashboard, LogOut, Map, Menu, ShieldCheck, Users, X } from 'lucide-react';
import { useState } from 'react';
import { useAuth, roleHome } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';

export function Brand({ compact = false }) {
  return <Link to="/" className="brand-lockup" aria-label="CivicPulse home"><span className="brand-icon"><Map size={19} strokeWidth={2.5} /></span>{!compact && <span>Civic<span className="brand-light">Pulse</span></span>}</Link>;
}

export function Button({ as: Component = 'button', variant = 'primary', className = '', children, ...props }) {
  return <Component className={`button button-${variant} ${className}`} {...props}>{children}</Component>;
}

export function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}

export function StatCard({ icon: Icon = AlertCircle, label, value, note, tone = 'green' }) {
  return <div className={`stat-card stat-${tone}`}><div className="stat-top"><span>{label}</span><span className="stat-icon"><Icon size={18} /></span></div><strong>{value ?? '—'}</strong>{note && <small>{note}</small>}</div>;
}

export function StatusBadge({ status }) {
  const value = String(status || 'Reported');
  const tone = value.toLowerCase().replace(/[^a-z]/g, '');
  return <span className={`status-badge status-${tone}`}>{value.replace(/([a-z])([A-Z])/g, '$1 $2')}</span>;
}

export function SlaBadge({ dueAt, status }) {
  const [now] = useState(() => Date.now());
  if (!dueAt) return <span className="sla-badge"><Clock3 size={13} /> SLA pending</span>;
  const closed = ['Resolved', 'Rejected', 'Merged'].includes(status);
  const remaining = new Date(dueAt).getTime() - now;
  const breached = remaining < 0 && !closed;
  const hours = Math.floor(Math.abs(remaining) / 3600000);
  const time = hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours}h`;
  return <span className={`sla-badge ${breached ? 'sla-breached' : closed ? 'sla-closed' : ''}`}><Clock3 size={13} />{closed ? 'Completed' : breached ? `Overdue ${time}` : `${time} left`}</span>;
}

export function LoadingState({ label = 'Loading your workspace' }) {
  return <div className="loading-state"><span className="spinner" />{label}</div>;
}

export function Notice({ children, tone = 'error' }) {
  return children ? <div className={`notice notice-${tone}`}>{children}</div> : null;
}

export function EmptyState({ icon: Icon = CircleHelp, title, description, children, action }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={22} /></span><h3>{title}</h3>{(description || children) && <p>{description || children}</p>}{action}</div>;
}

function NotificationBell() {
  const { notifications, unreadCount, markRead, markAllRead } = useSocket();
  const [open, setOpen] = useState(false);
  return <div className="notification-anchor">
    <button className={`icon-button ${open ? 'is-active' : ''}`} aria-label="Notifications" onClick={() => setOpen((value) => !value)}>
      <Bell size={18} />{unreadCount > 0 && <span className="notification-count">{unreadCount > 9 ? '9+' : unreadCount}</span>}
    </button>
    {open && <>
      <button className="panel-dismiss" aria-label="Close notifications" onClick={() => setOpen(false)} />
      <div className="notification-panel"><div className="notification-head"><div><strong>Notifications</strong><span>{unreadCount ? `${unreadCount} unread` : 'You’re all caught up'}</span></div><button className="text-button" onClick={markAllRead}><CheckCheck size={14} /> Mark all read</button></div>
        <div className="notification-list">{notifications.length ? notifications.map((item) => <Link key={item._id} to={item.entityType === 'Issue' && item.entityId ? `/issues/${item.entityId}` : '#'} onClick={() => { if (!item.isRead) markRead(item._id); setOpen(false); }} className={`notification-item ${item.isRead ? '' : 'notification-unread'}`}><span className="notification-dot" /><span><strong>{item.title}</strong><small>{item.message}</small><time>{new Date(item.createdAt).toLocaleString()}</time></span></Link>) : <div className="notification-empty">No notifications yet.</div>}</div>
      </div>
    </>}
  </div>;
}

const navByRole = {
  citizen: [
    { to: '/citizen', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/citizen/issues', label: 'My reports', icon: AlertCircle },
    { to: '/citizen/report', label: 'Report an issue', icon: FilePlus2 },
    { to: '/heatmap', label: 'City heatmap', icon: Map },
    { to: '/leaderboard', label: 'Ward leaderboard', icon: ShieldCheck },
  ],
  officer: [
    { to: '/officer', label: 'My queue', icon: LayoutDashboard, end: true },
    { to: '/heatmap', label: 'City heatmap', icon: Map },
  ],
  admin: [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/admin/users', label: 'People', icon: Users },
    { to: '/admin/categories', label: 'Categories', icon: CircleHelp },
    { to: '/admin/wards', label: 'Wards', icon: Map },
    { to: '/admin/departments', label: 'Departments', icon: Building2 },
    { to: '/admin/rules', label: 'SLA & escalation rules', icon: Clock3 },
    { to: '/admin/escalations', label: 'Escalations', icon: AlertCircle },
    { to: '/admin/audit', label: 'Audit log', icon: ShieldCheck },
  ],
};

export function ProtectedRoute({ roles }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingState />;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={roleHome(user.role)} replace />;
  return <Outlet />;
}

export function WorkspaceLayout() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navItems = navByRole[user?.role] || [];
  const roleLabel = { citizen: 'Citizen workspace', officer: 'Officer desk', admin: 'Administration' }[user?.role] || 'Workspace';
  return <div className="workspace-shell">
    {mobileOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
      <div className="sidebar-brand"><Brand /><button className="sidebar-close icon-button" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={17} /></button></div>
      <div className="workspace-label">{roleLabel}</div>
      <nav className="side-nav">{navItems.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} onClick={() => setMobileOpen(false)} className={({ isActive }) => `side-link ${isActive ? 'side-link-active' : ''}`}><Icon size={17} /><span>{label}</span>{label === 'Report an issue' && <ArrowUpRight size={14} className="side-link-end" />}</NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-help"><span><CircleHelp size={17} /></span><div><strong>Need a hand?</strong><small>Help centre and FAQs</small></div><ArrowUpRight size={14} /></div><div className="profile-row"><div className="avatar">{user?.name?.slice(0, 1).toUpperCase()}</div><div className="profile-copy"><strong>{user?.name}</strong><small>{user?.role}</small></div><button className="logout-button" title="Sign out" onClick={logout}><LogOut size={16} /></button></div></div>
    </aside>
    <div className="workspace-main"><header className="topbar"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={19} /></button><div className="topbar-context"><span className="topbar-dot" />City services <ChevronDown size={14} /></div><div className="topbar-right"><span className="live-status"><i /> Live service</span><NotificationBell /><div className="topbar-avatar">{user?.name?.slice(0, 1).toUpperCase()}</div></div></header><main className="workspace-content"><Outlet /></main><footer className="workspace-footer"><span>© 2026 CivicPulse</span><span>Making local services work better</span></footer></div>
  </div>;
}

export function PublicNav() {
  const { user } = useAuth();
  return <header className="public-nav"><Brand /><nav><Link to="/">Explore</Link><Link to="/heatmap">City map</Link><Link to="/leaderboard">Ward scores</Link></nav><div className="public-nav-actions">{user ? <Link to={roleHome(user.role)} className="button button-primary">My workspace <ArrowUpRight size={15} /></Link> : <><Link to="/login" className="public-login">Sign in</Link><Link to="/register" className="button button-primary">Get started <ArrowUpRight size={15} /></Link></>}</div></header>;
}
