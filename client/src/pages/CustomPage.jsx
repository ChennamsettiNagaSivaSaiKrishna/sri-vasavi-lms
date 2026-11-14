import Loader from '../components/Loader.jsx';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { WidgetGrid, FormHost } from '../components/widgets.jsx';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useApi } from '../hooks/useApi.js';

const ANALYTICS_ROLES = ['management', 'principal', 'hod', 'admin'];

// A tab designed by the admin in the UI Builder.
export default function CustomPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const [page, setPage] = useState(null);
  const [error, setError] = useState(null);
  const analytics = useApi('/analytics/overview', { enabled: ANALYTICS_ROLES.includes(user.activeRole) });
  const stats = useApi('/analytics/stats', { enabled: ANALYTICS_ROLES.includes(user.activeRole) });

  useEffect(() => { setPage(null); setError(null); api.get(`/ui/pages/${slug}`).then((d) => setPage(d.page)).catch(setError); }, [slug]);

  if (error) return <div className="page"><p className="err" role="alert">{error.status === 404 ? 'This page is not available.' : error.message}</p><Link className="btn" to="/">Back to home</Link></div>;
  if (!page) return <div className="page"><Loader label="Loading…" /></div>;
  const ctx = { user, analytics: analytics.data, stats: stats.data };
  return (
    <div className="page">
      <header className="page-head"><div><h1 className="display"><Icon name={page.icon} /> {page.title}</h1></div></header>
      <FormHost target={`page:${page.slug}`}><WidgetGrid widgets={page.layout} ctx={ctx} /></FormHost>
    </div>
  );
}
