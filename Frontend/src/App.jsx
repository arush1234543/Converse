import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import Register from "./pages/Register.jsx";
import Login from "./pages/Login.jsx";
import Verify from "./pages/Verify.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import Chat from "./pages/Chat.jsx";
import { Mark } from "./components/Logo.jsx";
import ProtectedRoute from "./routes/ProtectedRoute.jsx";
import PublicRoute from "./routes/PublicRoute.jsx";
import { useAuth } from "./context/AuthContext.js";

const VerifyRoute = ({ children }) =>
  useLocation().state?.email ? children : <Navigate to="/register" replace />;

const NotFound = () => (
  <main className="dotted grid h-dvh place-content-center justify-items-center gap-3 bg-page p-6 text-center text-ink">
    <Mark className="size-12" />
    <h1 className="font-display text-3xl font-semibold">Page not found</h1>
    <Link to="/" className="font-semibold underline underline-offset-4">
      Go home
    </Link>
  </main>
);

const App = () => {
  const { user, loading, login, register, verifyEmail, resendVerification } =
    useAuth();

  if (loading) {
    return (
      <div role="status" className="grid h-dvh place-items-center bg-page text-ink">
        <Mark className="size-14 animate-pulse" title="" />
        <span className="sr-only">Loading…</span>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<PublicRoute user={user} />}>
        <Route path="/register" element={<Register onRegister={register} />} />
        <Route
          path="/login"
          element={<Login onLogin={login} onResend={resendVerification} />}
        />
        <Route
          path="/verify"
          element={
            <VerifyRoute>
              <Verify onVerify={verifyEmail} onResend={resendVerification} />
            </VerifyRoute>
          }
        />
        <Route path="/forgot-password" element={<ForgotPassword />} />
      </Route>

      <Route element={<ProtectedRoute user={user} />}>
        {/* One Chat for these URLs, so switching conversations keeps its state. */}
        <Route element={<Chat />}>
          <Route path="/" element={null} />
          <Route path="/c/:conversationId" element={null} />
          <Route path="/join/:code" element={null} />
        </Route>
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
};

export default App;
