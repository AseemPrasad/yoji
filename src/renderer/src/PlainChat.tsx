// A plain chat in Agents › Chats: a conversation with a model, like ChatGPT or Claude, with no tools
// (convex/plainChats.ts). A new one has the model pill, which starts on Settings › Chats' default; a chat that started
// names its model beside its title and keeps it.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { plainSend, useAgentMessages, useAgentModel, usePlainChats } from '../../shared/agentClient';
import { choiceOf, type AgentModelRef } from '../../shared/agentModels';
import { useAgentModels } from './AgentModelPicker';
import { ChatFace, ChatPicker, defaultPick } from './AgentsBeta';
import { AgentPaneHead, ThinkingIcon } from './agentsUi';
import { useAutoGrow, useStickToBottom } from './autoGrow';
import { sendIcon } from './Captains';
import { errorText, useAgentConn } from './data';
import { Folded } from './Folded';
import { ChannelPicker, ChipField, useChannelTags, withChannelChips } from './ChannelTags';
import { Markdown } from './Markdown';
import { toast } from './store';
import { plainKey } from '../../shared/agentsPanel';
import { useT } from '../../shared/i18n/react';

/** The plain chat a row key in the Agents list names (agentsPanel plainKey). */
export const plainOf = (key: string | null): string | null => (key?.startsWith('plain:') ? key.slice(6) : null);

/** `id` null is a new chat: nothing exists until its first send, which calls onStarted with the chat's row key. */
export function PlainChatPane({ id, onStarted }: { id: string | null; onStarted?: (key: string) => void }): ReactElement {
  const t = useT();
  const conn = useAgentConn(), chats = usePlainChats(conn), messages = useAgentMessages(conn, id), start = useAgentModel(conn), built = useAgentModels().built;
  const chat = id ? chats?.find((c) => c._id === id) : undefined;
  const [model, setModel] = useState<AgentModelRef | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const box = useRef<HTMLTextAreaElement>(null), doc = useRef<HTMLDivElement>(null);
  useAutoGrow(box, text);
  useStickToBottom(doc);
  const tags = useChannelTags(box, text, setText);
  useEffect(() => box.current?.focus(), [id]);
  const pick = id ? chat?.model ?? defaultPick(start) : model ?? defaultPick(start);
  const modelName = (built && built.list.items.find((x) => x.id === choiceOf(built.refs, pick)?.modelId)?.name) || undefined;
  const working = !!messages?.some((m) => m.status === 'working');
  const send = async () => {
    const body = text.trim();
    if (!body || !conn || sending || working) return;
    setSending(true);
    try {
      const r = await plainSend(conn, tags.encode(body), id, requestId.current, id ? null : model ?? defaultPick(start));
      requestId.current = crypto.randomUUID();
      setText('');
      tags.clear();
      if (!id) onStarted?.(plainKey(r.chatId));
    } catch (e) {
      toast(errorText(e), false, 'error');
    } finally {
      setSending(false);
    }
  };
  const title = chat?.title ?? t('chats.new');
  const rows = useMemo(() => (messages ?? []).map((m) =>
    m.role === 'user' ? (
      <div key={m._id} className="ag-you" data-place={m._id}><div className="ag-bubble" dir="auto"><Folded text={m.text} render={withChannelChips} /></div></div>
    ) : m.status === 'working' ? (
      <div key={m._id} className="ag-wait" role="status"><ThinkingIcon size={14} live /><span className="ag-shimmer">{t('chats.thinking')}</span></div>
    ) : (
      <div key={m._id} className="ag-msg" data-place={m._id}>
        <div className="ag-msg-b">
          <Markdown className={`ag-text ${m.status === 'error' ? 'dim' : ''}`} text={m.text} />
        </div>
      </div>
    ),
  ), [messages, t]);
  return (
    <article className="ibx-pane ag-pane ag-plain" aria-label={title}>
      <AgentPaneHead face={<ChatFace source="model" size={20} />} title={title} via={modelName} />
      <div className="ibx-doc ag-doc" ref={doc}>
        {!id ? <div className="ag-none">{t('agents.list.plainIntro')}</div> : null}
        {rows}
      </div>
      <div className="ibx-reply cap-reply cap-reply-beta">
        <div className="ibx-reply-main">
          <ChannelPicker tags={tags} />
          <ChipField tags={tags}>
          <textarea
            ref={box}
            dir="auto"
            rows={1}
            value={text}
            placeholder={t(id ? 'chats.reply' : 'chats.ask')}
            aria-label={t('chats.message')}
            disabled={sending}
            onChange={(e) => (setText(e.target.value), tags.watch(e.target.value, e.target.selectionStart))}
            onKeyDown={(e) => {
              if (tags.onKey(e)) return;
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          </ChipField>
        </div>
        <div className="cap-reply-row">
          {id ? null : <ChatPicker variant="composer" caption={t('chats.new')} model={model} inherit={defaultPick(start)} onModel={setModel} disabled={sending} />}
          <span className="sp" />
          <button type="button" className="ibx-send" aria-label={t('chats.send')} aria-busy={sending || undefined} disabled={sending || working || !text.trim()} onClick={() => void send()}>{sendIcon}</button>
        </div>
      </div>
    </article>
  );
}
