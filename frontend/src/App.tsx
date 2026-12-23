import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ExperimentalProvider } from './contexts/ExperimentalContext';
import Header from './components/Header';
import FinishTicker from './components/FinishTicker';
import Footer from './components/Footer';
import AutoUpdate from './components/AutoUpdate';
import RouteTitle from './components/RouteTitle';
import { isStaff } from './lib/permissions';
import { authUrl } from './lib/returnTo';
import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import CreateTest from './pages/CreateTest';
import AppendTest from './pages/AppendTest';
import TestDetail from './pages/TestDetail';
import TakeTest from './pages/TakeTest';
import Results from './pages/Results';
import EditTest from './pages/EditTest';
import Admin from './pages/Admin';
import Compare from './pages/Compare';
import CompareJob from './pages/CompareJob';
import VerifyEmail from './pages/VerifyEmail';
import Practice from './pages/Practice';
import PracticeTask from './pages/PracticeTask';
import Favorites from './pages/Favorites';
import Progress from './pages/Progress';
import NotFound from './pages/NotFound';

/** To the login page, and back here after it. */
function ToLogin() {
  const { pathname, search } = useLocation();
  return <Navigate to={authUrl(pathname + search)} replace />;
}

function PrivateRoute({ children }: { children: JSX.Element }) {
  const { user } = useAuth();
  return user ? children : <ToLogin />;
}

/** The admin and people with rights from the admin; the page shows each of them their own tabs. */
function StaffRoute({ children }: { children: JSX.Element }) {
  const { user } = useAuth();
  if (!user) return <ToLogin />;
  if (!isStaff(user)) return <Navigate to="/" replace />;
  return children;
}

// The ticker stays out of the way while someone is taking a test
function TickerSlot() {
  const { pathname } = useLocation();
  if (/^\/tests\/[^/]+\/take/.test(pathname)) return null;
  return <FinishTicker />;
}

function AppRoutes() {
  return (
    <div className="min-h-screen flex flex-col">
      <AutoUpdate />
      <RouteTitle />
      <Header />
      <TickerSlot />
      <main className="flex-1 flex flex-col">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/tests/:id" element={<TestDetail />} />
          <Route path="/tests/:id/take" element={<PrivateRoute><TakeTest /></PrivateRoute>} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/tests/:id/results/:resultId" element={<Results />} />
          <Route
            path="/create"
            element={
              <PrivateRoute>
                <CreateTest />
              </PrivateRoute>
            }
          />
          <Route
            path="/tests/:id/edit"
            element={
              <PrivateRoute>
                <EditTest />
              </PrivateRoute>
            }
          />
          <Route
            path="/tests/:id/append"
            element={
              <PrivateRoute>
                <AppendTest />
              </PrivateRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <StaffRoute>
                <Admin />
              </StaffRoute>
            }
          />
          <Route
            path="/compare"
            element={
              <PrivateRoute>
                <Compare />
              </PrivateRoute>
            }
          />
          <Route path="/compare/:id" element={<PrivateRoute><CompareJob /></PrivateRoute>} />
          <Route path="/progress" element={<PrivateRoute><Progress /></PrivateRoute>} />
          <Route path="/favorites" element={<PrivateRoute><Favorites /></PrivateRoute>} />
          <Route path="/practice" element={<Practice />} />
          <Route path="/practice/:id" element={<PrivateRoute><PracticeTask /></PrivateRoute>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <ExperimentalProvider>
            <AppRoutes />
          </ExperimentalProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
