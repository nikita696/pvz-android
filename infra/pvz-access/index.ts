// Supabase Edge Function, deployed as "pvz". Authentication stays with
// the existing API. Never log headers, workspace data or invite codes.
const upstream = 'https://pvz-android.vercel.app';
const clients = new Set([upstream, 'https://nikita696.github.io']);

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin');
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
  });
  const reject = (status: number) => new Response(null, { status, headers });
  if (origin) {
    if (!clients.has(origin)) return reject(403);
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    headers.set('Access-Control-Max-Age', '600');
  }
  const path = new URL(request.url).pathname.replace(/^\/(?:functions\/v1\/)?pvz\//, '/');
  const { method } = request;
  const state = path === '/api/state';
  const invite = path === '/api/invites/claim';
  if (!state && !invite) return reject(404);
  if (method === 'OPTIONS') return reject(204);
  if (method !== 'POST' && !(state && method === 'GET')) return reject(405);
  const auth = request.headers.get('authorization');
  const forward = new Headers();
  if (state && auth) forward.set('Authorization', auth);
  if (method === 'POST') {
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reject(415);
    forward.set('Content-Type', 'application/json');
  }
  try {
    const body = method === 'POST' ? await request.arrayBuffer() : undefined;
    if (body && body.byteLength > (invite ? 4096 : 4_500_000)) return reject(413);
    const response = await fetch(upstream + path, {
      method, headers: forward, body, redirect: 'error', signal: AbortSignal.timeout(25_000),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) return reject(502);
    headers.set('Content-Type', 'application/json');
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return reject(502);
  }
});
