// Third-party marks: Capy, the integrations (Google Calendar, Slack, Asana, ElevenLabs), Claude and the model companies
// ProviderMark draws. Each is its owner's mark as the brand publishes it, kept in src/shared/brands so the Mac, the
// phone and the open-source build all draw the same files (TRADEMARKS.md, Third-party marks).
const files = import.meta.glob<string>('../../shared/brands/*.svg', { eager: true, import: 'default' });

export const BRANDS = [
  'google',
  'slack',
  'asana',
  'elevenlabs',
  'claude',
  'capy-light',
  'capy-dark',
  'anthropic',
  'openai',
  'gemini',
  'grok',
  'kimi-light',
  'kimi-dark',
  'zai',
  'deepseek',
  'qwen-light',
  'qwen-dark',
  'minimax',
  'xiaomi',
  'hunyuan',
  'longcat',
  'meta',
  'nvidia',
  'mistral',
  'particle',
] as const;
export type Brand = (typeof BRANDS)[number];

/** The URL of a brand's SVG. brands.test.ts checks that every Brand has its file. */
export const brandLogo = (brand: Brand): string => files[`../../shared/brands/${brand}.svg`]!;
