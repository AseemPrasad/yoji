import { describe, expect, it } from 'vitest';
import { stepRow } from './agentView';
import { answerSources, readStep, searchedStep, shortUrl, unreadStep, webOffPrompt, webOnPrompt } from './webSearch';
import { textCalls } from '../../convex/providers/models';
import { WEB_TOOLS } from './webSearch';

const PAGE = 'https://polestar.guide/wow-forever/alterac-valley-reputation';

describe('web search steps', () => {
  it('words a search and a page read so the apps show them as search and read rows', () => {
    expect(stepRow(searchedStep('  AV   marks rep '))).toMatchObject({ icon: 'search', verb: 'Searched the web for', detail: '“AV marks rep”' });
    expect(stepRow(readStep(`${PAGE}/`))).toMatchObject({ icon: 'read', verb: 'Read', detail: 'polestar.guide/wow-forever/alterac-valley-reputation' });
    expect(stepRow(unreadStep('https://www.example.com/'))).toMatchObject({ icon: 'read', verb: 'Couldn’t read', detail: 'example.com', empty: true });
  });

  it('cuts a long link to 60 characters', () => {
    expect(shortUrl(`https://example.com/${'a'.repeat(80)}`)).toHaveLength(60);
  });
});

describe('answer sources', () => {
  it('keeps the pages the answer links that the tools saw, once each, in the answer’s order', () => {
    const answer = `150 rep first ([polestar.guide](${PAGE}/)), see also ${PAGE}. Not this: https://made.up/page`;
    expect(answerSources(answer, ['https://example.com/old', PAGE], [])).toEqual([{ kind: 'url', id: `${PAGE}/`, label: 'polestar.guide' }]);
  });

  it('falls back to the pages read when the answer links none, and shows none when nothing was read', () => {
    expect(answerSources('No links here.', [PAGE], ['https://www.wowhead.com/x'])).toEqual([{ kind: 'url', id: 'https://www.wowhead.com/x', label: 'wowhead.com' }]);
    expect(answerSources('No links here.', [PAGE], [])).toEqual([]);
  });
});

describe('text protocol', () => {
  it('reads up to 3 calls by tag and ignores tags that name no tool', () => {
    const text = '<web_search> av rep </web_search>\n<web_fetch>https://a.b/c</web_fetch>\n<other>x</other><web_search></web_search><web_search>2</web_search><web_search>3</web_search>';
    expect(textCalls(text, WEB_TOOLS)).toEqual([{ name: 'web_search', args: { query: 'av rep' } }, { name: 'web_fetch', args: { url: 'https://a.b/c' } }, { name: 'web_search', args: { query: '2' } }]);
  });
});

describe('the web prompts', () => {
  it('carry no em or en dashes', () => {
    expect(webOnPrompt('2026-11-30') + webOffPrompt('noKey') + webOffPrompt('off')).not.toMatch(/[–—]/);
  });
});
