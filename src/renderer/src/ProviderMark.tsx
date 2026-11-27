// The marks of the agents and model companies yoji shows. Settings › Agents, first run and the agent chat faces draw
// Capy and the canvas agent; the model picker draws the company behind every model in Capy's catalog. The logos are
// their owners' marks from src/shared/brands (brands.ts), so every build, the open-source one included, shows them.
import type { ReactElement } from 'react';
import agentGlyph from './assets/agent-glyph.svg';
import { brandLogo, type Brand } from './brands';
import { agentLogo } from './overlay';
import './ProviderMark.css';
import { CANVAS } from '../../shared/canvasAgent';

export type MarkProvider = 'capy' | typeof CANVAS | 'anthropic' | 'openai';

/**
 * How a mark is drawn: `mono` is a one-colour mark in the current text colour, so it follows the theme (and shows white
 * on a coloured tile); `light` and `dark` are two files the theme on <html> picks between; `color` keeps its own colours.
 */
export type Mark = { mono: Brand } | { light: Brand; dark: Brand } | { color: Brand };

const MARKS: Record<Exclude<MarkProvider, typeof CANVAS>, Mark> = { capy: { light: 'capy-light', dark: 'capy-dark' }, anthropic: { mono: 'anthropic' }, openai: { mono: 'openai' } };

/**
 * The model companies in Capy's catalog, by model id prefix (providerOf). Where a company's models carry their own
 * mark, that's the one shown: Gemini for Google, Grok for xAI, Kimi for Moonshot AI, Hunyuan for Tencent and LongCat
 * for Meituan. Thinking Machines publishes no vector mark, so it shows its initial like any company
 * not listed.
 */
export const MODEL_MARKS: Record<string, Mark> = {
  anthropic: MARKS.anthropic,
  openai: MARKS.openai,
  google: { color: 'gemini' },
  xai: { mono: 'grok' },
  moonshotai: { light: 'kimi-light', dark: 'kimi-dark' },
  zai: { color: 'zai' },
  deepseek: { color: 'deepseek' },
  qwen: { light: 'qwen-light', dark: 'qwen-dark' },
  minimax: { color: 'minimax' },
  xiaomi: { color: 'xiaomi' },
  tencent: { color: 'hunyuan' },
  meituan: { color: 'longcat' },
  meta: { color: 'meta' },
  nvidia: { color: 'nvidia' },
  mistral: { color: 'mistral' },
  particle: { mono: 'particle' },
};

/** A brand's mark in a `size` square. */
export function BrandMark({ mark, size }: { mark: Mark; size: number }): ReactElement {
  if ('light' in mark)
    return (
      <span className="pmark-pair" aria-hidden="true" style={{ width: size, height: size }}>
        <img className="lt" src={brandLogo(mark.light)} alt="" />
        <img className="dk" src={brandLogo(mark.dark)} alt="" />
      </span>
    );
  if ('color' in mark) return <img className="pmark-color" src={brandLogo(mark.color)} width={size} height={size} alt="" aria-hidden="true" />;
  const mask = `url("${brandLogo(mark.mono)}") center / contain no-repeat`;
  return <i aria-hidden="true" style={{ display: 'inline-block', flex: 'none', width: size, height: size, background: 'currentColor', mask, WebkitMask: mask }} />;
}

/** A provider's mark in a `size` square. The agent’s keeps its colours. */
export function ProviderMark({ provider, size = 16 }: { provider: MarkProvider; size?: number }): ReactElement {
  if (provider === CANVAS) return <img src={agentLogo ?? agentGlyph} width={size} height={size} alt="" style={{ borderRadius: size * 0.25 }} />;
  return <BrandMark mark={MARKS[provider]} size={size} />;
}

/** The mark of the company behind a model, by its id prefix (providerOf), else the company's initial on a small tile. */
export function ModelProviderMark({ provider, size = 14 }: { provider: string; size?: number }): ReactElement {
  const mark = MODEL_MARKS[provider];
  if (mark) return <BrandMark mark={mark} size={size} />;
  return (
    <span className="pmark-letter" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.68, borderRadius: size * 0.28 }}>
      {provider.charAt(0).toUpperCase()}
    </span>
  );
}
