import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, ArrowRight, CheckCircle2 } from 'lucide-react';
import { apiRequest, setAuthToken } from '../services/apiClient.ts';
import type { UserProfile } from '../types.ts';

interface WelcomeAuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
}

const HERO_IMG = '/src/assets/images/welcome_hero_companion_1795712370543.jpg';
const CAT_IMG = '/src/assets/images/cute_cat_explorer_1795712370911.jpg';

export function WelcomeAuthScreen({ onAuthenticated }: WelcomeAuthScreenProps) {
  const [authMode, setAuthMode] = useState<'welcome' | 'register' | 'login'>('welcome');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      if (authMode === 'register') {
        const res = await apiRequest<{ token: string; user: UserProfile }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({ fullName, email, city, password }),
          }
        );
        setAuthToken(res.token);
        const first = res.user.fullName.split(' ')[0] || res.user.fullName;
        setSuccessMsg(`Account created! Welcome to TALKIE TALKIE, ${first}.`);
        timerRef.current = window.setTimeout(() => {
          onAuthenticated(res.user);
        }, 550);
      } else {
        const res = await apiRequest<{ token: string; user: UserProfile }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          }
        );
        setAuthToken(res.token);
        const first = res.user.fullName.split(' ')[0] || res.user.fullName;
        setSuccessMsg(`Welcome back, ${first}! Signed in successfully.`);
        timerRef.current = window.setTimeout(() => {
          onAuthenticated(res.user);
        }, 550);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFBFF] flex flex-col">
      {/* Simple single-row header */}
      <header className="w-full max-w-7xl mx-auto px-5 sm:px-8 py-5 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={CAT_IMG}
            alt="TALKIE TALKIE cat mascot"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-full object-cover border border-[#E9D5FF] shrink-0"
          />
          <span className="font-display text-lg font-bold tracking-tight text-[#1E1633] whitespace-nowrap truncate">
            Explore with TALKIE TALKIE ♡
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setSuccessMsg(null);
              setAuthMode('login');
            }}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-[#5E5475] hover:text-[#1E1633] transition-colors whitespace-nowrap"
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setSuccessMsg(null);
              setAuthMode('register');
            }}
            className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#7C3AED] hover:bg-[#6D28D9] rounded-2xl shadow-sm transition-colors whitespace-nowrap"
          >
            Register Now
          </button>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-5 sm:px-8 py-6 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        {/* Left Column: Welcome Intro or Auth Form */}
        <section className="lg:col-span-6 flex flex-col justify-center">
          {authMode === 'welcome' ? (
            <div className="space-y-6">
              <p className="text-sm font-medium text-[#9D174D] tracking-wide">
                Talk less. Explore more.
              </p>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.25rem] font-bold leading-[1.12] text-[#1E1633] max-w-xl">
                Explore with TALKIE TALKIE ♡
              </h1>

              <p className="text-lg text-[#5E5475] leading-relaxed max-w-lg">
                Your AI Voice Exploration buddy😉. Just speak naturally whenever
                you are in a new neighborhood or city—discover real cafes, cozy
                bookstores, quiet parks, and hidden spots with embedded maps and a
                tiny cat companion leading the way.
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccessMsg(null);
                    setAuthMode('register');
                  }}
                  className="min-h-[48px] px-7 py-3 bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-base rounded-2xl shadow-md shadow-[#7C3AED]/15 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>Register Now</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccessMsg(null);
                    setAuthMode('login');
                  }}
                  className="min-h-[48px] px-7 py-3 bg-[#F5EFFB] hover:bg-[#EDE4F9] text-[#1E1633] font-semibold text-base rounded-2xl border border-[#E4D9F5] transition-colors whitespace-nowrap"
                >
                  Login
                </button>
              </div>

              <div className="pt-6 border-t border-[#ECE4F6] grid grid-cols-1 sm:grid-cols-3 gap-5 max-w-xl">
                <div>
                  <p className="text-sm font-semibold text-[#1E1633]">Voice-First</p>
                  <p className="text-xs text-[#5E5475] mt-1 leading-relaxed">
                    Warm natural female voice replies to your spoken questions.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#1E1633]">Real Places</p>
                  <p className="text-xs text-[#5E5475] mt-1 leading-relaxed">
                    Verified photos, addresses, ratings, and live routes inside the app.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#1E1633]">Kitty Tracker</p>
                  <p className="text-xs text-[#5E5475] mt-1 leading-relaxed">
                    A tiny cat companion follows your live position as you explore.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 sm:p-8 max-w-lg w-full">
              <div className="flex items-center justify-between gap-4 mb-6">
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#1E1633]">
                    {authMode === 'register'
                      ? 'Create your companion account'
                      : 'Welcome back, explorer'}
                  </h2>
                  <p className="text-sm text-[#5E5475] mt-1">
                    {authMode === 'register'
                      ? 'No email verification needed—just enter your details to begin.'
                      : 'Sign in with your email and password to continue exploring.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthMode('welcome')}
                  className="text-xs font-medium text-[#5E5475] hover:text-[#1E1633] underline whitespace-nowrap"
                >
                  Back
                </button>
              </div>

              {/* Segmented mode switch */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F5EFFB] rounded-xl mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccessMsg(null);
                    setAuthMode('register');
                  }}
                  className={`min-h-[40px] text-sm font-semibold rounded-lg transition-colors ${
                    authMode === 'register'
                      ? 'bg-white text-[#1E1633] shadow-sm'
                      : 'text-[#5E5475] hover:text-[#1E1633]'
                  }`}
                >
                  Register Now
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccessMsg(null);
                    setAuthMode('login');
                  }}
                  className={`min-h-[40px] text-sm font-semibold rounded-lg transition-colors ${
                    authMode === 'login'
                      ? 'bg-white text-[#1E1633] shadow-sm'
                      : 'text-[#5E5475] hover:text-[#1E1633]'
                  }`}
                >
                  Login
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-4 px-4 py-3 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] text-sm text-[#9F1239]"
                >
                  {error}
                </div>
              )}

              {successMsg && (
                <div
                  role="status"
                  className="mb-4 px-4 py-3 rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] text-sm text-[#166534] flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {authMode === 'register' && (
                  <div>
                    <label
                      htmlFor="full-name"
                      className="block text-sm font-medium text-[#1E1633] mb-1.5"
                    >
                      Full name
                    </label>
                    <input
                      id="full-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g., Maya Lin"
                      className="w-full min-h-[44px] px-4 rounded-xl border border-[#DFD3F0] bg-[#FDFBFF] text-[#1E1633] placeholder:text-[#9488AA] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="email"
                    className="block text-sm font-medium text-[#1E1633] mb-1.5"
                  >
                    Email address
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] px-4 rounded-xl border border-[#DFD3F0] bg-[#FDFBFF] text-[#1E1633] placeholder:text-[#9488AA] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                  />
                </div>

                {authMode === 'register' && (
                  <div>
                    <label
                      htmlFor="city"
                      className="block text-sm font-medium text-[#1E1633] mb-1.5"
                    >
                      Home city
                    </label>
                    <input
                      id="city"
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="e.g., Kyoto or Seattle"
                      className="w-full min-h-[44px] px-4 rounded-xl border border-[#DFD3F0] bg-[#FDFBFF] text-[#1E1633] placeholder:text-[#9488AA] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="password"
                    className="block text-sm font-medium text-[#1E1633] mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full min-h-[44px] pl-4 pr-12 rounded-xl border border-[#DFD3F0] bg-[#FDFBFF] text-[#1E1633] placeholder:text-[#9488AA] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#5E5475] hover:text-[#1E1633]"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || Boolean(successMsg)}
                  className="w-full min-h-[48px] mt-2 px-6 py-3 bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white font-semibold rounded-2xl shadow-md shadow-[#7C3AED]/15 transition-colors"
                >
                  {loading
                    ? 'Please wait...'
                    : authMode === 'register'
                    ? 'Register & Start Exploring'
                    : 'Login to TALKIE TALKIE'}
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Right Column: Warm Editorial Illustration */}
        <section className="lg:col-span-6 flex items-stretch">
          <div className="w-full rounded-3xl overflow-hidden border border-[#ECE4F6] bg-[#F5EFFB] shadow-sm flex flex-col">
            <img
              src={HERO_IMG}
              alt="Cozy sunlit terrace cafe with illustrated map, microphone, and cute lavender cat companion"
              referrerPolicy="no-referrer"
              className="w-full h-72 sm:h-96 lg:h-full object-cover"
            />
          </div>
        </section>
      </main>
    </div>
  );
}
