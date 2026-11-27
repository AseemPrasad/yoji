// Agents › Chats: a plain conversation with a model, like ChatGPT or Claude, for quick questions. It has no tools and
// nothing from yoji in it, so it can't read or change tasks, the calendar or the Inbox. A plain chat is an agentChats row
// marked `plain` (yoji Agent's own chats leave it out) with its messages in agentMessages, and it runs on the model its
// new chat picked (agentChats.model), or Settings › Chats' default when that one's key is gone.
import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import { internalAction, internalQuery } from './_generated/server';
import { generate, type ChatTurn } from './ai';
import { userMutation, userQuery } from './lib';
import { makePick } from './models';

/** How many earlier messages a reply sees. */
const HISTORY = 40;

const system = (today: string, timezone: string) =>
  `You are a helpful assistant. Today is ${today} (${timezone}). Answer in clear, short Markdown. This is a plain chat: you can't see or change anything in the person's apps, so if they ask about their own tasks, calendar or inbox, say that yoji Agent (⌘J) can help with those.`;

/** The 60 newest plain chats, each with `working` while its last reply is going, `repliedAt` once it finished, and its model. */
export const list = userQuery({
  args: {},
  handler: async (ctx) =>
    Promise.all((await ctx.db.query('agentChats').withIndex('by_updated').order('desc').filter((q) => q.eq(q.field('plain'), true)).take(60)).map(async (c) => {
      const last = await ctx.db.query('agentMessages').withIndex('by_chat', (q) => q.eq('chatId', c._id)).order('desc').first();
      const working = last?.status === 'working';
      const repliedAt = last?.role === 'assistant' && !working ? last.doneAt ?? last.createdAt : undefined;
      return { _id: c._id, title: c.title, updatedAt: c.updatedAt, working, ...(repliedAt ? { repliedAt } : {}), ...(c.model ? { model: { provider: c.model.provider, model: c.model.model } } : {}) };
    })),
});

/**
 * Adds your message and a reply that fills in when the model answers. No chatId starts a chat, on `model` when the new
 * chat picked one. A requestId already here answers with the turn it made, so a resend never asks twice.
 */
export const send = userMutation({
  args: { chatId: v.optional(v.string()), text: v.string(), today: v.string(), timezone: v.string(), requestId: v.optional(v.string()), model: v.optional(v.object({ provider: v.string(), model: v.string() })) },
  handler: async (ctx, { chatId, text, today, timezone, requestId, model }) => {
    if (requestId) {
      const had = await ctx.db.query('agentMessages').withIndex('by_request', (q) => q.eq('requestId', requestId)).first();
      if (had) {
        const reply = await ctx.db.query('agentMessages').withIndex('by_chat', (q) => q.eq('chatId', had.chatId)).filter((q) => q.and(q.eq(q.field('role'), 'assistant'), q.gt(q.field('_creationTime'), had._creationTime))).first();
        return { chatId: had.chatId as string, messageId: (reply?._id ?? had._id) as string };
      }
    }
    const body = text.trim();
    if (!body) throw new ConvexError('Type a message');
    if (body.length > 20000) throw new ConvexError('That message is too long');
    const now = Date.now();
    let chat = chatId ? ctx.db.normalizeId('agentChats', chatId) : null;
    if (chat) {
      const row = await ctx.db.get(chat);
      if (!row?.plain) throw new ConvexError('That chat was deleted');
      const last = await ctx.db.query('agentMessages').withIndex('by_chat', (q) => q.eq('chatId', chat!)).order('desc').first();
      if (last?.status === 'working') throw new ConvexError('Still answering');
      await ctx.db.patch(chat, { updatedAt: now });
    } else {
      const pick = model ? await makePick(ctx, model.provider, model.model) : null;
      chat = await ctx.db.insert('agentChats', { title: body.replace(/\s+/g, ' ').slice(0, 60), createdAt: now, updatedAt: now, plain: true, ...(pick ? { model: pick } : {}) });
    }
    await ctx.db.insert('agentMessages', { chatId: chat, role: 'user', text: body, status: 'done', steps: [], cards: [], ...(requestId ? { requestId } : {}), createdAt: now });
    const reply = await ctx.db.insert('agentMessages', { chatId: chat, role: 'assistant', text: '', status: 'working', steps: [], cards: [], today, timezone, createdAt: now + 1 });
    await ctx.scheduler.runAfter(0, internal.plainChats.run, { messageId: reply });
    return { chatId: chat as string, messageId: reply as string };
  },
});

export const turn = internalQuery({
  args: { messageId: v.id('agentMessages') },
  handler: async (ctx, { messageId }) => {
    const reply = await ctx.db.get(messageId);
    if (!reply || reply.status !== 'working') return null;
    const all = await ctx.db.query('agentMessages').withIndex('by_chat', (q) => q.eq('chatId', reply.chatId)).collect();
    const before = all.slice(0, all.findIndex((m) => m._id === messageId)).filter((m) => m.text.trim()).slice(-HISTORY);
    return { chatId: reply.chatId, today: reply.today ?? '', timezone: reply.timezone ?? 'UTC', before: before.map((m) => ({ role: m.role, text: m.text })) };
  },
});

export const run = internalAction({
  args: { messageId: v.id('agentMessages') },
  handler: async (ctx, { messageId }) => {
    const t = await ctx.runQuery(internal.plainChats.turn, { messageId });
    if (!t) return;
    const messages: ChatTurn[] = [{ role: 'system', content: system(t.today, t.timezone) }, ...t.before.map((m) => ({ role: m.role, content: m.text }))];
    const end = (text: string, status: 'done' | 'error') => ctx.runMutation(internal.agent.finish, { messageId, text, status });
    try {
      const r = await generate(ctx, messages, {}, { chat: t.chatId });
      if (!r) return void (await end('This chat needs a model. Connect one in Settings › Chats, then ask again.', 'error'));
      await end(r.text?.trim() || 'The model sent back an empty answer.', r.text?.trim() ? 'done' : 'error');
    } catch (e) {
      await end(e instanceof Error ? e.message : String(e), 'error');
    }
  },
});
