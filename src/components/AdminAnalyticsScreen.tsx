import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck, RefreshCw, Lock, Mic, Keyboard, AlertTriangle } from 'lucide-react';
import { apiRequest, getAdminToken, setAdminToken } from '../services/apiClient.ts';
import type { AdminAnalytics } from '../types.ts';

export function AdminAnalyticsScreen() {
  const [status, setStatus] = useState<{
    envPasscodeConfigured: boolean;
    claimed: boolean;
  } | null>(null);
  const [unlocked, setUnlocked] = useState(Boolean(getAdminToken()));
  const [passcode, setPasscode] = useState('');
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAdminStatus = async () => {
    try {
      const res = await apiRequest<{
        envPasscodeConfigured: boolean;
        claimed: boolean;
      }>('/api/admin/status');
      setStatus(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check admin status.');
    }
  };

  const fetchAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ analytics: AdminAnalytics }>(
        '/api/admin/analytics',
        {},
        true
      );
      setAnalytics(res.analytics);
    } catch (err) {
      if (err instanceof Error && err.message.includes('verification')) {
        setAdminToken(null);
        setUnlocked(false);
      }
      setError(err instanceof Error ? err.message : 'Unable to fetch analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAdminStatus();
    if (getAdminToken()) {
      void fetchAnalytics();
    }
  }, []);

  const isFirstRunSetup =
    status !== null && !status.envPasscodeConfigured && !status.claimed;

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint = isFirstRunSetup ? '/api/admin/claim' : '/api/admin/unlock';
      const res = await apiRequest<{ adminToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setAdminToken(res.adminToken);
      setUnlocked(true);
      setPasscode('');
      await fetchAnalytics();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLockDashboard = () => {
    setAdminToken(null);
    setUnlocked(false);
    setAnalytics(null);
  };

  if (!unlocked) {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#F5EFFB] flex items-center justify-center text-[#7C3AED]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-[#1E1633]">
                {isFirstRunSetup ? 'Set Admin Passcode' : 'Protected Admin Analytics'}
              </h1>
              <p className="text-xs text-[#5E5475] mt-0.5">
                {isFirstRunSetup
                  ? 'First-run setup: create an admin password to protect aggregate analytics.'
                  : 'Enter your admin passcode to view aggregate usage metrics.'}
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="px-4 py-3 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] text-sm text-[#9F1239]"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-passcode"
                className="block text-sm font-medium text-[#1E1633] mb-1.5"
              >
                {isFirstRunSetup ? 'Choose Admin Password' : 'Admin Passcode'}
              </label>
              <input
                id="admin-passcode"
                type="password"
                required
                minLength={6}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full min-h-[44px] px-4 rounded-xl border border-[#DFD3F0] bg-[#FDFBFF] text-sm text-[#1E1633]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] px-5 py-3 bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white font-semibold text-sm rounded-2xl transition-colors"
            >
              {loading
                ? 'Verifying...'
                : isFirstRunSetup
                ? 'Claim Admin Access'
                : 'Unlock Analytics'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const totalInputSearches =
    (analytics?.voiceSearches || 0) + (analytics?.typedSearches || 0);
  const voicePct =
    totalInputSearches > 0
      ? Math.round(((analytics?.voiceSearches || 0) / totalInputSearches) * 100)
      : 0;
  const typedPct = totalInputSearches > 0 ? 100 - voicePct : 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1633]">
            Admin Analytics Overview
          </h1>
          <p className="text-sm text-[#5E5475] mt-1">
            Real database aggregates only—no private conversations, recordings, or user PII.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void fetchAnalytics()}
            disabled={loading}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#F5EFFB] hover:bg-[#EDE4F9] text-sm font-semibold text-[#4C1D95] inline-flex items-center gap-2 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleLockDashboard}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-white border border-[#ECE4F6] hover:bg-[#FAF7FC] text-sm font-semibold text-[#5E5475] inline-flex items-center gap-2 transition-colors"
          >
            <Lock className="w-4 h-4" />
            <span>Lock</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] text-sm text-[#9F1239]"
        >
          {error}
        </div>
      )}

      {analytics && (
        <>
          {/* Row 1: Core Growth & Activity KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6">
              <p className="text-xs font-medium text-[#5E5475]">
                Total Registered Users
              </p>
              <p className="font-mono tabular-nums text-3xl font-bold text-[#1E1633] mt-2">
                {analytics.totalUsers.toLocaleString()}
              </p>
            </div>

            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6">
              <p className="text-xs font-medium text-[#5E5475]">
                New Registrations
              </p>
              <p className="font-mono tabular-nums text-3xl font-bold text-[#1E1633] mt-2">
                {analytics.newRegistrations7d.toLocaleString()}
              </p>
              <p className="text-xs text-[#7C3AED] mt-1 font-mono tabular-nums">
                {analytics.newRegistrations24h} in last 24h · 7d total
              </p>
            </div>

            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6">
              <p className="text-xs font-medium text-[#5E5475]">
                Active Users (Last 7 Days)
              </p>
              <p className="font-mono tabular-nums text-3xl font-bold text-[#1E1633] mt-2">
                {analytics.activeUsers.toLocaleString()}
              </p>
            </div>

            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6">
              <p className="text-xs font-medium text-[#5E5475]">
                Total Searches Performed
              </p>
              <p className="font-mono tabular-nums text-3xl font-bold text-[#1E1633] mt-2">
                {analytics.totalSearches.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Row 2: Voice vs Typed Searches & Feature Usage */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg font-bold text-[#1E1633]">
                  Voice vs. Typed Searches
                </h2>
                <p className="text-xs text-[#5E5475] mt-0.5">
                  Comparison of spoken microphone searches versus typed discovery queries
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-[#FAF7FC] border border-[#ECE4F6]">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#7C3AED]">
                    <Mic className="w-3.5 h-3.5" />
                    <span>Voice Searches</span>
                  </div>
                  <p className="font-mono tabular-nums text-2xl font-bold text-[#1E1633] mt-1.5">
                    {analytics.voiceSearches.toLocaleString()}
                  </p>
                  <p className="text-xs text-[#5E5475] font-mono tabular-nums mt-0.5">
                    {voicePct}% of searches
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#FDF2F8] border border-[#FBCFE8]">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#BE185D]">
                    <Keyboard className="w-3.5 h-3.5" />
                    <span>Typed Searches</span>
                  </div>
                  <p className="font-mono tabular-nums text-2xl font-bold text-[#1E1633] mt-1.5">
                    {analytics.typedSearches.toLocaleString()}
                  </p>
                  <p className="text-xs text-[#5E5475] font-mono tabular-nums mt-0.5">
                    {typedPct}% of searches
                  </p>
                </div>
              </div>

              <div className="h-3 rounded-full bg-[#F5EFFB] overflow-hidden flex">
                {totalInputSearches > 0 && (
                  <>
                    <div
                      className="h-full bg-[#7C3AED]"
                      style={{ width: `${voicePct}%` }}
                      title={`Voice: ${voicePct}%`}
                    />
                    <div
                      className="h-full bg-[#EC4899]"
                      style={{ width: `${typedPct}%` }}
                      title={`Typed: ${typedPct}%`}
                    />
                  </>
                )}
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[#1E1633]">
                Feature Usage Breakdown
              </h2>
              <div className="divide-y divide-[#F3EDF9] text-sm">
                <div className="py-2.5 flex justify-between">
                  <span className="text-[#5E5475]">AI Companion Turns</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1E1633]">
                    {analytics.featureUsage.voiceConversations.toLocaleString()}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-[#5E5475]">Nearby Discovery Queries</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1E1633]">
                    {analytics.featureUsage.placeDiscovery.toLocaleString()}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-[#5E5475]">Place Details Viewed</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1E1633]">
                    {analytics.featureUsage.placeDetailsViews.toLocaleString()}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-[#5E5475]">In-App Routes Calculated</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1E1633]">
                    {analytics.featureUsage.mapRoutesViewed.toLocaleString()}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-[#5E5475]">Opened in Google Maps</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1E1633]">
                    {analytics.featureUsage.externalMapsOpened.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: Top Categories & Top Cities */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[#1E1633]">
                Most Searched Place Categories
              </h2>
              {analytics.topCategories.length === 0 ? (
                <p className="text-sm text-[#5E5475]">No searches recorded yet.</p>
              ) : (
                <ul className="space-y-3">
                  {analytics.topCategories.map((item) => {
                    const max = analytics.topCategories[0]?.count || 1;
                    const pct = Math.round((item.count / max) * 100);
                    return (
                      <li key={item.category} className="space-y-1">
                        <div className="flex justify-between text-sm">
                          <span className="font-medium text-[#1E1633]">
                            {item.category}
                          </span>
                          <span className="font-mono tabular-nums text-[#5E5475]">
                            {item.count}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#F5EFFB] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#7C3AED]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[#1E1633]">
                Most Popular Registered Cities
              </h2>
              {analytics.topCities.length === 0 ? (
                <p className="text-sm text-[#5E5475]">No registered cities yet.</p>
              ) : (
                <ul className="space-y-3">
                  {analytics.topCities.map((item) => {
                    const max = analytics.topCities[0]?.count || 1;
                    const pct = Math.round((item.count / max) * 100);
                    return (
                      <li key={item.city} className="space-y-1">
                        <div className="flex justify-between text-sm">
                          <span className="font-medium text-[#1E1633]">
                            {item.city}
                          </span>
                          <span className="font-mono tabular-nums text-[#5E5475]">
                            {item.count}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#F5EFFB] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#EC4899]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Row 4: Basic Application Errors */}
          <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 space-y-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#B45309]" />
              <h2 className="font-display text-lg font-bold text-[#1E1633]">
                Application Error Summary
              </h2>
            </div>

            {analytics.recentErrors.length === 0 ? (
              <p className="text-sm text-[#5E5475]">
                No application errors recorded.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-[#ECE4F6] text-[#5E5475]">
                      <th className="py-2 pr-4 font-semibold">Source</th>
                      <th className="py-2 pr-4 font-semibold">Summary</th>
                      <th className="py-2 pr-4 font-semibold">Count</th>
                      <th className="py-2 font-semibold">Last Seen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3EDF9]">
                    {analytics.recentErrors.map((errItem) => (
                      <tr key={`${errItem.source}-${errItem.message}`}>
                        <td className="py-2.5 pr-4 font-mono text-xs text-[#7C3AED] whitespace-nowrap">
                          {errItem.source}
                        </td>
                        <td className="py-2.5 pr-4 text-[#1E1633]">
                          {errItem.message}
                        </td>
                        <td className="py-2.5 pr-4 font-mono tabular-nums text-[#5E5475]">
                          {errItem.count}
                        </td>
                        <td className="py-2.5 font-mono text-xs text-[#5E5475] whitespace-nowrap">
                          {new Date(errItem.lastOccurredAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
