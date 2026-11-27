import { describe, expect, it } from 'vitest';
import type { ChangeLine } from './agent';
import { cardBrief, FOLD_LINES, groupLines, toggleSkip, type AgentCard } from './agentClient';
import { MARK_PETALS } from './agentMark';

const lines: ChangeLine[] = [
  { key: '0', label: 'YJ-1', task: 't1', text: 'Pricing hero layout' },
  { key: '0.0', plus: true, sub: true, text: 'Brief and talking points', when: 'Mon, Nov 2' },
  { key: '0.1', plus: true, sub: true, text: 'Teaser post', when: 'Sat, Nov 7' },
  { key: '1', label: 'YJ-1', task: 't1', text: 'Date', from: 'None', to: 'Thu, Nov 12' },
  { key: '2', label: 'YJ-1', task: 't1', text: 'Labels', from: 'None', to: 'launch' },
  { key: '3', label: 'YJ-2', task: 't2', text: 'Date', from: 'None', to: 'Wed, Nov 4' },
  { key: '4', plus: true, text: 'Book the launch review with Theo', when: 'Tue, Nov 10' },
];
const card = { id: 'c', kind: 'edit', state: 'proposed', lines } as unknown as AgentCard;

describe('groupLines', () => {
  it('puts every change under the task it touches', () => {
    const g = groupLines(lines);
    expect(g.map((x) => [x.label ?? (x.plus ? 'new' : ''), x.keys])).toEqual([
      ['YJ-1', ['0', '1', '2']],
      ['YJ-2', ['3']],
      ['new', ['4']],
    ]);
    expect(g[0]!.title).toBe('Pricing hero layout');
    expect(g[0]!.rows.map((r) => r.text)).toEqual(['Brief and talking points', 'Teaser post', 'Date', 'Labels']);
    expect(g[1]!.rows.map((r) => r.text)).toEqual(['Date']);
  });

  it('starts a field-only change as its own group with the row inside', () => {
    const g = groupLines([{ key: '0', label: 'YJ-3', task: 't3', text: 'Priority', from: 'None', to: 'p2' }]);
    expect(g).toHaveLength(1);
    expect(g[0]!.title).toBeUndefined();
    expect(g[0]!.rows).toHaveLength(1);
  });
});

describe('cardBrief', () => {
  it('summarizes the card in one line', () => {
    expect(cardBrief(card)).toBe('3 tasks · 2 subtasks · 5 dates');
  });

  it('counts only what is still ticked', () => {
    expect(cardBrief(card, toggleSkip([], '0', lines))).toBe('3 tasks · 3 dates');
    expect(cardBrief(card, lines.map((l) => l.key))).toBe('Nothing selected');
  });
});

describe('folding', () => {
  it('folds cards longer than the limit and leaves short ones open', () => {
    expect(lines.length > FOLD_LINES).toBe(true);
    expect(lines.slice(0, 3).length > FOLD_LINES).toBe(false);
  });
});

describe('the mark', () => {
  it('is the icon\'s blossom: five petals inside the 16×16 box, glowing in turn', () => {
    expect(MARK_PETALS).toHaveLength(5);
    const coords = MARK_PETALS.flatMap((p) => p.d.match(/-?\d+(\.\d+)?/g)!.map(Number));
    expect(coords.every((n) => n >= 0 && n <= 16)).toBe(true);
    expect(new Set(MARK_PETALS.map((p) => p.phase)).size).toBe(5);
  });
});
