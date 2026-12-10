import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Building2, Check, ChevronRight, CircleAlert, MapPin, ShieldCheck, Sparkles, Waves } from 'lucide-react';
import { Brand, Button, EmptyState, LoadingState, Notice, PageHeading, PublicNav, StatusBadge } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import api, { getErrorMessage, unwrap } from '../lib/api';

const formatCount = (number) => new Intl.NumberFormat('en-IN').format(number || 0);
const formatStatus = (status) => String(status || '').replace(/([a-z])([A-Z])/g, '$1 $2');
const formatActivityTime = (value) => new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const HeatmapCanvas = lazy(() => import('../components/HeatmapCanvas'));
const WardChart = lazy(() => import('../components/WardChart'));

export function LandingPage() {
  const [issues, setIssues] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [issueTotal, setIssueTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const { socket } = useSocket();
  const loadPublicData = useCallback(async () => {
    const [issuesResult, boardResult] = await Promise.allSettled([api.get('/issues', { params: { limit: 5 } }), api.get('/analytics/leaderboard', { params: { limit: 100 } })]);
      if (issuesResult.status === 'fulfilled') { setIssues(unwrap(issuesResult.value) || []); setIssueTotal(issuesResult.value.data?.meta?.total || 0); }
      if (boardResult.status === 'fulfilled') setLeaderboard(unwrap(boardResult.value) || []);
    setLoading(false);
  }, []);
  useEffect(() => { loadPublicData(); }, [loadPublicData]);
  useEffect(() => {
    if (!socket) return undefined;
    socket.on('analytics:updated', loadPublicData);
    socket.on('connect', loadPublicData);
    return () => {
      socket.off('analytics:updated', loadPublicData);
      socket.off('connect', loadPublicData);
    };
  }, [socket, loadPublicData]);
  const { user } = useAuth();
  return <div className="public-page"><PublicHeader />
    <main>
      <section className="landing-hero"><div className="hero-city-vfx" aria-hidden="true"><svg viewBox="0 0 1200 500" preserveAspectRatio="none"><path className="city-skyline" d="M0 350h70v-65h48v65h37v-115h61v115h52v-78h43v78h56v-145h72v145h52v-58h54v58h63v-190h79v190h58v-82h55v82h48v-123h72v123h55v-61h65v61h84v150H0z"/><path className="city-network" d="M95 300 253 190l166 80 176-142 177 100 179-95 150 121"/><path className="city-route" d="M0 428c155-126 231 33 367-47s202-124 330-28 193 62 285-18 129-69 218-21"/><circle cx="253" cy="190" r="5"/><circle cx="595" cy="128" r="5"/><circle cx="772" cy="228" r="5"/><circle cx="951" cy="133" r="5"/></svg></div><div className="hero-copy"><div className="hero-kicker"><span className="pulse-dot" /> YOUR CITY, IN THE LOOP</div><h1>Better streets start with <em>being heard.</em></h1><p>Report potholes, broken streetlights, and overflowing garbage with a geo-tagged photo. We route each report to the right municipal department, track resolution against its SLA, and keep every update public so the municipality stays accountable.</p><div className="hero-topic-tags"><span><i className="tag-orange"/>Potholes · గుంతలు</span><span><i className="tag-yellow"/>Streetlights · వీధి దీపాలు</span><span><i className="tag-violet"/>Garbage · చెత్త</span></div><div className="hero-process"><div><b>1</b><strong>Report</strong><small>Photo + location</small></div><div><b>2</b><strong>Route</strong><small>Right department</small></div><div><b>3</b><strong>Resolve</strong><small>Within SLA</small></div><div><b>4</b><strong>Publish</strong><small>Public updates</small></div></div><div className="hero-actions"><Link className="button button-light" to={user ? '/citizen/report' : '/register'}>{user ? 'Report an issue' : 'Make your first report'}<ArrowUpRight size={16} /></Link><Link className="hero-secondary" to="/heatmap"><span className="play-icon"><MapPin size={15} /></span> Explore the city map</Link></div><div className="hero-proof"><div className="proof-avatars"><i>R</i><i>M</i><i>A</i><i>+</i></div><span>Neighbours are making a difference every day</span></div></div>
        <div className="hero-visual"><div className="hero-map-art"><div className="map-grid" /><div className="vfx-report-card"><span className="vfx-photo-thumb" /><span><b>New photo report</b><small>Garbage overflow · Geo-tagged</small></span><i /></div><div className="vfx-sla-card"><span className="sla-ring"><i /></span><span><b>SLA TRACKING</b><small>Officer assigned</small></span></div><svg className="route-line" viewBox="0 0 480 360" fill="none" aria-hidden="true"><path d="M45 275C117 253 103 200 182 202c82 2 47-93 125-91 63 2 65 62 131 28" stroke="#419B76" strokeWidth="3" strokeDasharray="5 8" /><path d="M51 95c80 16 64 64 148 63 58-1 60 57 120 57 52 0 54 38 108 47" stroke="#9CBDB0" strokeWidth="2" strokeDasharray="3 8" /></svg><span className="map-spot spot-one"><span className="map-pin-marker"><MapPin size={16} strokeWidth={2.5} /></span><b>Park lights</b></span><span className="map-spot spot-two"><span className="map-pin-marker"><MapPin size={16} strokeWidth={2.5} /></span><b>Road repair</b></span><span className="map-spot spot-three"><span className="map-pin-marker"><MapPin size={16} strokeWidth={2.5} /></span><b>Water leak</b></span><span className="map-caption"><span><Waves size={14} /></span> Community pulse <b>LIVE</b></span><div className="hero-floating-card"><span className="floating-icon"><Check size={15} /></span><span><b>Issue resolved</b><small>Street lighting Â· 2h ago</small></span><span className="floating-check"><Check size={14} /></span></div></div></div>
      </section>
            <section className="civic-story"><div className="story-map-vfx" aria-hidden="true"><svg viewBox="0 0 1200 760" preserveAspectRatio="none"><path className="story-road road-a" d="M215-30c30 185 10 236 81 365s94 184 80 455"/><path className="story-road road-b" d="M-30 315c188-42 249-12 407-6s278-25 853 61"/><path className="story-route route-orange" d="M44 650C190 462 236 385 391 275s278-177 466-139 194 74 287 7"/><path className="story-route route-violet" d="M92 680c203-137 315-185 488-175s300 81 441 102"/><path className="story-road road-c" d="M-10 104h1230M-10 214h1230M-10 520h1230M90-20v800M430-20v800M745-20v800M1040-20v800"/><circle className="story-node node-orange" cx="391" cy="275" r="6"/><circle className="story-node node-yellow" cx="857" cy="136" r="5"/><circle className="story-node node-violet" cx="1021" cy="607" r="7"/></svg></div><div className="story-content"><div className="story-heading"><span className="story-eyebrow"><i /> CIVICPULSE · THE PROCESS</span><h2>What is it?<em>ఇది ఏమిటి?</em></h2><div className="story-tags"><span><i className="tag-orange"/>Potholes · గుంతలు</span><span><i className="tag-yellow"/>Streetlights · వీధి దీపాలు</span><span><i className="tag-violet"/>Garbage · చెత్త</span></div></div><div className="story-descriptions"><p>A platform where citizens report local civic problems with a geo-tagged photo. Reports go to the right municipal department, an officer resolves them within an SLA, and progress stays publicly visible for accountability.</p><p lang="te">స్థానిక సమస్యలను ఫోటోతో, ఖచ్చితమైన ప్రదేశంతో నివేదించండి. ఫిర్యాదు సరైన మున్సిపల్ విభాగానికి చేరుతుంది. అధికారి నిర్ణీత గడువులో (SLA) పరిష్కరిస్తారు. ప్రతి అప్‌డేట్ అందరికీ కనిపిస్తుంది—మున్సిపాలిటీ బాధ్యతాయుతంగా ఉండేలా.</p></div><div className="story-steps"><div><b>1</b><strong>Report</strong><span>ఫిర్యాదు చేయండి</span></div><div><b>2</b><strong>Route</strong><span>విభాగానికి పంపండి</span></div><div><b>3</b><strong>Resolve in SLA</strong><span>గడువులో పరిష్కారం</span></div><div><b>4</b><strong>Publish</strong><span>ప్రజలకు తెలియజేయండి</span></div></div></div></section>
      <section className="impact-strip"><div className="impact-label"><span className="impact-icon"><Activity size={17} /></span><span>Our city, moving forward</span></div><div><strong>{loading ? 'â€”' : formatCount(issueTotal)}</strong><span>issues tracked</span></div><div><strong>{loading ? 'â€”' : Math.round((leaderboard[0]?.resolutionRate || 0) * 100)}<span>%</span></strong><span>top ward resolution</span></div><div><strong>{loading ? 'â€”' : formatCount(leaderboard.length)}</strong><span>wards on leaderboard</span></div><Link to="/leaderboard" className="impact-link">See city progress <ArrowRight size={15} /></Link></section>
      <section className="landing-section landing-activity"><div className="section-heading"><div><span className="eyebrow">A clearer view of your city</span><h2>Local issues. Real progress.</h2></div><Link to="/heatmap" className="underlined-link">Explore the heatmap <ArrowRight size={15} /></Link></div><div className="activity-grid"><div className="activity-intro"><div className="intro-symbol"><MapPin size={20} /></div><h3>Small fixes make a big difference.</h3><p>From a broken streetlight to a blocked drain, every report helps the right team get to work.</p><Link to={user ? '/citizen/report' : '/register'} className="button button-primary">{user ? 'Start a report' : 'Join your neighbours'}<ArrowUpRight size={15} /></Link><div className="intro-mini-stats"><span><Check size={14} /> Transparent updates</span><span><ShieldCheck size={14} /> Verified city teams</span></div></div><div className="activity-list"><div className="activity-list-head"><div><span className="eyebrow">RECENT REPORTS</span><h3>Happening near the community</h3></div><span className="live-pill"><i /> Updated</span></div>{loading ? <LoadingState label="Loading recent reports" /> : issues.length ? issues.map((issue) => <Link to={`/issues/${issue._id}`} key={issue._id} className="issue-preview"><span className="issue-preview-icon"><CircleAlert size={17} /></span><span className="issue-preview-copy"><b>{issue.title}</b><small><MapPin size={12} /> {issue.wardId?.name || issue.address?.formattedAddress || 'Citywide'} Â· {issue.categoryId?.name || 'Community issue'}</small></span><StatusBadge status={issue.status} /><ChevronRight size={16} className="muted-arrow" /></Link>) : <EmptyState title="The city feed is quiet" description="New reports will appear here as neighbours share them." />}</div></div></section>
      <section className="landing-cta"><div className="cta-orbit orbit-a" /><div className="cta-orbit orbit-b" /><div><span className="eyebrow eyebrow-light">YOUR VOICE HAS A PLACE HERE</span><h2>See something? Say something.</h2><p>It only takes a minute to put a local issue on the map.</p></div><Link to={user ? '/citizen/report' : '/register'} className="button button-light">Report a local issue <ArrowUpRight size={16} /></Link></section>
    </main><PublicFooter />
  </div>;
}

function PublicHeader() {
  const { user } = useAuth();
  return <header className="landing-nav"><Brand /><nav><Link to="/">The platform</Link><Link to="/heatmap">City heatmap</Link><Link to="/leaderboard">Ward leaderboard</Link></nav><div>{user ? <Link to={user.role === 'admin' ? '/admin' : user.role === 'officer' ? '/officer' : '/citizen'} className="button button-primary">Open workspace <ArrowUpRight size={15} /></Link> : <><Link className="landing-signin" to="/login">Sign in</Link><Link className="button button-primary" to="/register">Get started <ArrowUpRight size={15} /></Link></>}</div></header>;
}

export function PublicFooter() {
  return <footer className="public-footer"><Brand /><span>Â© 2026 CivicPulse. A better city is a shared effort.</span><div><Link to="/heatmap">Explore</Link><Link to="/leaderboard">Performance</Link><Link to="/login">Sign in</Link></div></footer>;
}

export function AuthPage({ mode }) {
  const isRegister = mode === 'register';
  const { user, loading: authLoading, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [values, setValues] = useState({ name: '', email: '', password: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  if (authLoading) return <LoadingState label="Checking your session" />;
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : user.role === 'officer' ? '/officer' : '/citizen'} replace />;
  const update = (key) => (event) => setValues((state) => ({ ...state, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault(); setError(''); setSuccess(''); setBusy(true);
    try {
      if (isRegister) {
        await register(values);
        setSuccess('Your account is ready. Check your email to verify it, then sign in.');
      } else {
        const loggedIn = await login({ email: values.email, password: values.password });
        const target = location.state?.from?.pathname;
        navigate(target || (loggedIn.role === 'admin' ? '/admin' : loggedIn.role === 'officer' ? '/officer' : '/citizen'), { replace: true });
      }
    } catch (submitError) { setError(getErrorMessage(submitError)); }
    finally { setBusy(false); }
  };
  return <div className="auth-layout"><div className="auth-visual"><Brand /><div className="auth-visual-content"><span className="eyebrow eyebrow-light">A CITY THAT LISTENS</span><h1>Progress starts when someone speaks up.</h1><p>Make a report. Follow the response. See what your neighbours are changing together.</p><div className="auth-quote"><span className="quote-mark">â€œ</span><p>Itâ€™s nice to know a small report can make a whole block feel safer.</p><div><span className="quote-avatar">S</span><span><b>Samira K.</b><small>Ward 8 resident</small></span></div></div></div><div className="auth-visual-footer"><span>Â© CivicPulse</span><span>Built around your neighbourhood</span></div></div><div className="auth-form-side"><Link to="/" className="auth-back"><ArrowDownRight size={15} /> Back to explore</Link><div className="auth-card"><span className="auth-icon"><Building2 size={20} /></span><span className="eyebrow">{isRegister ? 'CREATE YOUR ACCOUNT' : 'WELCOME BACK'}</span><h2>{isRegister ? 'Join your community.' : 'Good to see you.'}</h2><p>{isRegister ? 'Create an account to report local issues and follow them through.' : 'Sign in to see whatâ€™s happening in your neighbourhood.'}</p><Notice>{error}</Notice><Notice tone="success">{success}</Notice><form onSubmit={submit} className="form-stack">{isRegister && <label>Your name<input value={values.name} onChange={update('name')} autoComplete="name" placeholder="e.g. Samira Khan" required minLength={2} /></label>}<label>Email address<input type="email" value={values.email} onChange={update('email')} autoComplete="email" placeholder="you@example.com" required /></label>{isRegister && <label>Phone <span className="optional-label">Optional</span><input value={values.phone} onChange={update('phone')} autoComplete="tel" placeholder="+91 98765 43210" /></label>}<label>Password<input type="password" value={values.password} onChange={update('password')} autoComplete={isRegister ? 'new-password' : 'current-password'} placeholder={isRegister ? 'At least 8 characters' : 'Enter your password'} required minLength={isRegister ? 8 : 1} /></label>{!isRegister && <div className="form-inline"><span>Secure sign in</span><ShieldCheck size={14} /> <span>Your account is protected</span></div>}<Button type="submit" className="form-submit" disabled={busy}>{busy ? 'Please waitâ€¦' : isRegister ? 'Create account' : 'Sign in'}<ArrowRight size={16} /></Button></form><div className="auth-switch">{isRegister ? 'Already have an account?' : 'New to CivicPulse?'} <Link to={isRegister ? '/login' : '/register'}>{isRegister ? 'Sign in' : 'Create an account'}</Link></div></div><div className="auth-legal">By continuing, you agree to our <a href="#terms">Terms of use</a> and <a href="#privacy">Privacy policy</a>.</div></div></div>;
}

export function HeatmapPage() {
  const [bounds, setBounds] = useState(null);
  const [points, setPoints] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const { socket, connected } = useSocket();
  const onBoundsChange = useCallback((nextBounds) => setBounds(nextBounds), []);
  const loadActivity = useCallback(async () => {
    try {
      setActivity(await api.get('/analytics/activity', { params: { limit: 12 } }).then(unwrap));
      setActivityError('');
    } catch (fetchError) { setActivityError(getErrorMessage(fetchError)); }
    finally { setActivityLoading(false); }
  }, []);
  useEffect(() => { loadActivity(); }, [loadActivity]);
  useEffect(() => {
    if (!bounds) return undefined;
    const timer = setTimeout(async () => {
      setLoading(true); setError('');
      try {
        const result = await api.get('/analytics/heatmap', { params: bounds }).then(unwrap);
        const max = Math.max(1, ...result.map((point) => point.count));
        setPoints(result.map((point) => [point.latitude, point.longitude, Math.max(0.25, point.count / max)]));
      } catch (fetchError) { setError(getErrorMessage(fetchError)); }
      finally { setLoading(false); }
    }, 300);
    return () => clearTimeout(timer);
  }, [bounds, refreshKey]);
  useEffect(() => {
    if (!socket) return undefined;
    const refresh = () => {
      setRefreshKey((key) => key + 1);
      loadActivity();
    };
    socket.on('analytics:updated', refresh);
    socket.on('connect', refresh);
    return () => {
      socket.off('analytics:updated', refresh);
      socket.off('connect', refresh);
    };
  }, [socket, loadActivity]);
  return <div className="public-page">
    <PublicNav />
    <main className="workspace-content">
      <div className="workspace-page">
        <PageHeading eyebrow="PUBLIC CITY DATA" title="City issue heatmap" description="Explore where open civic issues are being reported. The map shows grouped, anonymous issue counts." action={<span className="live-pill"><i /> {loading ? 'Updating map' : connected ? 'Live city activity' : 'Reconnecting'}</span>} />
        {error && <Notice>{error}</Notice>}
        <div className="heatmap-card">
          <div className="heatmap-map">
            <Suspense fallback={<LoadingState label="Loading map" />}>
              <HeatmapCanvas center={[12.978, 77.64]} points={points} onBoundsChange={onBoundsChange} />
            </Suspense>
          </div>
          <aside className="heatmap-aside">
            <div className="map-aside-icon"><Waves size={20} /></div>
            <span className="eyebrow">NEIGHBOURHOOD PULSE</span>
            <h2>Every point tells a story.</h2>
            <p>Clusters show where reports are concentrated. Live activity below shows what changed and when.</p>
            <div className="heat-stat"><span><CircleAlert size={16} /> Areas with open reports</span><b>{points.length}</b></div>
            <div className="heat-stat"><span><MapPin size={16} /> Map zoom</span><b>{bounds?.zoom ?? '—'}</b></div>
            <section className="live-activity" aria-label="Recent city activity">
              <div className="live-activity-heading">
                <span><b>Live activity</b><small>Recent service updates</small></span>
                <span className={`live-activity-state ${connected ? 'is-connected' : ''}`}><i />{connected ? 'LIVE' : 'WAIT'}</span>
              </div>
              {activityError && <p className="activity-feed-error">{activityError}</p>}
              {activityLoading && !activity.length && <p className="activity-feed-empty">Loading recent activity…</p>}
              {!activityLoading && !activityError && !activity.length && <p className="activity-feed-empty">No issue updates yet.</p>}
              <ol className="live-activity-list" aria-live="polite">
                {activity.map((item) => <li className="live-activity-item" key={item.id}>
                  <div className="activity-feed-top"><b>{item.category}</b><time dateTime={item.occurredAt}>{formatActivityTime(item.occurredAt)}</time></div>
                  <span className="activity-feed-ward">{item.wardNumber ? `Ward ${item.wardNumber}` : 'Citywide'}{item.wardName ? ` · ${item.wardName}` : ''}</span>
                  <span className="activity-feed-transition">{item.fromStatus === item.toStatus ? 'Report submitted' : `${formatStatus(item.fromStatus)} → ${formatStatus(item.toStatus)}`}</span>
                  <small>Issue #{item.issueRef}</small>
                </li>)}
              </ol>
              <p className="activity-feed-privacy">Public status only; reporter details and exact addresses are hidden.</p>
            </section>
            <Link className="text-link" to="/leaderboard">See ward performance <ArrowRight size={15} /></Link>
          </aside>
        </div>
      </div>
    </main>
    <PublicFooter />
  </div>;
}

export function LeaderboardPage() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { socket } = useSocket();
  const loadLeaderboard = useCallback(async () => {
    try {
      setRows(await api.get('/analytics/leaderboard', { params: { limit: 20 } }).then(unwrap));
      setError('');
    } catch (fetchError) { setError(getErrorMessage(fetchError)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { loadLeaderboard(); }, [loadLeaderboard]);
  useEffect(() => {
    if (!socket) return undefined;
    socket.on('analytics:updated', loadLeaderboard);
    socket.on('connect', loadLeaderboard);
    return () => {
      socket.off('analytics:updated', loadLeaderboard);
      socket.off('connect', loadLeaderboard);
    };
  }, [socket, loadLeaderboard]);
  useEffect(() => {
    const intervalId = window.setInterval(loadLeaderboard, 5 * 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [loadLeaderboard]);
  const chartRows = useMemo(() => rows.slice(0, 8).map((ward) => ({ name: `Ward ${ward.wardNumber}`, score: Math.round((ward.score || 0) * 100), rate: Math.round((ward.resolutionRate || 0) * 100) })), [rows]);
  if (loading) return <div className="public-page"><PublicNav /><LoadingState label="Loading ward performance" /><PublicFooter /></div>;
  return <div className="public-page"><PublicNav /><main className="workspace-content"><div className="workspace-page"><PageHeading eyebrow="PUBLIC PERFORMANCE" title="Neighbourhood leaderboard" description="A transparent view of how wards are resolving issues and meeting service commitments." action={<span className="score-formula"><Sparkles size={14} /> Community score</span>} />{error && <Notice>{error}</Notice>}{!rows.length ? <EmptyState title="Ward scores are being prepared" description="Performance appears after issue data is available." /> : !rows.some((ward) => ward.resolvedCount > 0) ? <div className="leaderboard-no-performance"><EmptyState icon={Activity} title="No completed issues to score yet" description={`${formatCount(rows.reduce((total, ward) => total + ward.issueCount, 0))} issues are being tracked across ${rows.length} ${rows.length === 1 ? 'ward' : 'wards'}. Scores will appear after a report is marked Resolved.`} /></div> : <><div className="leaderboard-feature"><div className="leaderboard-chart-card"><div className="card-heading"><div><span className="eyebrow">TOP WARDS</span><h2>Community performance</h2></div><span className="chart-period">Overall score</span></div><div className="leader-chart"><Suspense fallback={<LoadingState label="Loading chart" />}><WardChart data={chartRows} /></Suspense></div><div className="chart-legend"><span><i /> Overall score</span><span>Resolution Â· SLA Â· speed Â· rating</span></div></div><div className="leaderboard-winner"><div className="winner-top"><span className="winner-medal">01</span><span className="winner-label">CURRENT LEADER</span><span className="winner-spark"><Sparkles size={16} /></span></div><div className="winner-crest"><Building2 size={28} /></div><span className="eyebrow eyebrow-light">WARD {rows[0].wardNumber}</span><h2>{rows[0].wardName}</h2><div className="winner-score">{Math.round((rows[0].score || 0) * 100)}<small>/100</small></div><div className="winner-meter"><i style={{ width: `${Math.max(0, Math.min(100, (rows[0].score || 0) * 100))}%` }} /></div><span className="winner-meta">{formatCount(rows[0].issueCount)} issues tracked</span></div></div><section className="leaderboard-table-card"><div className="card-heading"><div><span className="eyebrow">WARD RANKINGS</span><h2>How the city is doing</h2></div><span className="updated-label"><i /> Refreshed every 5 minutes</span></div><div className="table-wrap"><table className="data-table leaderboard-table"><thead><tr><th>Rank</th><th>Ward</th><th>Issues</th><th>Resolution</th><th>SLA on time</th><th>Score</th></tr></thead><tbody>{rows.map((ward, index) => <tr key={ward.wardId}><td><span className={`rank-number ${index < 3 ? 'rank-highlight' : ''}`}>{String(index + 1).padStart(2, '0')}</span></td><td><b>{ward.wardName}</b><small>Zone {ward.zone || 'â€”'}</small></td><td>{formatCount(ward.issueCount)}</td><td><span className="metric-inline"><i style={{ width: `${(ward.resolutionRate || 0) * 100}%` }} />{Math.round((ward.resolutionRate || 0) * 100)}%</span></td><td>{Math.round((ward.slaCompliance || 0) * 100)}%</td><td><b className="score-value">{Math.round((ward.score || 0) * 100)}</b><span className="out-of">/100</span></td></tr>)}</tbody></table></div></section><p className="data-footnote">Scores combine resolution rate (40%), SLA compliance (30%), speed (20%) and citizen rating (10%).</p></>}</div></main><PublicFooter /></div>;
}

