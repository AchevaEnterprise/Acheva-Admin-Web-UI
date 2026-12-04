import {
  IConversationSummary,
  ILastMessage,
  IMessage,
  IStreamEvent,
} from './messaging.model';

/**
 * One rule for every change to the thread list and the open conversation, so
 * the two always tell the same story.
 *
 * A row's preview and the bubbles beside it come from different places — the
 * row from the inbox, the bubbles from the thread — and every change to one
 * has to reach the other. Found 2026-12-04: a message arriving in the thread
 * you had OPEN added its bubble and never touched the row, which went on
 * saying "No messages yet" beside the message it described. Pages change
 * either list only through these functions.
 *
 * Hand-kept copy in all three apps, like `message-day.ts`.
 */

/** What a message landing in a thread does to its unread count. */
export type UnreadChange = 'keep' | 'add' | 'clear';

const time = (iso: string | null | undefined): number => {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(at) ? -Infinity : at;
};

/** Make `last` the thread's newest message and move the thread to the top. */
export function withLastMessage(
  rows: IConversationSummary[],
  conversationId: string,
  last: ILastMessage,
  unread: UnreadChange
): IConversationSummary[] {
  const found = rows.find((row) => row.id === conversationId);
  if (!found) return rows;

  const updated: IConversationSummary = {
    ...found,
    lastMessage: last,
    unread:
      unread === 'add'
        ? found.unread + 1
        : unread === 'clear'
          ? 0
          : found.unread,
    updatedAt: last.at ?? found.updatedAt,
  };
  return [updated, ...rows.filter((row) => row.id !== conversationId)];
}

/**
 * My message reached the server (`saved`), or did not (`null`).
 *
 * Settles the row only while it still shows THAT message — if a reply has
 * landed since, the row is the reply's and stays so.
 */
export function settleLastMessage(
  rows: IConversationSummary[],
  conversationId: string,
  localId: string,
  saved: IMessage | null
): IConversationSummary[] {
  return rows.map((row) => {
    const last = row.lastMessage;
    if (row.id !== conversationId || !last || last.localId !== localId) {
      return row;
    }
    if (!saved) {
      return { ...row, lastMessage: { ...last, pending: false, failed: true } };
    }
    return {
      ...row,
      lastMessage: {
        preview: last.preview,
        at: saved.createdAt,
        sender: saved.sender,
        mine: true,
        read: last.read ?? false,
      },
      updatedAt: saved.createdAt,
    };
  });
}

/** The row's newest message, for one that arrived on the stream. */
export function lastMessageFrom(event: IStreamEvent): ILastMessage {
  const { body, preview, sender, createdAt } = event.payload;
  return {
    preview: body ?? preview ?? '',
    at: createdAt ?? new Date().toISOString(),
    sender: sender ?? null,
    mine: false,
    read: false,
  };
}

/** The bubble, for a message that arrived on the stream. */
export function messageFrom(event: IStreamEvent): IMessage {
  const { messageId, body, preview, sender, createdAt } = event.payload;
  return {
    id: messageId ?? `live-${Date.now()}`,
    body: body ?? preview ?? '',
    kind: 'TEXT',
    sender: sender ?? null,
    mine: false,
    createdAt: createdAt ?? new Date().toISOString(),
  };
}

/** Add a bubble at the foot of the thread, unless it is already there. */
export function appendMessage(rows: IMessage[], message: IMessage): IMessage[] {
  return rows.some((row) => row.id === message.id) ? rows : [...rows, message];
}

/**
 * The server has my message: the pending bubble becomes its copy — once, even
 * when a refetch has already brought that copy in.
 */
export function settleMessage(
  rows: IMessage[],
  localId: string,
  saved: IMessage
): IMessage[] {
  if (rows.some((row) => row.id === saved.id)) {
    return rows.filter((row) => row.id !== localId);
  }
  return rows.map((row) => (row.id === localId ? saved : row));
}

/**
 * Lay a fresh inbox over the rows on screen.
 *
 * A response can be OLDER than the screen: a message that arrived live while
 * the request was in flight is already on its row, and a snapshot read a
 * moment before it was written would put the old preview back. So each row
 * keeps whichever newest message is newer, by the server's own clock. The
 * thread being read has nothing unread, whatever the snapshot says.
 */
export function mergeInbox(
  onScreen: IConversationSummary[],
  fresh: readonly IConversationSummary[],
  openId: string | null
): IConversationSummary[] {
  const shown = new Map(onScreen.map((row) => [row.id, row]));

  return fresh
    .map((row) => {
      const local = shown.get(row.id);
      const merged =
        local && time(local.lastMessage?.at) > time(row.lastMessage?.at)
          ? {
              ...row,
              lastMessage: local.lastMessage,
              unread: local.unread,
              updatedAt: local.updatedAt,
            }
          : row;
      return merged.id === openId ? { ...merged, unread: 0 } : merged;
    })
    .sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
}

/**
 * Lay a fresh page of the thread (oldest first) over the bubbles on screen.
 *
 * The server's copy wins for everything it has. Kept from the screen: what is
 * still sending or did not send — never drop what somebody typed — and a
 * bubble that arrived live after the page was read.
 */
export function mergeThread(
  onScreen: IMessage[],
  fresh: readonly IMessage[]
): IMessage[] {
  const known = new Set(fresh.map((message) => message.id));
  const newest = fresh.length
    ? time(fresh[fresh.length - 1].createdAt)
    : -Infinity;

  const kept = onScreen.filter(
    (message) =>
      !known.has(message.id) &&
      (message.pending || message.failed || time(message.createdAt) > newest)
  );
  return [...fresh, ...kept];
}
