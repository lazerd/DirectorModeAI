/**
 * nav.ts — the single source of truth for ClubMode's navigation AND its product list.
 *
 * The app is organised into three AUDIENCE SPACES rather than one flat tool list:
 *
 *   1. "Run the club" — the default staff/director space. Six plain-English
 *                       sections (Courts, Programs, Members, Coaching, Pro shop,
 *                       Facilities),
 *                       each with a landing page under /run/*, plus "All tools".
 *   2. "For players"  — the handful of surfaces a member/player actually opens.
 *   3. "For you"      — the director's own career (Benchmarks, Recruiting).
 *                       Deliberately kept OUT of the primary nav: it is a different
 *                       value proposition from running the club. It lives in the
 *                       sidebar footer and the marketing footer only.
 *
 * NAMING RULE: `Section.label` is plain English and is what appears in nav.
 * `Tool.name` is the product BRAND (MixerMode, StringingMode, CoachMode, ...) and
 * is preserved on section landing pages and tool headers. Never rename a brand.
 *
 * URL RULE: this file must not change any existing tool URL. Sections are a
 * presentation layer on top of the routes that already exist, which keeps the
 * reorganisation reversible.
 *
 * ── THE COUNT ────────────────────────────────────────────────────────────────
 * Four places used to state how many tools ClubMode has and no two agreed: the
 * homepage hero said 9, the toolkit grid rendered 9, the nav listed 18, and the
 * true number was 15 (16 since MaintenanceMode, 2026-09-11). Everything now
 * derives from PRODUCTS / PRODUCT_COUNT below.
 *
 * A "product" is a branded, separately-sellable tool — the thing a director would
 * name if you asked what ClubMode does. `product: true` marks one. Deliberately
 * NOT products, which is why the count is lower than the number of entries here:
 *   - "Members roster" — a page inside the app, not a brand.
 *   - The three "For players" surfaces — member-facing views of products that are
 *     already counted, not separate tools you would sell.
 * If you add a product, set `product: true` and every count, grid, footer and
 * directory page picks it up. Do not hardcode a number anywhere, ever again.
 */

import {
  LayoutGrid, CalendarDays, Shuffle, Calendar, Trophy, ClipboardList, Waves,
  Users, Database, Wrench, Clock, GraduationCap, Mountain, BarChart3, Sparkles,
  Grid3x3, User, Search, CalendarCheck, HardHat, Globe, Handshake, QrCode,
  Landmark, FileText, Receipt, Briefcase, CircleDot,
} from 'lucide-react';

export type NavIcon = typeof LayoutGrid;

export type Tool = {
  /** Product brand name — preserved verbatim. */
  name: string;
  href: string;
  /** Longest path prefix that should mark this tool active. Defaults to href. */
  match?: string;
  /** The job it does, in one line. Used by the directory and section pages. */
  description: string;
  icon: NavIcon;
  color: string;
  /** Counts toward PRODUCT_COUNT. See "THE COUNT" above. */
  product?: boolean;
  /** Uppercase category chip on the marketing grid. */
  tag?: string;
  /** Optional flag on the marketing grid, e.g. "NEW". */
  badge?: string;
  /** Longer, marketing-voice copy for the homepage grid. Falls back to `description`. */
  pitch?: string;
};

export type Section = {
  key: string;
  /** Plain-English nav label. */
  label: string;
  /** Section landing page. */
  href: string;
  blurb: string;
  icon: NavIcon;
  color: string;
  /** Path prefixes owned by this section, used to light it up in the rail. */
  matches: string[];
  tools: Tool[];
};

/* ========================= Space 1 — Run the club ========================= */

export const SECTIONS: Section[] = [
  {
    key: 'courts',
    label: 'Courts',
    href: '/run/courts',
    blurb: 'Who is on which court today, and what the year ahead looks like.',
    icon: LayoutGrid,
    color: '#22d3ee',
    matches: ['/run/courts', '/courtsheet', '/calendar', '/run/checkin'],
    tools: [
      {
        name: 'CourtSheet',
        href: '/courtsheet/staff',
        match: '/courtsheet',
        description: 'The live court grid — bookings, lessons and blocks on one screen, with an AI command layer.',
        pitch: 'The live grid of every court reservation across the club. Type or speak a command to book, move, or block.',
        icon: LayoutGrid,
        color: '#22d3ee',
        product: true,
        tag: 'COURTS',
      },
      {
        name: 'CalendarMode',
        href: '/calendar',
        match: '/calendar',
        description: 'Year planning. Score every weekend against your idea catalog and lock the season calendar.',
        pitch: 'Plan the whole year before it starts. Score every weekend against your idea catalog and lock the season calendar.',
        icon: CalendarDays,
        color: '#c084fc',
        product: true,
        tag: 'PLANNING',
      },
      {
        // Not (yet) a counted product — see "THE COUNT". Flipping `product`
        // on means updating the count test in nav.test.ts.
        name: 'QR check-in',
        href: '/run/checkin',
        match: '/run/checkin',
        description: 'QR signs on the courts and the pool gate replace the paper register — walk-on timers, a live wait list, and who used what.',
        pitch: 'Print a QR for every court. Players scan to start their time, join the wait list when it is busy, and get told when a court is theirs. The pool gate works the same way, guests and all.',
        icon: QrCode,
        color: '#22d3ee',
        tag: 'WALK-ON',
        badge: 'NEW',
      },
    ],
  },
  {
    key: 'programs',
    label: 'Programs',
    href: '/run/programs',
    blurb: 'Everything you put on the calendar for players — one engine, many formats.',
    icon: Shuffle,
    color: '#fb923c',
    matches: ['/run/programs', '/mixer', '/captain', '/swim', '/quads', '/leagues', '/tournaments'],
    tools: [
      {
        name: 'MixerMode',
        href: '/mixer/home',
        match: '/mixer/home',
        description: 'Socials, mixers, team battles and one-link pickup games. Build the lines, run the day, post the results.',
        pitch: 'Round robins, balanced team generation, tournaments and quads — live scores and standings across every format.',
        icon: Shuffle,
        color: '#fb923c',
        product: true,
        tag: 'EVENTS',
      },
      {
        name: 'LeagueMode',
        href: '/mixer/leagues',
        match: '/mixer/leagues',
        description: 'Multi-week leagues and Junior Team Tennis — rosters, match days, standings, coach scoring.',
        pitch: 'Run full team leagues and Junior Team Tennis — strength-ordered rosters, auto-laddering, two-site match days, and magic-link coach scoring.',
        icon: Calendar,
        color: '#34d399',
        product: true,
        tag: 'LEAGUES',
        badge: 'NEW',
      },
      {
        name: 'TournamentMode',
        href: '/mixer/tournaments',
        match: '/mixer/tournaments',
        description: 'Draws and brackets — single elim, consolation, round robin, compass.',
        pitch: 'Every draw type that matters: single elimination, first-match and full feed-in consolation, round robin, and compass.',
        icon: Trophy,
        color: '#eab308',
        product: true,
        tag: 'DRAWS',
      },
      {
        name: 'CaptainMode',
        href: '/captain',
        match: '/captain',
        description: 'The captain-facing view of your league data: availability, lineups and confirmations.',
        pitch: 'Hand your captains their own console — availability, strength-ordered lineups, and player confirmations without a single group text.',
        icon: ClipboardList,
        color: '#D3FB52',
        product: true,
        tag: 'CAPTAINS',
      },
      {
        name: 'SwimMode',
        href: '/swim',
        match: '/swim',
        description: 'Swim team volunteer points and family signup.',
        pitch: 'Volunteer points tracker for swim team leads — define jobs, track family points all season, CSV in and out.',
        icon: Waves,
        color: '#38bdf8',
        product: true,
        tag: 'SWIM TEAM',
      },
    ],
  },
  {
    key: 'members',
    label: 'Members',
    href: '/run/members',
    blurb: 'Who belongs to the club, what you know about them, and how they find each other.',
    icon: Users,
    color: '#38bdf8',
    matches: ['/run/members', '/club/members', '/courtconnect'],
    tools: [
      {
        // Not a product: a page inside the app, no brand. See "THE COUNT".
        name: 'Members roster',
        href: '/club/members',
        match: '/club/members',
        description: 'Your club membership list — invites, roles and account access.',
        icon: Users,
        color: '#38bdf8',
      },
      {
        name: 'PlayerVault',
        href: '/courtconnect/vault',
        match: '/courtconnect/vault',
        description: 'The people hub. Roster players and member accounts merged into one searchable table.',
        pitch: 'Club roster CRM with NTRP/UTR ratings, UTR auto-lookup, and bulk Club Games import.',
        icon: Database,
        color: '#2dd4bf',
        product: true,
        tag: 'ROSTER',
      },
      {
        /*
         * One partner finder per club. It was built as "Partner Finder" (hence
         * lib/partnerFinder and the pf_* tables) and replaced the May
         * CourtConnect prototype, whose shared, unscoped event board is retired.
         * Members reach it from their clubhouse, the court sheet, the club site
         * and /courtconnect. Shown as "Club Games" since 11/21/26: "Racquets IRL"
         * now means only the public /play product.
         */
        name: 'Club Games',
        href: '/run/members/courtconnect',
        match: '/run/members/courtconnect',
        description: 'Members post "need 1 for doubles"; members at the right level get an email and join in one tap.',
        pitch: 'A member needs a fourth. Members at the right level get an email, the first to tap "I\'m in" gets the spot, and the whole group gets a confirmation. No login, no group texts.',
        icon: Handshake,
        color: '#10b981',
        product: true,
        tag: 'MATCHING',
        badge: 'NEW',
      },
      {
        name: 'Season Builder',
        href: '/run/members/season-builder',
        match: '/run/members/season-builder',
        description: 'Before you register USTA teams: who wants to play, at what level, day or night, and who will captain.',
        pitch: 'One email to every member. Each answers in a minute — league, level, schedule, captain or not, USTA membership date. You get a live head count by team and level, captains named, renewals flagged, and one click turns a group into a CaptainMode team.',
        icon: ClipboardList,
        color: '#a78bfa',
        product: true,
        tag: 'LEAGUES',
        badge: 'NEW',
      },
    ],
  },
  {
    key: 'coaching',
    label: 'Coaching',
    href: '/run/coaching',
    blurb: 'Lessons on the books, feedback after them, and the pathway juniors climb.',
    icon: GraduationCap,
    color: '#60a5fa',
    matches: ['/run/coaching', '/lessons', '/pathway'],
    tools: [
      {
        /**
         * One product, two ways to fill a court. The open booking page is the
         * primary one — every instructor's calendar, open to anyone at the
         * club — and the last-minute blast lives inside it for the times a
         * coach wants to push at a chosen few. "LastMinuteLesson" was the old
         * name for the whole product and undersold it.
         */
        name: 'LessonMode',
        href: '/lessons/open',
        match: '/lessons',
        description: 'Instructors block "Open Lesson Time" on their own calendar and clients book 30, 60 or 90 minutes of it — plus last-minute blasts to chosen clients.',
        pitch: "Your calendars are the booking page. Clients book the club's open times in one tap, no account, and a cancellation can still be blasted to the people most likely to take it.",
        icon: CalendarCheck,
        color: '#34d399',
        product: true,
        tag: 'LESSONS',
      },
      {
        name: 'CoachMode',
        href: '/lessons/recap',
        match: '/lessons/recap',
        description: 'AI lesson recaps and drills — what you worked on, sent to the player.',
        pitch: "Track each player's development over time and get an AI summary after every lesson.",
        icon: GraduationCap,
        color: '#a78bfa',
        product: true,
        tag: 'DEVELOPMENT',
      },
      {
        name: 'PathwayMode',
        href: '/pathway',
        match: '/pathway',
        description: 'The junior pathway. Kids climb the ball colors earning stripes; families follow along.',
        pitch: 'Give juniors a ladder to climb. Kids earn strings through the ball colors, and families follow the whole journey from their phone.',
        icon: Mountain,
        color: '#eab308',
        product: true,
        tag: 'JUNIORS',
      },
    ],
  },
  {
    key: 'pro-shop',
    label: 'Pro shop',
    href: '/run/pro-shop',
    blurb: 'The counter side of the club.',
    icon: Wrench,
    color: '#f472b6',
    matches: ['/run/pro-shop', '/stringing'],
    tools: [
      {
        name: 'StringingMode',
        href: '/stringing/jobs',
        match: '/stringing',
        description: 'Stringing jobs, customers and the string catalog — from drop-off to pickup.',
        pitch: 'AI string recommendations, job tracking from drop-off to pickup, customer history, and inventory.',
        icon: Wrench,
        color: '#f472b6',
        product: true,
        tag: 'PRO SHOP',
      },
    ],
  },
  {
    key: 'facilities',
    label: 'Facilities',
    href: '/run/facilities',
    blurb: 'Keeping the courts, pool and grounds in shape — the crew checklist, work orders and big projects.',
    icon: HardHat,
    color: '#f59e0b',
    matches: ['/run/facilities', '/maintenance'],
    tools: [
      {
        name: 'MaintenanceMode',
        href: '/maintenance',
        match: '/maintenance',
        description: "The maintenance crew's daily checklist, work orders from every department, and long-term projects — with a morning email digest.",
        pitch: 'Post the daily routine once; the crew checks it off from their phones, sees what was missed yesterday, and starts each morning with an email of the day’s work.',
        icon: HardHat,
        color: '#f59e0b',
        product: true,
        tag: 'FACILITIES',
        badge: 'NEW',
      },
    ],
  },
  {
    /*
     * Its own section rather than a tool buried inside Members or Programs.
     * A club's public website is the thing a director is buying when they stop
     * paying someone else to change a date on it — burying it undersells it.
     * Note the URL is /run/site and NOT /run/programs: that path already
     * exists as the tournament-format landing, and "Programs" already means
     * something else in this nav.
     */
    key: 'site',
    label: 'Club site',
    href: '/run/site',
    blurb: 'Your own public website, and the classes you sell on it — dates, skip dates and prices you change yourself.',
    icon: Globe,
    color: '#34d399',
    matches: ['/run/site'],
    tools: [
      {
        name: 'SiteMode',
        href: '/run/site',
        match: '/run/site',
        description: "Your club's own public website — brand, programs, membership, staff and rates, all editable by you.",
        pitch: 'A real website for your club, at your own address, that you change yourself. Add a class, skip a week, raise a price — and every parent who signed up hears about it with one click.',
        icon: Globe,
        color: '#34d399',
        product: true,
        tag: 'WEBSITE',
        badge: 'NEW',
      },
      {
        name: 'Court booking',
        href: '/run/site/courts',
        match: '/run/site/courts',
        description: 'What an hour costs by time of day, who books how far ahead, and every booking that comes in.',
        pitch: 'Set your rates once — free to members, peak and off-peak to the public — and your website starts taking court bookings. A booking that crosses two rates is charged per part.',
        icon: Clock,
        color: '#34d399',
        tag: 'COURTS',
      },
      {
        name: 'Hosting',
        href: '/run/site/hosting',
        match: '/run/site/hosting',
        description: 'Sell a league season to a visiting team with no home courts — packages, requests and approvals.',
        pitch: 'A team with nowhere to play its home matches is revenue sitting in your quiet weekend hours. Publish a season package, they ask, you check the calendar and approve.',
        icon: Trophy,
        color: '#34d399',
        tag: 'HOSTING',
      },
      {
        name: 'Getting paid',
        href: '/run/site/payments',
        match: '/run/site/payments',
        description: 'Your own checkout link, used by class sign-ups and court bookings alike, plus what is still owed.',
        pitch: 'Paste the checkout you already use once and every sign-up and court booking gets a Pay now button. The money goes straight to you.',
        icon: Wrench,
        color: '#34d399',
        tag: 'PAYMENTS',
      },
      {
        name: 'Classes',
        href: '/run/site/classes',
        match: '/run/site/classes',
        description: 'Every class you run, with its real dates, its skip weeks and its prices — and online sign-up.',
        pitch: 'Click a date to skip it. Change a price in the field. Your site, your sign-up form and your confirmation emails all follow, and we offer to tell the families.',
        icon: CalendarCheck,
        color: '#34d399',
        tag: 'CLASSES',
      },
    ],
  },
];

/* ========================= Space 2 — For players ========================= */
/**
 * Member-facing views of products already counted above — not separate tools,
 * so none of these carry `product: true`. See "THE COUNT".
 */
export const FOR_PLAYERS: Tool[] = [
  {
    name: 'My account',
    href: '/client/dashboard',
    match: '/client/dashboard',
    description: "A player's own home: upcoming bookings, lessons and history.",
    icon: User,
    color: '#60a5fa',
  },
  {
    // The member side of CourtConnect (the old shared events board is retired).
    name: 'Club Games',
    href: '/member/games',
    match: '/member/games',
    description: 'Games with members at your level. Join one, or post one that needs players.',
    icon: Handshake,
    color: '#34d399',
  },
  {
    name: 'Find a coach',
    href: '/find-coach',
    match: '/find-coach',
    description: 'Browse coaches and request a lesson.',
    icon: Search,
    color: '#a78bfa',
  },
];

/* ========================== Space 3 — For you ========================== */
/**
 * The director's own career, not the club's operations. Kept out of the primary
 * nav on purpose — it is surfaced in the sidebar footer and the marketing footer.
 * Both ARE products: they are branded and separately sellable.
 */
export const FOR_YOU: Tool[] = [
  {
    name: 'Benchmarks',
    href: '/benchmarks',
    match: '/benchmarks',
    description: 'What directors like you earn. Comp score, comp advisor and your total-comp profile.',
    pitch: 'See what directors like you actually earn, from real 990 filings — then build the case for your own number.',
    icon: BarChart3,
    color: '#f59e0b',
    product: true,
    tag: 'YOUR PAY',
  },
  {
    name: 'Recruiting',
    href: '/connect',
    match: '/connect',
    description: 'Talent to club matchmaking. See who is hiring and let clubs find you.',
    pitch: 'Talent meets club. See who is hiring, and let clubs find you without posting your résumé anywhere public.',
    icon: Sparkles,
    color: '#2dd4bf',
    product: true,
    tag: 'YOUR CAREER',
  },
];

/* ================= The rail: organised by WHO runs what ================= */
/**
 * Since 12/16/26 the left rail is organised by job title, not by task.
 * Darrin: "we now have some management tools, tennis director tools, a swim
 * director tool" — a GM hunting for Boardroom should not have to wade through
 * fifteen tennis tools, and SwimMode should not sit under "Programs" next to
 * MixerMode.
 *
 * ROLES is a presentation layer over the same tools as SECTIONS. No tool URL
 * changed, SECTIONS still drives the /run/* section pages, /tools and the
 * product count. A tool may appear under more than one role (QR check-in runs
 * the courts AND the pool gate).
 *
 * Decided with Darrin 12/16/26:
 *   - Boardroom opens in its OWN app (no club rail): board members must never
 *     see the tennis tools.
 *   - No Pickleball Director role yet: MixerMode, CourtSheet and lessons already
 *     run pickleball, so it would only repeat Tennis Director.
 *   - MaintenanceMode lives under General Manager (the crew's own login still
 *     gets its stripped-down rail).
 *   - Club site and the Members roster sit under a shared "Whole club" heading,
 *     because every role uses them.
 */

export type RoleGroup = { heading: string | null; tools: Tool[] };

export type Role = {
  key: string;
  label: string;
  /** Role landing page: every tool in the role, grouped. */
  href: string;
  blurb: string;
  icon: NavIcon;
  color: string;
  /** Path prefixes that mark this role active / open it in the rail. */
  matches: string[];
  groups: RoleGroup[];
};

function toolAt(href: string): Tool {
  const t = ALL_CLUB_TOOLS_INTERNAL().find((x) => x.href === href);
  if (!t) throw new Error(`nav.ts: no tool at ${href}`);
  return t;
}
function ALL_CLUB_TOOLS_INTERNAL(): Tool[] {
  return SECTIONS.flatMap((s) => s.tools);
}

/** Not in SECTIONS: Boardroom is its own product with its own app and shell. */
export const BOARDROOM_TOOL: Tool = {
  name: 'Boardroom',
  href: '/boardroom/app',
  match: '/boardroom',
  description: 'Board meetings, motions, packets and the club’s numbers, with an AI that knows your bylaws and history.',
  icon: Landmark,
  color: '#D3FB52',
  badge: 'NEW',
};

export const BOARD_REPORT_TOOL: Tool = {
  name: 'Board report',
  href: '/reports/board',
  match: '/reports/board',
  description: 'Last month at the club in one page for the board: courts, programs, members and revenue.',
  icon: FileText,
  color: '#a3e635',
};

export const LEDGER_TOOL: Tool = {
  name: 'Ledger',
  href: '/ledger',
  match: '/ledger',
  description: 'Turns each pro’s lesson sheet into a charge file your club billing system imports.',
  icon: Receipt,
  color: '#34d399',
};

export function buildRoles(): Role[] {
  return [
    {
      key: 'gm',
      label: 'General Manager',
      href: '/run/gm',
      blurb: 'The board, the numbers and the buildings.',
      icon: Briefcase,
      color: '#D3FB52',
      matches: ['/run/gm', '/boardroom', '/reports/board', '/maintenance', '/run/facilities'],
      groups: [
        { heading: null, tools: [BOARDROOM_TOOL, BOARD_REPORT_TOOL, toolAt('/maintenance')] },
      ],
    },
    {
      key: 'tennis',
      label: 'Tennis Director',
      href: '/run/tennis',
      blurb: 'Courts, lessons, events, leagues and the pro shop.',
      icon: CircleDot,
      color: '#fb923c',
      matches: [
        '/run/tennis', '/run/courts', '/run/programs', '/run/coaching', '/run/pro-shop',
        '/courtsheet', '/calendar', '/run/checkin', '/lessons', '/pathway', '/ledger',
        '/mixer', '/captain', '/quads', '/leagues', '/tournaments',
        '/run/members/season-builder', '/courtconnect', '/run/members/courtconnect', '/stringing',
      ],
      groups: [
        { heading: 'Courts', tools: [toolAt('/courtsheet/staff'), toolAt('/run/checkin'), toolAt('/calendar')] },
        { heading: 'Lessons', tools: [toolAt('/lessons/open'), toolAt('/lessons/recap'), toolAt('/pathway'), LEDGER_TOOL] },
        {
          heading: 'Events & leagues',
          tools: [
            toolAt('/mixer/home'), toolAt('/mixer/leagues'), toolAt('/mixer/tournaments'),
            toolAt('/captain'), toolAt('/run/members/season-builder'),
          ],
        },
        {
          heading: 'Players & shop',
          tools: [toolAt('/courtconnect/vault'), toolAt('/run/members/courtconnect'), toolAt('/stringing/jobs')],
        },
      ],
    },
    {
      key: 'swim',
      label: 'Swim Director',
      href: '/run/swim',
      blurb: 'The swim team and the pool gate.',
      icon: Waves,
      color: '#38bdf8',
      matches: ['/run/swim', '/swim'],
      groups: [
        {
          heading: null,
          tools: [
            toolAt('/swim'),
            {
              ...toolAt('/run/checkin'),
              name: 'Pool gate check-in',
              description: 'Members and guests scan in at the pool gate. No paper register.',
            },
          ],
        },
      ],
    },
  ];
}

export const ROLES: Role[] = buildRoles();

/** Shared by every role, shown under its own "Whole club" heading. */
export const WHOLE_CLUB: Tool[] = [toolAt('/run/site'), toolAt('/club/members')];

export function findRole(key: string): Role | undefined {
  return ROLES.find((r) => r.key === key);
}

/** Every tool in a role, flattened in rail order. */
export function roleTools(r: Role): Tool[] {
  return r.groups.flatMap((g) => g.tools);
}

/* ============================== Helpers ============================== */

/** Every "Run the club" entry, flattened — products and non-products alike. */
export const ALL_CLUB_TOOLS: Tool[] = SECTIONS.flatMap((s) => s.tools);

/**
 * THE canonical product list. Every count, grid, footer and directory page reads
 * from here. Ordered the way the nav is ordered, so the marketing grid and the
 * directory tell the same story in the same sequence.
 */
export const PRODUCTS: Tool[] = [...ALL_CLUB_TOOLS, ...FOR_YOU].filter((t) => t.product);

/** How many tools ClubMode has. Never write this number by hand. */
export const PRODUCT_COUNT = PRODUCTS.length;

/** The last "Run the club" nav item, after the sections — the full directory at /tools. */
export const ALL_TOOLS_ITEM = {
  label: 'All tools',
  href: '/tools',
  icon: Grid3x3,
  color: '#94a3b8',
  matches: ['/tools', '/run/tools'],
};

export function findSection(key: string): Section | undefined {
  return SECTIONS.find((s) => s.key === key);
}

/** The section a given product belongs to, for grouping the directory. */
export function sectionOf(tool: Tool): Section | undefined {
  return SECTIONS.find((s) => s.tools.some((t) => t.href === tool.href));
}

/**
 * Longest-prefix match: returns the href of the nav entry that should render as
 * active for `pathname`, given a list of candidate entries.
 */
export function activeHref(
  pathname: string,
  entries: { href: string; matches: string[] }[],
): string | null {
  let best: string | null = null;
  let bestLen = -1;
  for (const e of entries) {
    for (const m of e.matches) {
      const hit = m === '/' ? pathname === '/' : pathname === m || pathname.startsWith(m + '/');
      if (hit && m.length > bestLen) { best = e.href; bestLen = m.length; }
    }
  }
  return best;
}
