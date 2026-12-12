import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { APP_URL, LEGACY_HOST } from '@/lib/appUrl';
import { isMemberOnly, isCaptainOnly } from '@/lib/postLogin';
import { EMBED_HEADER, clubSlugFromPath, frameAncestors, isEmbedParam } from '@/lib/clubSite/embed';

type CookieToSet = { name: string; value: string; options?: any };

/**
 * PERMANENT redirect from the old host to clubmode.ai, path and query preserved.
 *
 * This is not temporary migration scaffolding — it must stay forever. Links to
 * club.coachmode.ai are printed on posters, sitting in sent emails, and — the
 * one that actually matters — embedded in the tokenized scoring links league
 * coaches and captains use to enter scores without logging in. Those tokens live
 * in the URL path, so a path-preserving redirect keeps every link ever issued
 * working. Delete this and you silently break score entry for people who are not
 * looking at a screen you control.
 *
 * Status codes: 301 for page loads (the permanent signal search engines
 * consolidate on), but 308 for /api/* because 301 lets a browser rewrite a POST
 * into a GET. A coach with a stale tab open POSTing a score to the old host must
 * arrive at the new host still as a POST, or the score vanishes with no error.
 *
 * GATED ON PURPOSE. docs/DOMAIN-MIGRATION-PLAN.md puts the 301 last in the
 * cutover order, after Resend, Supabase and link generation have all moved. So
 * this ships dormant and is switched on with one env var at cutover:
 *
 *     LEGACY_HOST_REDIRECT=on
 *
 * Off (the default), club.coachmode.ai keeps serving normally, which means
 * merging and deploying this changes nothing. Once it is on, leave it on
 * forever — see the note above about what depends on it.
 */
function redirectLegacyHost(request: NextRequest): NextResponse | null {
  if (process.env.LEGACY_HOST_REDIRECT !== 'on') return null;

  const host = request.headers.get('host')?.toLowerCase().split(':')[0];
  if (host !== LEGACY_HOST) return null;

  const target = new URL(request.nextUrl.pathname + request.nextUrl.search, APP_URL);
  const isApi = request.nextUrl.pathname.startsWith('/api/');
  return NextResponse.redirect(target, isApi ? 308 : 301);
}

/**
 * The sites a club allows to frame its pages, cached briefly per slug.
 *
 * Only asked for on `?embed=1` requests to a club's public pages, so the
 * common path costs nothing. Read with the service key over PostgREST rather
 * than the visitor's client because a DRAFT site's row is not publicly
 * readable, and the policy must not change with who is looking. `no-store`
 * so Next's fetch cache never pins a club to yesterday's list; the minute of
 * in-memory cache is what keeps a busy embedded page from a query per load.
 */
const ORIGIN_TTL_MS = 60_000;
const originCache = new Map<string, { at: number; origins: string[] }>();

async function embedOriginsFor(slug: string): Promise<string[]> {
  const hit = originCache.get(slug);
  if (hit && Date.now() - hit.at < ORIGIN_TTL_MS) return hit.origins;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let origins: string[] = [];
  if (url && key) {
    try {
      const res = await fetch(
        `${url}/rest/v1/cc_clubs?slug=eq.${encodeURIComponent(slug)}&select=club_site(embed_origins)&limit=1`,
        { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store' },
      );
      if (res.ok) {
        const rows = (await res.json()) as { club_site: { embed_origins?: string[] } | { embed_origins?: string[] }[] | null }[];
        const site = rows[0]?.club_site;
        const row = Array.isArray(site) ? site[0] : site;
        origins = Array.isArray(row?.embed_origins) ? row!.embed_origins! : [];
      }
    } catch {
      // A failed lookup falls back to "no list", which for an embed means any
      // site — the documented default — rather than a blank frame on a
      // club's homepage because our database blinked.
    }
  }
  originCache.set(slug, { at: Date.now(), origins });
  return origins;
}

/**
 * Who may put this response in an <iframe>. See lib/clubSite/embed.ts for the
 * policy and why an unconfigured club's embed pages are open to any site.
 *
 * Everything else is `frame-ancestors 'self'` — /run, /admin, /login and every
 * director tool — so a signed-in director cannot be clickjacked. `'self'` and
 * not `'none'` because the app frames its own pages (the embed preview in the
 * site editor). This only governs being FRAMED: OAuth and Supabase auth are
 * top-level redirects and email links, which frame-ancestors does not touch.
 */
async function applyFramePolicy(
  response: NextResponse,
  embedSlug: string | null,
): Promise<NextResponse> {
  const embed = !!embedSlug;
  const origins = embedSlug ? await embedOriginsFor(embedSlug) : [];
  response.headers.set('Content-Security-Policy', `frame-ancestors ${frameAncestors(embed, origins)}`);
  if (embed) {
    response.headers.delete('X-Frame-Options');
  } else {
    // For the few browsers that predate frame-ancestors.
    response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  }
  return response;
}

/**
 * Is this signed-in user a demo login (attached to any demo_links row)?
 *
 * Only asked on /admin paths, so the common path costs nothing. Service key
 * over PostgREST because demo_links is service-role only; a minute of cache
 * per user because the answer almost never changes.
 */
const demoUserCache = new Map<string, { at: number; demo: boolean }>();

async function isDemoAccount(userId: string): Promise<boolean> {
  const hit = demoUserCache.get(userId);
  if (hit && Date.now() - hit.at < ORIGIN_TTL_MS) return hit.demo;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let demo = false;
  if (url && key && /^[0-9a-f-]{36}$/i.test(userId)) {
    try {
      const res = await fetch(
        `${url}/rest/v1/demo_links?select=token&or=(member_user_id.eq.${userId},director_user_id.eq.${userId})&limit=1`,
        { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store' },
      );
      if (res.ok) demo = ((await res.json()) as unknown[]).length > 0;
    } catch {
      // Unknown means not-a-demo: /admin has its own password gate behind this.
    }
  }
  demoUserCache.set(userId, { at: Date.now(), demo });
  return demo;
}

/**
 * The admin console is off limits to demo logins. The two /api/admin routes
 * every page calls — analytics and the view-as banner's "am I borrowing a
 * session" check — stay open, or a demo would log errors on every page.
 */
function isDemoBlockedAdminPath(request: NextRequest): boolean {
  const p = request.nextUrl.pathname;
  if (p === '/admin' || p.startsWith('/admin/')) return true;
  if (!p.startsWith('/api/admin/')) return false;
  if (p.startsWith('/api/admin/track')) return false;
  if (p === '/api/admin/view-as' && request.method === 'GET') return false;
  return true;
}

/**
 * Serve the Premier Tennis League from its own hostname.
 *
 * ptl.clubmode.ai/standings is rewritten to /ptl/standings — a REWRITE, not a
 * redirect, so the visitor never sees a /ptl prefix or gets bounced onto the
 * ClubMode domain. PTL is meant to read as its own product, and a URL that
 * flips hosts mid-click undoes that in one glance.
 *
 * Deliberately inert until PTL_HOST is set, so merging and deploying this
 * changes nothing:
 *
 *     PTL_HOST=ptl.clubmode.ai
 *
 * /api, /_next and anything already under /ptl pass through untouched: the API
 * routes are shared, the asset paths are absolute, and double-prefixing /ptl
 * would 404 every page on the site.
 */
function rewritePtlHost(request: NextRequest): NextResponse | null {
  const ptlHost = process.env.PTL_HOST?.toLowerCase();
  if (!ptlHost) return null;

  const host = request.headers.get('host')?.toLowerCase().split(':')[0];
  if (host !== ptlHost) return null;

  const path = request.nextUrl.pathname;
  if (path.startsWith('/api') || path.startsWith('/_next')) return null;

  /*
   * Internal links are written as absolute /ptl/... paths, because the app is
   * also served from the main host. On this hostname that produces
   * ptl.clubmode.ai/ptl/standings — which works, but puts the prefix back in
   * the URL bar of the one domain that exists to look like its own product.
   * So strip it and redirect, once, and every link self-corrects to a clean
   * URL. No loop: the redirect lands on a bare path, which the rewrite below
   * handles internally without re-entering middleware.
   */
  if (path === '/ptl' || path.startsWith('/ptl/')) {
    const url = request.nextUrl.clone();
    url.pathname = path.slice(4) || '/';
    return NextResponse.redirect(url, 307);
  }

  const url = request.nextUrl.clone();
  url.pathname = path === '/' ? '/ptl' : `/ptl${path}`;
  return NextResponse.rewrite(url);
}

/**
 * Racquets IRL lives on racquetsirl.com, ClubMode on clubmode.ai: one deployment, two front doors.
 *
 *   racquetsirl.com/             -> the Racquets IRL landing (rewrite of /racquetsirl)
 *   racquetsirl.com/racquetsirl  -> redirect to /  (and bare /play, which used to land there)
 *   clubmode.ai/racquetsirl, /play  -> 308 to racquetsirl.com/ (marketing links, the old ad)
 *
 * Game links (/p/<code>, /play/new, /play/i/...) work on BOTH hosts and are never moved:
 * an organizer's host key lives in the browser storage of whichever host they used, so
 * bouncing an existing clubmode.ai/p link to the other domain would lock them out of
 * running their own game. New links are built on racquetsirl.com (RIRL_URL).
 */
const RIRL_HOSTS = new Set(['racquetsirl.com', 'www.racquetsirl.com']);
function routeRacquetsIrlHost(request: NextRequest): NextResponse | null {
  const host = request.headers.get('host')?.toLowerCase().split(':')[0] ?? '';
  const path = request.nextUrl.pathname;
  if (RIRL_HOSTS.has(host)) {
    if (path === '/racquetsirl' || path === '/play') {
      const u = request.nextUrl.clone(); u.pathname = '/';
      if (path === '/play' && (u.searchParams.has('q') || u.searchParams.has('club') || u.searchParams.has('resume'))) return null;
      return NextResponse.redirect(u, 308);
    }
    if (path === '/') {
      const u = request.nextUrl.clone(); u.pathname = '/racquetsirl';
      return NextResponse.rewrite(u);
    }
    return null;
  }
  if (host === 'clubmode.ai' || host === 'www.clubmode.ai') {
    const bare = path === '/play' && ![...request.nextUrl.searchParams.keys()].some((k) => k === 'q' || k === 'club' || k === 'resume');
    if (path === '/racquetsirl' || bare) {
      return NextResponse.redirect(`https://racquetsirl.com/${request.nextUrl.search}`, 308);
    }
  }
  return null;
}

/**
 * /event/<code> of a DEMO club's mixer forwards to that mixer's MixerMode page,
 * signed in through the club's demo link, opened on Rounds.
 *
 * The plain player page is what someone standing at the mixer sees; a
 * prospect clicking a link from an email should land on the club's side of
 * it. Real clubs have no demo_mode, so demo_event_forward() returns null and
 * nothing changes for them. `?me=` (a player's own phone view, which the demo
 * tours link to on purpose) always passes through.
 */
async function forwardDemoEvent(request: NextRequest): Promise<NextResponse | null> {
  const m = request.nextUrl.pathname.match(/^\/event\/([A-Za-z0-9]{3,12})\/?$/);
  if (!m || request.nextUrl.searchParams.has('me')) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/demo_event_forward`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: m[1] }),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const target = (await res.json()) as string | null;
    if (typeof target !== 'string' || !target.startsWith('/demo/')) return null;
    return NextResponse.redirect(new URL(target, request.nextUrl.origin), 307);
  } catch {
    // The player page is still a working page; never block it on a lookup.
    return null;
  }
}

export async function middleware(request: NextRequest) {
  // Runs before anything else: no Supabase round-trip, and no session cookie
  // written against a host we are trying to retire.
  const legacy = redirectLegacyHost(request);
  if (legacy) return legacy;
  // RacquetsIRL however people capitalize it (redirects in next.config match case-insensitively, so this lives here).
  const pth = request.nextUrl.pathname;
  if (pth !== '/racquetsirl' && pth.toLowerCase() === '/racquetsirl') {
    const u = request.nextUrl.clone(); u.pathname = '/racquetsirl';
    return NextResponse.redirect(u, 307);
  }

  // Racquets IRL has its own domain (11/25/26): its front door is racquetsirl.com/.
  const rirl = routeRacquetsIrlHost(request);
  if (rirl) return rirl;

  // Boardroom can have its own domain later: set BOARDROOM_HOSTS=boardroom.example and its
  // front door (/) shows the Boardroom landing page. Unset, it lives at clubmode.ai/boardroom.
  const brHosts = (process.env.BOARDROOM_HOSTS ?? '').toLowerCase().split(',').map((h) => h.trim()).filter(Boolean);
  if (brHosts.length && request.nextUrl.pathname === '/' && brHosts.includes(request.headers.get('host')?.toLowerCase().split(':')[0] ?? '')) {
    const u = request.nextUrl.clone(); u.pathname = '/boardroom';
    return NextResponse.rewrite(u);
  }

  // Before any session work: a PTL page has no use for a ClubMode auth cookie,
  // and the rewrite has to happen before routing decides what this path is.
  const ptl = rewritePtlHost(request);
  if (ptl) return ptl;

  const demoEvent = await forwardDemoEvent(request);
  if (demoEvent) return demoEvent;

  /*
   * `?embed=1` on a club's public page. Layouts get no searchParams, so the
   * club-site layout learns it from a request header set here — always
   * stripped first, so a client cannot send its own.
   */
  const embedSlug = isEmbedParam(request.nextUrl.searchParams.get('embed'))
    ? clubSlugFromPath(request.nextUrl.pathname)
    : null;
  // Built at call time, not once: setAll below rewrites the request cookies,
  // and a Headers copy taken earlier would forward the stale ones.
  const forward = () => {
    const headers = new Headers(request.headers);
    headers.delete(EMBED_HEADER);
    if (embedSlug) headers.set(EMBED_HEADER, '1');
    // Boardroom's operator-access log needs the path (layouts and getSession can't see it). Always
    // stripped first, so a client can't send its own.
    headers.delete('x-br-path');
    const brPath = request.nextUrl.pathname;
    if (brPath.startsWith('/boardroom') || brPath.startsWith('/api/boardroom')) headers.set('x-br-path', brPath);
    return NextResponse.next({ request: { headers } });
  };

  let supabaseResponse = forward();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = forward();
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  if (user && isDemoBlockedAdminPath(request) && (await isDemoAccount(user.id))) {
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Not available in the demo.', demo: true }, { status: 403 });
    }
    const url = request.nextUrl.clone();
    url.pathname = '/demo/unavailable';
    url.search = '';
    return NextResponse.redirect(url);
  }

  const protectedPaths = [
    '/mixer/home',
    '/mixer/events',
    '/mixer/leagues',
    '/mixer/subscription',
    '/mixer/settings',
    '/lessons/dashboard',
    '/stringing/jobs',
    // ClubMode Connect — the candidate profile + club match inbox require
    // auth. The /connect landing itself is public (anonymous market stats).
    '/connect/candidate',
    '/connect/clubs',
    // Total-comp profile (the proprietary dataset) is per-user.
    '/benchmarks/profile',
    // CourtSheet staff view requires auth. Public /courtsheet/[clubSlug]
    // does NOT — handled by the route, not the matcher (auth check inside
    // the route distinguishes staff vs public surface).
    '/courtsheet/staff',
    '/calendar',
    '/member',
    // MaintenanceMode — staff and the maintenance crew.
    '/maintenance',
    // CaptainMode subscription page. The rest of /captain is deliberately NOT
    // listed: the player-facing surfaces (/captain/availability|claim|confirm)
    // are tokenized and must work with no login, and a startsWith('/captain')
    // rule would bounce them to /login. The captain-only pages live in the
    // (app) route group, whose layout does the auth redirect — same split as
    // CourtSheet above.
    '/captain/subscribe',
    // "Run the club" section landing pages (/run/courts, /run/programs, ...)
    // and the full directory at /tools. They only list staff tools, so they get
    // the same gate the tools themselves have.
    '/run',
    '/tools',
    // First-run setup wizard — needs a signed-in user to attach the club to.
    '/start',
    // PlayerVault and the club profile (director tools under /courtconnect).
    '/courtconnect/vault',
    '/courtconnect/club',
    /*
     * The sales CRM. This is a startsWith list, so '/crm' covers /crm/new and
     * /crm/<id> too — and there is deliberately nothing public under /crm for
     * it to catch by mistake (the trap '/calendar' fell into above).
     *
     * This gate only says "be signed in". Being a CRM user is a separate
     * question answered by requireCrm() in every page and route, which 404s
     * rather than 403s — a signed-in club owner must not learn this exists.
     * Both are needed: without this line an anonymous visitor would reach the
     * page and get a 404 that looks like a missing route, which is fine, but
     * they would also skip the login redirect every other tool gives them.
     */
    '/crm',
    /*
     * The PTL commissioner console. Only this one path — the rest of /ptl is
     * deliberately public, and the captain draft rooms at /ptl/draft/<token>
     * are tokenized precisely so a captain at another club never needs an
     * account. A startsWith('/ptl') rule would bounce them to /login on draft
     * night, which is the worst possible moment to discover it.
     */
    '/ptl/admin',
  ];
  /*
   * Public pages that live UNDER a protected prefix.
   *
   * protectedPaths is a startsWith list, which structurally cannot say
   * "exactly one segment deep" — so '/calendar' was also catching
   * /calendar/<clubSlug>, the club's published year calendar. That page is
   * written to be public and SEO-visible (it is the only club page in the app
   * with generateMetadata), and anonymous visitors were being bounced to
   * /login. A club site links to it, so the bug would have landed on a club's
   * own members. Checked BEFORE the protected test, and narrow on purpose: the
   * director children /calendar/board, /calendar/ideas and /calendar/import
   * have two segments or a reserved name, so they stay protected.
   */
  const CALENDAR_DIRECTOR_CHILDREN = ['board', 'ideas', 'import'];
  const publicUnderProtected = (() => {
    const m = /^\/calendar\/([^/]+)$/.exec(request.nextUrl.pathname);
    return !!m && !CALENDAR_DIRECTOR_CHILDREN.includes(m[1]);
  })();

  const isProtectedPath = !publicUnderProtected && protectedPaths.some(path =>
    request.nextUrl.pathname.startsWith(path)
  );

  if (isProtectedPath && !user) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('redirect', request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }

  // Block unconfirmed users from protected pages — they must verify their email first.
  if (isProtectedPath && user && !user.email_confirmed_at && !user.confirmed_at) {
    const url = request.nextUrl.clone();
    url.pathname = '/verify-email';
    if (user.email) url.searchParams.set('email', user.email);
    return NextResponse.redirect(url);
  }

  // Keep club MEMBERS (players who joined via the invite link) out of the
  // director-only tools. Their home is /client/dashboard. This is both a
  // courtesy (they don't land on an empty director shell) and a guard — the
  // data layer already denies them, but this stops the confusion at the door.
  // Only runs on director surfaces, and short-circuits for owners after one
  // query, so it costs nothing on the common path.
  const DIRECTOR_PATHS = [
    // All of /lessons is the coach's LessonMode (open time, clients, blast...).
    // Clients book on /coach/[slug] and /book, which stay public.
    '/calendar', '/mixer', '/courtsheet/staff', '/lessons',
    '/stringing', '/club-hub', '/club/members', '/connect/clubs',
    '/run', '/tools',
    // PlayerVault and the club profile. NOT all of /courtconnect: the bare
    // /courtconnect is how a member reaches their CourtConnect board.
    '/courtconnect/vault', '/courtconnect/club',
  ];
  const isDirectorPath =
    !publicUnderProtected && DIRECTOR_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));
  // The maintenance crew sees ONLY MaintenanceMode. Their member home and the
  // director setup page are no use to them, so those send them to their board too.
  const isCrewHomePath = ['/member', '/welcome'].some(
    (p) => request.nextUrl.pathname === p || request.nextUrl.pathname.startsWith(p + '/'),
  );
  if ((isDirectorPath || isCrewHomePath) && user && (user.email_confirmed_at || user.confirmed_at)) {
    const { data: owned } = await supabase
      .from('cc_clubs').select('id').eq('owner_id', user.id).limit(1).maybeSingle();
    if (!owned) {
      const { data: staff } = await supabase
        .from('cc_club_members').select('role').eq('user_id', user.id)
        .in('role', ['owner', 'director', 'coach', 'front_desk']).limit(1).maybeSingle();
      if (!staff) {
        // Their own rows only (the "Read own memberships" policy).
        const { data: mine } = await supabase
          .from('cc_club_members').select('role').eq('user_id', user.id);
        const roles = ((mine as { role: string }[] | null) || []).map((m) => m.role);
        if (roles.includes('maintenance')) {
          const url = request.nextUrl.clone();
          url.pathname = '/maintenance';
          url.search = '';
          return NextResponse.redirect(url);
        }
        // A plain member on a director tool → send home. A brand-new user with
        // no club at all is left alone (they become a director on first use).
        if (isDirectorPath && roles.length) {
          const url = request.nextUrl.clone();
          url.pathname = '/member';
          url.search = '';
          return NextResponse.redirect(url);
        }
      }
    }
  }

  // A captain with no club lives in CaptainMode: the tools home and the club
  // welcome page would show them a club they don't have.
  if (
    user &&
    (request.nextUrl.pathname === '/' || request.nextUrl.pathname === '/welcome') &&
    (await isCaptainOnly(supabase, user.id))
  ) {
    const url = request.nextUrl.clone();
    url.pathname = '/captain';
    url.search = '';
    return NextResponse.redirect(url);
  }

  /*
   * A signed-in club MEMBER on the marketing homepage or the director setup
   * checklist belongs in their clubhouse.
   *
   * /login already did this, but every OTHER door into the app landed them on
   * "run your entire racquet sports club": the password-reset page, the logo in
   * the header, a bookmark, a link a friend sent. Lawrence Browne hit it on his
   * first sign-in (2026-09-21) and reported it as "I still can't log in" —
   * because to a member, being shown the pitch page is indistinguishable from
   * being logged out. One rule here covers every entrance at once.
   *
   * Owners are checked first because ownership lives on cc_clubs, not in these
   * rows; someone with NO club is deliberately left alone (they become a
   * director on first use, and /welcome is exactly where they should be).
   */
  if (
    user &&
    (user.email_confirmed_at || user.confirmed_at) &&
    (request.nextUrl.pathname === '/' || request.nextUrl.pathname === '/welcome')
  ) {
    const { data: ownedClub } = await supabase
      .from('cc_clubs').select('id').eq('owner_id', user.id).limit(1).maybeSingle();
    if (!ownedClub) {
      const { data: mine } = await supabase
        .from('cc_club_members').select('role').eq('user_id', user.id);
      const roles = ((mine as { role: string }[] | null) || []).map((m) => m.role);
      if (isMemberOnly(roles)) {
        const url = request.nextUrl.clone();
        url.pathname = '/member';
        url.search = '';
        return NextResponse.redirect(url);
      }
    }
  }

  /*
   * A visitor opening a demo tour is marked with its token straight away, not
   * only once they sign in through it. The public pages the tour links to
   * (a court booking, a sign-up) have no login, and the email guard treats a
   * signed-out browser carrying a real demo token as the demo
   * (lib/demo/suppress.ts). A made-up token matches no link and does nothing.
   */
  const tourToken = /^\/demo\/([A-Za-z0-9_-]{24,128})$/.exec(request.nextUrl.pathname)?.[1];
  if (tourToken && request.cookies.get('cm_demo')?.value !== tourToken) {
    supabaseResponse.cookies.set('cm_demo', tourToken, {
      path: '/',
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 12,
    });
  }

  const authPaths = ['/login', '/register'];
  const isAuthPath = authPaths.includes(request.nextUrl.pathname);

  if (isAuthPath && user) {
    const url = request.nextUrl.clone();
    /*
     * A signed-in person back on /login. Directors and staff keep landing on
     * '/', as they always have. Someone whose ONLY club role is member gets
     * their clubhouse instead: '/' is the director pitch, and a member sent
     * there has no idea where their club went.
     */
    const { data: owned } = await supabase
      .from('cc_clubs').select('id').eq('owner_id', user.id).limit(1).maybeSingle();
    let memberOnly = false;
    if (!owned) {
      const { data: mine } = await supabase
        .from('cc_club_members').select('role').eq('user_id', user.id);
      memberOnly = isMemberOnly(((mine as { role: string }[] | null) || []).map((m) => m.role));
    }
    url.pathname = memberOnly ? '/member' : '/';
    if (memberOnly) url.search = '';
    return NextResponse.redirect(url);
  }

  return applyFramePolicy(supabaseResponse, embedSlug);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};

