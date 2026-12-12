import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { SHARED_DEMO_EMAIL } from './sample';

/**
 * Is this login a demo-only account? Those are the shared Boardroom demo login (every logged-out
 * visitor to /boardroom/demo uses it) and the logins behind ClubMode demo links. None of them may
 * start a real club's Boardroom or become its first admin: a customer's board would end up owned
 * by an account that strangers share.
 */
export function isSharedDemoEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === SHARED_DEMO_EMAIL;
}

export async function isDemoPrincipal(user: { id: string; email: string }): Promise<boolean> {
  if (isSharedDemoEmail(user.email)) return true;
  const db = getSupabaseAdmin();
  const [{ data: u }, { count }] = await Promise.all([
    db.auth.admin.getUserById(user.id),
    db.from('demo_links').select('token', { count: 'exact', head: true }).or(`member_user_id.eq.${user.id},director_user_id.eq.${user.id}`),
  ]);
  if (u?.user?.user_metadata?.boardroom_demo) return true;
  return (count ?? 0) > 0;
}

export const DEMO_PRINCIPAL_MESSAGE = 'You’re still signed in to the sample club. Sign out of the demo and use your own email to start your club’s Boardroom.';
