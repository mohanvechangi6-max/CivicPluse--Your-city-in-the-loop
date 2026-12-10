import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock3, FileCheck2, Search, ShieldAlert, SlidersHorizontal, Wrench } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api, { getErrorMessage, unwrap } from '../lib/api';
import { Button, EmptyState, LoadingState, Notice, PageHeading, SlaBadge, StatCard, StatusBadge } from '../components/ui';

const NEXT_STATUS = {
  Reported: ['Acknowledged', 'Rejected'],
  Acknowledged: ['Assigned', 'Rejected', 'Escalated'],
  Assigned: ['InProgress', 'Rejected', 'Escalated'],
  InProgress: ['Resolved', 'Rejected', 'Escalated'],
  Escalated: ['InProgress', 'Resolved', 'Rejected'],
};

export function OfficerQueuePage() {
  const { user } = useAuth();
  const officerId = user?._id;
  const { socket } = useSocket();
  const [now] = useState(() => Date.now());
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All open');
  const [updating, setUpdating] = useState(null);
  const [remarks, setRemarks] = useState({});
  const [proof, setProof] = useState({});

  const load = useCallback(async () => {
    try { setIssues(await api.get('/issues', { params: { assignedOfficerId: officerId, limit: 100, sort: 'slaDueAt' } }).then(unwrap)); }
    catch (fetchError) { setError(getErrorMessage(fetchError)); }
    finally { setLoading(false); }
  }, [officerId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!socket) return undefined;
    const refresh = (notification) => {
      if (notification.entityType === 'Issue') load();
    };
    socket.on('notification', refresh);
    socket.on('issue:assigned', load);
    socket.on('connect', load);
    return () => {
      socket.off('notification', refresh);
      socket.off('issue:assigned', load);
      socket.off('connect', load);
    };
  }, [socket, load]);

  const stats = useMemo(() => ({ total: issues.filter((item) => !['Resolved', 'Rejected', 'Merged'].includes(item.status)).length, dueSoon: issues.filter((item) => item.slaDueAt && new Date(item.slaDueAt).getTime() - now < 24 * 3600000 && new Date(item.slaDueAt).getTime() > now && !['Resolved', 'Rejected', 'Merged'].includes(item.status)).length, overdue: issues.filter((item) => item.slaDueAt && new Date(item.slaDueAt).getTime() < now && !['Resolved', 'Rejected', 'Merged'].includes(item.status)).length, resolved: issues.filter((item) => item.status === 'Resolved').length }), [issues, now]);
  const visible = issues.filter((issue) => (statusFilter === 'All open' ? !['Resolved', 'Rejected', 'Merged'].includes(issue.status) : statusFilter === 'Resolved' ? issue.status === 'Resolved' : issue.slaDueAt && new Date(issue.slaDueAt).getTime() < now && !['Resolved', 'Rejected', 'Merged'].includes(issue.status)) && `${issue.title} ${issue.description} ${issue.wardId?.name || ''}`.toLowerCase().includes(search.toLowerCase()));

  const updateStatus = async (issue, nextStatus) => {
    setError(''); setUpdating(issue._id);
    const body = new FormData(); body.append('status', nextStatus); if (remarks[issue._id]) body.append('remarks', remarks[issue._id]);
    if (proof[issue._id]) body.append('evidencePhotos', proof[issue._id]);
    try { await api.patch(`/issues/${issue._id}/status`, body); await load(); }
    catch (updateError) { setError(getErrorMessage(updateError)); }
    finally { setUpdating(null); }
  };

  return <div className="workspace-page"><PageHeading eyebrow="OFFICER WORKSPACE" title={`Good morning, ${user?.name?.split(' ')[0]}.`} description="Your assigned reports, ordered by the next service deadline." action={<span className="live-pill"><i /> Queue synced</span>} />{error && <Notice>{error}</Notice>}<div className="stats-grid officer-stats"><StatCard icon={Wrench} label="Open assignments" value={loading ? '—' : stats.total} note="Currently on your desk" /><StatCard icon={Clock3} label="Due in 24 hours" value={loading ? '—' : stats.dueSoon} note="Keep these moving" tone="blue" /><StatCard icon={ShieldAlert} label="SLA breached" value={loading ? '—' : stats.overdue} note={stats.overdue ? 'Needs immediate update' : 'Nothing overdue'} tone={stats.overdue ? 'orange' : 'green'} /><StatCard icon={Check} label="Resolved by you" value={loading ? '—' : stats.resolved} note="Completed assignments" tone="purple" /></div>
    <section className="queue-card"><div className="queue-card-heading"><div><span className="eyebrow">YOUR ASSIGNMENTS</span><h2>Work queue <span>{visible.length}</span></h2></div><div className="queue-tools"><div className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search assignments" /></div><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter assignments"><option>All open</option><option>Overdue</option><option>Resolved</option></select></div></div>{loading ? <LoadingState /> : visible.length ? <div className="queue-list">{visible.map((issue) => <article className="queue-item" key={issue._id}><div className="queue-item-main"><span className="queue-category">{issue.categoryId?.name || 'Civic issue'} · {issue.wardId?.name || 'Citywide'}</span><Link to={`/issues/${issue._id}`} className="queue-title">{issue.title}<ArrowRight size={15} /></Link><p>{issue.description}</p><div className="queue-item-meta"><StatusBadge status={issue.status} /><SlaBadge dueAt={issue.slaDueAt} status={issue.status} /><span><FileCheck2 size={13} />{issue.reporterId?.name || 'Resident'}</span></div></div><div className="queue-item-action"><Link to={`/issues/${issue._id}`} className="quiet-link">Open report <ArrowRight size={14} /></Link>{!['Resolved', 'Rejected', 'Merged'].includes(issue.status) && <div className="queue-update-box"><div className="queue-update-header"><SlidersHorizontal size={14} /> Update status</div><select id={`status-${issue._id}`} defaultValue=""><option value="" disabled>Choose next step</option>{(NEXT_STATUS[issue.status] || []).map((status) => <option key={status} value={status}>{status.replace(/([a-z])([A-Z])/g, '$1 $2')}</option>)}</select><input value={remarks[issue._id] || ''} onChange={(event) => setRemarks((state) => ({ ...state, [issue._id]: event.target.value }))} placeholder="Short progress note" maxLength={1000} /><label className="proof-input"><FileCheck2 size={13} />{proof[issue._id]?.name || 'Attach proof (required to resolve)'}<input type="file" accept="image/*" onChange={(event) => setProof((state) => ({ ...state, [issue._id]: event.target.files?.[0] }))} /></label><Button type="button" variant="outline" disabled={updating === issue._id} onClick={() => { const select = document.getElementById(`status-${issue._id}`); if (select.value) updateStatus(issue, select.value); }}>{updating === issue._id ? 'Saving…' : 'Save update'}<Check size={14} /></Button></div>}</div></article>)}</div> : <EmptyState icon={FileCheck2} title="Your queue is clear" description="Newly assigned reports will appear here." />}</section></div>;
}
