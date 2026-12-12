import { redirect } from 'next/navigation';

/** A meeting lives on the Meetings page; its packet has its own page under /packet. */
export default function MeetingRedirect({ params }: { params: { id: string } }) {
  redirect(`/boardroom/app/meetings#m-${params.id}`);
}
