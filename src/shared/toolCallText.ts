// Tool calls a model wrote as text instead of in the format it was asked for. A model reached without native tools (the
// house model, a server that refuses them, yoji Agent's JSON steps on every route) sometimes falls back to the markup it
// was trained to call tools with: Anthropic's invoke and parameter tags, or the tool_call tag Qwen, Hermes and others
// use. yoji reads those calls so they run (shared/agent.ts parseStep, providers/models.ts textTools), and never shows
// the markup: every reply is saved (agent.finish) and drawn without it. Markup inside a code block or inline code is
// left alone, so an answer about the syntax still reads.

export interface TextCall { name: string; args: Record<string, unknown> }

const INVOKE = /<(?:[a-z]+:)?invoke\s+name\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/(?:[a-z]+:)?invoke\s*>/gi;
const PARAMETER = /<(?:[a-z]+:)?parameter\s+name\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/(?:[a-z]+:)?parameter\s*>/gi;
const TOOL_CALL = /<tool_call>([\s\S]*?)<\/tool_call>/gi;
/** Any whole invoke, named or not, for taking it out. */
const ANY_INVOKE = /<(?:[a-z]+:)?invoke\b[^>]*>[\s\S]*?<\/(?:[a-z]+:)?invoke\s*>/gi;
/** What's left once whole calls are gone: wrapper tags, stray parameters, a call cut off before it closed, stray closers. */
const LEFTOVERS = [
  /<\/?(?:[a-z]+:)?function_calls\s*>/gi,
  PARAMETER,
  /<(?:[a-z]+:)?invoke\b[\s\S]*$/i,
  /<tool_call>[\s\S]*$/i,
  /<\/(?:(?:[a-z]+:)?invoke|(?:[a-z]+:)?parameter|tool_call)\s*>/gi,
];
const MARKUP = /<\/?(?:[a-z]+:)?(?:invoke|parameter|function_calls|tool_call)\b/i;
/** Fenced code blocks (an unclosed one runs to the end) and inline code. */
const CODE = /(\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)|\x60[^\x60\n]+\x60)/;

/** The text with each stretch outside code passed through change. */
const outsideCode = (text: string, change: (prose: string) => string): string => text.split(CODE).map((part, i) => (i % 2 ? part : change(part))).join('');

/** A parameter's value: JSON when it reads as an object, list, number or true/false/null, else the text. */
function value(raw: string): unknown {
  const s = raw.trim();
  if (/^(?:[[{]|-?\d+(?:\.\d+)?$|true$|false$|null$)/.test(s)) {
    try {
      return JSON.parse(s);
    } catch { /* text after all */ }
  }
  return s;
}

/** An object, or a JSON string of one; anything else is no arguments. */
function record(v: unknown): Record<string, unknown> {
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return {};
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** The calls a reply wrote as markup, in order, outside code. */
export function toolCallsInText(text: string): TextCall[] {
  if (!MARKUP.test(text)) return [];
  const out: TextCall[] = [];
  outsideCode(text, (prose) => {
    for (const m of prose.matchAll(new RegExp(INVOKE.source + '|' + TOOL_CALL.source, 'gi'))) {
      if (m[1] !== undefined) {
        const params = [...m[2]!.matchAll(PARAMETER)].map((p) => [p[1]!, value(p[2]!)] as const);
        const [only] = params, wrapped = params.length === 1 && /^(?:args|arguments|input)$/.test(only![0]) && record(only![1]);
        out.push({ name: m[1].trim(), args: wrapped && Object.keys(wrapped).length ? wrapped : Object.fromEntries(params) });
        continue;
      }
      const o = record(m[3]!.trim()), name = typeof o.name === 'string' ? o.name : typeof o.tool === 'string' ? o.tool : '';
      if (name) out.push({ name, args: record(o.arguments ?? o.args ?? o.parameters) });
    }
    return prose;
  });
  return out;
}

/**
 * The fields a model put in parameter tags of no named call (an invoke with no tool name, or parameters on their own),
 * outside code, such as {calls, note}: the answer it was asked for, wrapped in markup. Null when there are none.
 */
export function fieldsInMarkup(text: string): Record<string, unknown> | null {
  if (!MARKUP.test(text)) return null;
  let out: Record<string, unknown> | null = null;
  outsideCode(text, (prose) => {
    for (const p of prose.replace(INVOKE, '').matchAll(PARAMETER)) (out ??= {})[p[1]!] = value(p[2]!);
    return prose;
  });
  return out;
}

/** A reply without any tool-call markup outside code; empty when the markup was all it had. */
export function withoutToolCalls(text: string): string {
  if (!MARKUP.test(text)) return text;
  return outsideCode(text, (prose) => [ANY_INVOKE, TOOL_CALL, ...LEFTOVERS].reduce((s, re) => s.replace(re, ''), prose))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
