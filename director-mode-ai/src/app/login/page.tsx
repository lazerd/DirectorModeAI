'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Zap, Eye, EyeOff } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { safeNext, defaultDestination } from '@/lib/postLogin';
import { friendlyAuthError } from '@/lib/authErrors';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Middleware sends `redirect`; signup and email flows use `next`. Either way
  // it must be a relative path, or it's ignored.
  const redirectTo = safeNext(searchParams.get('redirect') ?? searchParams.get('next'));
  // Set by /auth/confirm when an email link was expired or already used.
  const linkFailed = searchParams.get('error') === 'link';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // A wrong password and "I have never set one" look identical from here, and
  // the second is common: members seated from PlayerVault have an account they
  // never chose a password for. So a failed sign-in offers the way in rather
  // than just saying no.
  const [sendingLink, setSendingLink] = useState(false);
  const [linkSent, setLinkSent] = useState(false);

  const emailMeALink = async () => {
    if (!email.trim()) {
      setError('Enter your email address first, then tap this.');
      return;
    }
    setSendingLink(true);
    try {
      const supabase = createClient();
      const redirectTo =
        typeof window !== 'undefined' ? `${window.location.origin}/reset-password` : '/reset-password';
      await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
      setLinkSent(true);
      setError('');
    } catch {
      setError('We could not send that link. Please try again.');
    } finally {
      setSendingLink(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setError(friendlyAuthError(error.message, error.message));
        setLoading(false);
        return;
      }

      // If there's a specific redirect, use it
      if (redirectTo) {
        router.push(redirectTo);
        router.refresh();
        return;
      }

      // Otherwise their own home: /welcome for directors, /member for members.
      // Not '/', which is the marketing page for a product they already use.
      router.push(await defaultDestination(supabase, data.user.id));
      router.refresh();
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm">
      <h2 className="font-semibold text-2xl mb-2 text-slate-900">{redirectTo?.startsWith('/boardroom') ? 'Sign in to Boardroom' : 'Sign in'}</h2>
      <p className="text-gray-500 mb-6">{redirectTo?.startsWith('/boardroom') ? 'Use the email address your club’s board has on file. New here? Create an account below to start your club’s Boardroom.' : 'Enter your credentials to continue'}</p>

      {linkFailed && (
        <div className="bg-amber-50 text-amber-800 p-3 rounded-lg text-sm mb-4">
          That email link has expired or was already used. Sign in below, or request a new one.
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="you@example.com"
            required
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-sm font-medium">Password</label>
            <Link
              href="/forgot-password"
              className="text-xs text-blue-600 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 pr-10"
              placeholder="••••••••"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm">
            <p>{error}</p>
            <p className="mt-2 text-red-700/80">
              Never set a password? Your club may have set up your account for you.
            </p>
            <button
              type="button"
              onClick={emailMeALink}
              disabled={sendingLink}
              className="mt-2 font-medium underline disabled:opacity-50"
            >
              {sendingLink ? 'Sending…' : 'Email me a link to sign in'}
            </button>
          </div>
        )}

        {linkSent && (
          <div className="bg-emerald-50 text-emerald-800 p-3 rounded-lg text-sm">
            Check your email — tap the link and you can set a password and sign straight in.
          </div>
        )}

        <button
          type="submit"
          className="w-full bg-blue-600 text-white py-2 rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50"
          disabled={loading}
        >
          {loading ? 'Signing in...' : 'Sign In'}
        </button>
      </form>

      <div className="mt-6 text-center text-sm text-gray-500">
        Do not have an account?{' '}
        <Link
          href={redirectTo ? `/register?next=${encodeURIComponent(redirectTo)}` : '/register'}
          className="text-blue-600 font-medium hover:underline"
        >
          Sign up
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen bg-[#001820] flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="w-10 h-10 rounded-xl bg-[#D3FB52] flex items-center justify-center">
            <Zap size={22} className="text-[#002838]" />
          </div>
          <span className="font-semibold text-2xl text-white">
            ClubMode<span className="text-[#D3FB52]"> AI</span>
          </span>
        </div>

        <Suspense fallback={<div className="rounded-xl border border-white/10 bg-white/[0.03] p-6 text-center text-white/50">Loading...</div>}>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
