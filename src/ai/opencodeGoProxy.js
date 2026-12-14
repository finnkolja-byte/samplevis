// opencode go chat endpoints do not answer cors preflights, so local runtimes forward the two
// routes the studio needs through a fixed upstream allowlist. the api key stays in the request
// headers on its way to opencode; nothing is logged or persisted here.

const OPENCODE_GO_ROUTES = new Map([
  ['/api/opencode-go/models', { method: 'GET', upstream: 'https://opencode.ai/inference/go/v1/models' }],
  ['/api/opencode-go/chat/completions', {
    method: 'POST',
    upstream: 'https://opencode.ai/inference/go/openai/v1/chat/completions'
  }]
]);

function copyForwardedHeaders(input) {
  const headers = new Headers();
  const set = (name, value) => {
    if (typeof value === 'string' && value) headers.set(name, value);
  };
  if (input && typeof input.forEach === 'function') {
    input.forEach((value, name) => {
      const lower = name.toLowerCase();
      if (lower === 'authorization' || lower === 'content-type' || lower === 'accept' || lower.startsWith('x-')) {
        set(name, value);
      }
    });
  } else if (input && typeof input === 'object') {
    for (const [name, value] of Object.entries(input)) {
      const lower = name.toLowerCase();
      if (lower === 'authorization' || lower === 'content-type' || lower === 'accept' || lower.startsWith('x-')) {
        set(name, Array.isArray(value) ? value[0] : value);
      }
    }
  }
  return headers;
}

async function forwardOpenCodeGo(pathname, { method = 'GET', headers, body, fetchImpl = fetch } = {}) {
  const route = OPENCODE_GO_ROUTES.get(pathname);
  if (!route) {
    return new Response(JSON.stringify({ error: 'not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  const verb = String(method || route.method).toUpperCase();
  if (verb !== route.method) {
    return new Response(JSON.stringify({ error: 'method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  const forwardHeaders = copyForwardedHeaders(headers);
  if (!forwardHeaders.has('user-agent')) {
    forwardHeaders.set('User-Agent', 'SampleVis/0.1.1 (desktop studio; byok)');
  }
  const upstream = await fetchImpl(route.upstream, {
    method: route.method,
    headers: forwardHeaders,
    body: route.method === 'POST' ? body : undefined
  });
  const outHeaders = new Headers();
  outHeaders.set('Content-Type', upstream.headers.get('content-type') || 'application/json');
  outHeaders.set('Cache-Control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
}

module.exports = { OPENCODE_GO_ROUTES, forwardOpenCodeGo };
