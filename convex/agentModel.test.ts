// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './_generated/api';
import schema from './schema';
import { canvasAgent } from './canvasAgent.fixture';
import { sealedBefore } from './sealed.fixture';
import { CANVAS, CANVAS_NAME } from '../src/shared/canvasAgent';

// The model new chats start on (models.agentModel, Settings › Chats), a chat's own pick from its composer
// (agentChats.model), and the background model drafts run on: kept on the deployment, and dropped back to the next
// level while a pick's key is gone.

const overlay = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('@private/convex', () => ({ default: { model: { id: 'brain', name: 'Brain', model: 'house', generate: async (token: string) => (overlay.calls.push(token), { text: '{"reply": "From the brain."}', claude: true, finish: 'stop', cost: null }) } } }));

const modules = import.meta.glob('./**/*.ts');
const ENC = btoa(String.fromCharCode(...new Uint8Array(32).fill(5)));

type Call = { url: string; body: any };
let calls: Call[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  calls = [];
  overlay.calls = [];
  vi.stubEnv('YOJI_ENCRYPTION_KEY', ENC);
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const c = { url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    if (c.url === 'https://api.anthropic.com/v1/models?limit=100') return json({ data: [{ id: 'claude-opus-9' }, { id: 'claude-sonnet-9' }] });
    if (c.url === 'https://api.anthropic.com/v1/messages') return json({ content: [{ type: 'text', text: '{"reply": "Hi from Claude.", "title": "Call the printer", "notes": ""}' }], stop_reason: 'end_turn' });
    if (c.url === 'https://api.openai.com/v1/models') return json({ data: [{ id: 'gpt-5.2' }, { id: 'gpt-4.1' }] });
    if (c.url === 'https://api.openai.com/v1/responses') return json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"reply": "Hi from GPT."}' }] }] });
    if (c.url.startsWith('http://localhost')) return json({ error: 'down' }, 503);
    return json({}, 404);
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function setup() {
  const t = convexTest(schema, modules);
  await t.mutation(api.data.init, {});
  const openai = await t.action(api.models.connect, { kind: 'openai', apiKey: 'sk-o', model: 'gpt-4.1' });
  const claude = await t.action(api.models.connect, { kind: 'anthropic', apiKey: 'sk-ant', model: 'claude-sonnet-9' });
  calls = [];
  return { t, openai: openai as string, claude: claude as string };
}

async function ask(t: ReturnType<typeof convexTest>, text: string, more: { chatId?: string; model?: { provider: string; model: string } } = {}) {
  vi.useFakeTimers();
  const sent = await t.mutation(api.agent.send, { text, today: '2026-11-20', timezone: 'America/New_York', ...more });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  vi.useRealTimers();
  return (await t.query(api.agent.messages, { chatId: sent.chatId })).find((m) => m._id === sent.messageId)!;
}

const sentTo = () => calls.filter((c) => !c.url.includes('/models')).map((c) => [c.url, c.body?.model]);

describe('yoji Agent model', () => {
  it('follows the model in use until one is picked, then runs yoji Agent and drafts on the pick until a background model is picked', async () => {
    const { t, openai } = await setup();
    expect(await t.query(api.models.agentModel, {})).toEqual({ pick: null, missing: false });
    expect(await ask(t, 'hello')).toMatchObject({ status: 'done', text: 'Hi from Claude.' });
    expect(sentTo()).toEqual([['https://api.anthropic.com/v1/messages', 'claude-sonnet-9']]);

    await t.mutation(api.models.setAgentModel, { provider: openai, model: ' gpt-5.2 ' });
    expect(await t.query(api.models.agentModel, {})).toEqual({ pick: { provider: openai, kind: 'openai', name: 'OpenAI', model: 'gpt-5.2' }, missing: false });
    calls = [];
    expect(await ask(t, 'hello again')).toMatchObject({ status: 'done', text: 'Hi from GPT.' });
    expect(sentTo()).toEqual([['https://api.openai.com/v1/responses', 'gpt-5.2']]);

    calls = [];
    await t.action(api.ai.draftFromText, { text: 'Call the printer', docTitle: 'Launch', today: '2026-11-20' });
    expect(sentTo()).toEqual([['https://api.openai.com/v1/responses', 'gpt-5.2']]);

    calls = [];
    expect(await ask(t, 'and once more')).toMatchObject({ text: 'Hi from GPT.' });
    expect((await t.query(api.models.status, {})).active).toEqual({ kind: 'anthropic', name: 'Anthropic', model: 'claude-sonnet-9' });
    expect(await t.query(api.prefs.get, {})).not.toHaveProperty('agentModel');
  });

  it('keeps the model a chat started on, while new chats follow the default', async () => {
    const { t, openai } = await setup();
    const first = await ask(t, 'on gpt', { model: { provider: openai, model: 'gpt-5.2' } });
    expect(first).toMatchObject({ text: 'Hi from GPT.' });
    expect(sentTo()).toEqual([['https://api.openai.com/v1/responses', 'gpt-5.2']]);
    expect((await t.query(api.agent.chats, {}))[0]).toMatchObject({ model: { provider: openai, model: 'gpt-5.2' } });

    calls = [];
    expect(await ask(t, 'a fresh chat')).toMatchObject({ text: 'Hi from Claude.' });
    expect(sentTo()).toEqual([['https://api.anthropic.com/v1/messages', 'claude-sonnet-9']]);

    calls = [];
    expect(await ask(t, 'still gpt?', { chatId: first.chatId })).toMatchObject({ text: 'Hi from GPT.' });
    await expect(ask(t, 'on nothing', { model: { provider: 'nonsense', model: 'x' } })).rejects.toThrow('That model isn’t connected any more');
  });

  it('falls back to the model in use when the pick’s key is removed, says so, and clears back to following', async () => {
    const { t, openai } = await setup();
    await t.mutation(api.models.setAgentModel, { provider: openai, model: 'gpt-5.2' });
    await t.mutation(api.models.remove, { id: openai as never });
    expect(await t.query(api.models.agentModel, {})).toEqual({ pick: { provider: openai, kind: 'openai', name: 'OpenAI', model: 'gpt-5.2' }, missing: true });
    expect(await ask(t, 'still there?')).toMatchObject({ status: 'done', text: 'Hi from Claude.' });
    expect(sentTo()).toEqual([['https://api.anthropic.com/v1/messages', 'claude-sonnet-9']]);

    await expect(t.mutation(api.models.setAgentModel, { provider: openai, model: 'gpt-5.2' })).rejects.toThrow('That model isn’t connected any more');
    await expect(t.mutation(api.models.setAgentModel, { provider: 'nonsense', model: 'x' })).rejects.toThrow('That model isn’t connected any more');
    await expect(t.mutation(api.models.setAgentModel, { provider: 'brain' })).rejects.toThrow('Brain needs the agent’s sign-in in Settings → Integrations');
    await t.mutation(api.models.setAgentModel, {});
    expect(await t.query(api.models.agentModel, {})).toEqual({ pick: null, missing: false });
  });

  it('runs on the house model when picked, and back on the model in use when the agent signs out', async () => {
    const { t } = await setup();
    const accessToken = await sealedBefore('agent-token');
    const conn = await t.run((ctx) => ctx.db.insert('connections', { provider: CANVAS, agent: canvasAgent(), accountId: 'u1', label: CANVAS_NAME, status: 'active', accessToken, createdAt: 1 }));
    await t.mutation(api.models.setAgentModel, { provider: 'brain', model: 'ignored' });
    expect(await t.query(api.models.agentModel, {})).toEqual({ pick: { provider: 'brain', kind: 'house', name: 'Brain', model: 'house' }, missing: false });
    expect(await ask(t, 'hi brain')).toMatchObject({ text: 'From the brain.' });
    expect(overlay.calls).toEqual(['agent-token']);
    expect(sentTo()).toEqual([]);
    await t.run((ctx) => ctx.db.patch(conn, { signedOut: true }));
    expect((await t.query(api.models.agentModel, {})).missing).toBe(true);
    expect(await ask(t, 'and now?')).toMatchObject({ text: 'Hi from Claude.' });
  });

  it('lists every connected key’s models, the one in use first; a provider that fails still offers its model', async () => {
    vi.stubEnv('YOJI_ALLOW_PRIVATE_URLS', '1');
    const { t, openai, claude } = await setup();
    const ollama = await t.run((ctx) => ctx.db.insert('modelProviders', { kind: 'openaiCompatible', baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'llama3.3', active: false, createdAt: 3 }));
    expect(await t.action(api.models.agentOptions, {})).toEqual([
      { provider: claude, kind: 'anthropic', name: 'Anthropic', active: true, models: ['claude-opus-9', 'claude-sonnet-9'] },
      { provider: openai, kind: 'openai', name: 'OpenAI', active: false, models: ['gpt-5.2', 'gpt-4.1'] },
      { provider: ollama, kind: 'openaiCompatible', name: 'OpenAI-compatible', baseUrl: 'http://localhost:11434/v1', active: false, models: ['llama3.3'], error: expect.stringContaining('OpenAI-compatible answered 503') },
    ]);
  });
});

describe('Plain chats', () => {
  async function plainAsk(t: ReturnType<typeof convexTest>, text: string, more: { chatId?: string; model?: { provider: string; model: string } } = {}) {
    vi.useFakeTimers();
    const sent = await t.mutation(api.plainChats.send, { text, today: '2026-11-20', timezone: 'America/New_York', ...more });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
    return { sent, reply: (await t.query(api.agent.messages, { chatId: sent.chatId })).find((m) => m._id === sent.messageId)! };
  }

  it('asks the model the new chat picked, with no tools and nothing from yoji, and keeps out of yoji Agent’s chats', async () => {
    const { t, openai } = await setup();
    const { sent, reply } = await plainAsk(t, 'What rhymes with orange?', { model: { provider: openai, model: 'gpt-5.2' } });
    expect(reply).toMatchObject({ status: 'done' });
    const asked = calls.filter((c) => !c.url.includes('/models'));
    expect(asked.map((c) => [c.url, c.body?.model])).toEqual([['https://api.openai.com/v1/responses', 'gpt-5.2']]);
    expect(asked[0].body.tools ?? []).toEqual([]);
    expect(JSON.stringify(asked[0].body)).toContain('This is a plain chat');
    expect(await t.query(api.plainChats.list, {})).toMatchObject([{ _id: sent.chatId, title: 'What rhymes with orange?', working: false, model: { provider: openai, model: 'gpt-5.2' } }]);
    expect((await t.query(api.agent.chats, {})).map((c) => c._id)).not.toContain(sent.chatId);
    await expect(t.mutation(api.agent.send, { chatId: sent.chatId, text: 'hi', today: '2026-11-20', timezone: 'America/New_York' })).rejects.toThrow('plain chat');

    calls = [];
    const again = await plainAsk(t, 'And with purple?', { chatId: sent.chatId });
    expect(again.sent.chatId).toBe(sent.chatId);
    const second = calls.filter((c) => !c.url.includes('/models'));
    expect(second.map((c) => c.body?.model)).toEqual(['gpt-5.2']);
    expect(JSON.stringify(second[0].body)).toContain('What rhymes with orange?');
  });

  it('starts on Settings › Chats’ default without a pick, and answers a resend with the same turn', async () => {
    const { t } = await setup();
    const first = await plainAsk(t, 'hello', { });
    expect(calls.filter((c) => !c.url.includes('/models')).map((c) => c.body?.model)).toEqual(['claude-sonnet-9']);
    vi.useFakeTimers();
    const a = await t.mutation(api.plainChats.send, { text: 'once', today: '2026-11-20', timezone: 'UTC', requestId: 'r1', chatId: first.sent.chatId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const b = await t.mutation(api.plainChats.send, { text: 'once', today: '2026-11-20', timezone: 'UTC', requestId: 'r1', chatId: first.sent.chatId });
    vi.useRealTimers();
    expect(b).toEqual(a);
    await expect(t.mutation(api.plainChats.send, { text: '   ', today: '2026-11-20', timezone: 'UTC' })).rejects.toThrow('Type a message');
  });
});

