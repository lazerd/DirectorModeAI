'use client';

import { useState } from 'react';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Trophy, Mail, Lock, User, Eye, EyeOff } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

/**
 * globals.css sets `.input` padding outside any CSS layer, which beats
 * Tailwind's `pl-11`, so the icons sat on top of the typed text. An inline
 * style wins over both; 44px is pl-11.
 */
const INPUT_ICON_PAD = { paddingLeft: 44 } as const;

function RegisterForm() {
  const router = useRouter();
  /**
   * Where to land after signing up.
   *
   * Exists so a single invite link works for someone with no account yet:
   * /join/<code> bounces to login, login offers "create account" and passes
   * this through, and the confirmation email brings them back to the join page
   * — which attaches them to the club. Without it every new coach and member
   * signed up, landed on a generic welcome screen, and had to be told to go
   * click the invite link a second time.
   *
   * Relative paths only. An absolute URL here would make the signup flow an
   * open redirect, which is a phishing gift.
   */
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next') || '';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/welcome';
  // Arriving from Boardroom (club board software): say so, instead of the events-and-lessons pitch.
  const boardroom = next.startsWith('/boardroom');
  
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
          },
          emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}${next}` : undefined,
        },
      });

      if (error) {
        setError(error.message);
        return;
      }

      /*
       * THIS ADDRESS ALREADY HAS AN ACCOUNT.
       *
       * Supabase will not say so — telling a stranger which addresses are
       * registered is an enumeration leak — so it returns a success with a
       * user that has NO identities and no session, and sends nothing. Left
       * alone, the app read that as "confirmation email on its way" and sent
       * the person to /verify-email to wait for mail that never comes. They
       * then cannot sign in either, because the password they just chose was
       * never saved against the account that already existed.
       *
       * It is not a rare edge: a club member seated from PlayerVault (see
       * /api/clubs/members/add) HAS an account and has never set a password,
       * so signing up is exactly what they will try first.
       *
       * So: send them the one email that does work — a link to set a password
       * on the account they already have.
       *
       * Through /api/auth/forgot-password, not supabase.auth.resetPasswordForEmail:
       * the stock call's result was ignored, so when /auth/v1/recover 500'd
       * (QA 2026-10-27) the page still said "we just emailed you a link" over
       * an empty inbox. Ours sends the club-branded email whose token_hash link
       * works on any device, and tells us when the send failed — in which case
       * we say so here instead of promising mail that is not coming.
       */
      if (data.user && (data.user.identities?.length ?? 0) === 0) {
        let sent = false;
        try {
          const res = await fetch('/api/auth/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email.trim() }),
          });
          const json = await res.json().catch(() => ({}));
          sent = res.ok && json?.ok !== false;
        } catch {
          sent = false;
        }
        if (!sent) {
          setError(
            'This email already has an account, but we couldn’t send the link to choose your password. ' +
              'Please try “Forgot password” on the sign-in page in a minute.',
          );
          return;
        }
        router.push(`/verify-email?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}&mode=existing`);
        return;
      }

      // If Supabase has email confirmation enabled, signUp returns no session.
      // Send the user to a confirmation screen instead of the dashboard.
      if (!data.session) {
        router.push(`/verify-email?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`);
        return;
      }

      // New signups land on the first-run onboarding — or on the invite they
      // arrived from, which is the whole point of carrying `next`.
      router.push(next);
      router.refresh();
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#001820] flex">
      {/* Left Panel - Branding */}
      <div className="hidden lg:flex lg:w-1/2 bg-[#002838] p-12 flex-col justify-between relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#D3FB52]/5 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-emerald-500/5 rounded-full translate-y-1/2 -translate-x-1/2 blur-3xl" />

        <div className="relative">
          <Link href="/" className="flex items-center gap-3 text-white">
            <div className="w-11 h-11 rounded-xl bg-[#D3FB52] flex items-center justify-center">
              <Trophy size={24} className="text-[#002838]" />
            </div>
            <span className="font-display text-2xl">ClubMode AI</span>
          </Link>
        </div>
        <div className="text-white relative">
          <h1 className="font-display text-4xl mb-4">
            {boardroom ? <>Your club’s<br />Boardroom</> : <>Get started<br />in minutes</>}
          </h1>
          <p className="text-white/60 text-lg mb-8 leading-relaxed">
            {boardroom
              ? 'Create your account to start your club’s Boardroom or join the board you were invited to: bylaws, votes, decisions and finances in one place.'
              : 'Create your free account to access events, lessons, and pro shop tools.'}
          </p>
        </div>
        <div className="text-white/40 text-sm relative">
          &copy; {new Date().getFullYear()} ClubMode AI
        </div>
      </div>

      {/* Right Panel - Form */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-8">
        <div className="w-full max-w-md">
          {/* Mobile Logo */}
          <div className="lg:hidden flex items-center justify-center gap-2.5 mb-8">
            <div className="w-10 h-10 rounded-xl bg-[#D3FB52] flex items-center justify-center">
              <Trophy size={22} className="text-[#002838]" />
            </div>
            <span className="font-display text-2xl text-white">ClubMode AI</span>
          </div>

          <div className="card p-6 sm:p-8">
            <h2 className="font-display text-2xl mb-2 text-white">Create your account</h2>
            <p className="text-white/50 mb-6">
              {boardroom ? 'Use the email address your board uses to reach you.' : 'Start managing events, lessons, and more'}
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="label">Full Name</label>
                <div className="relative">
                  <User 
                    size={18} 
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" 
                  />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="input pl-11"
                    style={INPUT_ICON_PAD}
                    placeholder="John Smith"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="label">Email</label>
                <div className="relative">
                  <Mail 
                    size={18} 
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" 
                  />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input pl-11"
                    style={INPUT_ICON_PAD}
                    placeholder="you@example.com"
                    required
                    autoComplete="email"
                  />
                </div>
              </div>

              <div>
                <label className="label">Password</label>
                <div className="relative">
                  <Lock 
                    size={18} 
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" 
                  />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input pl-11 pr-11"
                    style={{ ...INPUT_ICON_PAD, paddingRight: 44 }}
                    placeholder="At least 8 characters"
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="alert alert-error text-sm">
                  {error}
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary w-full"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="spinner" />
                    Creating account...
                  </>
                ) : (
                  'Create Account'
                )}
              </button>

              <p className="text-xs text-white/40 text-center">
                By creating an account you agree to the{' '}
                <Link href={boardroom ? '/boardroom/terms' : '/terms'} className="underline hover:text-white/70">
                  Terms
                </Link>{' '}
                and{' '}
                <Link href={boardroom ? '/boardroom/privacy' : '/privacy'} className="underline hover:text-white/70">
                  Privacy Policy
                </Link>
                .
              </p>
            </form>

            <div className="mt-6 text-center text-sm text-slate-400">
              Already have an account?{' '}
              {/* Keep where they were going (and the Boardroom sign-in copy), not the generic login. */}
              <Link href={rawNext && next === rawNext ? `/login?next=${encodeURIComponent(next)}` : '/login'} className="text-primary font-medium hover:underline">
                {boardroom ? 'Sign in to Boardroom' : 'Sign in'}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * useSearchParams() forces client-side rendering, which Next requires a
 * Suspense boundary around. Wrapping the form (rather than dropping the
 * `next` param) keeps invite links working end to end.
 */
export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
