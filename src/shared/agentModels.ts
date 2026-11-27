// The chat pickers' models: the models the keys connected in Settings › Chats offer (convex/models.ts agentOptions),
// in the shape the shared ModelPicker takes (CapyModelList), so it looks and behaves like the composer's Capy picker.
// Each model gets an id with its company prefix for the picker's grouping and marks. A model Capy's catalog also lists
// takes the catalog's id and name, so a row reads and looks exactly like the composer's; `refs` maps it back to the
// provider and model the backend stores. The Mac and phone apps share this file.
import { providerLabel, providerOf, type CapyModel, type CapyModelList, type ModelChoice } from './capyModels';
import { t } from './i18n';

/** One connected provider and the models it offers, as models:agentOptions lists them. */
/** `labels`: names for model ids that aren't names themselves, like the house model's "sonnet" (Claude Sonnet). */
export interface AgentModelOption { provider: string; kind: string; name: string; baseUrl?: string; active: boolean; models: string[]; labels?: Record<string, string>; error?: string }
/** The pick as models:agentModel returns it. */
export interface AgentModelState { pick: { provider: string; kind: string; name: string; model: string } | null; missing: boolean }
/** What the picker needs of models:status: the providers (never a key), the deployment's house model while it can answer, and names for its model ids. */
export interface AgentModelStatus { active: { kind: string; name: string; model: string } | null; providers: { _id: string; kind: string; name: string; model: string; active: boolean; baseUrl?: string }[]; house: { id: string; name: string; model: string } | null; labels?: Record<string, string> }

export interface AgentModelRef { provider: string; model: string }

/** The company part of a picker id: the provider's own, else an OpenAI-compatible server's host. */
function prefix(kind: string, baseUrl?: string): string {
  if (kind === 'anthropic' || kind === 'openai' || kind === 'house') return kind;
  try {
    const host = new URL(baseUrl ?? '').hostname;
    return /^(localhost|[\d.]+|\[.*\])$/.test(host) ? 'local' : host.split('.').slice(-2)[0] || 'local';
  } catch {
    return 'local';
  }
}

/** A model's picker id: a model id that already names its company (anthropic/claude-sonnet-5.5) keeps it, else the provider's prefix goes on. */
export const agentPickerId = (kind: string, model: string, baseUrl?: string): string => (model.includes('/') ? model : `${prefix(kind, baseUrl)}/${model}`);

/** Ids compared across spellings: Capy writes claude-opus-5-5 where a gateway writes claude-opus-5.5. */
const sameId = (id: string): string => id.toLowerCase().replace(/\./g, '-');

/** A model's row as the composer shows it: Capy's id and name when its catalog lists the model, else its own id and `label`. */
function rowOf(catalog: CapyModelList | null | undefined, id: string, label: string | undefined): { id: string; name: string } {
  const hit = catalog?.items.find((m) => sameId(m.id) === sameId(id));
  return hit ? { id: hit.id, name: hit.name } : { id, name: label ?? id.slice(id.indexOf('/') + 1) };
}

/** Companies in the composer's order (by name), and each company's models by name, versions in number order. */
const byCompany = (a: CapyModel, b: CapyModel): number => providerLabel(providerOf(a.id)).localeCompare(providerLabel(providerOf(b.id))) || a.name.localeCompare(b.name, undefined, { numeric: true });

const billing = (o: Pick<AgentModelOption, 'kind' | 'name' | 'baseUrl'>): string => {
  if (o.kind === 'house') return t('agents.panel.model.houseKey');
  if (o.kind !== 'openaiCompatible') return t('agents.panel.model.key', { name: o.name });
  try {
    return t('agents.panel.model.server', { host: new URL(o.baseUrl ?? '').host });
  } catch {
    return t('agents.panel.model.compatServer');
  }
};

/**
 * The picker's list: every option's models (the first provider to offer an id keeps it), plus the model each connected
 * provider is set to and the house model's while the options are still loading, so the pill can name the model at once.
 * `catalog` is Capy's (the composer's), the one source of names and ids for every model it lists. `default` is the
 * model in use, which an unset pick follows. Null when no model can answer.
 */
export function agentModelList(status: AgentModelStatus, options: AgentModelOption[] | null, state: AgentModelState | null, catalog?: CapyModelList | null): { list: CapyModelList; refs: Record<string, AgentModelRef>; value: ModelChoice | null } | null {
  const known: AgentModelOption[] = [
    ...status.providers.map((p) => ({ provider: p._id, kind: p.kind, name: p.name, ...(p.baseUrl ? { baseUrl: p.baseUrl } : {}), active: p.active, models: [p.model] })),
    ...(status.house && status.active?.kind === 'house' ? [{ provider: status.house.id, kind: 'house', name: status.house.name, active: true, models: [status.active.model], ...(status.labels ? { labels: status.labels } : {}) }] : []),
  ];
  const items: CapyModel[] = [], refs: Record<string, AgentModelRef> = {};
  for (const o of [...(options ?? []), ...known]) {
    for (const model of o.models) {
      const row = rowOf(catalog, agentPickerId(o.kind, model, o.baseUrl), o.labels?.[model]);
      if (refs[row.id]) continue;
      refs[row.id] = { provider: o.provider, model };
      items.push({ ...row, billing: billing(o), route: 'member_credential', reasoningModes: [], fast: false, pro: false, ultrafast: false });
    }
  }
  const active = status.active && known.find((o) => o.active);
  const pick = state?.pick && !state.missing ? state.pick : null;
  const pickRow = pick && status.providers.find((p) => p._id === pick.provider);
  const picked = pick && rowOf(catalog, agentPickerId(pick.kind, pick.model, pickRow?.baseUrl), pick.kind === 'house' ? status.labels?.[pick.model] : undefined);
  const value = picked ? { modelId: picked.id } : null;
  if (picked && pick && !refs[picked.id]) {
    refs[picked.id] = { provider: pick.provider, model: pick.model };
    items.push({ ...picked, billing: billing({ kind: pick.kind, name: pick.name, baseUrl: pickRow?.baseUrl }), route: 'member_credential', reasoningModes: [], fast: false, pro: false, ultrafast: false });
  }
  if (!active && !value) return null;
  const fallback = active ? rowOf(catalog, agentPickerId(active.kind, active.models[0], active.baseUrl), active.labels?.[active.models[0]]).id : value!.modelId;
  return { list: { items: items.sort(byCompany), default: { modelId: fallback, source: 'settings' } }, refs, value };
}

/** Why yoji Agent isn't on its pick, in words, or null while it is (or nothing was picked). */
export function agentModelNote(status: AgentModelStatus | undefined, state: AgentModelState | null | undefined): string | null {
  if (!state?.pick || !state.missing) return null;
  const { kind, name, model: pick } = state.pick, fallback = status?.active?.model;
  const vars = { name, pick, model: fallback ?? '' };
  if (kind === 'house') return t(fallback ? 'agents.panel.model.signInFallback' : 'agents.panel.model.signIn', vars);
  if (kind === 'openaiCompatible') return t(fallback ? 'agents.panel.model.serverGoneFallback' : 'agents.panel.model.serverGone', vars);
  return t(fallback ? 'agents.panel.model.keyGoneFallback' : 'agents.panel.model.keyGone', vars);
}

/** A stored pick as the picker's choice, or null when the list doesn't hold it (its key was removed). */
export function choiceOf(refs: Record<string, AgentModelRef>, pick: AgentModelRef | null | undefined): ModelChoice | null {
  const id = pick && Object.keys(refs).find((k) => refs[k]!.provider === pick.provider && refs[k]!.model === pick.model);
  return id ? { modelId: id } : null;
}

/** Which model yoji Agent uses and where it runs, in words: through the house model's name, "your Anthropic key", "your server at ollama.local:11434". */
function usesLine(model: string, kind: string, name: string, baseUrl?: string): string {
  if (kind === 'house') return t('agents.panel.model.usesHouse', { model, name });
  if (kind !== 'openaiCompatible') return t('agents.panel.model.usesKey', { model, name });
  try {
    return t('agents.panel.model.usesServer', { model, host: new URL(baseUrl ?? '').host });
  } catch {
    return t('agents.panel.model.usesCompat', { model });
  }
}

/**
 * The page's one line on which model yoji Agent answers with and where it comes from: its pick while that still works,
 * else the model in use. "Uses Claude Sonnet through Brain", "Uses claude-opus-4-5 through your Anthropic key".
 */
export function agentModelLine(status: AgentModelStatus | undefined, state: AgentModelState | null | undefined): string | null {
  if (!status) return null;
  const pick = state?.pick && !state.missing ? state.pick : null;
  const at = pick ?? status.active;
  if (!at) return t('agents.panel.model.none');
  const row = pick ? status.providers.find((p) => p._id === pick.provider) : status.providers.find((p) => p.active);
  const label = at.kind === 'house' ? status.labels?.[at.model] ?? at.model : at.model;
  return usesLine(label, at.kind, at.name, row?.baseUrl);
}
