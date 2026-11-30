// Model providers for task drafts, Captain summaries and yoji Agent: the user's own Anthropic or OpenAI key, or any
// OpenAI-compatible server (Ollama, LM Studio, OpenRouter). Each adapter turns one list of chat turns into one reply.
// The private overlay's model is a provider too, but it runs on the agent connection's token (convex/ai.ts generate).
// A turn's images and PDFs (a plain chat's) go in each API's own format: base64 blocks for Anthropic, data URLs for OpenAI.
import { fetchText, MB } from '../net';
import { ProviderError } from './shared';
import type { ReasoningMode } from '../../src/shared/capyModels';

export type ModelKind = 'anthropic' | 'openai' | 'openaiCompatible';
/** An image or PDF going to the model with its turn (a plain chat's, src/shared/chatFiles.ts), its bytes as base64. */
export interface TurnFile { type: string; name: string; data: string }
export interface ChatTurn { role: 'system' | 'user' | 'assistant'; content: string; files?: TurnFile[] }
/** `effort`: the reasoning effort a plain chat picked, in Capy's names; each provider gets its own field for it (generate). */
export interface GenerateOptions { effort?: ReasoningMode; maxTokens?: number }
/** `claude`: a Claude model wrote it, so a task draft can say so. `cost` in USD when the provider reports it. */
export interface Generated { text: string | null; claude: boolean; finish: string | null; cost: number | null }
export interface ModelEndpoint { kind: ModelKind; apiKey: string; baseUrl?: string; model: string }

export const KIND_NAMES: Record<ModelKind, string> = { anthropic: 'Anthropic', openai: 'OpenAI', openaiCompatible: 'OpenAI-compatible' };

const ANTHROPIC = 'https://api.anthropic.com/v1';
const OPENAI = 'https://api.openai.com/v1';
const MAX_TOKENS = 4096;
/** Room for a reply that thinks first: thinking counts toward the output limit. */
const THINKING_TOKENS = 16_384;

/** An OpenAI-compatible base URL as typed (https, or http for a local server: see urlRefusal; no trailing slash), or null when it isn't one. */
export function cleanBaseUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

function headers(e: Pick<ModelEndpoint, 'kind' | 'apiKey'>): Record<string, string> {
  if (e.kind === 'anthropic') return { 'x-api-key': e.apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
  return { 'content-type': 'application/json', ...(e.apiKey ? { authorization: `Bearer ${e.apiKey}` } : {}) };
}

const root = (e: Pick<ModelEndpoint, 'kind' | 'baseUrl'>): string => (e.kind === 'anthropic' ? ANTHROPIC : e.kind === 'openai' ? OPENAI : e.baseUrl ?? '');

const REPLY_MS = 120_000;
/** A reply at High effort or above can think for minutes, inside Convex's ten-minute action limit. */
const DEEP_REPLY_MS = 480_000;

/**
 * A reply can take a while to write, so a request has two minutes (eight at High effort and above); listing models gets `timeoutMs` instead. An error
 * from Anthropic or OpenAI keeps their message; one from a server at a user's URL says only its status.
 */
async function send<T>(e: Pick<ModelEndpoint, 'kind' | 'apiKey' | 'baseUrl'>, path: string, body?: unknown, timeoutMs = REPLY_MS): Promise<T> {
  const name = KIND_NAMES[e.kind];
  const init = body === undefined ? { headers: headers(e) } : { method: 'POST', headers: headers(e), body: JSON.stringify(body) };
  const { res, text } = await fetchText(`${root(e)}${path}`, init, { name, timeoutMs, maxBytes: 4 * MB, userUrl: e.kind === 'openaiCompatible' });
  if (!res.ok) {
    let message = '';
    if (e.kind !== 'openaiCompatible') {
      message = text.slice(0, 200);
      try {
        const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
        message = (typeof j.error === 'string' ? j.error : j.error?.message) ?? j.message ?? message;
      } catch { /* not JSON */ }
    }
    const what = res.status === 401 || res.status === 403 ? 'refused the key' : `answered ${res.status}`;
    throw new ProviderError(`${name} ${what}${message ? `: ${message}` : ''}`, res.status, undefined, Number(res.headers.get('retry-after')) || undefined);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderError(`${name} sent an unreadable reply`, 502);
  }
}

/** Turns with their files as a line of text instead, for a model that reads text only. */
export const textOnly = (messages: ChatTurn[], kinds: (f: TurnFile) => boolean = () => true): ChatTurn[] =>
  messages.map(({ files, ...m }) => {
    const kept = files?.filter((f) => !kinds(f)) ?? [], gone = files?.filter(kinds) ?? [];
    const note = gone.length ? `(Attached ${gone.map((f) => f.name).join(', ')}, which this model can’t read.)` : '';
    return { ...m, content: [m.content, note].filter(Boolean).join('\n\n'), ...(kept.length ? { files: kept } : {}) };
  });

const dataUrl = (f: TurnFile) => `data:${f.type};base64,${f.data}`;
const isPdf = (f: TurnFile) => f.type === 'application/pdf';

type AnthropicBlock = { type: 'text'; text: string } | { type: 'image' | 'document'; source: { type: 'base64'; media_type: string; data: string } };
const blocks = (c: string | AnthropicBlock[]): AnthropicBlock[] => (typeof c === 'string' ? (c ? [{ type: 'text', text: c }] : []) : c);

/** A turn as Anthropic's content: its text, or with files its images and PDFs as base64 blocks ahead of the text. */
const anthropicContent = (m: ChatTurn): string | AnthropicBlock[] =>
  m.files?.length ? [...m.files.map((f): AnthropicBlock => ({ type: isPdf(f) ? 'document' : 'image', source: { type: 'base64', media_type: f.type, data: f.data } })), ...blocks(m.content)] : m.content;

/** Anthropic takes the system prompt apart and wants user and assistant turns to alternate, starting with the user. */
function anthropicTurns(messages: ChatTurn[]): { system: string; turns: { role: 'user' | 'assistant'; content: string | AnthropicBlock[] }[] } {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns: { role: 'user' | 'assistant'; content: string | AnthropicBlock[] }[] = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    const last = turns[turns.length - 1], content = anthropicContent(m);
    if (last?.role !== m.role) turns.push({ role: m.role, content });
    else if (typeof last.content === 'string' && typeof content === 'string') last.content += `\n\n${content}`;
    else last.content = [...blocks(last.content), ...blocks(content)];
  }
  if (turns[0]?.role !== 'user') turns.unshift({ role: 'user', content: '(start)' });
  return { system, turns };
}

/** A turn as OpenAI's Responses input: its text, or with files its images and PDFs as data URLs ahead of the text. */
const openaiContent = (m: ChatTurn) =>
  m.files?.length
    ? [...m.files.map((f) => (isPdf(f) ? { type: 'input_file', filename: f.name, file_data: dataUrl(f) } : { type: 'input_image', image_url: dataUrl(f) })), ...(m.content ? [{ type: 'input_text', text: m.content }] : [])]
    : m.content;

/** A turn as Chat Completions takes it: images as image_url parts; a PDF, which that API has no part for, is named in the text. */
function compatTurn(turn: ChatTurn) {
  const [m] = textOnly([turn], isPdf);
  return m.files?.length ? { role: m.role, content: [...(m.content ? [{ type: 'text', text: m.content }] : []), ...m.files.map((f) => ({ type: 'image_url', image_url: { url: dataUrl(f) } }))] } : { role: m.role, content: m.content };
}

/** Reasoning models take an effort; others refuse the field. Only for a request that picked none. */
const reasons = (model: string) => /^(o\d|gpt-5)/.test(model);

/**
 * An effort in the provider's own words. Anthropic's output_config.effort takes low to max, so the levels below low run
 * at low; OpenAI's reasoning.effort and reasoning_effort take Capy's names, with none for instant.
 */
export function providerEffort(kind: ModelKind, effort: ReasoningMode): string {
  if (kind === 'anthropic') return effort === 'none' || effort === 'instant' || effort === 'minimal' ? 'low' : effort;
  return effort === 'instant' ? 'none' : effort;
}

const deep = (effort: ReasoningMode | undefined) => effort === 'high' || effort === 'xhigh' || effort === 'max';

export async function generate(e: ModelEndpoint, messages: ChatTurn[], o: GenerateOptions = {}): Promise<Generated> {
  const effort = o.effort && providerEffort(e.kind, o.effort);
  const maxTokens = effort ? Math.max(o.maxTokens ?? MAX_TOKENS, THINKING_TOKENS) : o.maxTokens ?? MAX_TOKENS;
  const timeout = deep(o.effort) ? DEEP_REPLY_MS : REPLY_MS;
  if (e.kind === 'anthropic') {
    const { system, turns } = anthropicTurns(messages);
    const thinking = effort === 'xhigh' || effort === 'max' ? { thinking: { type: 'adaptive' } } : {};
    const r = await send<{ content?: { type: string; text?: string }[]; stop_reason?: string | null }>(e, '/messages', { model: e.model, max_tokens: maxTokens, ...(system ? { system } : {}), messages: turns, ...(effort ? { output_config: { effort }, ...thinking } : {}) }, timeout);
    const text = (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
    return { text: text || null, claude: true, finish: r.stop_reason ?? null, cost: null };
  }
  if (e.kind === 'openai') {
    const instructions = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const r = await send<{ status?: string; incomplete_details?: { reason?: string } | null; output?: { type: string; content?: { type: string; text?: string }[] }[] }>(e, '/responses', {
      model: e.model,
      ...(instructions ? { instructions } : {}),
      input: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: openaiContent(m) })),
      max_output_tokens: maxTokens,
      ...(effort ? { reasoning: { effort } } : reasons(e.model) ? { reasoning: { effort: 'low' } } : {}),
      store: false,
    }, timeout);
    const text = (r.output ?? []).filter((x) => x.type === 'message').flatMap((x) => x.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text ?? '').join('');
    return { text: text || null, claude: false, finish: r.incomplete_details?.reason ?? r.status ?? null, cost: null };
  }
  const r = await send<{ choices?: { message?: { content?: string | null }; finish_reason?: string | null }[]; usage?: { cost?: number } }>(e, '/chat/completions', { model: e.model, messages: messages.map(compatTurn), max_tokens: maxTokens, ...(effort ? { reasoning_effort: effort } : {}) }, timeout);
  const choice = r.choices?.[0];
  return { text: choice?.message?.content || null, claude: /claude/i.test(e.model), finish: choice?.finish_reason ?? null, cost: typeof r.usage?.cost === 'number' ? r.usage.cost : null };
}

/** The models the key can use, newest first as the provider lists them. Also proves the key and the URL work. */
export async function listModels(e: Pick<ModelEndpoint, 'kind' | 'apiKey' | 'baseUrl'>): Promise<string[]> {
  const r = await send<{ data?: { id?: string }[] }>(e, e.kind === 'anthropic' ? '/models?limit=100' : '/models', undefined, 20_000);
  const ids = (r.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string' && !!id);
  return e.kind === 'openai' ? ids.filter((id) => /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|transcribe|tts|image|search)/.test(id)) : ids;
}

/** The model a new connection starts on: a Sonnet or a mainstream GPT when the list has one, else the first listed. */
export function suggestModel(kind: ModelKind, models: string[]): string | null {
  const like = kind === 'anthropic' ? /sonnet/ : kind === 'openai' ? /^gpt-\d(\.\d)?$/ : null;
  return (like && models.find((m) => like.test(m))) || models[0] || null;
}
