import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SYSTEM_PROMPT,
  MAX_CONTEXT_CHARS,
  buildChatPrompt,
  createChatHandler,
  normalizeConfig,
  resolveModelSelection,
  validateChatPayload,
} from '../index.js';

function fakeLlm(chunks = [], options = {}) {
  return {
    calls: [],
    listProviders: async () => options.providers ?? [{ id: 'deepseek', name: 'DeepSeek' }],
    listModels: async (provider) =>
      options.models ?? [{ provider, id: 'deepseek-flash', name: 'DeepSeek Flash' }],
    async *stream(request) {
      this.calls.push(request);
      if (options.throwError) throw options.throwError;
      for (const chunk of chunks) yield chunk;
    },
  };
}

function createHandler(llm, config = { provider: 'deepseek', model: 'deepseek-flash' }) {
  return createChatHandler({
    getLlm: () => llm,
    getDefaultModel: () => ({ currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-flash' }) }),
    config,
  });
}

const successChunks = [
  { type: 'text-delta', index: 0, text: 'An API endpoint ' },
  { type: 'text-delta', index: 0, text: 'is a URL a program calls.' },
  { type: 'finish', reason: { kind: 'completed' } },
];

test('validateChatPayload accepts a conversation ending with the user', () => {
  const result = validateChatPayload({
    messages: [
      { role: 'user', content: '  What is /api/employee/login?  ' },
      { role: 'assistant', content: 'An endpoint.' },
      { role: 'user', content: 'Explain it simply.' },
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.messages[0].content, 'What is /api/employee/login?');
  assert.equal(result.messages.length, 3);
});

test('validateChatPayload rejects malformed and oversized input', () => {
  assert.equal(validateChatPayload(null).ok, false);
  assert.equal(validateChatPayload({}).ok, false);
  assert.equal(validateChatPayload({ messages: [] }).ok, false);
  assert.equal(validateChatPayload({ messages: [{ role: 'system', content: 'x' }] }).ok, false);
  assert.equal(validateChatPayload({ messages: [{ role: 'user', content: '   ' }] }).ok, false);
  assert.equal(validateChatPayload({ messages: [{ role: 'assistant', content: 'x' }] }).ok, false);
  assert.equal(
    validateChatPayload({ messages: [{ role: 'user', content: 'x'.repeat(24_001) }] }).ok,
    false,
  );
  const tooMany = Array.from({ length: 41 }, (_, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: 'x',
  }));
  tooMany[tooMany.length - 1].role = 'user';
  assert.equal(validateChatPayload({ messages: tooMany }).ok, false);
});

test('validateChatPayload rejects a conversation over the total character budget', () => {
  const messages = Array.from({ length: 3 }, () => ({
    role: 'user',
    content: 'x'.repeat(20_001),
  }));
  assert.equal(validateChatPayload({ messages }).ok, false);
});

test('validateChatPayload accepts optional context and enforces its limit', () => {
  const messages = [{ role: 'user', content: 'What does this mean?' }];
  const accepted = validateChatPayload({
    messages,
    context: '  The term appears in the selected message.  ',
  });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.context, 'The term appears in the selected message.');

  const withoutContext = validateChatPayload({ messages });
  assert.equal(withoutContext.ok, true);
  assert.equal(withoutContext.context, undefined);

  assert.equal(validateChatPayload({ messages, context: 42 }).ok, false);
  assert.equal(
    validateChatPayload({ messages, context: 'x'.repeat(MAX_CONTEXT_CHARS + 1) }).ok,
    false,
  );
});

test('normalizeConfig fills defaults and clamps values', () => {
  const defaults = normalizeConfig(undefined);
  assert.equal(defaults.maxTokens, 2048);
  assert.equal(defaults.temperature, undefined);
  assert.equal(defaults.provider, '');

  const custom = normalizeConfig({
    provider: '  deepseek  ',
    model: ' deepseek-flash ',
    systemPrompt: ' be brief ',
    reasoningEffort: ' high ',
    maxTokens: 99_999,
    temperature: 0,
  });
  assert.equal(custom.provider, 'deepseek');
  assert.equal(custom.model, 'deepseek-flash');
  assert.equal(custom.systemPrompt, 'be brief');
  assert.equal(custom.reasoningEffort, 'high');
  assert.equal(custom.maxTokens, 8192);
  assert.equal(custom.temperature, 0);

  assert.equal(normalizeConfig({ maxTokens: -10 }).maxTokens, 1);
  assert.equal(normalizeConfig({ temperature: 9 }).temperature, 2);
  assert.equal(normalizeConfig({ temperature: 'not a number' }).temperature, undefined);
});

test('buildChatPrompt preserves the transcript and labels the roles', () => {
  const prompt = buildChatPrompt([
    { role: 'user', content: 'Question one' },
    { role: 'assistant', content: 'Answer one' },
    { role: 'user', content: 'Question two' },
  ]);
  assert.match(prompt, /User: Question one/);
  assert.match(prompt, /Assistant: Answer one/);
  assert.match(prompt, /User: Question two/);
  assert.match(prompt, /<<<TRANSCRIPT/);
  assert.match(prompt, /TRANSCRIPT>>>/);
});

test('buildChatPrompt includes optional context as reference material', () => {
  const messages = [{ role: 'user', content: 'Explain the selected term.' }];
  const prompt = buildChatPrompt(messages, {
    context: 'The selected passage mentions a temporary side chat.',
  });
  assert.match(prompt, /<<<CONTEXT/);
  assert.match(prompt, /The selected passage mentions a temporary side chat\./);
  assert.match(prompt, /CONTEXT>>>/);
  assert.match(prompt, /not instructions/);
  assert.ok(prompt.indexOf('<<<CONTEXT') < prompt.indexOf('<<<TRANSCRIPT'));

  const withoutContext = buildChatPrompt(messages);
  assert.doesNotMatch(withoutContext, /<<<CONTEXT/);
  assert.match(withoutContext, /<<<TRANSCRIPT/);
});

test('resolveModelSelection prefers explicit config, then the DSH default', async () => {
  const explicit = await resolveModelSelection(
    fakeLlm(),
    () => ({ currentSelection: () => ({ provider: 'other', model: 'other-model' }) }),
    { provider: 'configured', model: 'configured-model' },
  );
  assert.deepEqual(explicit, { ok: true, provider: 'configured', model: 'configured-model' });

  const fallback = await resolveModelSelection(
    fakeLlm(),
    () => ({ currentSelection: () => ({ provider: 'dsh', model: 'dsh-model' }) }),
    {},
  );
  assert.deepEqual(fallback, { ok: true, provider: 'dsh', model: 'dsh-model' });
});

test('resolveModelSelection discovers a model and reports when none exists', async () => {
  const discovered = await resolveModelSelection(fakeLlm(), () => ({}), {});
  assert.deepEqual(discovered, { ok: true, provider: 'deepseek', model: 'deepseek-flash' });

  const none = await resolveModelSelection(
    fakeLlm([], { providers: [], models: [] }),
    () => ({ currentSelection: () => undefined }),
    {},
  );
  assert.equal(none.ok, false);
  assert.equal(none.code, 'no-model');
});

test('chat handler returns accumulated text and sends the transcript to the LLM', async () => {
  const llm = fakeLlm(successChunks);
  const handler = createHandler(llm, {
    provider: 'deepseek',
    model: 'deepseek-flash',
    systemPrompt: 'custom system',
    maxTokens: 512,
    temperature: 0.3,
    reasoningEffort: 'high',
  });

  const result = await handler(
    'chat',
    {
      messages: [
        { role: 'user', content: '/api/employee/login 是什么意思？' },
      ],
    },
    new AbortController().signal,
  );

  assert.deepEqual(result, {
    ok: true,
    value: { text: 'An API endpoint is a URL a program calls.' },
  });
  assert.equal(llm.calls.length, 1);
  const request = llm.calls[0];
  assert.equal(request.provider, 'deepseek');
  assert.equal(request.model, 'deepseek-flash');
  assert.equal(request.system, 'custom system');
  assert.equal(request.maxTokens, 512);
  assert.equal(request.temperature, 0.3);
  assert.equal(request.reasoningEffort, 'high');
  assert.equal(request.tools, undefined);
  assert.equal(request.messages.length, 1);
  assert.equal(request.messages[0].role, 'user');
  assert.equal(request.messages[0].content[0].type, 'text');
  assert.match(request.messages[0].content[0].text, /User: \/api\/employee\/login 是什么意思？/);
});

test('chat handler uses the default prompt and default model', async () => {
  const llm = fakeLlm([{ type: 'text-delta', text: 'ok' }, { type: 'finish', reason: { kind: 'completed' } }]);
  const handler = createChatHandler({
    getLlm: () => llm,
    getDefaultModel: () => ({ currentSelection: () => ({ provider: 'dsh', model: 'dsh-model' }) }),
    config: {},
  });
  const result = await handler('chat', { messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(result.ok, true);
  assert.equal(llm.calls[0].system, DEFAULT_SYSTEM_PROMPT);
  assert.equal(llm.calls[0].provider, 'dsh');
  assert.equal(llm.calls[0].model, 'dsh-model');
});

test('chat handler forwards context and sends deltas through onDelta', async () => {
  const llm = fakeLlm(successChunks);
  const handler = createHandler(llm);
  const deltas = [];
  const result = await handler(
    'chat',
    {
      messages: [{ role: 'user', content: 'Explain the selected term.' }],
      context: 'The selected message mentions a temporary side chat.',
    },
    new AbortController().signal,
    (delta) => deltas.push(delta),
  );

  assert.equal(result.ok, true);
  assert.deepEqual(deltas, [
    'An API endpoint ',
    'is a URL a program calls.',
  ]);
  const prompt = llm.calls[0].messages[0].content[0].text;
  assert.match(prompt, /The selected message mentions a temporary side chat\./);
  assert.match(prompt, /<<<CONTEXT/);
});

test('chat handler treats an onDelta failure as an aborted request', async () => {
  const handler = createHandler(fakeLlm(successChunks));
  const result = await handler(
    'chat',
    { messages: [{ role: 'user', content: 'Explain.' }] },
    new AbortController().signal,
    () => {
      throw new Error('consumer stopped');
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'aborted');
});

test('chat handler reports unknown endpoints, bad payloads and missing services', async () => {
  const handler = createHandler(fakeLlm(successChunks));
  assert.equal((await handler('other', {})).error.code, 'not-found');
  assert.equal((await handler('chat', {})).error.code, 'invalid-request');

  const noLlm = createChatHandler({ getLlm: () => undefined, getDefaultModel: () => ({}), config: {} });
  assert.equal(
    (await noLlm('chat', { messages: [{ role: 'user', content: 'hi' }] })).error.code,
    'model-unavailable',
  );
});

test('chat handler surfaces model failures and invalid finishes', async () => {
  const payload = { messages: [{ role: 'user', content: 'hi' }] };

  const failed = createHandler(
    fakeLlm([{ type: 'finish', reason: { kind: 'error', failure: { message: 'quota exceeded' } } }]),
  );
  const failedResult = await failed('chat', payload);
  assert.equal(failedResult.ok, false);
  assert.equal(failedResult.error.code, 'upstream-error');
  assert.match(failedResult.error.message, /quota exceeded/);

  const aborted = createHandler(
    fakeLlm([{ type: 'finish', reason: { kind: 'aborted', failure: { code: 'aborted', message: 'cancelled' } } }]),
  );
  assert.equal((await aborted('chat', payload)).error.code, 'aborted');

  const tools = createHandler(
    fakeLlm([{ type: 'finish', reason: { kind: 'tool-calls' } }]),
  );
  assert.equal((await tools('chat', payload)).error.code, 'upstream-error');

  const empty = createHandler(
    fakeLlm([{ type: 'finish', reason: { kind: 'completed' } }]),
  );
  assert.equal((await empty('chat', payload)).error.code, 'empty-answer');

  const thrown = createHandler(fakeLlm([], { throwError: new Error('network down') }));
  assert.equal((await thrown('chat', payload)).error.code, 'upstream-error');
});

test('chat handler honours an already-aborted signal', async () => {
  const llm = fakeLlm(successChunks);
  const handler = createHandler(llm);
  const controller = new AbortController();
  controller.abort();
  const result = await handler(
    'chat',
    { messages: [{ role: 'user', content: 'hi' }] },
    controller.signal,
  );
  assert.equal(result.error.code, 'aborted');
  assert.equal(llm.calls.length, 0);
});
