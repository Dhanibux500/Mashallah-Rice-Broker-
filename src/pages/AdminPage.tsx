import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  MessageSquare,
  Package,
  HelpCircle,
  Sliders,
  Download,
  Plus,
  Pencil,
  Trash2,
  ExternalLink,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  UserCheck,
  UserX,
  Phone,
  Mail,
  Cloud,
  CloudUpload,
  RefreshCw,
  ShieldCheck,
  Lock,
  Copy,
  Check,
} from 'lucide-react';
import { SiteSettings, Product, FAQ, Lead, User } from '../types';
import { StorageService } from '../storage';
import { auth, signInWithGooglePopup } from '../firebase';

export interface AdminSecurityStatus {
  clientIp: string;
  ipConfigured: boolean;
  configuredViaEnv: boolean;
}

interface AdminPageProps {
  settings: SiteSettings;
  products: Product[];
  faqs: FAQ[];
  leads: Lead[];
  users: User[];
  currentUser: User | null;
  adminSecurity?: AdminSecurityStatus;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onRefreshData: () => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({
  settings,
  products,
  faqs,
  leads,
  users,
  currentUser,
  adminSecurity,
  onNavigate,
  onLogout,
  onRefreshData,
}) => {
  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'users' | 'leads' | 'products' | 'faqs' | 'content'
  >('dashboard');

  // Product Editing state
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);

  // FAQ Editing state
  const [editingFaq, setEditingFaq] = useState<Partial<FAQ> | null>(null);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<SiteSettings>(settings);

  const [syncingCloud, setSyncingCloud] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);

  const isCloudAdminConnected =
    !!auth.currentUser &&
    auth.currentUser.emailVerified &&
    ((auth.currentUser.email || '').toLowerCase() === 'mkedit654@gmail.com' ||
      (auth.currentUser.email || '').toLowerCase() === 'admin@mashallahbroker.com');

  useEffect(() => {
    if (settings) {
      setSettingsForm(settings);
    }
  }, [settings]);

  // Toast
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const handleCopyIp = () => {
    if (!adminSecurity?.clientIp) return;
    navigator.clipboard.writeText(adminSecurity.clientIp).catch(() => {});
    setCopiedIp(true);
    setTimeout(() => setCopiedIp(false), 2000);
  };

  const handleConnectGoogle = async () => {
    setConnectingGoogle(true);
    try {
      const cred = await signInWithGooglePopup();
      const gEmail = (cred.user.email || '').toLowerCase();
      const isAdmin =
        cred.user.emailVerified &&
        (gEmail === 'mkedit654@gmail.com' || gEmail === 'admin@mashallahbroker.com');

      if (!isAdmin) {
        showToast('Only verified administrator accounts are permitted.', 'error');
        return;
      }

      const adminUser: User = {
        uid: cred.user.uid,
        fullName: cred.user.displayName || 'Abdul Sattar Bhayo',
        email: gEmail,
        role: 'admin',
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      try {
        await StorageService.saveUser(adminUser);
      } catch (e) {
        console.warn('saveUser warning:', e);
      }
      onRefreshData();
    } catch (err: unknown) {
      const authErr = err as { code?: string; message?: string };
      if (authErr?.code === 'auth/popup-blocked' || authErr?.message?.includes('popup-blocked')) {
        showToast('Popup was blocked by browser. Allow popups or sign in with Gmail & Password.', 'error');
      } else {
        console.error(err);
        showToast('Google Sign-In failed. Please try again.', 'error');
      }
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleSyncAllToCloud = async () => {
    setSyncingCloud(true);
    try {
      await StorageService.syncAllLocalToCloud();
      onRefreshData();
      showToast('All local settings and products synced live to cloud for all visitors!', 'success');
    } catch (err: unknown) {
      console.error(err);
      showToast('Failed to sync. Please click Connect Google Admin first.', 'error');
    } finally {
      setSyncingCloud(false);
    }
  };

  // Handle Export CSV
  const handleExportCsv = () => {
    StorageService.exportLeadsCsv();
    showToast('Downloaded mashallah_leads.csv', 'success');
  };

  // Handle Lead Status Change
  const handleUpdateLeadStatus = async (id: string, status: 'new' | 'contacted' | 'closed') => {
    try {
      await StorageService.updateLeadStatus(id, status);
      onRefreshData();
      showToast('Lead status updated', 'success');
    } catch (err: unknown) {
      console.error(err);
      showToast('Failed to update lead status in cloud', 'error');
    }
  };

  // Handle Delete Lead
  const handleDeleteLead = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this lead?')) {
      try {
        await StorageService.deleteLead(id);
        onRefreshData();
        showToast('Lead removed', 'success');
      } catch (err: unknown) {
        console.error(err);
        showToast('Failed to remove lead from cloud', 'error');
      }
    }
  };

  // Handle Save Product
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct?.name || !editingProduct?.price) return;

    const prodToSave: Product = {
      id: editingProduct.id || 'prod_' + Date.now(),
      name: editingProduct.name || '',
      origin: editingProduct.origin || 'Pakistan',
      price: editingProduct.price || '',
      imageUrl:
        editingProduct.imageUrl ||
        'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&q=80&w=800',
      description: editingProduct.description || '',
      order: editingProduct.order || products.length + 1,
    };

    try {
      await StorageService.saveProduct(prodToSave);
      setEditingProduct(null);
      onRefreshData();
      showToast(editingProduct.id ? 'Product updated & published live!' : 'Product created & published live!', 'success');
    } catch (err: unknown) {
      console.error('Save product error:', err);
      showToast('Cloud save failed! Connect Google Admin (mkedit654@gmail.com) to save changes live.', 'error');
    }
  };

  // Handle Delete Product
  const handleDeleteProduct = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this product?')) {
      try {
        await StorageService.deleteProduct(id);
        onRefreshData();
        showToast('Product deleted from cloud & local', 'success');
      } catch (err: unknown) {
        console.error(err);
        showToast('Failed to delete product from cloud', 'error');
      }
    }
  };

  // Handle Save FAQ
  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFaq?.question || !editingFaq?.answer) return;

    const faqToSave: FAQ = {
      id: editingFaq.id || 'faq_' + Date.now(),
      question: editingFaq.question || '',
      answer: editingFaq.answer || '',
      order: editingFaq.order || faqs.length + 1,
    };

    try {
      await StorageService.saveFaq(faqToSave);
      setEditingFaq(null);
      onRefreshData();
      showToast(editingFaq.id ? 'FAQ updated & published live!' : 'FAQ created & published live!', 'success');
    } catch (err: unknown) {
      console.error(err);
      showToast('Cloud save failed! Connect Google Admin (mkedit654@gmail.com) to save changes live.', 'error');
    }
  };

  // Handle Delete FAQ
  const handleDeleteFaq = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this FAQ?')) {
      try {
        await StorageService.deleteFaq(id);
        onRefreshData();
        showToast('FAQ deleted', 'success');
      } catch (err: unknown) {
        console.error(err);
        showToast('Failed to delete FAQ from cloud', 'error');
      }
    }
  };

  // Toggle user ban status
  const handleToggleUser = async (uid: string) => {
    try {
      await StorageService.toggleUserStatus(uid);
      onRefreshData();
      showToast('User status updated', 'success');
    } catch (err: unknown) {
      console.error(err);
      showToast('Failed to update user status in cloud', 'error');
    }
  };

  // Save Settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await StorageService.saveSettings(settingsForm);
      onRefreshData();
      showToast('Settings saved & published live to all visitors worldwide!', 'success');
    } catch (err: unknown) {
      console.error('Save settings error:', err);
      showToast('Cloud save failed! Connect Google Admin (mkedit654@gmail.com) to save changes live.', 'error');
    }
  };

  // Toggle Section Visibility
  const handleToggleSection = async (sectionKey: string) => {
    const updated = {
      ...settingsForm,
      sectionVisibility: {
        ...settingsForm.sectionVisibility,
        [sectionKey]: !settingsForm.sectionVisibility[sectionKey],
      },
    };
    setSettingsForm(updated);
    try {
      await StorageService.saveSettings(updated);
      onRefreshData();
      showToast('Section visibility updated & published live!', 'success');
    } catch (err: unknown) {
      console.error('Toggle section error:', err);
      showToast('Cloud save failed! Connect Google Admin to sync live.', 'error');
    }
  };

  const navItems = [
    { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { id: 'users', icon: Users, label: 'Users' },
    { id: 'leads', icon: MessageSquare, label: 'Leads' },
    { id: 'products', icon: Package, label: 'Products' },
    { id: 'faqs', icon: HelpCircle, label: 'FAQs' },
    { id: 'content', icon: Sliders, label: 'Site Content' },
  ] as const;

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 p-4 rounded-xl shadow-lg flex items-center gap-2 text-white text-sm font-medium ${
            toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 size={18} />
          ) : (
            <AlertCircle size={18} />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Sidebar Navigation */}
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col shrink-0">
        <div className="p-6 border-b border-gray-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center text-white font-bold font-serif">
              M
            </div>
            <h2 className="text-xl font-bold text-primary font-serif">Mashallah Admin</h2>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setEditingProduct(null);
                  setEditingFaq(null);
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium text-sm transition-colors text-left cursor-pointer ${
                  isActive
                    ? 'bg-primary text-white shadow-xs'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {item.id === 'leads' && leads.filter((l) => l.status === 'new').length > 0 && (
                  <span className="ml-auto bg-amber-500 text-white text-xs px-2 py-0.5 rounded-full font-bold">
                    {leads.filter((l) => l.status === 'new').length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer links */}
        <div className="p-4 border-t border-gray-200 space-y-2">
          <button
            onClick={() => onNavigate('/')}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:text-primary hover:bg-gray-50 rounded-lg transition-colors cursor-pointer"
          >
            <ExternalLink size={16} />
            <span>View Live Site</span>
          </button>
          <button
            onClick={onLogout}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut size={16} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-8 overflow-y-auto max-h-screen">
        {/* Top Header */}
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 capitalize">
              {activeTab === 'content' ? 'Site Content & Theme' : activeTab}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Logged in as {auth.currentUser?.email || currentUser?.email || 'Administrator'}
            </p>
          </div>
          <button
            onClick={() => onNavigate('/')}
            className="hidden sm:inline-flex items-center gap-2 bg-white border border-gray-300 px-4 py-2 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 shadow-xs cursor-pointer"
          >
            <ExternalLink size={16} />
            <span>Open Website</span>
          </button>
        </div>

        {/* Admin Security Status Banner (IP Allowlist & 2FA) */}
        {adminSecurity && (
          <div
            className={`mb-4 p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs ${
              adminSecurity.ipConfigured && adminSecurity.configuredViaEnv
                ? 'bg-slate-900 border-slate-800 text-slate-100'
                : 'bg-amber-50 border-amber-200 text-amber-950'
            }`}
          >
            <div className="flex items-start sm:items-center gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  adminSecurity.ipConfigured && adminSecurity.configuredViaEnv
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                <ShieldCheck size={20} />
              </div>
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white">
                    <Lock size={11} /> 2FA Verified
                  </span>
                  <span>
                    {adminSecurity.ipConfigured
                      ? 'IP Allowlist Active'
                      : 'Action Needed: Lock Admin to Your IP'}
                  </span>
                  {!adminSecurity.configuredViaEnv && (
                    <span className="text-amber-700 font-semibold">
                      · Save ADMIN_2FA_SECRET in Env
                    </span>
                  )}
                </div>
                <p className="text-xs opacity-85">
                  Detected IP:{' '}
                  <code className="font-mono font-semibold px-1.5 py-0.5 rounded bg-black/10">
                    {adminSecurity.clientIp || 'unknown'}
                  </code>
                  {!adminSecurity.ipConfigured && (
                    <span>
                      {' '}
                      — Set <code className="font-mono">ADMIN_ALLOWED_IPS={adminSecurity.clientIp}</code> in Vercel Environment Variables &amp; AI Studio Secrets.
                    </span>
                  )}
                </p>
              </div>
            </div>
            {adminSecurity.clientIp && (
              <button
                type="button"
                onClick={handleCopyIp}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                  adminSecurity.ipConfigured && adminSecurity.configuredViaEnv
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    : 'bg-amber-900 hover:bg-amber-800 text-white'
                }`}
              >
                {copiedIp ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedIp ? 'Copied IP' : 'Copy IP'}</span>
              </button>
            )}
          </div>
        )}

        {/* Cloud Sync & Publishing Banner */}
        <div className="mb-6 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-700 shrink-0">
              <Cloud size={20} />
            </div>
            <div>
              <p className="text-sm font-semibold text-emerald-900 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Cloud Sync Active
              </p>
              <p className="text-xs text-emerald-700">
                Connected to Firestore Cloud Database. All changes you save here are instantly synchronized to all website visitors across every device.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!isCloudAdminConnected && (
              <button
                type="button"
                onClick={handleConnectGoogle}
                disabled={connectingGoogle}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 rounded-xl text-xs font-semibold cursor-pointer"
              >
                <RefreshCw size={14} className={connectingGoogle ? 'animate-spin' : ''} />
                <span>Reconnect Google</span>
              </button>
            )}
            <button
              onClick={handleSyncAllToCloud}
              disabled={syncingCloud}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-xs cursor-pointer transition-all shrink-0 disabled:opacity-50"
            >
              <CloudUpload size={15} className={syncingCloud ? 'animate-bounce' : ''} />
              <span>{syncingCloud ? 'Syncing...' : 'Push All Changes to Cloud'}</span>
            </button>
          </div>
        </div>

        {/* DASHBOARD TAB */}
        {activeTab === 'dashboard' && (
          <div className="space-y-8">
            {/* 4 Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 flex items-center gap-4">
                <div className="p-3 bg-orange-50 text-orange-600 rounded-xl">
                  <Users size={24} />
                </div>
                <div>
                  <p className="text-sm text-gray-500 font-medium">Total Users</p>
                  <p className="text-2xl font-bold text-gray-900">{users.length}</p>
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 flex items-center gap-4">
                <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
                  <MessageSquare size={24} />
                </div>
                <div>
                  <p className="text-sm text-gray-500 font-medium">Total Leads</p>
                  <p className="text-2xl font-bold text-gray-900">{leads.length}</p>
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 flex items-center gap-4">
                <div className="p-3 bg-green-50 text-green-600 rounded-xl">
                  <Package size={24} />
                </div>
                <div>
                  <p className="text-sm text-gray-500 font-medium">Active Products</p>
                  <p className="text-2xl font-bold text-gray-900">{products.length}</p>
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 flex items-center gap-4">
                <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
                  <HelpCircle size={24} />
                </div>
                <div>
                  <p className="text-sm text-gray-500 font-medium">Total FAQs</p>
                  <p className="text-2xl font-bold text-gray-900">{faqs.length}</p>
                </div>
              </div>
            </div>

            {/* Recent Leads Preview */}
            <div className="bg-white rounded-2xl shadow-xs border border-gray-100 overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
                <h3 className="font-bold text-gray-900 text-lg">Recent Inquiries & Leads</h3>
                <button
                  onClick={() => setActiveTab('leads')}
                  className="text-sm font-medium text-primary hover:underline cursor-pointer"
                >
                  View All Leads
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-gray-600 border-b border-gray-100">
                    <tr>
                      <th className="px-6 py-3 font-medium">Date</th>
                      <th className="px-6 py-3 font-medium">Buyer</th>
                      <th className="px-6 py-3 font-medium">Product</th>
                      <th className="px-6 py-3 font-medium">Status</th>
                      <th className="px-6 py-3 font-medium">Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {leads.slice(0, 5).map((l) => (
                      <tr key={l.id} className="hover:bg-gray-50/50">
                        <td className="px-6 py-4 text-gray-500 text-xs">
                          {new Date(l.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-4">
                          <div className="font-medium text-gray-900">{l.fullName}</div>
                          <div className="text-xs text-gray-500">{l.phone}</div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="font-medium text-primary bg-primary/5 px-2.5 py-1 rounded-md text-xs">
                            {l.productInterest || 'General Inquiry'}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${
                              l.status === 'new'
                                ? 'bg-blue-100 text-blue-800'
                                : l.status === 'contacted'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-green-100 text-green-800'
                            }`}
                          >
                            {l.status}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-gray-600 max-w-xs truncate text-xs">
                          {l.message}
                        </td>
                      </tr>
                    ))}
                    {leads.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-6 py-8 text-center text-gray-400">
                          No leads submitted yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* USERS TAB */}
        {activeTab === 'users' && (
          <div className="bg-white rounded-2xl shadow-xs border border-gray-100 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
              <h3 className="font-bold text-gray-800 text-lg">User Management</h3>
              <span className="text-xs text-gray-500">{users.length} registered accounts</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-600 border-b border-gray-100">
                  <tr>
                    <th className="px-6 py-3 font-medium">Joined</th>
                    <th className="px-6 py-3 font-medium">Name</th>
                    <th className="px-6 py-3 font-medium">Email</th>
                    <th className="px-6 py-3 font-medium">Role</th>
                    <th className="px-6 py-3 font-medium">Status</th>
                    <th className="px-6 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {users.map((u) => (
                    <tr key={u.uid} className="hover:bg-gray-50">
                      <td className="px-6 py-4 text-gray-500">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-4 font-medium text-gray-900">{u.fullName}</td>
                      <td className="px-6 py-4 text-gray-600">{u.email}</td>
                      <td className="px-6 py-4">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                            u.role === 'admin'
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                            u.status === 'active'
                              ? 'bg-green-100 text-green-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        {u.role !== 'admin' && (
                          <button
                            onClick={() => handleToggleUser(u.uid)}
                            className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                              u.status === 'active'
                                ? 'bg-red-50 text-red-600 hover:bg-red-100'
                                : 'bg-green-50 text-green-600 hover:bg-green-100'
                            }`}
                          >
                            {u.status === 'active' ? (
                              <span className="flex items-center gap-1">
                                <UserX size={14} /> Ban User
                              </span>
                            ) : (
                              <span className="flex items-center gap-1">
                                <UserCheck size={14} /> Unban
                              </span>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* LEADS TAB */}
        {activeTab === 'leads' && (
          <div className="bg-white rounded-2xl shadow-xs border border-gray-100 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="font-bold text-gray-800 text-lg">Lead Management</h3>
                <p className="text-xs text-gray-500">Inquiries sent from the quote request form</p>
              </div>
              <button
                onClick={handleExportCsv}
                className="flex items-center gap-2 bg-gray-900 text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-gray-800 transition-colors cursor-pointer shadow-xs"
              >
                <Download size={16} />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-600 border-b border-gray-100">
                  <tr>
                    <th className="px-6 py-3 font-medium">Date</th>
                    <th className="px-6 py-3 font-medium">Client Info</th>
                    <th className="px-6 py-3 font-medium">Interest</th>
                    <th className="px-6 py-3 font-medium">Message</th>
                    <th className="px-6 py-3 font-medium">Status</th>
                    <th className="px-6 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {leads.map((l) => (
                    <tr key={l.id} className="hover:bg-gray-50/50">
                      <td className="px-6 py-4 text-gray-500 text-xs whitespace-nowrap">
                        {new Date(l.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-semibold text-gray-900">{l.fullName}</div>
                        <div className="flex items-center gap-1 text-xs text-gray-500 mt-0.5">
                          <Phone size={12} />
                          <a href={`tel:${l.phone}`} className="hover:underline">
                            {l.phone}
                          </a>
                        </div>
                        <div className="flex items-center gap-1 text-xs text-gray-500 mt-0.5">
                          <Mail size={12} />
                          <a href={`mailto:${l.email}`} className="hover:underline">
                            {l.email}
                          </a>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="font-medium text-primary bg-primary/10 px-2.5 py-1 rounded-md text-xs">
                          {l.productInterest || 'General'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-gray-600 max-w-sm text-xs leading-relaxed">
                        {l.message}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <select
                          value={l.status}
                          onChange={(e) =>
                            handleUpdateLeadStatus(
                              l.id,
                              e.target.value as 'new' | 'contacted' | 'closed'
                            )
                          }
                          className={`text-xs font-semibold px-2.5 py-1 rounded-lg border outline-none cursor-pointer ${
                            l.status === 'new'
                              ? 'bg-blue-50 border-blue-200 text-blue-800'
                              : l.status === 'contacted'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-green-50 border-green-200 text-green-800'
                          }`}
                        >
                          <option value="new">New</option>
                          <option value="contacted">Contacted</option>
                          <option value="closed">Closed</option>
                        </select>
                      </td>
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => handleDeleteLead(l.id)}
                          className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          title="Delete Lead"
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {leads.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-6 py-8 text-center text-gray-400">
                        No leads found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PRODUCTS TAB */}
        {activeTab === 'products' && (
          <div className="space-y-6">
            {editingProduct !== null ? (
              <div className="bg-white p-6 sm:p-8 rounded-2xl shadow-xs border border-gray-100">
                <h3 className="font-bold text-lg mb-6 text-gray-900">
                  {editingProduct.id ? 'Edit Product' : 'Add New Product'}
                </h3>
                <form onSubmit={handleSaveProduct} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-1 text-gray-700">
                        Name *
                      </label>
                      <input
                        required
                        type="text"
                        placeholder="e.g. Basmati Super Kernel"
                        value={editingProduct.name || ''}
                        onChange={(e) =>
                          setEditingProduct({ ...editingProduct, name: e.target.value })
                        }
                        className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1 text-gray-700">
                        Origin *
                      </label>
                      <input
                        required
                        type="text"
                        placeholder="e.g. Punjab, Pakistan"
                        value={editingProduct.origin || ''}
                        onChange={(e) =>
                          setEditingProduct({ ...editingProduct, origin: e.target.value })
                        }
                        className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1 text-gray-700">
                        Price (with unit) *
                      </label>
                      <input
                        required
                        type="text"
                        placeholder="e.g. 1150 USD/Ton"
                        value={editingProduct.price || ''}
                        onChange={(e) =>
                          setEditingProduct({ ...editingProduct, price: e.target.value })
                        }
                        className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1 text-gray-700">
                        Image URL
                      </label>
                      <input
                        type="url"
                        placeholder="https://images.unsplash.com/..."
                        value={editingProduct.imageUrl || ''}
                        onChange={(e) =>
                          setEditingProduct({ ...editingProduct, imageUrl: e.target.value })
                        }
                        className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-700">
                      Description
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Product highlights, grain length, moisture content, etc."
                      value={editingProduct.description || ''}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          description: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <div className="flex justify-end gap-3 pt-3">
                    <button
                      type="button"
                      onClick={() => setEditingProduct(null)}
                      className="px-4 py-2 border rounded-lg hover:bg-gray-50 text-gray-700 text-sm font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-6 py-2 bg-primary text-white rounded-lg hover:bg-primary-hover text-sm font-medium cursor-pointer shadow-xs"
                    >
                      Save Product
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <div className="bg-white rounded-2xl shadow-xs border border-gray-100 overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
                  <h3 className="font-bold text-gray-800 text-lg">Rice Products</h3>
                  <button
                    onClick={() => setEditingProduct({})}
                    className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-primary-hover transition-colors cursor-pointer shadow-xs"
                  >
                    <Plus size={16} />
                    <span>Add Product</span>
                  </button>
                </div>

                <div className="divide-y divide-gray-100">
                  {products.map((prod) => (
                    <div
                      key={prod.id}
                      className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:bg-gray-50/50 transition-colors"
                    >
                      <div className="flex items-center gap-4">
                        <img
                          src={prod.imageUrl}
                          alt={prod.name}
                          className="w-16 h-16 rounded-xl object-cover border border-gray-200"
                        />
                        <div>
                          <h4 className="font-bold text-gray-900 text-base">{prod.name}</h4>
                          <p className="text-xs text-gray-500">
                            Origin: <span className="font-medium text-gray-700">{prod.origin}</span> |{' '}
                            Price: <span className="font-bold text-secondary">{prod.price}</span>
                          </p>
                          <p className="text-xs text-gray-600 line-clamp-1 mt-1">
                            {prod.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <button
                          onClick={() => setEditingProduct(prod)}
                          className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          title="Edit Product"
                        >
                          <Pencil size={18} />
                        </button>
                        <button
                          onClick={() => handleDeleteProduct(prod.id)}
                          className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          title="Delete Product"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  ))}
                  {products.length === 0 && (
                    <div className="p-8 text-center text-gray-400">No products added yet.</div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* FAQS TAB */}
        {activeTab === 'faqs' && (
          <div className="space-y-6">
            {editingFaq !== null ? (
              <div className="bg-white p-6 sm:p-8 rounded-2xl shadow-xs border border-gray-100">
                <h3 className="font-bold text-lg mb-6 text-gray-900">
                  {editingFaq.id ? 'Edit FAQ' : 'Add FAQ'}
                </h3>
                <form onSubmit={handleSaveFaq} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-700">
                      Question *
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="e.g. What is the minimum order quantity?"
                      value={editingFaq.question || ''}
                      onChange={(e) => setEditingFaq({ ...editingFaq, question: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-700">
                      Answer *
                    </label>
                    <textarea
                      required
                      rows={4}
                      placeholder="Detailed explanation..."
                      value={editingFaq.answer || ''}
                      onChange={(e) => setEditingFaq({ ...editingFaq, answer: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <div className="flex justify-end gap-3 pt-3">
                    <button
                      type="button"
                      onClick={() => setEditingFaq(null)}
                      className="px-4 py-2 border rounded-lg hover:bg-gray-50 text-gray-700 text-sm font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-6 py-2 bg-primary text-white rounded-lg hover:bg-primary-hover text-sm font-medium cursor-pointer shadow-xs"
                    >
                      Save FAQ
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <div className="bg-white rounded-2xl shadow-xs border border-gray-100 overflow-hidden">
                <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
                  <h3 className="font-bold text-gray-800 text-lg">Frequently Asked Questions</h3>
                  <button
                    onClick={() => setEditingFaq({})}
                    className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-primary-hover transition-colors cursor-pointer shadow-xs"
                  >
                    <Plus size={16} />
                    <span>Add FAQ</span>
                  </button>
                </div>

                <div className="divide-y divide-gray-100">
                  {faqs.map((f) => (
                    <div
                      key={f.id}
                      className="p-6 flex justify-between items-start gap-4 hover:bg-gray-50/50 transition-colors"
                    >
                      <div>
                        <h4 className="font-bold text-gray-900 mb-1 text-base">{f.question}</h4>
                        <p className="text-gray-600 text-sm leading-relaxed">{f.answer}</p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button
                          onClick={() => setEditingFaq(f)}
                          className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          title="Edit FAQ"
                        >
                          <Pencil size={18} />
                        </button>
                        <button
                          onClick={() => handleDeleteFaq(f.id)}
                          className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          title="Delete FAQ"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  ))}
                  {faqs.length === 0 && (
                    <div className="p-8 text-center text-gray-400">No FAQs added yet.</div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SITE CONTENT & THEME TAB */}
        {activeTab === 'content' && (
          <div className="space-y-8">
            {/* Section Visibility Toggles */}
            <div className="bg-white p-6 sm:p-8 rounded-2xl shadow-xs border border-gray-100">
              <h3 className="font-bold text-lg mb-6 text-gray-900">Homepage Section Visibility</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {Object.keys(settingsForm.sectionVisibility || {})
                  .filter((sec) => sec !== 'testimonials')
                  .map((sec) => {
                    const isVisible = settingsForm.sectionVisibility[sec];
                    return (
                      <button
                        key={sec}
                        onClick={() => handleToggleSection(sec)}
                        className={`flex items-center justify-between p-3.5 rounded-xl border font-medium text-sm transition-all cursor-pointer ${
                          isVisible
                            ? 'border-green-200 bg-green-50 text-green-800'
                            : 'border-gray-200 bg-gray-50 text-gray-400'
                        }`}
                      >
                        <span className="capitalize">{sec}</span>
                        {isVisible ? <Eye size={18} /> : <EyeOff size={18} />}
                      </button>
                    );
                  })}
              </div>
            </div>

            {/* Content Customization Form */}
            <form
              onSubmit={handleSaveSettings}
              className="bg-white p-6 sm:p-8 rounded-2xl shadow-xs border border-gray-100 space-y-8"
            >
              <h3 className="font-bold text-lg border-b pb-3 text-gray-900">
                Site Branding & Settings
              </h3>

              {/* Branding & Theme Settings */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <h4 className="font-semibold text-gray-700 mb-2">Branding & Logo</h4>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">Logo URL</label>
                    <input
                      type="url"
                      placeholder="https://example.com/logo.png"
                      value={settingsForm.logoUrl || ''}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, logoUrl: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                </div>

                <div>
                  <h4 className="font-semibold text-gray-700 mb-2">Color Theme</h4>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">
                      Preset Palette
                    </label>
                    <select
                      value={settingsForm.theme || ''}
                      onChange={(e) => {
                        const theme = e.target.value;
                        setSettingsForm({ ...settingsForm, theme });
                        document.documentElement.className = theme;
                      }}
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-white"
                    >
                      <option value="">Default (Green & Gold)</option>
                      <option value="theme-blue">Ocean Blue</option>
                      <option value="theme-red">Crimson Red</option>
                      <option value="theme-purple">Royal Purple</option>
                      <option value="theme-dark">Midnight Dark</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Hero Section */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-gray-100">
                <div className="space-y-4">
                  <h4 className="font-semibold text-gray-700">Hero Section</h4>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">Heading</label>
                    <input
                      type="text"
                      value={settingsForm.heroHeading}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, heroHeading: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">
                      Subheading
                    </label>
                    <textarea
                      rows={2}
                      value={settingsForm.heroSubheading}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, heroSubheading: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">
                      Background Banner Image URL
                    </label>
                    <input
                      type="url"
                      value={settingsForm.heroBannerUrl || ''}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, heroBannerUrl: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                </div>

                {/* Founder Spotlight */}
                <div className="space-y-4">
                  <h4 className="font-semibold text-gray-700">Owner Spotlight</h4>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">Photo URL</label>
                    <input
                      type="url"
                      value={settingsForm.ownerPhotoUrl}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, ownerPhotoUrl: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">Bio</label>
                    <textarea
                      rows={4}
                      value={settingsForm.ownerBio}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, ownerBio: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* About Us */}
              <div className="pt-4 border-t border-gray-100">
                <h4 className="font-semibold text-gray-700 mb-2">About Us Text</h4>
                <textarea
                  rows={4}
                  value={settingsForm.aboutText}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, aboutText: e.target.value })
                  }
                  className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                />
              </div>

              {/* Contact Information & Map */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-gray-100">
                <div className="space-y-4">
                  <h4 className="font-semibold text-gray-700">Contact Information</h4>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">Address</label>
                    <input
                      type="text"
                      value={settingsForm.contactAddress}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, contactAddress: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">Phone</label>
                    <input
                      type="text"
                      value={settingsForm.contactPhone}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, contactPhone: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">Email</label>
                    <input
                      type="email"
                      value={settingsForm.contactEmail}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, contactEmail: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="font-semibold text-gray-700">Google Maps Embed</h4>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">
                      Map Embed URL
                    </label>
                    <input
                      type="url"
                      placeholder="https://www.google.com/maps/embed?pb=..."
                      value={settingsForm.locationMapUrl || ''}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, locationMapUrl: e.target.value })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      Go to Google Maps &gt; Share &gt; Embed a map &gt; Copy the "src" URL.
                    </p>
                  </div>
                </div>
              </div>

              {/* Social Links */}
              <div className="pt-4 border-t border-gray-100">
                <h4 className="font-semibold text-gray-700 mb-4">Social Media & WhatsApp</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">
                      WhatsApp Link
                    </label>
                    <input
                      type="url"
                      placeholder="https://wa.me/923001234567"
                      value={settingsForm.socialLinks.whatsapp || ''}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          socialLinks: { ...settingsForm.socialLinks, whatsapp: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">
                      Facebook Link
                    </label>
                    <input
                      type="url"
                      placeholder="https://facebook.com/..."
                      value={settingsForm.socialLinks.facebook || ''}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          socialLinks: { ...settingsForm.socialLinks, facebook: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">
                      LinkedIn Link
                    </label>
                    <input
                      type="url"
                      placeholder="https://linkedin.com/..."
                      value={settingsForm.socialLinks.linkedin || ''}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          socialLinks: { ...settingsForm.socialLinks, linkedin: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1 text-gray-600">
                      Instagram Link
                    </label>
                    <input
                      type="url"
                      placeholder="https://instagram.com/..."
                      value={settingsForm.socialLinks.instagram || ''}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          socialLinks: { ...settingsForm.socialLinks, instagram: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 border rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Submit Button */}
              <div className="pt-4 flex justify-end">
                <button
                  type="submit"
                  className="bg-primary hover:bg-primary-hover text-white font-bold px-8 py-3 rounded-xl transition-all shadow-md hover:shadow-lg cursor-pointer text-sm"
                >
                  Save Settings
                </button>
              </div>
            </form>
          </div>
        )}
      </main>
    </div>
  );
};
