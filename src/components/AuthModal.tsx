import React, { useState } from 'react';
import { CheckCircle2, Link2, LogOut, ShieldCheck, Unlink, X } from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import type { UserProfile } from '../shared/types';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  onUserChange: (user: UserProfile | null) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, user, onUserChange }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Authorized IRCTC partner link flow state
  const [irctcStep, setIrctcStep] = useState<'idle' | 'consent'>('idle');
  const [irctcStateToken, setIrctcStateToken] = useState('');
  const [irctcNotice, setIrctcNotice] = useState('');
  const [irctcUserId, setIrctcUserId] = useState('');
  const [irctcConsent, setIrctcConsent] = useState(false);
  const [irctcMessage, setIrctcMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        setAuthToken(res.token);
        onUserChange(res.user);
        onClose();
      } else {
        const res = await api.register({ fullName, email, mobile, password });
        setAuthToken(res.token);
        onUserChange(res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.demoLogin();
      setAuthToken(res.token);
      onUserChange(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await api.logout();
    } catch {
      // ignore if expired
    } finally {
      setAuthToken(null);
      onUserChange(null);
      setIrctcStep('idle');
      setLoading(false);
      onClose();
    }
  };

  const handleStartIrctcLink = async () => {
    setError(null);
    setIrctcMessage(null);
    setLoading(true);
    try {
      const res = await api.initiateIrctcAuth();
      setIrctcStateToken(res.state);
      setIrctcNotice(res.notice);
      setIrctcStep('consent');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initiate IRCTC authorization.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteIrctcLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.completeIrctcLink({
        state: irctcStateToken,
        irctcUserId,
        consentAccepted: irctcConsent,
      });
      onUserChange(res.user);
      setIrctcStep('idle');
      setIrctcUserId('');
      setIrctcConsent(false);
      setIrctcMessage(`IRCTC User ID ${res.user.irctcUserId} linked cleanly via authorized partner consent.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to link IRCTC User ID.');
    } finally {
      setLoading(false);
    }
  };

  const handleUnlinkIrctc = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.unlinkIrctc();
      onUserChange(res.user);
      setIrctcMessage('IRCTC account unlinked from GoSeat.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unlink IRCTC account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#061326]/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
              {user ? 'Passenger Account & IRCTC Link' : mode === 'login' ? 'Sign in to GoSeat' : 'Create GoSeat Account'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {user ? user.email : 'Book tickets, save passengers, and connect your IRCTC User ID'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}
          {irctcMessage && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
              {irctcMessage}
            </div>
          )}

          {user ? (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#0B1F3A]">{user.fullName}</span>
                  <span className="text-xs font-mono text-slate-500">
                    {user.role === 'admin' ? 'Admin' : 'Passenger'}
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  {user.email} · +91 {user.mobile}
                </div>
              </div>

              {/* IRCTC Authorized Connection Section */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-[#0B1F3A]">
                      <ShieldCheck className="w-4 h-4 text-[#EA580C]" />
                      IRCTC Authorized Identity
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Connect your existing IRCTC User ID without creating duplicate railway accounts. GoSeat never requests or stores IRCTC passwords.
                    </p>
                  </div>
                </div>

                {user.irctcLinked ? (
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Linked ID: <strong className="font-mono">{user.irctcUserId}</strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleUnlinkIrctc}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-red-600 cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      Unlink
                    </button>
                  </div>
                ) : irctcStep === 'idle' ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleStartIrctcLink}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Link2 className="w-4 h-4" />
                    Connect Existing IRCTC Account
                  </button>
                ) : (
                  <form onSubmit={handleCompleteIrctcLink} className="space-y-3 pt-2 border-t border-slate-100">
                    <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      {irctcNotice}
                    </p>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Existing IRCTC User ID (Handle Only — No Password)
                      </label>
                      <input
                        type="text"
                        required
                        value={irctcUserId}
                        onChange={(e) => setIrctcUserId(e.target.value)}
                        placeholder="e.g. RAHUL_RAIL92"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={irctcConsent}
                        onChange={(e) => setIrctcConsent(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                      />
                      <span>
                        I authorize GoSeat to associate my existing IRCTC User ID via the authorized partner booking interface. I understand GoSeat never stores my IRCTC password.
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 py-2 px-3 rounded-lg bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-xs font-semibold cursor-pointer"
                      >
                        Confirm Partner Link
                      </button>
                      <button
                        type="button"
                        onClick={() => setIrctcStep('idle')}
                        className="py-2 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleLogout}
                className="w-full py-2.5 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    mode === 'login' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    mode === 'register' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Register
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                {mode === 'register' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Ananya Sharma"
                        className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Indian Mobile Number (10 digits)
                      </label>
                      <input
                        type="tel"
                        required
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value)}
                        placeholder="9876543210"
                        className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {loading ? 'Processing...' : mode === 'login' ? 'Sign In' : 'Create Account'}
                </button>
              </form>

              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <p className="text-xs text-slate-500 text-center">
                  Want to explore saved bookings, IRCTC link, and instant reservations?
                </p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleDemoLogin}
                  className="w-full py-2.5 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0B1F3A] text-xs font-semibold transition-colors cursor-pointer"
                >
                  Continue as Demo Passenger (Arjun Mehta · IRCTC Linked)
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
