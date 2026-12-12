import type { Metadata } from 'next';
import { Fraunces, Inter } from 'next/font/google';

const serif = Fraunces({ subsets: ['latin'], variable: '--font-br-serif', display: 'swap', weight: ['400', '500', '600', '700'] });
const sans = Inter({ subsets: ['latin'], variable: '--font-br-sans', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'ClubMode Boardroom: AI governance for private club boards', template: '%s · ClubMode Boardroom' },
  description: 'Your club’s rules, history and financial future in one place. Ask the bylaws, run votes, keep every decision, and get a Treasurer’s Brief, in the AI assistant every director already uses.',
};

export default function BoardroomLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${serif.variable} ${sans.variable} min-h-screen bg-[#F7F4EE] text-[#0B1B2B] [font-family:var(--font-br-sans),system-ui,sans-serif]`}>
      {/* Boardroom only: the site-wide overflow-x:hidden on html and body turns body into a scroll container, which breaks position:sticky. clip trims sideways overflow without that side effect. Scoped here so the rest of clubmode.ai is unchanged. */}
      <style>{`.font-br-serif{font-family:var(--font-br-serif),Georgia,serif;letter-spacing:-0.01em}html,body{overflow-x:clip}`}</style>
      {children}
    </div>
  );
}
