import Loader from './components/Loader.jsx';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar.jsx';
import Login from './pages/Login.jsx';
import useMedia from './hooks/useMedia.js';
import { useUIConfig } from './context/UIConfigContext.jsx';
import { baseNav, buildNav, ROUTE_KEY } from './utils/nav.js';
import ForcePassword from './pages/ForcePassword.jsx';
import NotFound from './pages/NotFound.jsx';
import PresenceBeacon from './components/PresenceBeacon.jsx';
import TopBar from './components/TopBar.jsx';
import { useAuth } from './context/AuthContext.jsx';
import useTooltips from './hooks/useTooltips.js';
import useSlidingTabs from './hooks/useSlidingTabs.js';

const Courses = lazy(() => import('./pages/Courses.jsx'));
const CourseDetail = lazy(() => import('./pages/CourseDetail.jsx'));
const Achievements = lazy(() => import('./pages/Achievements.jsx'));
const Leaderboard = lazy(() => import('./pages/Leaderboard.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const Tests = lazy(() => import('./pages/Tests.jsx'));
const Users = lazy(() => import('./pages/Users.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const Badges = lazy(() => import('./pages/Badges.jsx'));
const RoleHome = lazy(() => import('./pages/RoleHome.jsx'));
const Messages = lazy(() => import('./pages/Messages.jsx'));
const Notices = lazy(() => import('./pages/Notices.jsx'));
const Builder = lazy(() => import('./pages/Builder.jsx'));
const CustomPage = lazy(() => import('./pages/CustomPage.jsx'));
const Studio = lazy(() => import('./pages/Studio.jsx'));
const Students = lazy(() => import('./pages/Students.jsx'));
const Analytics = lazy(() => import('./pages/Analytics.jsx'));
const CertificateStudio = lazy(() => import('./pages/CertificateStudio.jsx'));
const Paths = lazy(() => import('./pages/Paths.jsx'));
const Quizzes = lazy(() => import('./pages/Quizzes.jsx'));
const Subjects = lazy(() => import('./pages/Subjects.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const Proctoring = lazy(() => import('./pages/Proctoring.jsx'));
const Exam = lazy(() => import('./pages/Exam.jsx'));
const Landing = lazy(() => import('./pages/Landing.jsx'));
const MobileHome = lazy(() => import('./pages/MobileHome.jsx'));

// Phones and tablets (narrow screens, or any screen whose main input is touch) get the light, flicker-free home page;
// laptops and desktops keep the parallax Landing page. Each is loaded only on the devices that show it.
const TOUCH_HOME = '(max-width: 1023px), (hover: none) and (pointer: coarse)';
function Home() {
  const touch = useMedia(TOUCH_HOME);
  return <Suspense fallback={<Loader variant="screen" label="Loading…" />}>{touch ? <MobileHome /> : <Landing />}</Suspense>;
}

// Route access follows the ACTIVE role; the API enforces the same rules independently.
const ALLOW = {
  courses: ['student'], course: ['student'], achievements: ['student'], leaderboard: ['faculty', 'hod', 'principal', 'management', 'admin'], exam: ['student'],
  tests: ['student'], studio: ['faculty', 'admin'], students: ['faculty', 'admin'], analytics: ['hod', 'principal', 'management', 'admin'], certificate: ['admin'], paths: ['faculty', 'hod', 'principal', 'admin'], quizzes: ['faculty', 'hod', 'admin'], subjects: ['admin', 'principal', 'hod'], builder: ['admin'], reports: ['faculty', 'admin'], proctoring: ['faculty', 'admin'], profile: null, users: ['admin', 'principal', 'management', 'hod'], settings: ['admin'], badges: ['admin'],
};
// A signed-out visitor opening one of these is sent to sign in (and comes back after); any other address is a 404.
const APP_SECTIONS = new Set([...Object.keys(ALLOW), 'messages', 'notices', 'p']);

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
        {!allowed ? <Navigate to="/" replace /> : <Suspense fallback={<div className="page"><Loader label="Loading…" /></div>}>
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
            <Route path="/badges" element={<Badges />} />
            <Route path="/courses" element={<Courses />} />
            <Route path="/course/:id" element={<CourseDetail />} />
            <Route path="/achievements" element={<Achievements />} />
            <Route path="/leaderboard" element={<Leaderboard />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/tests" element={<Tests />} />
            <Route path="/exam/:id" element={<Exam />} />
            <Route path="*" element={<NotFound />} />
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
  if (booting) return <Loader variant="screen" label="Getting your class ready…" />;
  if (user) return user.mustChangePassword ? <ForcePassword /> : pathname === '/login' ? <Navigate to="/" replace /> : <Shell />;
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="*" element={APP_SECTIONS.has(pathname.split('/')[1]) ? <Navigate to="/login" replace state={{ from: pathname }} /> : <NotFound standalone />} />
    </Routes>
  );
}
