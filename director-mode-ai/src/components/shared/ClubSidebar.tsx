'use client';

/**
 * ClubSidebar — a QuickBooks-style collapsible left navigation rail.
 *
 * Mounted ONCE globally in the root layout (src/app/layout.tsx), so it appears
 * on every page. Do not also mount it per-page (you'd get two overlapping rails).
 * It's a fixed, brand-styled (dark teal + lime) app shell that:
 *   - shows the three audience spaces from src/config/nav.ts
 *   - collapses to a thin icon rail (toggle persisted to localStorage)
 *   - becomes an off-canvas drawer on phones, opened by a floating button
 *   - shifts page content right via body padding so nothing is hidden behind it
 *
 * NAV STRUCTURE (see src/config/nav.ts for the full rationale):
 *   "Run the club" — five plain-English sections + All tools. Each section item
 *                    opens a /run/* landing page that lists the branded tools
 *                    inside it. No tool URL changed; this is grouping only.
 *   "For players"  — the member-facing surfaces.
 *   "For you"      — the director's career (Benchmarks, Recruiting). Rendered in
 *                    the rail FOOTER, visually separated from club operations,
 *                    because it is a different value proposition and does not
 *                    belong in the primary nav.
 *
 * It is intentionally self-contained (no Supabase / auth coupling for the nav
 * shape itself) so it can be mounted on server-rendered or public pages.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { pickPrimaryClub } from '@/lib/clubRoles';
import { isClubPublicPath, clubSlugFromAppPath } from '@/lib/clubSite/publicPaths';
import ClubSwitcher from './ClubSwitcher';
import {
  ROLES, WHOLE_CLUB, FOR_PLAYERS, FOR_YOU, ALL_TOOLS_ITEM, activeHref, type NavIcon,
} from '@/config/nav';
import {
  Zap, Home, LayoutGrid, Calendar, GraduationCap,
  ChevronLeft, ChevronRight, ChevronDown, Menu, X, HardHat, Eye, ClipboardList, Handshake, Target, Users,
} from 'lucide-react';

type ToolLink = { name: string; href: string; description: string; icon: NavIcon; color: string; matches: string[] };

type Item = {
  name: string;
  href: string;
  /** path prefixes used to decide the active item */
  matches: string[];
  icon: NavIcon;
  color: string;
  /**
   * Present on the ROLE rows only (General Manager, Tennis Director, Swim
   * Director). A role row expands in place on click (one at a time, remembered)
   * and, while closed, shows its tools in a hover flyout. See ROLES in nav.ts.
   */
  roleKey?: string;
  groups?: { heading: string | null; tools: ToolLink[] }[];
};

type Group = { heading: string | null; items: Item[] };

const toLink = (t: { name: string; href: string; match?: string; description: string; icon: NavIcon; color: string }): ToolLink => ({
  name: t.name, href: t.href, description: t.description, icon: t.icon, color: t.color, matches: [t.match ?? t.href],
});

/**
 * The rail, organised by who does the job (12/16/26): the roles, then the
 * shared "Whole club" tools, then "For players". "For you" lives in the footer.
 */
const PRIMARY_GROUPS: Group[] = [
  {
    heading: 'Run the club',
    items: ROLES.map((r) => ({
      name: r.label,
      href: r.href,
      matches: r.matches,
      icon: r.icon,
      color: r.color,
      roleKey: r.key,
      groups: r.groups.map((g) => ({ heading: g.heading, tools: g.tools.map(toLink) })),
    })),
  },
  {
    heading: 'Whole club',
    items: [
      ...WHOLE_CLUB.map((t) => ({
        name: t.name === 'SiteMode' ? 'Club site' : t.name,
        href: t.href,
        matches: [t.match ?? t.href],
        icon: t.icon,
        color: t.color,
      })),
      {
        name: ALL_TOOLS_ITEM.label,
        href: ALL_TOOLS_ITEM.href,
        matches: ALL_TOOLS_ITEM.matches,
        icon: ALL_TOOLS_ITEM.icon,
        color: ALL_TOOLS_ITEM.color,
      },
    ],
  },
  {
    heading: 'For players',
    items: FOR_PLAYERS.map((t) => ({
      name: t.name,
      href: t.href,
      matches: [t.match ?? t.href],
      icon: t.icon,
      color: t.color,
    })),
  },
];

const FOOTER_ITEMS: Item[] = FOR_YOU.map((t) => ({
  name: t.name,
  href: t.href,
  matches: [t.match ?? t.href],
  icon: t.icon,
  color: t.color,
}));

const EXPANDED = 248;
const COLLAPSED = 72;

/**
 * Tokenized, login-free pages that players open from an email. They are not
 * running the club, so the director rail (and its floating phone opener) has no
 * business covering their screen.
 */
const PUBLIC_PREFIXES = [
  // CourtConnect games: standalone, for players with no club account.
  '/play', '/p', '/court', '/guides',
  // Racquets IRL's AI connector sign-in (Claude / ChatGPT): an organizer, not a director.
  '/oauth',
  // The RacquetsIRL demo stands alone: none of the ClubMode suite on it.
  '/racquetsirl',
  // Boardroom (board governance) is its own product with its own navigation.
  '/boardroom',
  // --- marketing and auth: a stranger from a cold email should never see the
  // director rail, and on a phone its floating opener sat on top of the logo.
  '/pricing',
  '/captainmode',
  // Customers paying a club by card — never the director rail.
  '/pay',
  '/terms',
  '/privacy',
  '/login',
  '/register',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
  // --- Premier Tennis League. A standalone product with its own shell and
  // its own crest; none of the ClubMode chrome belongs on it. Covers the
  // captain draft rooms and the projected board too, which is the one that
  // really matters — a director rail on a wall-projected draft board.
  '/ptl',
  // --- tokenized player pages. '/enter' was a dead entry: the real route is
  // /tournaments/[slug]/enter, so the rail was rendering over score entry.
  '/tournaments/player',
  '/leagues/line',
  '/leagues/match',
  '/leagues/roster',
  '/leagues/confirm-partner',
  '/quads/match',
  '/quads/player',
  '/swim-family',
  '/book',
  // A client booking an open lesson time is not running the club.
  '/open',
  // An invitation is read before the person is anything at all.
  '/invite',
  '/join',
  '/event',
  '/nps',
  // Where the season-opener email lands. The reader is a captain at ANOTHER
  // club who has never seen ClubMode; the director rail over the top of it is
  // the worst possible first impression.
  '/captain/start',
  '/captain/availability',
  '/captain/intake',
  '/captain/claim',
  '/captain/confirm',
  '/captain/makeup',
  '/leagues/rsvp',
  '/leagues/join',
  // CourtConnect's emailed links ("I'm in", "stop these emails"). No login.
  '/play',
  // Season Builder sign-ups (personal emailed link + public newsletter link).
  '/season',
  '/enter',
  '/pathway/p',
  '/pathway/curriculum',
  // A club's own public website. The visitor is a parent looking for a class;
  // the director rail on top of it would say the site belongs to us.
  '/c',
];

/**
 * Public pages a GUEST reaches but a director also uses. Signed out, the rail
 * hides (fifteen tools a stranger cannot open, and its phone opener sat on top
 * of the page logo). Signed in, the rail stays, so a director browsing
 * Benchmarks or a coach profile still has their way back — same rule as '/'.
 */
const GUEST_ONLY_PREFIXES = ['/find-coach', '/benchmarks', '/connect', '/coach'];

export default function ClubSidebar() {
  const pathname = usePathname() || '/';
  /**
   * Signed-out on the homepage: no rail. A visitor arriving from a cold email
   * should see the landing page, not fifteen director tools they cannot open.
   *
   * Signed IN on the homepage: the rail, always. Without it a director who
   * lands on clubmode.ai has no way into their own tools — the homepage is the
   * one page they reach by typing the domain, and it was the one page that
   * stranded them. `null` means we have not asked Supabase yet, so the rail
   * stays hidden for that first beat rather than flashing in for a guest.
   */
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const underAny = (prefixes: string[]) =>
    prefixes.some((p) => pathname === p || pathname.startsWith(p + '/'));
  /*
   * The clubs this person owns or belongs to. A club's court sheet and calendar
   * are public pages, but for that club's OWN members they are app pages reached
   * from the rail — hiding it there stranded them with only the back button
   * (Vi Le, 2026-09-25). Another club's pages still render bare.
   */
  const [myClubSlugs, setMyClubSlugs] = useState<string[]>([]);
  const appPathSlug = clubSlugFromAppPath(pathname);
  const ownClubPage = !!appPathSlug && myClubSlugs.includes(appPathSlug);
  const isPublic =
    (signedIn !== true && (pathname === '/' || underAny(GUEST_ONLY_PREFIXES))) ||
    underAny(PUBLIC_PREFIXES) ||
    (isClubPublicPath(pathname) && !ownClubPage);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hovering, setHovering] = useState(false); // hover-to-peek when collapsed
  /**
   * The section whose tools are showing, and where to draw them.
   *
   * Positioned from the hovered row's real screen rect and rendered `fixed`, so
   * the panel is never clipped by the rail's own scroll container and lands in
   * the right place whether the rail is collapsed, peeking or pinned open.
   */
  const [flyout, setFlyout] = useState<{ item: Item; top: number; left: number } | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /*
   * Leaving the rail ends the peek on a short delay, not instantly. There is an
   * 8px gap between the rail and its flyout, and the pointer crossing that gap
   * is a mouseleave — without the grace period the rail snapped 248 -> 72 mid
   * reach and the menu moved out from under the cursor.
   */
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdPeek = () => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    setHovering(true);
  };
  const releasePeek = () => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setHovering(false), 160);
  };
  const [mounted, setMounted] = useState(false);
  // When the signed-in user is a club MEMBER (not a director/owner), show a
  // member-appropriate nav instead of the full director toolset. null = show all.
  const [memberNav, setMemberNav] = useState<Group[] | null>(null);
  /*
   * Platform-owner only, and asked for rather than assumed: the answer depends
   * on PLATFORM_OWNER_EMAILS, which is server-side on purpose. Without a rail
   * entry the page existed at a URL nobody could find from inside the app.
   */
  const [canViewAs, setCanViewAs] = useState(false);
  /*
   * The sales CRM, for the two people who sell ClubMode and nobody else.
   *
   * Asked for, never assumed, and never rendered on a "maybe": the answer is
   * is_crm_user() on the server (lib/crm/server.ts), and a club owner or
   * director must not learn from their own nav that a pipeline with their name
   * in it exists. /api/crm/access returns a bare boolean and nothing else;
   * every route that carries data 404s to the same caller.
   */
  const [canCrm, setCanCrm] = useState(false);
  /*
   * The teams this person captains.
   *
   * A captain is usually a club MEMBER, and the member nav is four items —
   * My Club, Book a Court, My Account, Find a Coach — none of which is
   * CaptainMode. So a captain signing in landed on the marketing home with no
   * link to the product she had been told to use, and the only way in was a
   * URL somebody texted her (Megan Sullivan, 2026-09-11). Her teams belong in
   * her nav.
   */
  const [captainTeams, setCaptainTeams] = useState<{ id: string; name: string }[]>([]);
  /** Signed in, owns no club and belongs to none. */
  const [noClub, setNoClub] = useState(false);

  /*
   * Who is signed in, kept live. The rail lives in the root layout and never
   * remounts, and /login moves into the app with router.push — so reading the
   * user once on mount left a member who signed in on this tab looking at the
   * guest's full director nav until a hard reload (Shannon Koffman,
   * 2026-09-25). Every role lookup below keys on this instead.
   * undefined = not known yet; null = signed out.
   */
  const [authUserId, setAuthUserId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const supabase = createClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthUserId(session?.user?.id ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (authUserId === undefined) return;
    setCanViewAs(false);
    setCanCrm(false);
    if (!authUserId) return;
    fetch('/api/admin/view-as')
      .then((r) => r.json())
      .then((j: { allowed?: boolean }) => setCanViewAs(!!j?.allowed))
      .catch(() => {});
    fetch('/api/crm/access')
      .then((r) => r.json())
      .then((j: { allowed?: boolean }) => setCanCrm(!!j?.allowed))
      .catch(() => {});
  }, [authUserId]);

  useEffect(() => {
    if (authUserId === undefined) return;
    let cancelled = false;
    // Start from the guest state; the answers below fill it back in.
    setMemberNav(null);
    setNoClub(false);
    setMyClubSlugs([]);
    (async () => {
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (cancelled) return;
        setSignedIn(!!user);
        if (!user) return; // guest → full nav (marketing shell)
        const { data: owned } = await supabase.from('cc_clubs').select('id, slug').eq('owner_id', user.id);
        const { data: memSlugs } = await supabase.from('cc_club_members').select('cc_clubs(slug)').eq('user_id', user.id);
        if (cancelled) return;
        setMyClubSlugs([
          ...((owned as { slug: string | null }[] | null) || []).map((c) => c.slug),
          ...((memSlugs as unknown as { cc_clubs: { slug: string | null } | null }[] | null) || []).map((m) => m.cc_clubs?.slug ?? null),
        ].filter((x): x is string => !!x));
        if (owned && owned.length) return; // director/owner → full nav
        // Deterministic across pages when someone belongs to more than one club.
        const { data: mems } = await supabase
          .from('cc_club_members')
          .select('role, club_id, created_at, cc_clubs(slug, is_public)')
          .eq('user_id', user.id);
        if (cancelled) return;
        const primary = pickPrimaryClub(
          (mems as unknown as { club_id: string; role: string; created_at: string }[]) || [],
          null,
        );
        const mem = ((mems as unknown as any[]) || []).find((m) => m.club_id === primary) || null;
        // No club at all: a captain-only account hides the club rail (below).
        if (!mems || !(mems as unknown as any[]).length) setNoClub(true);
        if (mem && (mem as any).role === 'member') {
          // /courtsheet/[slug] 404s unless the club is public (QA report #13).
          const slug = (mem as any).cc_clubs?.is_public ? ((mem as any).cc_clubs?.slug as string | undefined) : undefined;
          setMemberNav([{
            heading: null,
            items: [
              { name: 'My Tennis', href: '/member', matches: ['/member'], icon: Home, color: '#22d3ee' },
              // Every court, booked or open, priced for the member.
              ...(slug ? [{ name: 'Court Sheet', href: `/courtsheet/${slug}`, matches: ['/courtsheet'], icon: LayoutGrid, color: '#22d3ee' } as Item] : []),
              // CourtConnect: pairing members for games is the member-side reason
              // to open the app. Always shown, court reservations or not.
              { name: 'Club Games', href: '/member/games', matches: ['/member/games'], icon: Handshake, color: '#34d399' },
              { name: 'My Account', href: '/client/dashboard', matches: ['/client/dashboard'], icon: Calendar, color: '#60a5fa' },
              { name: 'Find a Coach', href: '/find-coach', matches: ['/find-coach'], icon: GraduationCap, color: '#a78bfa' },
            ],
          }]);
        } else if (mem && (mem as any).role === 'maintenance') {
          // The crew sees MaintenanceMode and their account — nothing else.
          setMemberNav([{
            heading: null,
            items: [
              { name: 'MaintenanceMode', href: '/maintenance', matches: ['/maintenance'], icon: HardHat, color: '#f59e0b' },
              { name: 'My Account', href: '/client/dashboard', matches: ['/client/dashboard'], icon: Calendar, color: '#60a5fa' },
            ],
          }]);
        }
      } catch { /* keep full nav on any error */ }
    })();
    return () => { cancelled = true; };
  }, [authUserId]);

  // Own teams plus co-captained ones, the same pair of reads listCaptainTeams
  // does on the server. RLS scopes both to this user.
  useEffect(() => {
    if (authUserId === undefined) return;
    let cancelled = false;
    setCaptainTeams([]);
    (async () => {
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || cancelled) return;
        const { data: staff } = await supabase
          .from('captain_team_staff')
          .select('team_id')
          .eq('user_id', user.id);
        const staffIds = ((staff as { team_id: string }[] | null) || []).map((r) => r.team_id);
        const filter = staffIds.length
          ? `captain_user_id.eq.${user.id},id.in.(${staffIds.join(',')})`
          : `captain_user_id.eq.${user.id}`;
        const { data: teams } = await supabase
          .from('captain_teams')
          .select('id, name')
          .or(filter)
          .eq('archived', false)
          .order('created_at', { ascending: false });
        if (cancelled) return;
        setCaptainTeams((teams as { id: string; name: string }[] | null) || []);
      } catch { /* no captain item on any error */ }
    })();
    return () => { cancelled = true; };
  }, [authUserId]);

  const isMember = memberNav !== null;
  /*
   * Straight to the one team when there is only one — the /captain index is a
   * list of one and a second click for nothing.
   */
  const captainItem: Item | null = captainTeams.length
    ? {
        name: 'CaptainMode',
        href: captainTeams.length === 1 ? `/captain/${captainTeams[0].id}` : '/captain',
        matches: ['/captain'],
        icon: ClipboardList,
        color: '#D3FB52',
      }
    : null;

  const VIEW_AS_ITEM: Item = {
    name: 'View as…',
    href: '/admin/view-as',
    matches: ['/admin/view-as'],
    icon: Eye,
    color: '#fbbf24',
  };
  const CRM_ITEM: Item = {
    name: 'Pipeline',
    href: '/crm',
    matches: ['/crm'],
    icon: Target,
    color: '#f472b6',
  };
  // Shown even on the member nav: the whole point is to reach it from whatever
  // screen the owner happens to be on. Same for the CRM — a rep is as likely
  // to be inside a club's tools as on the homepage when a prospect calls.
  const footerItems = [
    ...(isMember ? [] : FOOTER_ITEMS),
    ...(canViewAs ? [VIEW_AS_ITEM] : []),
    ...(canCrm ? [CRM_ITEM] : []),
  ];

  /*
   * CaptainMode leads the member nav when this person captains something. The
   * full director nav already carries it under Programs, so only the member
   * nav needs the injection.
   */
  const groups: Group[] =
    memberNav && captainItem
      ? memberNav.map((g, i) => (i === 0 ? { ...g, items: [captainItem, ...g.items] } : g))
      : (memberNav ?? PRIMARY_GROUPS);
  /*
   * Active state is decided over the LEAF links: plain rail items plus every
   * tool inside a role. A role row lights up when one of its tools is active
   * (or the path is one of its own prefixes, e.g. its landing page).
   */
  const leafEntries: { href: string; matches: string[] }[] = [
    ...groups.flatMap((g) => g.items).flatMap((it): { href: string; matches: string[] }[] =>
      it.groups ? it.groups.flatMap((gr) => gr.tools) : [it]),
    ...footerItems,
  ];
  const active = activeHref(pathname, leafEntries);
  const activeRoleKey =
    PRIMARY_GROUPS[0].items.find((it) =>
      it.groups?.some((gr) => gr.tools.some((t) => t.href === active)))?.roleKey ??
    PRIMARY_GROUPS[0].items.find((it) =>
      it.matches.some((m) => pathname === m || pathname.startsWith(m + '/')))?.roleKey ??
    null;

  /*
   * Which role is expanded in place. One at a time; the choice is remembered,
   * and landing on a page inside a role opens that role. Tennis Director is the
   * default because every club on ClubMode today is run by one.
   */
  const [openRole, setOpenRole] = useState<string | null>('tennis');
  useEffect(() => {
    const saved = localStorage.getItem('clubnav-role');
    if (saved !== null) setOpenRole(saved || null);
  }, []);
  useEffect(() => {
    if (activeRoleKey) setOpenRole(activeRoleKey);
  }, [activeRoleKey]);
  const toggleRole = (key: string) => {
    setFlyout(null);
    setOpenRole((cur) => {
      const next = cur === key ? null : key;
      localStorage.setItem('clubnav-role', next ?? '');
      return next;
    });
  };

  // Restore the pinned/collapsed preference before first paint of the rail.
  // Default is COLLAPSED (a thin icon rail) so the nav stays out of the way and
  // reveals every section on hover; users who pin it open are remembered.
  useEffect(() => {
    setCollapsed(localStorage.getItem('clubnav-collapsed') !== '0');
    setMounted(true);
  }, []);

  // Push page content right on desktop so it isn't hidden behind the fixed rail.
  useEffect(() => {
    if (!mounted) return;
    const apply = () => {
      const desktop = window.matchMedia('(min-width: 768px)').matches;
      document.body.style.paddingLeft = desktop && !isPublic ? `${collapsed ? COLLAPSED : EXPANDED}px` : '';
      document.body.style.transition = 'padding-left .2s ease';
    };
    apply();
    window.addEventListener('resize', apply);
    return () => {
      window.removeEventListener('resize', apply);
      document.body.style.paddingLeft = '';
    };
  }, [collapsed, mounted, isPublic]);

  // Close the mobile drawer whenever you navigate.
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  /*
   * The section flyout is a FIXED sibling of the rail, drawn above it, and it
   * used to close on one thing only: the mouse leaving it. So collapsing the
   * rail (or navigating from a rail row) left a 292px panel floating over the
   * page, anchored to a rail that was no longer there — Artem Melnik reported
   * exactly this on 2026-09-19. Anything that moves the rail closes the panel.
   */
  useEffect(() => { setFlyout(null); }, [collapsed, mobileOpen, pathname]);

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      const next = !c;
      localStorage.setItem('clubnav-collapsed', next ? '1' : '0');
      return next;
    });
  };

  // When collapsed, hovering the rail temporarily expands it (overlaying page
  // content) so you can see/click everything without un-pinning.
  const peeking = collapsed && hovering && !mobileOpen;
  const showLabels = !collapsed || mobileOpen || peeking;
  const width = mobileOpen ? EXPANDED : (collapsed && !peeking) ? COLLAPSED : EXPANDED;

  /**
   * Hovering a section opens its tools; leaving closes them after a beat, so
   * the diagonal mouse path from the row into the panel doesn't lose it.
   */
  const openFlyout = (it: Item, el: HTMLElement) => {
    if (!it.groups?.length) return;
    // An expanded role already shows its tools in the rail; no flyout to repeat them.
    if (it.roleKey && it.roleKey === openRole && showLabels) return;
    // Big roles (Tennis Director: 15 tools) go compact: names only, ~34px a row.
    const count = it.groups.reduce((n, g) => n + g.tools.length, 0);
    const rowH = count > 6 ? 34 : 58;
    const rows = it.groups.reduce((n, g) => n + g.tools.length + (g.heading ? 0.8 : 0), 0);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    const r = el.getBoundingClientRect();
    /*
     * Anchor to where the rail WILL be, not where the row is now. Hovering a
     * collapsed rail starts the 72 -> 248 peek, but this handler runs before
     * that render, so r.right was still 72 and the panel opened underneath the
     * widening rail. EXPANDED is what the rail is about to be in every state
     * that can show a flyout.
     */
    setFlyout({
      item: it,
      // Keep the panel on screen when the row sits near the bottom.
      top: Math.min(r.top - 8, Math.max(8, window.innerHeight - 60 - rows * rowH)),
      left: EXPANDED + 8,
    });
  };
  const scheduleClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setFlyout(null), 140);
  };
  const keepOpen = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };

  const renderRole = (it: Item) => {
    const Icon = it.icon;
    const isOpen = showLabels && openRole === it.roleKey;
    const isActive = activeRoleKey === it.roleKey;
    const iconOnly = !showLabels;
    const rowCls = [
      'group relative flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition-colors',
      isActive && !isOpen ? 'bg-white/[0.06]' : 'hover:bg-white/[0.05]',
      iconOnly ? 'justify-center' : '',
    ].join(' ');
    const inner = (
      <>
        {isActive && !isOpen && <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full bg-[#D3FB52]" />}
        <span
          className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center transition-colors"
          style={{ background: isActive || isOpen ? `${it.color}22` : 'transparent' }}
        >
          <Icon size={19} style={{ color: isActive || isOpen ? it.color : undefined }} className={isActive || isOpen ? '' : 'text-white/60 group-hover:text-white'} />
        </span>
        {showLabels && (
          <span className={`truncate text-[14px] font-semibold ${isActive || isOpen ? 'text-white' : 'text-white/75 group-hover:text-white'}`}>
            {it.name}
          </span>
        )}
        {showLabels && (
          isOpen
            ? <ChevronDown size={14} className="ml-auto shrink-0 text-white/50" />
            : <ChevronRight size={14} className="ml-auto shrink-0 text-white/25 group-hover:text-white/60" />
        )}
      </>
    );
    return (
      <div key={it.href}>
        {iconOnly ? (
          <Link
            href={it.href}
            className={rowCls}
            title={it.name}
            onMouseEnter={(e) => openFlyout(it, e.currentTarget)}
            onMouseLeave={scheduleClose}
          >
            {inner}
          </Link>
        ) : (
          <button
            type="button"
            className={rowCls}
            aria-expanded={isOpen}
            onClick={() => toggleRole(it.roleKey!)}
            onMouseEnter={(e) => openFlyout(it, e.currentTarget)}
            onMouseLeave={scheduleClose}
          >
            {inner}
          </button>
        )}
        {isOpen && (
          <div className="mt-0.5 mb-2 ml-[22px] border-l border-white/[0.08] pl-2.5">
            {it.groups!.map((g, gi) => (
              <div key={g.heading ?? gi} className={gi > 0 ? 'mt-1.5' : ''}>
                {g.heading && (
                  <p className="px-2 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.13em] text-white/25">{g.heading}</p>
                )}
                {g.tools.map((t) => {
                  const ToolIcon = t.icon;
                  const on = t.href === active;
                  return (
                    <Link
                      key={t.href + t.name}
                      href={t.href}
                      className={`group relative flex items-center gap-2 rounded-lg px-2 py-[5px] transition-colors ${on ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'}`}
                    >
                      {on && <span className="absolute -left-[11px] top-1 bottom-1 w-[3px] rounded-full bg-[#D3FB52]" />}
                      <ToolIcon size={15} style={{ color: on ? t.color : undefined }} className={on ? '' : 'text-white/45 group-hover:text-white/80'} />
                      <span className={`truncate text-[13px] ${on ? 'font-semibold text-white' : 'text-white/60 group-hover:text-white'}`}>{t.name}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
            <Link href={it.href} className="mt-1 block rounded-lg px-2 py-1 text-[11.5px] font-medium text-white/30 hover:text-white/70">
              All {it.name} tools →
            </Link>
          </div>
        )}
      </div>
    );
  };

  const renderItem = (it: Item) => {
    if (it.roleKey) return renderRole(it);
    const Icon = it.icon;
    const isActive = it.href === active;
    const cls = [
      'group relative flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 transition-colors',
      isActive ? 'bg-white/[0.06]' : 'hover:bg-white/[0.05]',
      collapsed && !mobileOpen && !peeking ? 'justify-center' : '',
    ].join(' ');

    return (
      <Link
        key={it.href}
        href={it.href}
        className={cls}
        title={collapsed && !mobileOpen && !peeking ? it.name : undefined}
        onMouseEnter={(e) => openFlyout(it, e.currentTarget)}
        onMouseLeave={scheduleClose}
        onFocus={(e) => openFlyout(it, e.currentTarget)}
        onBlur={scheduleClose}
      >
        {isActive && <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full bg-[#D3FB52]" />}
        <span
          className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center transition-colors"
          style={{ background: isActive ? `${it.color}22` : 'transparent' }}
        >
          <Icon
            size={19}
            style={{ color: isActive ? it.color : undefined }}
            className={isActive ? '' : 'text-white/60 group-hover:text-white'}
          />
        </span>
        {showLabels && (
          <span className={`truncate text-[14px] font-medium ${isActive ? 'text-white' : 'text-white/70 group-hover:text-white'}`}>
            {it.name}
          </span>
        )}
      </Link>
    );
  };

  if (isPublic) return null;
  /*
   * A captain with no club: CaptainMode has its own sidebar, and every club
   * tool on this rail would open onto a club they don't have.
   *
   * This used to be limited to /captain, so the same captain-only account got
   * the full director rail — Courts, Programs, Members, Coaching — the moment
   * they landed anywhere else, and every one of those links 403s or 404s for
   * them. The rail is wrong for this account on every page, not just one.
   */
  if (noClub && captainTeams.length > 0) return null;

  return (
    <>
      {/* Floating opener — phones only */}
      <button
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
        className="md:hidden fixed top-3 left-3 z-[60] w-11 h-11 rounded-xl bg-[#001016] text-white border border-white/15 shadow-lg flex items-center justify-center"
      >
        <Menu size={20} />
      </button>

      {/* Scrim — phones only, when drawer open */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="md:hidden fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm"
        />
      )}

      <aside
        onMouseEnter={holdPeek}
        onMouseLeave={releasePeek}
        style={{ width, fontFamily: "'Inter', system-ui, sans-serif" }}
        className={[
          'fixed top-0 left-0 h-screen z-[70] flex flex-col',
          'bg-[#001016] text-white border-r border-white/10 shadow-2xl shadow-black/40',
          'transition-[width,transform] duration-200 ease-out',
          mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
        ].join(' ')}
      >
        {/* Brand / Home */}
        <div className="flex items-center gap-2.5 px-4 h-16 shrink-0 border-b border-white/[0.07]">
          <Link href="/" className="flex items-center gap-2.5 min-w-0 group">
            <div className="w-9 h-9 shrink-0 bg-[#D3FB52] rounded-xl flex items-center justify-center shadow-lg shadow-[#D3FB52]/20 group-hover:scale-105 transition-transform">
              <Zap className="text-[#002838]" size={18} />
            </div>
            {showLabels && (
              <span className="font-bold text-[17px] tracking-tight truncate">
                ClubMode<span className="text-[#D3FB52]"> AI</span>
              </span>
            )}
          </Link>
          {/* Close (mobile) */}
          <button
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="md:hidden ml-auto p-2 text-white/50 hover:text-white rounded-lg"
          >
            <X size={18} />
          </button>
        </div>

        {/* Spaces */}
        {/*
          Which club these tools are pointed at. Renders nothing for anyone who
          can reach only one, which is almost everybody — and appears the moment
          somebody can reach two, because the tools silently switching under
          them is exactly how a working club got hijacked.
        */}
        <ClubSwitcher collapsed={!showLabels} />

        <nav className="flex-1 overflow-y-auto py-3 px-2.5">
          {groups.map((group, gi) => (
            <div key={group.heading ?? `g${gi}`} className={gi > 0 ? 'mt-4 pt-4 border-t border-white/[0.07]' : ''}>
              {group.heading && (
                showLabels ? (
                  <p className="px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/30">
                    {group.heading}
                  </p>
                ) : (
                  // Collapsed rail: the heading becomes a hairline so the groups
                  // still read as separate without stealing width.
                  gi > 0 ? null : <div className="h-1" />
                )
              )}
              <div className="space-y-1">{group.items.map(renderItem)}</div>
            </div>
          ))}
        </nav>

        {/* "For you" — the director's own career, kept out of the primary nav */}
        {footerItems.length > 0 && (
          <div className="border-t border-white/[0.07] px-2.5 py-2.5">
            {showLabels && (
              <p className="px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/25">
                For you
              </p>
            )}
            <div className="space-y-1">{footerItems.map(renderItem)}</div>
          </div>
        )}

        {/* Collapse toggle — desktop only */}
        <div className="hidden md:block border-t border-white/[0.07] p-2.5">
          <button
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-white/50 hover:text-white hover:bg-white/[0.05] transition-colors"
          >
            {collapsed ? <ChevronRight size={18} className="mx-auto" /> : <><ChevronLeft size={18} /><span className="text-[13px] font-medium">Collapse</span></>}
          </button>
        </div>
      </aside>

      {/*
        Section flyout — the tools inside Courts / Programs / Members /
        Coaching / Pro Shop, one hover away.

        Before this the rail could only take you to /run/courts, a landing page
        whose whole job was to list the same links again: two clicks and a page
        load to reach CourtSheet. Desktop only — the phone drawer already shows
        everything, and there is no hover on a touch screen.
      */}
      {flyout && !mobileOpen && (
        <div
          /*
           * The panel is a SIBLING of the rail, so reaching into it fires the
           * rail's mouseleave and ends the peek. It must therefore hold
           * `hovering` itself — otherwise a collapsed rail snaps shut halfway
           * through the reach, and with it the menu you were aiming at.
           */
          onMouseEnter={() => {
            keepOpen();
            holdPeek();
          }}
          onMouseLeave={() => {
            releasePeek();
            scheduleClose();
          }}
          style={{ top: flyout.top, left: flyout.left, fontFamily: "'Inter', system-ui, sans-serif" }}
          className="hidden md:block fixed z-[80] w-[292px] max-h-[calc(100vh-16px)] overflow-y-auto rounded-2xl border border-white/10 bg-[#001016] p-2 shadow-2xl shadow-black/50"
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/30">
            {flyout.item.name}
          </p>
          {(() => {
            const compact = (flyout.item.groups ?? []).reduce((n, g) => n + g.tools.length, 0) > 6;
            return flyout.item.groups?.map((g, gi) => (
            <div key={g.heading ?? gi}>
              {g.heading && (
                <p className="px-2.5 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-white/25">{g.heading}</p>
              )}
              {g.tools.map((t) => {
                const ToolIcon = t.icon;
                return (
                  <Link
                    key={t.href + t.name}
                    href={t.href}
                    onClick={() => setFlyout(null)}
                    title={compact ? t.description : undefined}
                    className={`group flex gap-2.5 rounded-xl px-2.5 transition-colors hover:bg-white/[0.06] ${compact ? 'items-center py-1' : 'items-start py-1.5'}`}
                  >
                    <span
                      className={`flex shrink-0 items-center justify-center rounded-lg ${compact ? 'h-6 w-6' : 'mt-0.5 h-7 w-7'}`}
                      style={{ background: `${t.color}1f` }}
                    >
                      <ToolIcon size={compact ? 13 : 15} style={{ color: t.color }} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-semibold text-white/85 group-hover:text-white">
                        {t.name}
                      </span>
                      {!compact && (
                        <span className="mt-0.5 block text-[11.5px] leading-snug text-white/40 line-clamp-2">
                          {t.description}
                        </span>
                      )}
                    </span>
                  </Link>
                );
              })}
            </div>
          ));
          })()}
          <Link
            href={flyout.item.href}
            onClick={() => setFlyout(null)}
            className="mt-1 block rounded-xl px-2.5 py-2 text-[12.5px] font-medium text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            All {flyout.item.name} tools →
          </Link>
        </div>
      )}
    </>
  );
}
