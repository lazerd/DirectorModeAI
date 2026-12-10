import { originOf, protectedResourceMetadata } from '@/lib/play/mcpAuth';
import { json, preflight } from '@/lib/play/oauthHttp';

/** RFC 9728 metadata for the Boardroom MCP server (same ClubMode sign-in as Racquets IRL). */
export const dynamic = 'force-dynamic';
export const GET = (req: Request) => {
  const origin = originOf(req);
  return json({ ...protectedResourceMetadata(origin), resource: `${origin}/api/boardroom/mcp`, resource_name: 'ClubMode Boardroom', resource_documentation: `${origin}/boardroom/app/connect` });
};
export const OPTIONS = preflight;
