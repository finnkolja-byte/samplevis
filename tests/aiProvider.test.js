const ByokAiProvider = require('../public/js/services/aiProvider.js');
const { forwardOpenCodeGo } = require('../src/ai/opencodeGoProxy.js');

let failures = 0;
function check(label, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failures += 1;
  console.log(`${pass ? 'pass' : 'FAIL'}  ${label.padEnd(56)} got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`);
}

global.window = {
  location: { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:3450' }
};

const opencodeGo = {
  provider: 'opencode-go',
  protocol: 'openai',
  baseUrl: 'https://opencode.ai/inference/go/openai/v1',
  apiKey: 'oc-test-key',
  model: 'kimi-k3',
  temperature: 0.3,
  maxTokens: 512,
  jsonMode: false,
  extraHeaders: ''
};

(async () => {
  const presets = ByokAiProvider.getPresets();
  check('presets: opencode go is available', Boolean(presets['opencode-go']), true);
  check('presets: opencode go points at the go api', presets['opencode-go'].baseUrl, 'https://opencode.ai/inference/go/openai/v1');
  check('presets: opencode go lists the go models endpoint', presets['opencode-go'].modelsUrl, 'https://opencode.ai/inference/go/v1/models');

  const calls = [];
  global.fetch = async (url, init = {}) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          { id: 'kimi-k3', name: 'Kimi K3', type: 'chat' },
          { id: 'image-model', name: 'Image', type: 'image' },
          { id: 'glm-5.3', type: 'chat' }
        ]
      })
    };
  };
  const live = await ByokAiProvider.fetchModels(opencodeGo);
  check('models: opencode go uses the local proxy', calls[0]?.url, '/api/opencode-go/models');
  check('models: opencode go sends its key', calls[0]?.init?.headers?.Authorization, 'Bearer oc-test-key');
  check('models: only chat entries survive', live, [
    { id: 'kimi-k3', name: 'Kimi K3' },
    { id: 'glm-5.3', name: '' }
  ]);

  global.fetch = async (url, init = {}) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ id: 'deepseek-chat' }] })
    };
  };
  const deepseekModels = await ByokAiProvider.fetchModels({
    provider: 'deepseek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'ds-key',
    extraHeaders: ''
  });
  check('models: openai compatible reads baseUrl/models', calls.at(-1)?.url, 'https://api.deepseek.com/v1/models');
  check('models: openai compatible sends its key', calls.at(-1)?.init?.headers?.Authorization, 'Bearer ds-key');
  check('models: openai compatible returns ids', deepseekModels.map((m) => m.id), ['deepseek-chat']);

  global.fetch = async (url) => {
    calls.push({ url });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        models: [
          { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/imagen-3', supportedGenerationMethods: ['predict'] }
        ]
      })
    };
  };
  const geminiModels = await ByokAiProvider.fetchModels({
    provider: 'gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKey: 'g-key',
    extraHeaders: ''
  });
  check('models: gemini lists generateContent models', geminiModels, [{ id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' }]);
  check('models: gemini passes its key in the query', calls.at(-1)?.url, 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=g-key');

  let chatCall = null;
  global.fetch = async (url, init = {}) => {
    chatCall = { url, init };
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] })
    };
  };
  const reply = await ByokAiProvider._sendRequest(opencodeGo, 'Reply with the word OK.', 'Ping');
  check('chat: opencode go posts through the local proxy', chatCall?.url, '/api/opencode-go/chat/completions');
  check('chat: opencode go sends its key', chatCall?.init?.headers?.Authorization, 'Bearer oc-test-key');
  check('chat: opencode go sends a session header', Boolean(chatCall?.init?.headers?.['x-opencode-session']), true);
  check('chat: opencode go keeps the selected model', JSON.parse(chatCall?.init?.body).model, 'kimi-k3');
  check('chat: response text is returned', reply, 'OK');

  let upstreamCall = null;
  const forwarded = await forwardOpenCodeGo('/api/opencode-go/chat/completions', {
    method: 'POST',
    headers: {
      authorization: 'Bearer oc-test-key',
      'content-type': 'application/json',
      'x-opencode-session': 'session-1',
      'x-extra': 'yes',
      origin: 'http://localhost:3450'
    },
    body: '{"model":"kimi-k3"}',
    fetchImpl: async (url, init) => {
      upstreamCall = { url, init };
      return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
  check('proxy: forwards the fixed go upstream', upstreamCall?.url, 'https://opencode.ai/inference/go/openai/v1/chat/completions');
  check('proxy: forwards the key and session headers', [
    upstreamCall?.init?.headers?.get('authorization'),
    upstreamCall?.init?.headers?.get('x-opencode-session'),
    upstreamCall?.init?.headers?.get('x-extra')
  ], ['Bearer oc-test-key', 'session-1', 'yes']);
  check('proxy: does not forward the browser origin', upstreamCall?.init?.headers?.has('origin'), false);
  check('proxy: returns the upstream status', forwarded.status, 200);
  check('proxy: returns the upstream body', await forwarded.text(), '{"ok":true}');

  const blocked = await forwardOpenCodeGo('/api/other', {
    fetchImpl: async () => {
      throw new Error('should not fetch');
    }
  });
  check('proxy: rejects unknown paths', blocked.status, 404);
  const wrongMethod = await forwardOpenCodeGo('/api/opencode-go/models', {
    method: 'POST',
    fetchImpl: async () => {
      throw new Error('should not fetch');
    }
  });
  check('proxy: rejects wrong methods', wrongMethod.status, 405);

  console.log(`\nai provider: ${failures === 0 ? 'all checks passed' : `${failures} check(s) failed`}`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
