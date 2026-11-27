// An agent reply as rich text: headings, lists, code, quotes and inline styles from shared/markdown.
import { Fragment, memo, useMemo, type ReactElement, type ReactNode } from 'react';
import { outline, parseMarkdown, type Block, type Inline } from '../../shared/markdown';
import { inlineRefs, withRefs } from '../../shared/refs';
import { withDriveFiles, type DriveFile, type DriveScope } from '../../shared/driveFiles';
import { FileTile } from './attachFiles';
import { canvasChatRef } from '../../shared/canvasLink';
import { overlay } from './overlay';
import { openLink } from './actions';
import { openExternal } from './integrationsData';
import { CANVAS_NAME } from '../../shared/canvasAgent';
import { t } from '../../shared/i18n';

const web = (url: string) => /^https?:/.test(url);

/** A message's Capy Drive files: what its text resolves them against, and how one opens. */
export type MarkdownDrive = { scope: DriveScope; open: (f: DriveFile) => void };

const partsOf = (list: Inline[], asset?: string, plain?: (text: string) => ReactNode, task?: (text: string) => ReactNode, open?: (f: DriveFile) => void) =>
  list.map((p, i) =>
    p.kind === 'file' ? <a key={i} className="md-file" href="#" title={t('agents.list.openFile', { name: p.file.path ?? p.file.name })} onClick={(e) => { e.preventDefault(); open?.(p.file); }}><FileTile name={p.file.name} type={p.file.mediaType} /><span>{p.text}</span></a>
    : p.kind === 'bold' ? <strong key={i}>{p.text}</strong>
    : p.kind === 'italic' ? <em key={i}>{p.text}</em>
    : p.kind === 'code' ? <code key={i}>{p.text}</code>
    : p.kind === 'image' && web(p.url) ? <a key={i} href={p.url} onClick={(e) => { e.preventDefault(); openExternal(p.url); }}>{p.text || p.url}</a>
    : p.kind === 'image' ? (p.text ? <em key={i} className="md-caption">{p.text}</em> : null)
    : p.kind === 'link' && !web(p.url) && !canvasChatRef(p.url) ? <a key={i} className="md-asset" title={t('agents.chat.openIn', { name: CANVAS_NAME })} onClick={(e) => { e.preventDefault(); if (asset) openExternal(asset); }}><span>{p.text}</span></a>
    : p.kind === 'link' ? <a key={i} href={p.url} onClick={(e) => { e.preventDefault(); openLink(p.url); }}>{p.text}</a>
    : <Fragment key={i}>{plain ? plain(p.text) : task ? task(p.text) : p.text}</Fragment>,
  );

/**
 * asset is where links to the agent's own assets (agent://…) open, since the browser can't; plain draws plain text runs (Slack's @mentions).
 * refs turns PR numbers, commit SHAs, thread codes and bare URLs in the text into links (agent chats).
 * steps draws the text line by line as written (outline): numbered steps keep their numbers and nested items their depth.
 * slack reads the text as Slack mrkdwn a person wrote (no headings or tables).
 * drive turns the Capy Drive files the text names into file links that open them (Captain chats, see shared/driveFiles).
 * Memoised: a chat redraws a message only when its props change, and parses its text again only when the text does.
 */
export const Markdown = memo(function Markdown({ text, className = '', asset, plain, task, refs = false, steps = false, slack = false, drive }: { text: string; className?: string; asset?: string; plain?: (text: string) => ReactNode; task?: (text: string) => ReactNode; refs?: boolean; steps?: boolean; slack?: boolean; drive?: MarkdownDrive }): ReactElement {
  const scope = drive?.scope;
  const lines = useMemo(() => (steps ? outline(text) : null), [text, steps]);
  const tree = useMemo(() => {
    if (steps) return [];
    const read = parseMarkdown(text, { slack }), parsed = scope ? withDriveFiles(read, scope) : read;
    return refs ? withRefs(parsed, text, overlay.homeRepo) : parsed;
  }, [text, steps, slack, scope, refs]);
  const parts = (list: Inline[], a?: string) => partsOf(list, a, plain, task, drive?.open);
  if (lines)
    return (
      <div className={`md md-steps ${className}`}>
        {lines.map((l, i) =>
          l.kind === 'gap' ? <div key={i} className="md-gap" />
          : l.kind === 'code' ? <pre key={i} style={{ marginLeft: `${l.indent * 1.6}em` }}>{l.text}</pre>
          : (
            <div key={i} dir="auto" className={`md-line${l.head ? ' md-head' : ''}`} style={{ paddingLeft: `${l.indent * 1.6}em` }}>
              {l.mark ? <span className="md-mark">{l.mark}</span> : null}
              <span>{parts(refs ? inlineRefs(l.parts, text, overlay.homeRepo) : l.parts, asset)}</span>
            </div>
          ),
        )}
      </div>
    );
  const blocks = (list: Block[]): ReactNode[] =>
    list.map((b, i) =>
      b.kind === 'h' ? <h4 key={i} dir="auto">{parts(b.parts, asset)}</h4>
      : b.kind === 'p' ? <p key={i} dir="auto">{parts(b.parts, asset)}</p>
      : b.kind === 'code' ? <pre key={i}>{b.text}</pre>
      : b.kind === 'quote' ? <blockquote key={i}>{blocks(b.blocks)}</blockquote>
      : b.kind === 'table' ? (
        <div key={i} className="md-table">
          <table>
            <thead><tr>{b.head.map((h, j) => <th key={j} dir="auto">{parts(h, asset)}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((d, k) => <td key={k} dir="auto">{parts(d, asset)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )
      : b.kind === 'ul' ? <ul key={i}>{b.items.map((it, j) => <li key={j} dir="auto">{parts(it, asset)}</li>)}</ul>
      : <ol key={i}>{b.items.map((it, j) => <li key={j} dir="auto">{parts(it, asset)}</li>)}</ol>,
    );
  return <div className={`md ${className}`}>{blocks(tree)}</div>;
});
