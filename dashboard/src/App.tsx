import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/Toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { PasswordResetPage } from './pages/PasswordResetPage';
import { ReportsPage } from './pages/ReportsPage';
import { ShiftPlannerPage } from './pages/ShiftPlannerPage';
import { TimeEntriesPage } from './pages/TimeEntriesPage';

function ProtectedRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <p className="text-sm text-slate-500">Verifying session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route
        path="/"
        element={
          <Layout title="Dashboard Overview">
            <OverviewPage />
          </Layout>
        }
      />
      <Route
        path="/time-entries"
        element={
          <Layout title="Time Entries">
            <TimeEntriesPage />
          </Layout>
        }
      />
      <Route
        path="/shifts"
        element={
          <Layout title="Shift Planner">
            <ShiftPlannerPage />
          </Layout>
        }
      />
      <Route
        path="/reports"
        element={
          <Layout title="Attendance Reports">
            <ReportsPage />
          </Layout>
        }
      />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/reset-password" element={<PasswordResetPage />} />
              <Route path="*" element={<ProtectedRoutes />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
