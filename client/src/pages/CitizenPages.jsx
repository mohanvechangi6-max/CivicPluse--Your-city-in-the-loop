import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Camera, Check, ChevronRight, Clock3, FilePlus2, MapPin, Search, ShieldCheck, Sparkles, Upload, WalletCards } from 'lucide-react';
import ChatPanel from '../components/ChatPanel';
import { Button, EmptyState, LoadingState, Notice, PageHeading, SlaBadge, StatCard, StatusBadge } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api, { getErrorMessage, unwrap } from '../lib/api';

const dateLabel = (value) => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const issueId = (issue) => issue?._id?.slice(-6).toUpperCase();
const MapPicker = lazy(() => import('../components/MapPicker'));

function IssueCard({ issue }) {
  return <Link to={`/issues/${issue._id}`} className="issue-card"><div className="issue-card-top"><span className="category-chip">{issue.categoryId?.name || 'Civic issue'}</span><StatusBadge status={issue.status} /></div><h3>{issue.title}</h3><p>{issue.description}</p><div className="issue-card-foot"><span><MapPin size={13} />{issue.wardId?.name || issue.address?.formattedAddress || 'Location added'}</span><span>{dateLabel(issue.createdAt)}</span></div><div className="issue-card-sla"><SlaBadge dueAt={issue.slaDueAt} status={issue.status} /><span className="issue-number">#{issueId(issue)}</span></div></Link>;
}

export function CitizenDashboard() {
  const { user } = useAuth();
  const reporterId = user?._id;
  const { socket } = useSocket();
  const [now] = useState(() => Date.now());
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadIssues = useCallback(async () => {
    try { setIssues(await api.get('/issues', { params: { reporterId, limit: 100, sort: '-createdAt' } }).then(unwrap)); setError(''); }
    catch (fetchError) { setError(getErrorMessage(fetchError)); }
    finally { setLoading(false); }
  }, [reporterId]);
  useEffect(() => { loadIssues(); }, [loadIssues]);
  useEffect(() => {
    if (!socket) return undefined;
    const refresh = (notification) => {
      if (notification.entityType === 'Issue') loadIssues();
    };
    socket.on('notification', refresh);
    socket.on('connect', loadIssues);
    return () => {
      socket.off('notification', refresh);
      socket.off('connect', loadIssues);
    };
  }, [socket, loadIssues]);
  const counts = useMemo(() => ({ open: issues.filter((item) => !['Resolved', 'Rejected', 'Merged'].includes(item.status)).length, resolved: issues.filter((item) => item.status === 'Resolved').length, overdue: issues.filter((item) => item.slaDueAt && new Date(item.slaDueAt).getTime() < now && !['Resolved', 'Rejected', 'Merged'].includes(item.status)).length }), [issues, now]);
  return <div className="workspace-page"><div className="welcome-banner"><div><span className="eyebrow eyebrow-light">YOUR COMMUNITY DESK</span><h1>Good morning, {user?.name?.split(' ')[0]}.</h1><p>Here’s the latest on the things you’ve brought to the city’s attention.</p><Link to="/citizen/report" className="button button-light">Report an issue <ArrowUpRight size={15} /></Link></div><div className="welcome-art"><div className="welcome-orbit" /><span className="welcome-pin"><MapPin size={26} /></span><span className="welcome-art-label">Your city, in motion</span></div></div>
    {error && <Notice>{error}</Notice>}<div className="stats-grid"><StatCard icon={FilePlus2} label="Your reports" value={loading ? '—' : issues.length} note="All reports submitted" /><StatCard icon={Clock3} label="In progress" value={loading ? '—' : counts.open} note="Being worked on" tone="blue" /><StatCard icon={Check} label="Resolved" value={loading ? '—' : counts.resolved} note="Closed successfully" tone="purple" /><StatCard icon={ShieldCheck} label="SLA overdue" value={loading ? '—' : counts.overdue} note={counts.overdue ? 'Updates may be delayed' : 'All within target'} tone={counts.overdue ? 'orange' : 'green'} /></div>
    <section className="section-block"><div className="section-heading compact-heading"><div><span className="eyebrow">YOUR ACTIVITY</span><h2>Recent reports</h2></div><Link to="/citizen/issues" className="underlined-link">View all reports <ArrowRight size={15} /></Link></div>{loading ? <LoadingState /> : issues.length ? <div className="issue-grid">{issues.slice(0, 3).map((issue) => <IssueCard key={issue._id} issue={issue} />)}</div> : <div className="starter-card"><span className="starter-icon"><Sparkles size={20} /></span><div><h3>Your first report is a good place to start.</h3><p>Choose a location, tell us what needs attention, and your local team will take it from there.</p></div><Link to="/citizen/report" className="button button-primary">Create a report <ArrowRight size={15} /></Link></div>}</section>
    <section className="quick-actions"><Link to="/heatmap"><span><MapPin size={17} /></span><div><b>Explore the city map</b><small>See open reports around your neighbourhood</small></div><ChevronRight size={16} /></Link><Link to="/leaderboard"><span><ShieldCheck size={17} /></span><div><b>See ward progress</b><small>Compare how local teams are doing</small></div><ChevronRight size={16} /></Link></section>
  </div>;
}

export function CitizenIssuesPage() {
  const { user } = useAuth();
  const reporterId = user?._id;
  const { socket } = useSocket();
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All reports');
  const [error, setError] = useState('');
  const loadIssues = useCallback(async () => {
    try { setIssues(await api.get('/issues', { params: { reporterId, limit: 100, sort: '-createdAt' } }).then(unwrap)); setError(''); }
    catch (fetchError) { setError(getErrorMessage(fetchError)); }
    finally { setLoading(false); }
  }, [reporterId]);
  useEffect(() => { loadIssues(); }, [loadIssues]);
  useEffect(() => {
    if (!socket) return undefined;
    const refresh = (notification) => {
      if (notification.entityType === 'Issue') loadIssues();
    };
    socket.on('notification', refresh);
    socket.on('connect', loadIssues);
    return () => {
      socket.off('notification', refresh);
      socket.off('connect', loadIssues);
    };
  }, [socket, loadIssues]);
  const filtered = issues.filter((issue) => (filter === 'All reports' || (filter === 'Open' ? !['Resolved', 'Rejected', 'Merged'].includes(issue.status) : issue.status === filter)) && `${issue.title} ${issue.description} ${issue.categoryId?.name || ''}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="workspace-page"><PageHeading eyebrow="YOUR REPORTS" title="My issues" description="Keep up with every report you’ve sent to the city." action={<Link to="/citizen/report" className="button button-primary"><FilePlus2 size={16} /> New report</Link>} />{error && <Notice>{error}</Notice>}<div className="list-toolbar"><div className="search-box"><Search size={16} /><input placeholder="Search your reports" value={search} onChange={(event) => setSearch(event.target.value)} /></div><div className="filter-tabs">{['All reports', 'Open', 'Resolved'].map((item) => <button key={item} className={filter === item ? 'filter-active' : ''} onClick={() => setFilter(item)}>{item}{item === 'All reports' && <span>{issues.length}</span>}</button>)}</div></div>{loading ? <LoadingState /> : filtered.length ? <div className="issue-grid">{filtered.map((issue) => <IssueCard key={issue._id} issue={issue} />)}</div> : <EmptyState icon={Search} title="No reports found" description="Try a different search or report a new issue." action={<Link to="/citizen/report" className="button button-primary">Report an issue</Link>} />}</div>;
}

export function ReportIssuePage() {
  const navigate = useNavigate();
  const [categories, setCategories] = useState([]);
  const [wards, setWards] = useState([]);
  const [location, setLocation] = useState(null);
  const [files, setFiles] = useState([]);
  const [values, setValues] = useState({ title: '', description: '', categoryId: '', wardId: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState(1);
  useEffect(() => { Promise.all([api.get('/catalog/categories'), api.get('/catalog/wards')]).then(([categoryResponse, wardResponse]) => { const categoryItems = unwrap(categoryResponse) || []; setCategories(categoryItems); setWards(unwrap(wardResponse) || []); if (categoryItems.length) setValues((current) => ({ ...current, categoryId: categoryItems[0]._id })); }).catch((fetchError) => setError(getErrorMessage(fetchError))); }, []);
  const submit = async (event) => {
    event.preventDefault(); setError('');
    if (!location) { setError('Drop a pin on the map so the city can find the issue.'); setStep(2); return; }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('title', values.title); body.append('description', values.description); body.append('categoryId', values.categoryId);
      if (values.wardId) body.append('wardId', values.wardId);
      body.append('latitude', String(location.latitude)); body.append('longitude', String(location.longitude));
      if (values.address) body.append('address', JSON.stringify({ formattedAddress: values.address }));
      files.forEach((file) => body.append('photos', file));
      const result = await api.post('/issues', body).then(unwrap);
      navigate(`/issues/${result.issue._id}`, { state: { submitted: true } });
    } catch (submitError) { setError(getErrorMessage(submitError)); }
    finally { setBusy(false); }
  };
  const setField = (field) => (event) => setValues((current) => ({ ...current, [field]: event.target.value }));
  return <div className="workspace-page"><PageHeading eyebrow="MAKE A LOCAL REPORT" title="What needs attention?" description="A few details help the right city team get moving." action={<Link to="/citizen/issues" className="quiet-link">My reports <ArrowRight size={14} /></Link>} />{error && <Notice>{error}</Notice>}<div className="report-steps"><span className={step === 1 ? 'step-active' : step > 1 ? 'step-done' : ''}><i>{step > 1 ? <Check size={13} /> : '1'}</i> Describe it</span><b /><span className={step === 2 ? 'step-active' : ''}><i>2</i> Pin the location</span><b /><span><i>3</i> Add a photo</span></div><form className="report-layout" onSubmit={submit}><div className="report-form-card"><div className="card-heading"><div><span className="eyebrow">THE DETAILS</span><h2>Tell us what’s going on</h2></div><span className="required-label">* Required</span></div><label>Issue title<input value={values.title} onChange={setField('title')} placeholder="e.g. Streetlight out near the bus stop" required minLength={3} maxLength={200} /></label><label>What happened?<textarea value={values.description} onChange={setField('description')} placeholder="Share what you noticed and how it affects the area…" rows={5} minLength={10} maxLength={4000} required /><small className="field-count">{values.description.length}/4000</small></label><div className="form-two"><label>Issue category<select value={values.categoryId} onChange={setField('categoryId')} required><option value="" disabled>Select a category</option>{categories.map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}</select>{!categories.length && <small className="field-hint">Categories are unavailable right now. Please try again in a moment.</small>}</label><label>Ward <span className="optional-label">Optional</span><select value={values.wardId} onChange={setField('wardId')}><option value="">Let the city find it</option>{wards.map((ward) => <option key={ward._id} value={ward._id}>Ward {ward.wardNumber} · {ward.name}</option>)}</select></label></div><label>Address or landmark <span className="optional-label">Optional</span><input value={values.address} onChange={setField('address')} placeholder="Street, crossroad or nearby landmark" /></label><div className="report-form-footer"><span><ShieldCheck size={14} /> Your contact details stay private</span><Button type="submit" disabled={busy || !categories.length}>{busy ? 'Sending report…' : 'Submit report'}<ArrowRight size={15} /></Button></div></div><div className="report-side-stack"><div className="map-picker-card"><div className="card-heading"><div><span className="eyebrow">WHERE IS IT?</span><h2>Pin the location</h2></div><MapPin size={18} className="muted-icon" /></div><Suspense fallback={<div className="map-frame map-loading"><span className="spinner" /> Loading map tiles…</div>}><MapPicker value={location} onChange={setLocation} className="report-map" /></Suspense>{location ? <div className="selected-location"><span><Check size={13} /></span>Pin placed · {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}</div> : <small className="field-hint">Tap the map to place a pin at the issue location.</small>}</div><div className="upload-card"><span className="upload-card-icon"><Camera size={18} /></span><div><b>Add a photo</b><p>A clear photo helps the city team understand the issue faster.</p></div><label className="upload-drop"><Upload size={18} /><span>{files.length ? `${files.length} photo${files.length === 1 ? '' : 's'} selected` : 'Choose photos or use your camera'}</span><input type="file" accept="image/*" capture="environment" multiple onChange={(event) => setFiles(Array.from(event.target.files || []).slice(0, 5))} /><small>Up to 5 images · JPG, PNG or HEIC</small></label>{files.length > 0 && <div className="file-list">{files.map((file) => <span key={`${file.name}-${file.lastModified}`}>{file.name}</span>)}</div>}</div><div className="report-help"><span><Sparkles size={15} /></span><p><b>What happens next?</b><br />Your report goes to a local team, and you’ll get updates as work progresses.</p></div></div></form></div>;
}

export function IssueDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { socket } = useSocket();
  const [record, setRecord] = useState(null);
  const [sla, setSla] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
  const [payMessage, setPayMessage] = useState('');
  const [escalating, setEscalating] = useState(false);
  const fetchIssueRecord = useCallback(() => Promise.all([
    api.get(`/issues/${id}`).then(unwrap),
    api.get(`/issues/${id}/sla`).then(unwrap).catch(() => null),
  ]), [id]);
  useEffect(() => {
    let active = true;
    fetchIssueRecord().then(([issueResult, slaResult]) => {
      if (!active) return;
      setRecord(issueResult); setSla(slaResult);
    }).catch((fetchError) => setError(getErrorMessage(fetchError))).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [fetchIssueRecord]);
  useEffect(() => {
    if (!socket) return undefined;
    let active = true;
    const refresh = () => {
      fetchIssueRecord().then(([issueResult, slaResult]) => {
        if (!active) return;
        setRecord(issueResult);
        setSla(slaResult);
        setError('');
      }).catch((fetchError) => {
        if (active) setError(getErrorMessage(fetchError));
      });
    };
    const refreshNotification = (notification) => {
      if (notification.entityType === 'Issue' && String(notification.entityId) === String(id)) refresh();
    };
    const eventName = user && user.role !== 'admin' ? 'notification' : 'analytics:updated';
    const handler = eventName === 'notification' ? refreshNotification : refresh;
    socket.on(eventName, handler);
    socket.on('connect', refresh);
    return () => {
      active = false;
      socket.off(eventName, handler);
      socket.off('connect', refresh);
    };
  }, [socket, fetchIssueRecord, id, user]);

  const startPayment = async () => {
    setPaying(true); setPayMessage(''); setError('');
    try {
      const script = window.Razorpay ? null : await new Promise((resolve, reject) => {
        const element = document.createElement('script'); element.src = 'https://checkout.razorpay.com/v1/checkout.js'; element.onload = () => resolve(element); element.onerror = () => reject(new Error('Payment checkout could not be loaded.'));
        document.body.appendChild(element);
      });
      void script;
      const order = await api.post(`/issues/${id}/priority-payment`).then(unwrap);
      const checkout = new window.Razorpay({ key: order.keyId, amount: order.amount, currency: order.currency, name: 'CivicPulse', description: 'Priority issue handling', order_id: order.orderId, theme: { color: '#167b57' }, handler: async (result) => {
        setPaying(true); setPayMessage('Verifying payment securely…');
        try { await api.post('/payments/verify', { orderId: result.razorpay_order_id, paymentId: result.razorpay_payment_id, signature: result.razorpay_signature }); const fresh = await api.get(`/issues/${id}`).then(unwrap); const updatedSla = await api.get(`/issues/${id}/sla`).then(unwrap).catch(() => null); setRecord(fresh); setSla(updatedSla); setPayMessage('Priority payment verified. Your SLA has been updated.'); }
        catch (verifyError) { setError(getErrorMessage(verifyError)); setPayMessage(''); }
        finally { setPaying(false); }
      } });
      checkout.on('payment.failed', (event) => setError(event.error?.description || 'Payment was not completed.'));
      checkout.open();
    } catch (paymentError) { setError(getErrorMessage(paymentError)); }
    finally { setPaying(false); }
  };

  const requestEscalation = async () => {
    setEscalating(true); setError('');
    try { await api.post(`/issues/${id}/escalations`, { reason: 'Citizen requested follow-up after SLA breach.' }); setPayMessage('Your escalation request has been recorded.'); }
    catch (escalationError) { setError(getErrorMessage(escalationError)); }
    finally { setEscalating(false); }
  };

  if (loading) return <LoadingState label="Loading issue details" />;
  if (error && !record) return <div className="workspace-page"><Notice>{error}</Notice><Link className="text-link" to="/citizen/issues">Back to your reports</Link></div>;
  const issue = record?.issue;
  const history = [...(record?.history || [])].reverse();
  const isReporter = issue?.reporterId?._id?.toString() === user?._id?.toString() || issue?.reporterId?.toString() === user?._id?.toString();
  const isClosed = ['Resolved', 'Rejected', 'Merged'].includes(issue?.status);
  return <div className="workspace-page"><div className="detail-back"><Link to={user?.role === 'officer' ? '/officer' : user?.role === 'admin' ? '/admin' : '/citizen/issues'}>← Back to {user?.role === 'officer' ? 'my queue' : 'reports'}</Link><span>Issue #{issueId(issue)}</span></div>{error && <Notice>{error}</Notice>}{payMessage && <Notice tone="success">{payMessage}</Notice>}<div className="issue-detail-layout"><div className="issue-detail-main"><section className="detail-hero-card"><div className="detail-tags"><span className="category-chip">{issue?.categoryId?.name || 'Civic issue'}</span><StatusBadge status={issue?.status} />{issue?.isPaidPriority && <span className="priority-chip"><Sparkles size={12} /> Priority</span>}</div><h1>{issue?.title}</h1><p>{issue?.description}</p><div className="detail-meta"><span><MapPin size={14} />{issue?.address?.formattedAddress || issue?.wardId?.name || 'Location on map'}</span><span><Clock3 size={14} />Reported {dateLabel(issue?.createdAt)}</span></div>{issue?.photos?.length > 0 && <div className="issue-photo-grid">{issue.photos.map((photo) => <a href={photo.url} target="_blank" rel="noreferrer" key={photo.publicId || photo.url}><img src={photo.url} alt={photo.caption || issue.title} /></a>)}</div>}</section>
      <section className="timeline-card"><div className="card-heading"><div><span className="eyebrow">WHAT’S HAPPENED</span><h2>Issue timeline</h2></div><span className="timeline-status"><i /> {history.length} updates</span></div>{history.length ? <div className="timeline">{history.map((entry, index) => <div className={`timeline-entry ${index === history.length - 1 ? 'timeline-latest' : ''}`} key={entry._id}><span className="timeline-marker">{index === history.length - 1 ? <Check size={13} /> : null}</span><div><div className="timeline-entry-head"><strong>{String(entry.toStatus).replace(/([a-z])([A-Z])/g, '$1 $2')}</strong><time>{new Date(entry.createdAt).toLocaleString()}</time></div><p>{entry.remarks || `Status updated by ${entry.changedBy?.name || 'city team'}.`}</p>{entry.evidencePhotos?.length > 0 && <div className="proof-row">{entry.evidencePhotos.map((photo) => <a key={photo.url} href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt={photo.caption || 'Resolution proof'} /><span><Camera size={12} /> View proof</span></a>)}</div>}</div></div>)}</div> : <EmptyState title="No timeline updates yet" description="The issue’s progress will show here." />}</section>
      <ChatPanel issueId={issue?._id} /></div>
      <aside className="issue-detail-side"><section className="sla-card"><div className="sla-card-top"><span className="sla-card-icon"><Clock3 size={17} /></span><span className="eyebrow">SERVICE TARGET</span></div><h3>{sla?.isBreached ? 'Needs attention' : sla?.isClosed ? 'Issue closed' : 'Resolution window'}</h3><SlaBadge dueAt={issue?.slaDueAt} status={issue?.status} /><div className="sla-progress"><span style={{ width: `${Math.min(100, sla?.elapsedPercentage || 0)}%` }} /></div><div className="sla-dates"><span>Reported {dateLabel(issue?.createdAt)}</span><span>Due {dateLabel(issue?.slaDueAt)}</span></div>{isReporter && !isClosed && !issue?.isPaidPriority && <button className="button button-outline button-full" disabled={paying} onClick={startPayment}><WalletCards size={15} />{paying ? 'Opening secure checkout…' : 'Pay for priority handling'}</button>}{isReporter && sla?.isBreached && <button className="button button-text button-full" disabled={escalating} onClick={requestEscalation}><ArrowUpRight size={15} />{escalating ? 'Sending request…' : 'Request escalation'}</button>}{issue?.isPaidPriority && <div className="priority-confirm"><Check size={14} /> Priority handling is active</div>}</section><section className="assignment-card"><span className="eyebrow">RESPONSIBLE TEAM</span><div className="assignment-person"><span className="avatar avatar-green">{issue?.assignedOfficerId?.name?.slice(0, 1) || 'T'}</span><div><strong>{issue?.assignedOfficerId?.name || 'Team assignment pending'}</strong><small>{issue?.departmentId?.name || 'City services'}</small></div></div><div className="assignment-divider" /><span className="assignment-row"><span>Ward</span><b>{issue?.wardId?.name || 'Awaiting location match'}</b></span><span className="assignment-row"><span>Priority</span><b>{issue?.priority || 'Standard'}</b></span></section><div className="detail-trust"><ShieldCheck size={16} /><p><b>Your report is visible to the response team.</b><br />Personal contact details are kept private.</p></div></aside></div></div>;
}
