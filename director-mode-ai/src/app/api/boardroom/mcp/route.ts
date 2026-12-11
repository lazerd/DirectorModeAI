import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { buildBoardroomServer } from '@/lib/boardroom/mcp';
import { organizerFor, originOf, SCOPE } from '@/lib/play/mcpAuth';
import { markConnected } from '@/lib/boardroom/onboarding';

/**
 * ClubMode Boardroom MCP server (Streamable HTTP) for Claude and ChatGPT: https://clubmode.ai/api/boardroom/mcp
 * Sign-in is the shared ClubMode OAuth (emailed code). The email decides which board(s) the person
 * sees; everything here is read-only. Stateless, JSON replies.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, accept, authorization, mcp-session-id, mcp-protocol-version, last-event-id',
  'Access-Control-Expose-Headers': 'mcp-session-id, mcp-protocol-version',
};

async function handle(req: Request): Promise<Response> {
  const who = await organizerFor(req);
  if (!who) {
    const meta = `${originOf(req)}/.well-known/oauth-protected-resource/api/boardroom/mcp`;
    return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'Sign in to connect ClubMode Boardroom.' }, id: null }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'WWW-Authenticate': `Bearer resource_metadata="${meta}", scope="${SCOPE}"`, ...CORS },
    });
  }
  // "Is my AI connected?": the director's Connect page and the secretary's People page read this.
  await markConnected(who.email, req.headers.get('user-agent')).catch(() => {});
  const server = buildBoardroomServer(who.email);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const res = await transport.handleRequest(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  } finally {
    void server.close().catch(() => {});
  }
}

export const POST = handle;
export const DELETE = handle;
export async function GET(req: Request) {
  if ((req.headers.get('accept') ?? '').includes('text/html')) return Response.redirect(new URL('/boardroom/app/connect', req.url), 307);
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. POST JSON-RPC to this endpoint.' }, id: null }), {
    status: 405, headers: { 'content-type': 'application/json', Allow: 'POST, DELETE, OPTIONS', ...CORS },
  });
}
export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
