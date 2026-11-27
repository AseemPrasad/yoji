import { describe, expect, it } from 'vitest';
import { agentModelList, agentModelNote, agentPickerId, choiceOf, type AgentModelOption, type AgentModelStatus } from './agentModels';
import { pickerGroups, providerOf, resolveModel, type CapyModelList } from './capyModels';

const status: AgentModelStatus = {
  active: { kind: 'anthropic', name: 'Anthropic', model: 'claude-sonnet-9' },
  providers: [
    { _id: 'o1', kind: 'openai', name: 'OpenAI', model: 'gpt-4.1', active: false },
    { _id: 'a1', kind: 'anthropic', name: 'Anthropic', model: 'claude-sonnet-9', active: true },
    { _id: 'r1', kind: 'openaiCompatible', name: 'OpenAI-compatible', model: 'anthropic/claude-sonnet-9', active: false, baseUrl: 'https://openrouter.ai/api/v1' },
  ],
  house: null,
};
const options: AgentModelOption[] = [
  { provider: 'a1', kind: 'anthropic', name: 'Anthropic', active: true, models: ['claude-opus-9', 'claude-sonnet-9', 'claude-opus-8'] },
  { provider: 'o1', kind: 'openai', name: 'OpenAI', active: false, models: ['gpt-5.2', 'gpt-4.1'] },
  { provider: 'r1', kind: 'openaiCompatible', name: 'OpenAI-compatible', baseUrl: 'https://openrouter.ai/api/v1', active: false, models: ['anthropic/claude-sonnet-9', 'llama3.3'] },
];

describe('yoji Agent model picker list', () => {
  it('offers the models each connected key lists, grouped by company, and maps each back to its key', () => {
    const built = agentModelList(status, options, { pick: null, missing: false })!;
    expect(built.list.items.map((m) => [m.id, m.billing])).toEqual([
      ['anthropic/claude-opus-8', 'Anthropic key'],
      ['anthropic/claude-opus-9', 'Anthropic key'],
      ['anthropic/claude-sonnet-9', 'Anthropic key'],
      ['openai/gpt-4.1', 'OpenAI key'],
      ['openai/gpt-5.2', 'OpenAI key'],
      ['openrouter/llama3.3', 'openrouter.ai server'],
    ]);
    // OpenRouter's anthropic/claude-sonnet-9 is the same id as the Anthropic key's, so the key listed first keeps it.
    expect(Object.entries(built.refs).map(([id, r]) => [id, r.provider, r.model])).toEqual([
      ['anthropic/claude-opus-9', 'a1', 'claude-opus-9'],
      ['anthropic/claude-sonnet-9', 'a1', 'claude-sonnet-9'],
      ['anthropic/claude-opus-8', 'a1', 'claude-opus-8'],
      ['openai/gpt-5.2', 'o1', 'gpt-5.2'],
      ['openai/gpt-4.1', 'o1', 'gpt-4.1'],
      ['openrouter/llama3.3', 'r1', 'llama3.3'],
    ]);
    expect(pickerGroups(built.list).map((g) => [g.label, g.models.map((m) => [m.name, m.older])])).toEqual([
      ['Anthropic', [['claude-opus-8', true], ['claude-opus-9', false], ['claude-sonnet-9', false]]],
      ['OpenAI', [['gpt-4.1', true], ['gpt-5.2', false]]],
      ['Openrouter', [['llama3.3', false]]],
    ]);
  });

  it('names the model in use with no pick, before the lists arrive, and the pick once made', () => {
    const before = agentModelList(status, null, { pick: null, missing: false })!;
    expect(before.value).toBeNull();
    expect(resolveModel({ chat: before.value, list: before.list }).choice).toEqual({ modelId: 'anthropic/claude-sonnet-9' });
    const picked = agentModelList(status, null, { pick: { provider: 'o1', kind: 'openai', name: 'OpenAI', model: 'gpt-5.2' }, missing: false })!;
    expect(picked.value).toEqual({ modelId: 'openai/gpt-5.2' });
    expect(picked.refs['openai/gpt-5.2']).toEqual({ provider: 'o1', model: 'gpt-5.2' });
    expect(resolveModel({ chat: picked.value, list: picked.list }).choice).toEqual({ modelId: 'openai/gpt-5.2' });
  });

  it('shows the model in use and says why when the pick’s key is gone; nothing to pick without a model', () => {
    const gone = { pick: { provider: 'x9', kind: 'openai', name: 'OpenAI', model: 'gpt-5.2' }, missing: true };
    const built = agentModelList(status, options, gone)!;
    expect(built.value).toBeNull();
    expect(agentModelNote(status, gone)).toBe('gpt-5.2’s OpenAI key was removed, so yoji Agent uses claude-sonnet-9 for now.');
    expect(agentModelNote(status, { pick: { provider: 'r9', kind: 'openaiCompatible', name: 'OpenAI-compatible', model: 'llama3.3' }, missing: true })).toBe('llama3.3’s server was removed, so yoji Agent uses claude-sonnet-9 for now.');
    expect(agentModelNote(status, { pick: { provider: 'brain', kind: 'house', name: 'Brain', model: 'house' }, missing: true })).toBe('Brain needs your agent sign-in again, so yoji Agent uses claude-sonnet-9 for now.');
    expect(agentModelNote(status, { pick: null, missing: false })).toBeNull();
    expect(agentModelList({ active: null, providers: [], house: null }, [], { pick: null, missing: false })).toBeNull();
  });

  it('gives local and hosted OpenAI-compatible servers a company of their own', () => {
    expect(agentPickerId('openaiCompatible', 'llama3.3', 'http://localhost:11434/v1')).toBe('local/llama3.3');
    expect(agentPickerId('openaiCompatible', 'qwen', 'http://127.0.0.1:1234/v1')).toBe('local/qwen');
    expect(agentPickerId('openaiCompatible', 'meta/llama', 'https://openrouter.ai/api/v1')).toBe('meta/llama');
    const routed = agentModelList(status, [{ provider: 'r1', kind: 'openaiCompatible', name: 'OpenAI-compatible', baseUrl: 'https://openrouter.ai/api/v1', active: false, models: ['google/gemini-3-pro'] }], null)!;
    expect(routed.list.items.find((m) => m.id === 'google/gemini-3-pro')).toMatchObject({ id: 'google/gemini-3-pro', name: 'gemini-3-pro', billing: 'openrouter.ai server' });
    expect(agentPickerId('house', 'sonnet')).toBe('house/sonnet');
    expect(agentPickerId('house', 'anthropic/claude-sonnet-5.5')).toBe('anthropic/claude-sonnet-5.5');
  });

  // The guard: Settings › Chats and a new chat's picker list yoji's own models, and the composer lists Capy's catalog.
  // Every model both list must read as the same row, with the catalog's id (so the same company, mark and group) and
  // name, whichever spelling the provider uses; a model the catalog lacks keeps its provider's name.
  const catalog: CapyModelList = {
    items: [
      { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5', billing: 'Claude plan', route: 'member_seat', reasoningModes: ['low', 'medium', 'high'], fast: false, pro: false, ultrafast: false },
      { id: 'anthropic/claude-sonnet-5-5', name: 'Claude Sonnet 5.5', billing: 'Claude plan', route: 'member_seat', reasoningModes: ['low', 'medium', 'high'], fast: false, pro: false, ultrafast: false },
      { id: 'google/gemini-3.8-flash', name: 'Gemini 3.8 Flash', billing: 'Google key', route: 'member_credential', reasoningModes: ['low'], fast: false, pro: false, ultrafast: false },
    ],
    default: { modelId: 'anthropic/claude-opus-5-5', source: 'settings' },
  };
  const houseStatus: AgentModelStatus = { active: { kind: 'house', name: 'Brain', model: 'anthropic/claude-sonnet-5.5' }, providers: [], house: { id: 'brain', name: 'Brain', model: 'anthropic/claude-sonnet-5.5' }, labels: { 'anthropic/claude-sonnet-5.5': 'Claude Sonnet 5.5', 'anthropic/claude-opus-5.5': 'Claude Opus 5.5', 'google/gemini-3.8-flash': 'Gemini 3.8 Flash', 'openai/gpt-6-astra': 'GPT-6 Astra' } };
  const house: AgentModelOption = { provider: 'brain', kind: 'house', name: 'Brain', active: true, models: ['anthropic/claude-sonnet-5.5', 'google/gemini-3.8-flash', 'anthropic/claude-opus-5.5', 'openai/gpt-6-astra'], labels: houseStatus.labels };

  it('draws every model the composer’s catalog also lists exactly as the composer does', () => {
    const built = agentModelList(houseStatus, [house], { pick: { provider: 'brain', kind: 'house', name: 'Brain', model: 'anthropic/claude-opus-5.5' }, missing: false }, catalog)!;
    const composer = new Map(pickerGroups(catalog).flatMap((g) => g.models.map((m) => [m.id, [g.provider, g.label, m.name]])));
    const settings = pickerGroups(built.list).flatMap((g) => g.models.map((m) => [m.id, [g.provider, g.label, m.name]] as const));
    for (const [id, row] of settings) if (composer.has(id)) expect(row, id).toEqual(composer.get(id));
    expect(settings.map(([id, [provider, , name]]) => [id, provider, name])).toEqual([
      ['anthropic/claude-opus-5-5', 'anthropic', 'Claude Opus 5.5'],
      ['anthropic/claude-sonnet-5-5', 'anthropic', 'Claude Sonnet 5.5'],
      ['google/gemini-3.8-flash', 'google', 'Gemini 3.8 Flash'],
      ['openai/gpt-6-astra', 'openai', 'GPT-6 Astra'],
    ]);
    expect(settings.some(([id]) => providerOf(id) === 'house')).toBe(false);
    expect(built.value).toEqual({ modelId: 'anthropic/claude-opus-5-5' });
    expect(built.refs['anthropic/claude-opus-5-5']).toEqual({ provider: 'brain', model: 'anthropic/claude-opus-5.5' });
    expect(built.list.default.modelId).toBe('anthropic/claude-sonnet-5-5');
    expect(choiceOf(built.refs, { provider: 'brain', model: 'anthropic/claude-opus-5.5' })).toEqual({ modelId: 'anthropic/claude-opus-5-5' });
  });

  it('keeps the providers’ own names and the same companies until the catalog arrives', () => {
    const built = agentModelList(houseStatus, [house], null)!;
    expect(built.list.items.map((m) => [m.id, m.name])).toEqual([
      ['anthropic/claude-opus-5.5', 'Claude Opus 5.5'],
      ['anthropic/claude-sonnet-5.5', 'Claude Sonnet 5.5'],
      ['google/gemini-3.8-flash', 'Gemini 3.8 Flash'],
      ['openai/gpt-6-astra', 'GPT-6 Astra'],
    ]);
  });
});
