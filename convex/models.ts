// Settings › Chats: the model behind task drafts, Captain summaries and yoji Agent. A user connects their own
// Anthropic or OpenAI key, or an OpenAI-compatible server; keys are sealed under YOJI_ENCRYPTION_KEY (convex/tokens.ts)
// and never leave internal functions. With no connected model active, a deployment with the overlay's model
// (convex/overlay.ts, the house model) and an agent connection uses that on the connection's token.
import { ConvexError, v, type ObjectType } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from './_generated/server';
import { userAction, userMutation, userQuery } from './lib';
import { cleanBaseUrl, KIND_NAMES, listModels, suggestModel, type ModelEndpoint } from './providers/models';
import { convexOverlay } from './overlay';
import { ProviderError } from './providers/shared';
import { maskUrl, urlRefusal } from './net';
import { bindRow, openToken, openUrl, sealInput, sealUrl } from './tokens';
import { CANVAS } from '../src/shared/canvasAgent';

export const modelKind = v.union(v.literal('anthropic'), v.literal('openai'), v.literal('openaiCompatible'));

/** One connected model provider. At most one row is active; none active means the house model when the agent is connected. */
export const modelProviderFields = {
  kind: modelKind,
  /** The base URL of an OpenAI-compatible server, e.g. http://localhost:11434/v1; its masked copy when it carries a key (tokens.ts sealUrl). */
  baseUrl: v.optional(v.string()),
  /** The base URL sealed, when it carries a key; rows from before sealing keep it plain in baseUrl. */
  sealedBaseUrl: v.optional(v.string()),
  /** Sealed (tokens.ts); empty for an OpenAI-compatible server without a key. */
  apiKey: v.string(),
  model: v.string(),
  active: v.boolean(),
  createdAt: v.number(),
};

type Row = Doc<'modelProviders'>;

/** What the apps see of a provider: never the key, and its base URL masked (maskUrl). */
const shown = (p: Row) => ({ _id: p._id, kind: p.kind, name: KIND_NAMES[p.kind], model: p.model, active: p.active, hasKey: !!p.apiKey, ...(p.baseUrl ? { baseUrl: shownUrl(p) } : {}) });

/** A base URL as the apps see it: a sealed one's masked copy as stored, a plain one masked. */
const shownUrl = (p: Pick<Row, 'baseUrl' | 'sealedBaseUrl'>): string => (p.sealedBaseUrl ? p.baseUrl ?? '' : maskUrl(p.baseUrl ?? ''));

/** The kind the apps see for the overlay's model, whatever this deployment names it. */
export const HOUSE = 'house';

/** The overlay's model while its agent connection is signed in, else null. */
async function houseModel(ctx: QueryCtx) {
  const m = convexOverlay.model;
  if (!m) return null;
  const c = await ctx.db.query('connections').withIndex('by_provider', (q) => q.eq('provider', CANVAS)).first();
  return c && !c.signedOut ? m : null;
}

/** The house model's own choices (Claude Sonnet, Opus and Haiku, say), or just its one model. */
const houseModels = (): { id: string; label: string; alias?: string }[] => convexOverlay.model ? convexOverlay.model.models ?? [{ id: convexOverlay.model.model, label: convexOverlay.model.model }] : [];
/** The house choice a saved model names, by its id or an older alias of it, else the house model's own. */
const houseChoice = (model: string | undefined): string => houseModels().find((m) => m.id === model || (!!m.alias && m.alias === model))?.id ?? convexOverlay.model!.model;
/** The picker's names for the house model's choices, only when it lists its own. */
const houseLabels = (): { labels: Record<string, string> } | Record<string, never> => convexOverlay.model?.models ? { labels: Object.fromEntries(convexOverlay.model.models.map((m) => [m.id, m.label])) } : {};

const activeRow = (ctx: QueryCtx) => ctx.db.query('modelProviders').withIndex('by_active', (q) => q.eq('active', true)).first();

/**
 * Which model answers, for Settings › Chats and the pickers. `active` is null when nothing can answer;
 * `house` names the overlay's model while it can answer (its `kind` is 'house' for the apps).
 */
export const status = userQuery({
  args: {},
  handler: async (ctx) => {
    const [rows, house, on] = await Promise.all([ctx.db.query('modelProviders').collect(), houseModel(ctx), activeRow(ctx)]);
    const active = on ? { kind: on.kind as string, name: KIND_NAMES[on.kind], model: on.model } : house ? { kind: HOUSE, name: house.name, model: house.model } : null;
    return { active, providers: rows.map(shown), house: house && { id: house.id, name: house.name, model: house.model }, ...(house ? houseLabels() : {}) };
  },
});

/**
 * Settings › Chats, kept as a `prefs` row so it holds across devices. `agentModel` is the model new chats start on: a
 * connected provider's id, or the house model's, and the model on it; with none, chats run on the model in use. A
 * chat's own pick (agentChats.model) wins over it for that chat, and task drafts and Captain summaries run on it too.
 */
const AGENT_MODEL = 'agentModel';
export type AgentPick = { provider: string; kind: Row['kind'] | typeof HOUSE; model: string };

function readPick(value: string | undefined): AgentPick | null {
  try {
    const p = JSON.parse(value ?? 'null') as Partial<AgentPick> | null;
    if (p && typeof p.provider === 'string' && typeof p.kind === 'string' && typeof p.model === 'string') return p as AgentPick;
  } catch { /* unreadable: follows the model in use */ }
  return null;
}

const prefRow = (ctx: QueryCtx, name: string) => ctx.db.query('prefs').withIndex('by_name', (q) => q.eq('name', name)).unique();

async function agentPickRow(ctx: QueryCtx) {
  const row = await prefRow(ctx, AGENT_MODEL);
  return { row, pick: readPick(row?.value) };
}

/** Where the pick runs: its provider row, or the house model; null when its key was removed or the agent is signed out. */
async function pickTarget(ctx: QueryCtx, pick: AgentPick): Promise<Row | typeof HOUSE | null> {
  if (pick.provider === convexOverlay.model?.id) return (await houseModel(ctx)) ? HOUSE : null;
  const id = ctx.db.normalizeId('modelProviders', pick.provider);
  return (id && (await ctx.db.get(id))) || null;
}

/** A pick as the apps show it, and `missing` when its key was removed or the agent's sign-in is gone. */
async function shownPick(ctx: QueryCtx, pick: AgentPick | null) {
  if (!pick) return { pick: null, missing: false };
  const house = pick.provider === convexOverlay.model?.id ? convexOverlay.model : null;
  const kind = house ? HOUSE : pick.kind, name = house ? house.name : KIND_NAMES[pick.kind as Row['kind']] ?? pick.kind;
  return { pick: { provider: pick.provider, kind: kind as string, name, model: house ? houseChoice(pick.model) : pick.model }, missing: !(await pickTarget(ctx, pick)) };
}

/** Checks a provider and model the apps picked, refusing one that isn't connected. */
export async function makePick(ctx: QueryCtx, provider: string, model: string | undefined): Promise<AgentPick> {
  const house = convexOverlay.model;
  if (house && provider === house.id) {
    if (!(await houseModel(ctx))) throw new ConvexError(`${house.name} needs the agent’s sign-in in Settings → Integrations`);
    return { provider, kind: HOUSE, model: houseChoice(model) };
  }
  const id = ctx.db.normalizeId('modelProviders', provider), p = id && (await ctx.db.get(id));
  if (!p) throw new ConvexError('That model isn’t connected any more');
  if (!model?.trim()) throw new ConvexError('Pick a model');
  return { provider, kind: p.kind, model: model.trim() };
}

async function savePref(ctx: MutationCtx, name: string, value: string | null): Promise<void> {
  const row = await prefRow(ctx, name);
  if (value === null) return void (row && (await ctx.db.delete(row._id)));
  if (!row) await ctx.db.insert('prefs', { name, value });
  else if (row.value !== value) await ctx.db.patch(row._id, { value });
}

/** The model new chats start on, for the pickers: the pick (null follows the model in use), and whether it's gone. */
export const agentModel = userQuery({
  args: {},
  handler: async (ctx) => shownPick(ctx, (await agentPickRow(ctx)).pick),
});

/** Picks the model new chats start on; no `provider` hands it back to the model in use. */
export const setAgentModel = userMutation({
  args: { provider: v.optional(v.string()), model: v.optional(v.string()) },
  handler: async (ctx, { provider, model }): Promise<void> => savePref(ctx, AGENT_MODEL, provider ? JSON.stringify(await makePick(ctx, provider, model)) : null),
});

/** A connected provider's endpoint as stored, its key and URL still sealed (openEndpoint opens them). */
type Stored = Pick<Row, '_id' | 'kind' | 'apiKey' | 'baseUrl' | 'sealedBaseUrl' | 'model'>;

type Endpoint = Stored | { kind: typeof HOUSE; model: string };

/** The pick's endpoint, or null when it can't answer any more. */
async function pickEndpoint(ctx: QueryCtx, pick: AgentPick | null | undefined): Promise<Endpoint | null> {
  const at = pick && (await pickTarget(ctx, pick));
  if (!pick || !at) return null;
  return at === HOUSE ? { kind: HOUSE, model: houseChoice(pick.model) } : { _id: at._id, kind: at.kind, apiKey: at.apiKey, baseUrl: at.baseUrl, sealedBaseUrl: at.sealedBaseUrl, model: pick.model };
}

/** What generate() runs a yoji Agent chat on: its own pick, else the default, else null to follow the model in use. */
export const agentEndpoint = internalQuery({
  args: { chatId: v.optional(v.id('agentChats')) },
  handler: async (ctx, { chatId }): Promise<Endpoint | null> => {
    const chat = chatId ? await ctx.db.get(chatId) : null;
    return (await pickEndpoint(ctx, chat?.model as AgentPick | undefined)) ?? pickEndpoint(ctx, (await agentPickRow(ctx)).pick);
  },
});

/** What task drafts and Captain summaries run on: the default chat model, else null for the model in use. */
export const backgroundEndpoint = internalQuery({
  args: {},
  handler: async (ctx): Promise<Endpoint | null> => pickEndpoint(ctx, (await agentPickRow(ctx)).pick),
});

/** The connected providers, the one in use first, and whether the house model can answer: what yoji Agent's picker lists. */
export const connected = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query('modelProviders').collect();
    return { rows: [...rows.filter((r) => r.active), ...rows.filter((r) => !r.active)], house: !!(await houseModel(ctx)) };
  },
});

/**
 * Every model the pickers offer: the house model's choices while the agent is signed in, then each connected key's
 * models as its provider lists them (the one in use first). A provider that doesn't answer still offers the model it's set to.
 */
export const agentOptions = userAction({
  args: {},
  handler: async (ctx): Promise<{ provider: string; kind: string; name: string; baseUrl?: string; active: boolean; models: string[]; labels?: Record<string, string>; error?: string }[]> => {
    const { rows, house } = await ctx.runQuery(internal.models.connected, {});
    const m = house ? convexOverlay.model : undefined;
    const brain = m ? [{ provider: m.id, kind: HOUSE, name: m.name, active: !rows.some((r) => r.active), models: houseModels().map((x) => x.id), ...houseLabels() }] : [];
    const listed = await Promise.all(rows.map(async (r) => {
      try {
        const models = await listModels(await openEndpoint(r));
        return { models: models.includes(r.model) ? models : [r.model, ...models] };
      } catch (e) {
        return { models: [r.model], error: e instanceof Error ? e.message : String(e) };
      }
    }));
    const keys = rows.map((r, i) => ({ provider: r._id as string, kind: r.kind as string, name: KIND_NAMES[r.kind], ...(r.baseUrl ? { baseUrl: shownUrl(r) } : {}), active: r.active, ...listed[i] }));
    return brain[0]?.active ? [...brain, ...keys] : [...keys, ...brain];
  },
});

/** The endpoint generate() calls: the active row with its key opened, or null for the overlay's model or nothing. */
export const activeEndpoint = internalQuery({
  args: {},
  handler: async (ctx): Promise<Stored | null> => {
    const on = await activeRow(ctx);
    return on ? { _id: on._id, kind: on.kind, apiKey: on.apiKey, baseUrl: on.baseUrl, sealedBaseUrl: on.sealedBaseUrl, model: on.model } : null;
  },
});

export async function openEndpoint(row: Stored): Promise<ModelEndpoint> {
  const baseUrl = row.baseUrl || row.sealedBaseUrl ? await openUrl(row, 'modelProviders') : '';
  return { kind: row.kind, apiKey: row.apiKey ? await openToken(row.apiKey, { table: 'modelProviders', field: 'apiKey', id: row._id }) : '', ...(baseUrl ? { baseUrl } : {}), model: row.model };
}

/** A provider's refusal as a ConvexError, so production shows its words instead of "Server Error". */
function shownError(e: unknown): never {
  if (e instanceof ProviderError) throw new ConvexError(e.message);
  throw e;
}

const endpointArgs = { kind: modelKind, apiKey: v.string(), baseUrl: v.optional(v.string()) };

function endpoint({ kind, apiKey, baseUrl }: ObjectType<typeof endpointArgs>): Omit<ModelEndpoint, 'model'> {
  const key = apiKey.trim();
  if (kind !== 'openaiCompatible') {
    if (!key) throw new ConvexError(`Paste your ${KIND_NAMES[kind]} API key`);
    return { kind, apiKey: key };
  }
  const url = cleanBaseUrl(baseUrl ?? '');
  if (!url) throw new ConvexError('Enter the server’s base URL, like https://openrouter.ai/api/v1');
  const why = urlRefusal(url);
  if (why) throw new ConvexError(why);
  return { kind, apiKey: key, baseUrl: url };
}

/** Checks a key (and base URL) by listing its models, before anything is saved. */
export const check = userAction({
  args: endpointArgs,
  handler: async (_ctx, args): Promise<{ models: string[]; suggested: string | null }> => {
    const e = endpoint(args);
    const models = await listModels(e).catch(shownError);
    return { models, suggested: suggestModel(e.kind, models) };
  },
});

/** Connects a provider on `model` and makes it the active one. */
export const connect = userAction({
  args: { ...endpointArgs, model: v.string() },
  handler: async (ctx, { model, ...args }): Promise<Id<'modelProviders'>> => {
    const e = endpoint(args), name = model.trim();
    if (!name) throw new ConvexError('Pick a model');
    const apiKey = e.apiKey ? await sealInput(e.apiKey, { table: 'modelProviders', field: 'apiKey', id: '' }) : '';
    const url = e.baseUrl ? await sealUrl(e.baseUrl, 'modelProviders', '') : null;
    await listModels(e).catch(shownError);
    const id = await ctx.runMutation(internal.models.insert, { kind: e.kind, apiKey, ...(url ? { baseUrl: url.url, ...(url.sealed ? { sealedBaseUrl: url.sealed } : {}) } : {}), model: name });
    await bindRow(ctx, 'modelProviders', id);
    return id;
  },
});

export const insert = internalMutation({
  args: { kind: modelKind, apiKey: v.string(), baseUrl: v.optional(v.string()), sealedBaseUrl: v.optional(v.string()), model: v.string() },
  handler: async (ctx, row): Promise<Id<'modelProviders'>> => {
    for (const p of await ctx.db.query('modelProviders').withIndex('by_active', (q) => q.eq('active', true)).collect()) await ctx.db.patch(p._id, { active: false });
    return ctx.db.insert('modelProviders', { ...row, active: true, createdAt: Date.now() });
  },
});

/** Makes one provider the active one; no `id` hands back to the overlay's model. */
export const use = userMutation({
  args: { id: v.optional(v.id('modelProviders')) },
  handler: async (ctx, { id }): Promise<void> => {
    if (id && !(await ctx.db.get(id))) throw new ConvexError('That model isn’t connected any more');
    for (const p of await ctx.db.query('modelProviders').collect()) if (p.active !== (p._id === id)) await ctx.db.patch(p._id, { active: p._id === id });
  },
});

export const setModel = userMutation({
  args: { id: v.id('modelProviders'), model: v.string() },
  handler: async (ctx, { id, model }): Promise<void> => {
    if (!model.trim()) throw new ConvexError('Pick a model');
    if (!(await ctx.db.get(id))) throw new ConvexError('That model isn’t connected any more');
    await ctx.db.patch(id, { model: model.trim() });
  },
});

/** The models a connected provider offers, for switching model without pasting the key again. */
export const models = userAction({
  args: { id: v.id('modelProviders') },
  handler: async (ctx, { id }): Promise<string[]> => {
    const row = await ctx.runQuery(internal.models.row, { id });
    if (!row) throw new ConvexError('That model isn’t connected any more');
    return listModels(await openEndpoint(row)).catch(shownError);
  },
});

export const row = internalQuery({
  args: { id: v.id('modelProviders') },
  handler: async (ctx, { id }) => {
    const p = await ctx.db.get(id);
    return p ? { _id: p._id, kind: p.kind, apiKey: p.apiKey, baseUrl: p.baseUrl, sealedBaseUrl: p.sealedBaseUrl, model: p.model } : null;
  },
});

/** Disconnects a provider. Removing the active one hands over to the newest other one, or to the overlay's model. */
export const remove = userMutation({
  args: { id: v.id('modelProviders') },
  handler: async (ctx, { id }): Promise<void> => {
    const p = await ctx.db.get(id);
    if (!p) return;
    await ctx.db.delete(id);
    if (!p.active) return;
    const next = await ctx.db.query('modelProviders').order('desc').first();
    if (next) await ctx.db.patch(next._id, { active: true });
  },
});
