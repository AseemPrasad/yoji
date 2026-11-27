// The counts behind every counter and app icon badge (src/shared/attention.ts), as one live query: the Mac's
// dock badge and the phone's home-screen badge read it, and push.ts sends the same number to the phone.
import { attention, HANDLED_WINDOW, type Attention } from '../src/shared/attention';
import type { QueryCtx } from './_generated/server';
import { canvasRows } from './agents';
import { captainRows } from './capy';
import { userQuery } from './lib';

/** The newest 300 unread, unarchived rows, read through by_unread so read rows cost nothing. */
export const unreadRows = (ctx: QueryCtx) =>
  ctx.db.query('inbox').withIndex('by_unread', (q) => q.eq('archived', false).eq('read', false)).order('desc').take(300);

/** Items a notification went out for that you've since read or archived, newest first, from the last day. */
export const handledIds = async (ctx: QueryCtx): Promise<string[]> =>
  (await ctx.db.query('inbox').withIndex('by_created', (q) => q.gt('createdAt', Date.now() - HANDLED_WINDOW)).order('desc').collect())
    .filter((i) => i.notifiedAt && (i.read || i.archived))
    .map((i) => i._id);

export async function attentionNow(ctx: QueryCtx): Promise<Attention> {
  const [inbox, canvas, captains] = await Promise.all([unreadRows(ctx), canvasRows(ctx), captainRows(ctx)]);
  return attention(inbox, canvas, captains);
}

/** The counts, and `handled`: notified items since read or archived, whose notifications the apps take down. */
export const counts = userQuery({
  args: {},
  handler: async (ctx): Promise<Attention & { handled: string[] }> => ({ ...(await attentionNow(ctx)), handled: await handledIds(ctx) }),
});
