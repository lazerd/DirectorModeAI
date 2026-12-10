import InClient from './InClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Joining…', robots: { index: false } };

export default function OneTapIn({ params }: { params: { t: string } }) {
  return <InClient token={params.t} />;
}
