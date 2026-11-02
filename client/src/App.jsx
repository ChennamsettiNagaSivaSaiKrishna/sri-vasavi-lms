import { lazy, Suspense, useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar.jsx';
import Login from './pages/Login.jsx';
import Landing from './pages/Landing.jsx';
import Courses from './pages/Courses.jsx';
import CourseDetail from './pages/CourseDetail.jsx';
import Achievements from './pages/Achievements.jsx';
import Profile from './pages/Profile.jsx';
import Tests from './pages/Tests.jsx';
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';
import RoleHome from './pages/RoleHome.jsx';
import Messages from './pages/Messages.jsx';
import Notices from './pages/Notices.jsx';
import Builder from './pages/Builder.jsx';
import CustomPage from './pages/CustomPage.jsx';
import { useUIConfig } from './context/UIConfigContext.jsx';
import { baseNav, buildNav, ROUTE_KEY } from './utils/nav.js';
import Studio from './pages/Studio.jsx';
import Students from './pages/Students.jsx';
import Analytics from './pages/Analytics.jsx';
import ForcePassword from './pages/ForcePassword.jsx';
import CertificateStudio from './pages/CertificateStudio.jsx';
import Paths from './pages/Paths.jsx';
import Quizzes from './pages/Quizzes.jsx';
import Subjects from './pages/Subjects.jsx';
import PresenceBeacon from './components/PresenceBeacon.jsx';
import Reports from './pages/Reports.jsx';
import Proctoring from './pages/Proctoring.jsx';
import TopBar from './components/TopBar.jsx';
import { useAuth } from './context/AuthContext.jsx';
import useTooltips from './hooks/useTooltips.js';
import useSlidingTabs from './hooks/useSlidingTabs.js';

const Exam = lazy(() => import('./pages/Exam.jsx'));

// Route access follows the ACTIVE role; the API enforces the same rules independently.
const ALLOW = {
  courses: ['student'], course: ['student'], achievements: ['student'], exam: ['student'],
  tests: ['student'], studio: ['faculty', 'admin'], students: ['faculty', 'admin'], analytics: ['hod', 'principal', 'management', 'admin'], certificate: ['admin'], paths: ['faculty', 'hod', 'principal', 'admin'], quizzes: ['faculty', 'admin'], subjects: ['admin', 'principal', 'hod'], builder: ['admin'], reports: ['faculty', 'admin'], proctoring: ['faculty', 'admin'], profile: null, users: ['admin', 'principal', 'management', 'hod'], settings: ['admin'],
};

function Shell() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const first = pathname.split('/')[1];
  const { ui } = useUIConfig();
  const rule = ALLOW[first]; // undefined = open to every role (messages, notices, custom pages); null = open; array = listed roles
  const allowedByRole = !Array.isArray(rule) || rule.includes(user.activeRole);
  // A tab the admin hid for this role is closed here too (the data itself stays protected by the API's own role checks).
  const routeKey = first === 'p' ? `page:${pathname.split('/')[2]}` : (first in ROUTE_KEY ? ROUTE_KEY[first] : first);
  const visibleKeys = new Set(buildNav(user.activeRole, ui, user.toolsUnlocked).map((n) => n.route));
  // Messages and notices are reached from the header bell / megaphone by every role, so a role whose side menu does not list them (students) must still be let in;
  // only a tab that is in the role's own menu and that the admin removed is closed.
  const inRoleMenu = first === 'p' || baseNav(user.activeRole).some((n) => n.route === routeKey);
  const hiddenByAdmin = first !== '' && routeKey !== 'profile' && inRoleMenu && (first in ALLOW || ['messages', 'notices', 'p'].includes(first)) && !visibleKeys.has(routeKey);
  const allowed = allowedByRole && !hiddenByAdmin;
  const main = useRef(null);
  useTooltips();

  useEffect(() => {
    // Course detail keeps its scroll position when the route changes within the page (matches the original router).
    if (!/^\/course\/./.test(pathname)) scrollTo({ top: 0 });
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="app">
      <Sidebar />
      <PresenceBeacon />
      <main id="main" tabIndex={-1} ref={main} key={pathname.split('/').slice(0, 3).join('/')} className="enter">
        <TopBar />
        {!allowed ? <Navigate to="/" replace /> : <Suspense fallback={<div className="page"><p className="muted">Loading…</p></div>}>
          <Routes>
            <Route path="/" element={<RoleHome />} />
            <Route path="/users" element={<Users />} />
            <Route path="/studio" element={<Studio />} />
            <Route path="/studio/:id" element={<Studio />} />
            <Route path="/students" element={<Students />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/certificate" element={<CertificateStudio />} />
            <Route path="/paths" element={<Paths />} />
            <Route path="/quizzes" element={<Quizzes />} />
            <Route path="/subjects" element={<Subjects />} />
            <Route path="/messages" element={<Messages />} />
            <Route path="/notices" element={<Notices />} />
            <Route path="/builder" element={<Builder />} />
            <Route path="/p/:slug" element={<CustomPage />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/proctoring" element={<Proctoring />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/courses" element={<Courses />} />
            <Route path="/course/:id" element={<CourseDetail />} />
            <Route path="/achievements" element={<Achievements />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/tests" element={<Tests />} />
            <Route path="/exam/:id" element={<Exam />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>}
      </main>
    </div>
  );
}

export default function App() {
  const { user, booting } = useAuth();
  const { pathname } = useLocation();
  useSlidingTabs();
  if (booting) return null;
  if (user) return user.mustChangePassword ? <ForcePassword /> : pathname === '/login' ? <Navigate to="/" replace /> : <Shell />;
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="*" element={<Navigate to="/login" replace state={{ from: pathname }} />} />
    </Routes>
  );
}
