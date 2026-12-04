import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'motion/react';
import {
  ShieldAlert,
  Lock,
  KeyRound,
  ArrowLeft,
  CheckCircle2,
  MailCheck,
  Copy,
  Check,
  LogOut,
  Smartphone,
} from 'lucide-react';
import QRCode from 'qrcode';
import { User as FirebaseUser, signInWithEmailAndPassword, sendEmailVerification, signOut } from 'firebase/auth';
import { auth, signInWithGooglePopup } from '../firebase';

export const ADMIN_EMAILS = ['mkedit654@gmail.com', 'admin@mashallahbroker.com'];

export interface VerifiedAdminSession {
  twoFaToken: string;
  clientIp: string;
  ipConfigured: boolean;
  configuredViaEnv: boolean;
}

interface AdminLoginGateProps {
  firebaseUser: FirebaseUser | null;
  onNavigateHome: () => void;
  onVerified: (session: VerifiedAdminSession) => void;
}

export const AdminLoginGate: React.FC<AdminLoginGateProps> = ({
  firebaseUser,
  onNavigateHome,
  onVerified,
}) => {
  const [gateLoading, setGateLoading] = useState(true);
  const [ipAllowed, setIpAllowed] = useState(false);
  const [ipConfigured, setIpConfigured] = useState(false);
  const [detectedIp, setDetectedIp] = useState('');
  const [gateError, setGateError] = useState('');
  const [copiedDetectedIp, setCopiedDetectedIp] = useState(false);

  // Step 1: Email / Password form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Step 2: 2FA Verification state
  const [checking2fa, setChecking2fa] = useState(false);
  const [twoFaStatus, setTwoFaStatus] = useState<{
    clientIp: string;
    ipConfigured: boolean;
    twoFaConfigured: boolean;
    configuredViaEnv: boolean;
  } | null>(null);
  const [setupInfo, setSetupInfo] = useState<{
    secret: string;
    qrDataUrl: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Layer 1: Check IP Allowlist on Server
  useEffect(() => {
    let active = true;
    setGateLoading(true);
    setGateError('');
    fetch('/api/admin/gate', { cache: 'no-store' })
      .then(async (res) => {
        if (!active) return;
        const data = (await res.json().catch(() => ({}))) as {
          allowed?: boolean;
          ipConfigured?: boolean;
          detectedIp?: string;
          error?: string;
        };
        if (res.status === 403) {
          setIpAllowed(false);
          setIpConfigured(Boolean(data.ipConfigured));
          setDetectedIp(data.detectedIp || '');
          return;
        }
        if (!res.ok) {
          setIpAllowed(false);
          setGateError(`Security verification service error (HTTP ${res.status}).`);
          return;
        }
        setIpAllowed(Boolean(data.allowed));
        setIpConfigured(Boolean(data.ipConfigured));
      })
      .catch(() => {
        if (active) {
          setIpAllowed(false);
          setGateError('Unable to reach security verification endpoint.');
        }
      })
      .finally(() => {
        if (active) setGateLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const isAdminAccount =
    !!firebaseUser &&
    !!firebaseUser.email &&
    ADMIN_EMAILS.includes(firebaseUser.email.toLowerCase());

  // Layer 2 -> Layer 3: Check 2FA setup/status once verified admin Firebase session exists
  const loadTwoFaStatus = useCallback(async () => {
    if (!ipAllowed || !firebaseUser || !isAdminAccount || !firebaseUser.emailVerified) {
      return;
    }

    setChecking2fa(true);
    setErrorMsg('');
    try {
      const idToken = await firebaseUser.getIdToken(true);
      const res = await fetch('/api/admin/2fa/status', {
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        cache: 'no-store',
      });

      if (res.status === 403) {
        const data = (await res.json().catch(() => ({}))) as { allowed?: boolean; error?: string };
        if (data.allowed === false) {
          setIpAllowed(false);
          return;
        }
        throw new Error(data.error || 'Access denied.');
      }

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Failed to verify admin security status.');
      }

      const statusData = (await res.json()) as {
        clientIp: string;
        ipConfigured: boolean;
        twoFaConfigured: boolean;
        configuredViaEnv: boolean;
      };
      setTwoFaStatus(statusData);

      // Load QR setup helper ONLY if ADMIN_2FA_SECRET is not locked in server env vars yet
      if (!statusData.configuredViaEnv) {
        const setupRes = await fetch('/api/admin/2fa/setup', {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
          cache: 'no-store',
        });
        if (setupRes.ok) {
          const setupJson = (await setupRes.json()) as {
            secret?: string;
            otpauthUri?: string;
            alreadyLocked?: boolean;
          };
          if (setupJson.secret && setupJson.otpauthUri && !setupJson.alreadyLocked) {
            const qrDataUrl = await QRCode.toDataURL(setupJson.otpauthUri, {
              width: 200,
              margin: 1,
            });
            setSetupInfo({
              secret: setupJson.secret,
              qrDataUrl,
            });
          }
        }
      } else {
        setSetupInfo(null);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Security verification failed.');
    } finally {
      setChecking2fa(false);
    }
  }, [ipAllowed, firebaseUser, isAdminAccount]);

  useEffect(() => {
    loadTwoFaStatus();
  }, [loadTwoFaStatus]);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    const cleanEmail = email.trim().toLowerCase();

    if (!ADMIN_EMAILS.includes(cleanEmail)) {
      setErrorMsg('Access restricted: Invalid administrator email.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setAuthLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const signedEmail = (cred.user.email || '').toLowerCase();
      if (!ADMIN_EMAILS.includes(signedEmail)) {
        await signOut(auth);
        setErrorMsg('Unauthorized account.');
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          'Email/Password login is not enabled in Firebase Console yet. Enable Email/Password in Firebase Authentication or sign in with Google below.'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setErrorMsg('Invalid email or password.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Too many failed login attempts. Please wait and try again.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Login failed.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setAuthLoading(true);
    try {
      const cred = await signInWithGooglePopup();
      const signedEmail = (cred.user.email || '').toLowerCase();
      if (!ADMIN_EMAILS.includes(signedEmail) || !cred.user.emailVerified) {
        await signOut(auth);
        setErrorMsg('Access denied: Only verified administrator accounts are allowed.');
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        setErrorMsg('Popup was blocked by your browser. Allow popups or use Gmail & Password above.');
      } else if (code !== 'auth/popup-closed-by-user') {
        setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSendVerification = async () => {
    if (!firebaseUser) return;
    setErrorMsg('');
    setInfoMsg('');
    try {
      await sendEmailVerification(firebaseUser);
      setInfoMsg('Verification email sent! Open the link in your inbox, then click Refresh Status.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send verification email.');
    }
  };

  const handleRefreshEmailVerification = async () => {
    if (!firebaseUser) return;
    setErrorMsg('');
    setInfoMsg('');
    try {
      await firebaseUser.reload();
      if (auth.currentUser?.emailVerified) {
        loadTwoFaStatus();
      } else {
        setErrorMsg('Email is not verified yet. Please click the verification link sent to your Gmail.');
      }
    } catch {
      setErrorMsg('Could not refresh verification status.');
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setErrorMsg('');
    setInfoMsg('');

    const cleanCode = totpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMsg('Please enter the 6-digit code from your Authenticator app.');
      return;
    }

    setAuthLoading(true);
    try {
      const idToken = await firebaseUser.getIdToken(true);
      const res = await fetch('/api/admin/2fa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: cleanCode }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        twoFaToken?: string;
        clientIp?: string;
        ipConfigured?: boolean;
        configuredViaEnv?: boolean;
        error?: string;
        allowed?: boolean;
      };

      if (res.status === 403 && data.allowed === false) {
        setIpAllowed(false);
        return;
      }

      if (!res.ok || !data.verified || !data.twoFaToken) {
        setErrorMsg(data.error || 'Invalid 2FA verification code.');
        return;
      }

      onVerified({
        twoFaToken: data.twoFaToken,
        clientIp: data.clientIp || twoFaStatus?.clientIp || '',
        ipConfigured: Boolean(data.ipConfigured),
        configuredViaEnv: Boolean(data.configuredViaEnv),
      });
    } catch {
      setErrorMsg('Network error verifying 2FA code.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOutAdmin = async () => {
    await signOut(auth);
    setErrorMsg('');
    setInfoMsg('');
    setTotpCode('');
    setTwoFaStatus(null);
  };

  const handleCopySecret = () => {
    if (!setupInfo?.secret) return;
    navigator.clipboard.writeText(setupInfo.secret).catch(() => {});
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  // Loading IP Gate
  if (gateLoading) {
    return (
      <div className="min-h-screen bg-[#fbfbfa] flex items-center justify-center p-4">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm text-slate-500 font-medium">Verifying access...</p>
        </div>
      </div>
    );
  }

  const handleCopyDetectedIp = () => {
    if (!detectedIp || detectedIp === 'unknown') return;
    navigator.clipboard.writeText(detectedIp).catch(() => {});
    setCopiedDetectedIp(true);
    setTimeout(() => setCopiedDetectedIp(false), 2000);
  };

  // Layer 1 Blocked: IP Address Not Authorized -> Stark Error Screen with Caller's Own Public IP
  if (!ipAllowed) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-red-500/30 rounded-3xl p-8 text-center shadow-2xl">
          <div className="w-16 h-16 bg-red-500/10 border border-red-500/30 rounded-2xl flex items-center justify-center text-red-400 mx-auto mb-5">
            <ShieldAlert size={32} />
          </div>
          <p className="text-xs font-mono uppercase tracking-widest text-red-400 mb-2">
            {gateError ? 'Security Service Error' : 'HTTP 403 · Access Restricted'}
          </p>
          <h1 className="text-2xl font-display font-extrabold text-white mb-3">
            {gateError ? 'Security Check Failed' : '403 — Unauthorized Access'}
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed mb-5">
            {gateError
              ? gateError
              : ipConfigured
                ? 'This administration endpoint is locked to authorized IP addresses only. Access from your current public IP address is denied.'
                : 'Server IP protection is active, but ADMIN_ALLOWED_IPS has not been set in environment variables yet.'}
          </p>

          {!gateError && detectedIp && (
            <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 mb-6 text-left space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Your Public IP (Detected by Server)
              </p>
              <div className="flex items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2">
                <code className="text-sm font-mono font-bold text-emerald-400 break-all">
                  {detectedIp}
                </code>
                {detectedIp !== 'unknown' && (
                  <button
                    type="button"
                    onClick={handleCopyDetectedIp}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 shrink-0 cursor-pointer"
                  >
                    {copiedDetectedIp ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedDetectedIp ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Phone settings shows your local Wi-Fi/SIM IP (like <code className="text-slate-300">192.168.x.x</code>), not this public IP. Copy the IP above into <code className="text-slate-300">ADMIN_ALLOWED_IPS</code> in Vercel Environment Variables (supports comma-separated IPs &amp; CIDR like <code className="text-slate-300">x.x.0.0/16</code>) and redeploy.
              </p>
            </div>
          )}

          <button
            onClick={onNavigateHome}
            className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm transition-colors cursor-pointer"
          >
            Return to Website
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fbfbfa] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white p-8 sm:p-10 rounded-3xl shadow-[0_12px_40px_-10px_rgba(0,0,0,0.08)] w-full max-w-md border border-slate-200/80"
      >
        <div className="flex items-center justify-between mb-6">
          <button
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-emerald-700 transition-colors cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>Back to Home</span>
          </button>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
            <Lock size={12} />
            {ipConfigured ? 'IP Verified' : 'Admin Security'}
          </span>
        </div>

        <div className="text-center mb-7">
          <div className="w-14 h-14 bg-gradient-to-br from-emerald-700 to-emerald-900 rounded-2xl flex items-center justify-center text-white font-bold font-display text-2xl mx-auto mb-4 shadow-sm">
            {isAdminAccount ? <KeyRound size={26} /> : 'M'}
          </div>
          <h1 className="text-2xl font-display font-extrabold text-slate-900 tracking-tight">
            {!isAdminAccount
              ? 'Administrator Login'
              : !firebaseUser?.emailVerified
                ? 'Verify Admin Email'
                : 'Two-Step Verification (2FA)'}
          </h1>
          <p className="text-slate-500 text-sm mt-1.5">
            {!isAdminAccount
              ? 'Restricted to Mashallah Rice Broker administration'
              : !firebaseUser?.emailVerified
                ? 'Verify your Gmail ownership before proceeding to 2FA'
                : 'Enter the 6-digit code from your Authenticator app'}
          </p>
        </div>

        {errorMsg && (
          <div className="bg-red-50 text-red-700 p-3.5 rounded-xl text-xs sm:text-sm mb-5 flex items-start gap-2 border border-red-200">
            <ShieldAlert size={18} className="shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="bg-emerald-50 text-emerald-800 p-3.5 rounded-xl text-xs sm:text-sm mb-5 flex items-start gap-2 border border-emerald-200">
            <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
            <span>{infoMsg}</span>
          </div>
        )}

        {/* STAGE 1: Gmail + Password Login */}
        {!isAdminAccount && (
          <>
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Admin Gmail / Email
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="mkedit654@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:border-transparent outline-none bg-white text-slate-900 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:border-transparent outline-none bg-white text-slate-900 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-3.5 rounded-xl transition-all shadow-md disabled:opacity-60 flex justify-center items-center gap-2 cursor-pointer text-sm"
              >
                {authLoading ? (
                  <span className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent" />
                ) : (
                  'Sign In & Proceed to 2FA'
                )}
              </button>
            </form>

            <div className="relative flex items-center justify-center my-5">
              <div className="border-t border-slate-200 w-full" />
              <span className="bg-white px-3 text-xs text-slate-400 uppercase font-medium">Or</span>
              <div className="border-t border-slate-200 w-full" />
            </div>

            <button
              type="button"
              onClick={handleGoogleAdminLogin}
              disabled={authLoading}
              className="w-full flex items-center justify-center gap-3 border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 py-3 rounded-xl text-sm font-semibold text-slate-700 shadow-xs transition-all cursor-pointer disabled:opacity-60"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
              </svg>
              <span>Continue with Google (Admin)</span>
            </button>
          </>
        )}

        {/* STAGE 1.5: Email Verification Check */}
        {isAdminAccount && !firebaseUser?.emailVerified && (
          <div className="space-y-4">
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs sm:text-sm text-amber-900">
              <p className="font-bold flex items-center gap-2 mb-1">
                <MailCheck size={18} className="text-amber-700" />
                Signed in as {firebaseUser?.email}
              </p>
              <p>
                Your account email is not verified yet. To prevent spoofing, email verification is required before 2FA.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSendVerification}
              className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm cursor-pointer"
            >
              Send Verification Email
            </button>
            <button
              type="button"
              onClick={handleRefreshEmailVerification}
              className="w-full py-3 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-sm cursor-pointer"
            >
              I Have Verified — Refresh
            </button>
            <button
              type="button"
              onClick={handleSignOutAdmin}
              className="w-full py-2 text-xs text-slate-500 hover:text-red-600 font-semibold cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        )}

        {/* STAGE 2: Two-Step Verification (TOTP 2FA) */}
        {isAdminAccount && firebaseUser?.emailVerified && (
          <div className="space-y-5">
            {checking2fa ? (
              <div className="text-center py-6">
                <div className="w-8 h-8 border-4 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                <p className="text-xs text-slate-500">Loading 2FA configuration...</p>
              </div>
            ) : (
              <>
                {setupInfo && (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-center">
                    <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-800 uppercase tracking-wide">
                      <Smartphone size={15} />
                      <span>First-Time 2FA Setup</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Scan this QR code with <strong>Google Authenticator</strong> or <strong>Authy</strong>, and save this secret in <code className="bg-slate-200 px-1 rounded">ADMIN_2FA_SECRET</code> for production:
                    </p>
                    <img
                      src={setupInfo.qrDataUrl}
                      alt="2FA QR Code"
                      className="w-40 h-40 mx-auto rounded-xl border border-slate-200 bg-white p-2"
                    />
                    <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800">
                      <span className="truncate">{setupInfo.secret}</span>
                      <button
                        type="button"
                        onClick={handleCopySecret}
                        className="ml-2 text-emerald-700 hover:text-emerald-900 shrink-0 cursor-pointer"
                        title="Copy 2FA secret"
                      >
                        {copiedSecret ? <Check size={16} /> : <Copy size={16} />}
                      </button>
                    </div>
                  </div>
                )}

                {twoFaStatus && !twoFaStatus.twoFaConfigured ? (
                  <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 leading-relaxed">
                    <p className="font-bold mb-1">Production Configuration Required</p>
                    <p>
                      Save the 2FA secret above as <code className="bg-amber-100 px-1 rounded font-mono">ADMIN_2FA_SECRET</code> in your Vercel Environment Variables (and your IP <code className="bg-amber-100 px-1 rounded font-mono">{twoFaStatus.clientIp}</code> in <code className="bg-amber-100 px-1 rounded font-mono">ADMIN_ALLOWED_IPS</code>), then redeploy.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleVerifyTotp} className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5 text-center">
                        6-Digit Verification Code
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        placeholder="000000"
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="w-full px-4 py-3.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:border-transparent outline-none bg-white text-slate-900 text-center text-2xl font-mono tracking-[0.4em]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading || totpCode.length !== 6}
                      className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-3.5 rounded-xl transition-all shadow-md disabled:opacity-50 flex justify-center items-center gap-2 cursor-pointer text-sm"
                    >
                      {authLoading ? (
                        <span className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent" />
                      ) : (
                        'Verify 2FA & Open Admin Panel'
                      )}
                    </button>
                  </form>
                )}

                <div className="pt-2 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100">
                  <span className="truncate">{firebaseUser?.email}</span>
                  <button
                    type="button"
                    onClick={handleSignOutAdmin}
                    className="inline-flex items-center gap-1 text-red-600 hover:text-red-700 font-semibold shrink-0 cursor-pointer"
                  >
                    <LogOut size={14} />
                    <span>Sign Out</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
};
