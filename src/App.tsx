import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { HomePage } from './pages/HomePage';
import { AdminLoginGate, VerifiedAdminSession, ADMIN_EMAILS } from './pages/AdminLoginGate';
import { PrivacyPage } from './pages/PrivacyPage';
import { TermsPage } from './pages/TermsPage';
import { SiteSettings, Product, FAQ, Testimonial, Lead, User } from './types';
import { StorageService } from './storage';
import { auth } from './firebase';
import { signOut, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { SITE_INDEXABLE } from './siteConfig';
export { SITE_INDEXABLE };

const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((mod) => ({ default: mod.AdminPage }))
);

function normalizePath(rawPath: string): string {
  const cleaned = (rawPath || '/').replace(/\/+$/, '');
  return cleaned || '/';
}

export default function App() {
  const [currentPath, setCurrentPath] = useState<string>(() =>
    normalizePath(window.location.pathname)
  );

  const [settings, setSettings] = useState<SiteSettings>(() => StorageService.getSettings());
  const [products, setProducts] = useState<Product[]>(() => StorageService.getProducts());
  const [faqs, setFaqs] = useState<FAQ[]>(() => StorageService.getFaqs());
  const [testimonials, setTestimonials] = useState<Testimonial[]>(() =>
    StorageService.getTestimonials()
  );
  const [leads, setLeads] = useState<Lead[]>(() => StorageService.getLeads());
  const [users, setUsers] = useState<User[]>(() => StorageService.getUsers());

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  // 2FA verification token stays strictly in React memory (never localStorage)
  const [adminSession, setAdminSession] = useState<VerifiedAdminSession | null>(null);

  // Control robots indexing via single toggle (SITE_INDEXABLE)
  useEffect(() => {
    let robotsMeta = document.querySelector('meta[name="robots"]');
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.setAttribute('name', 'robots');
      document.head.appendChild(robotsMeta);
    }

    if (!SITE_INDEXABLE || currentPath === '/admin' || currentPath === '/auth') {
      robotsMeta.setAttribute('content', 'noindex, nofollow');
    } else {
      robotsMeta.setAttribute('content', 'index, follow');
    }
  }, [currentPath]);

  const loadData = useCallback(() => {
    const s = StorageService.getSettings();
    const p = StorageService.getProducts();
    const f = StorageService.getFaqs();
    const t = StorageService.getTestimonials();
    const l = StorageService.getLeads();
    const u = StorageService.getUsers();

    setSettings(s);
    setProducts(p);
    setFaqs(f);
    setTestimonials(t);
    setLeads(l);
    setUsers(u);

    if (s.theme) {
      document.documentElement.className = s.theme;
    } else {
      document.documentElement.className = '';
    }
  }, []);

  useEffect(() => {
    // Never trust legacy localStorage user entries for admin/auth state
    StorageService.setCurrentUser(null);
    StorageService.initRealtimeSync();
    loadData();

    const handleStorageChange = () => {
      loadData();
    };

    const handlePopState = () => {
      setCurrentPath(normalizePath(window.location.pathname));
    };

    window.addEventListener('mashallah_storage_change', handleStorageChange);
    window.addEventListener('popstate', handlePopState);

    const unsubscribeAuth = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      setAuthReady(true);

      const email = fbUser?.email?.toLowerCase() || '';
      const isVerifiedAdmin =
        !!fbUser && fbUser.emailVerified && ADMIN_EMAILS.includes(email);

      if (!isVerifiedAdmin) {
        setAdminSession(null);
      }
    });

    return () => {
      unsubscribeAuth();
      window.removeEventListener('mashallah_storage_change', handleStorageChange);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [loadData]);

  // Re-verify active 2FA session with backend when navigating onto /admin
  useEffect(() => {
    if (currentPath !== '/admin' || !adminSession || !firebaseUser) {
      return;
    }
    let active = true;
    firebaseUser
      .getIdToken()
      .then((idToken) =>
        fetch('/api/admin/2fa/session', {
          headers: {
            Authorization: `Bearer ${idToken}`,
            'X-Admin-2FA': adminSession.twoFaToken,
          },
          cache: 'no-store',
        })
      )
      .then((res) => {
        if (active && !res.ok) {
          setAdminSession(null);
        }
      })
      .catch(() => {
        if (active) setAdminSession(null);
      });
    return () => {
      active = false;
    };
  }, [currentPath, adminSession, firebaseUser]);

  const navigate = (path: string) => {
    const clean = normalizePath(path);
    window.history.pushState({}, '', clean);
    setCurrentPath(clean);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = () => {
    setAdminSession(null);
    StorageService.setCurrentUser(null);
    signOut(auth).catch(console.error);
    navigate('/');
  };

  const verifiedAdminProfile: User | null =
    firebaseUser &&
    firebaseUser.email &&
    firebaseUser.emailVerified &&
    ADMIN_EMAILS.includes(firebaseUser.email.toLowerCase())
      ? {
          uid: firebaseUser.uid,
          fullName: firebaseUser.displayName || 'Abdul Sattar Bhayo',
          email: firebaseUser.email.toLowerCase(),
          role: 'admin',
          status: 'active',
          createdAt: firebaseUser.metadata?.creationTime || new Date().toISOString(),
        }
      : null;

  // Explicitly block removed /auth route with 404 screen
  if (currentPath === '/auth') {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center shadow-2xl">
          <p className="text-xs font-mono uppercase tracking-widest text-slate-400 mb-2">
            HTTP 404
          </p>
          <h1 className="text-2xl font-display font-extrabold text-white mb-3">
            404 — Page Not Found
          </h1>
          <p className="text-sm text-slate-400 mb-6">
            Public user accounts and login pages have been disabled. You can browse the full Mashallah Rice Broker website directly.
          </p>
          <button
            onClick={() => navigate('/')}
            className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-semibold text-sm transition-colors cursor-pointer"
          >
            Go to Website
          </button>
        </div>
      </div>
    );
  }

  // Protected /admin route (IP Allowlist + Verified Admin Auth + TOTP 2FA)
  if (currentPath === '/admin') {
    if (!authReady) {
      return (
        <div className="min-h-screen bg-[#fbfbfa] flex items-center justify-center p-4">
          <div className="text-center">
            <div className="w-10 h-10 border-4 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm text-slate-500 font-medium">Verifying security...</p>
          </div>
        </div>
      );
    }

    if (!adminSession || !verifiedAdminProfile) {
      return (
        <AdminLoginGate
          firebaseUser={firebaseUser}
          onNavigateHome={() => navigate('/')}
          onVerified={(session) => setAdminSession(session)}
        />
      );
    }

    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
            <div className="w-10 h-10 border-4 border-emerald-700 border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <AdminPage
          settings={settings}
          products={products}
          faqs={faqs}
          leads={leads}
          users={users}
          currentUser={verifiedAdminProfile}
          adminSecurity={{
            clientIp: adminSession.clientIp,
            ipConfigured: adminSession.ipConfigured,
            configuredViaEnv: adminSession.configuredViaEnv,
          }}
          onNavigate={navigate}
          onLogout={handleLogout}
          onRefreshData={loadData}
        />
      </Suspense>
    );
  }

  if (currentPath === '/privacy-policy') {
    return (
      <PrivacyPage
        settings={settings}
        currentUser={null}
        onNavigate={navigate}
        onLogout={handleLogout}
      />
    );
  }

  if (currentPath === '/terms') {
    return (
      <TermsPage
        settings={settings}
        currentUser={null}
        onNavigate={navigate}
        onLogout={handleLogout}
      />
    );
  }

  // Default: Public Home Page (Zero login required)
  return (
    <HomePage
      settings={settings}
      products={products}
      faqs={faqs}
      testimonials={testimonials}
      currentUser={null}
      onNavigate={navigate}
      onLogout={handleLogout}
    />
  );
}
