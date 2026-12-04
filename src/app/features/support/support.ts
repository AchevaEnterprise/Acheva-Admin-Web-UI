import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';

import { Skeleton } from '../../shared/skeleton';
import { ToastService } from '../../core/services/toast.service';
import { ViewportService } from '../../core/services/viewport';
import { ChatThread } from './chat-thread';
import {
  IConversationSummary,
  IMessage,
  IStreamEvent,
} from './messaging.model';
import { MessagingService } from './messaging.service';
import {
  appendMessage,
  lastMessageFrom,
  mergeInbox,
  mergeThread,
  messageFrom,
  settleLastMessage,
  settleMessage,
  withLastMessage,
} from './inbox-sync';
import { listTimestamp } from './message-day';
import { readablePreview } from './readable-text';

/**
 * The support desk: every ticket raised from either portal, and the reply box.
 *
 * A queue rather than a mailbox. Any admin sees every thread — not only the
 * ones they have already touched — because a question that arrived while you
 * were on leave is still a question, and a helpdesk whose oldest tickets are
 * invisible to whoever is on duty is worse than no helpdesk. The server
 * enforces that: an admin listing conversations gets all SUPPORT rows, and
 * joins a thread the first time they open it so their own unread count and
 * read receipts start working.
 *
 * Replies go out as "Acheva Support", never under a personal name. The person
 * answering may change between two messages, and a user should not come to
 * expect whoever replied last time.
 */
@Component({
  selector: 'app-support',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, Skeleton, ChatThread],
  templateUrl: './support.html',
  styleUrl: './support.scss',
})
export class Support implements OnInit {
  private readonly messaging = inject(MessagingService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly viewport = inject(ViewportService);
  readonly isMobile = this.viewport.isMobile;

  readonly tickets = signal<IConversationSummary[]>([]);
  readonly messages = signal<IMessage[]>([]);
  readonly active = signal<IConversationSummary | null>(null);
  readonly loadingQueue = signal(true);
  readonly loadingThread = signal(false);
  readonly search = signal('');
  /** Unanswered first, or just the newest? Defaults to what needs a reply. */
  readonly unansweredOnly = signal(false);

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const rows = this.unansweredOnly()
      ? this.tickets().filter((t) => t.unread > 0)
      : this.tickets();

    if (!term) return rows;
    return rows.filter(
      (t) =>
        (t.title ?? '').toLowerCase().includes(term) ||
        (t.subtitle ?? '').toLowerCase().includes(term) ||
        (t.lastMessage?.preview ?? '').toLowerCase().includes(term)
    );
  });

  readonly waiting = computed(
    () => this.tickets().filter((t) => t.unread > 0).length
  );

  constructor() {
    // Phone: an open ticket takes the whole screen, composer at the foot,
    // so the bars step aside — and come back when it closes.
    effect(() => this.viewport.hideChrome.set(this.isMobile() && !!this.active()));
    this.destroyRef.onDestroy(() => this.viewport.hideChrome.set(false));
  }

  /** Phone: back from a ticket to the queue. */
  closeTicket(): void {
    this.active.set(null);
    this.messaging.setActiveConversation(null);
  }

  ngOnInit(): void {
    this.loadQueue();

    this.messaging.start();
    this.messaging.stream$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => this.onStreamEvent(event));

    // The stream was down, or the tab was away: refetch the queue and the
    // open ticket.
    this.messaging.resync$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.loadQueue();
        const open = this.active();
        if (open) this.loadThread(open.id);
      });

    this.destroyRef.onDestroy(() => this.messaging.setActiveConversation(null));
  }

  /** Only the newest queue request may write the list; see the staff inbox. */
  private queueRequest = 0;

  private loadQueue(): void {
    const request = ++this.queueRequest;
    this.messaging
      .inbox()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resp) => {
          if (request !== this.queueRequest) return;
          this.tickets.set(
            mergeInbox(
              this.tickets(),
              resp.data.conversations.filter((c) => c.kind === 'SUPPORT'),
              this.active()?.id ?? null
            )
          );
          this.loadingQueue.set(false);
        },
        error: () => this.loadingQueue.set(false),
      });
  }

  open(ticket: IConversationSummary): void {
    this.active.set(ticket);
    this.messaging.setActiveConversation(ticket.id);
    this.loadingThread.set(true);
    this.messages.set([]);
    this.loadThread(ticket.id);
    // The pill goes now; the server is told once, when the ticket has loaded.
    this.zeroUnread(ticket.id);
  }

  /**
   * Fetch the open ticket. A resync lays the fresh page over what is on
   * screen, keeping replies still sending; a reply for a ticket no longer
   * open is dropped.
   */
  private loadThread(conversationId: string): void {
    this.messaging
      .thread(conversationId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resp) => {
          if (this.active()?.id !== conversationId) return;
          const fresh = [...resp.data.messages].reverse();
          this.messages.update((rows) => mergeThread(rows, fresh));
          this.loadingThread.set(false);
          if (resp.data.conversation.unread > 0) this.clearUnread(conversationId);
        },
        error: () => {
          if (this.active()?.id === conversationId) this.loadingThread.set(false);
        },
      });
  }

  private zeroUnread(conversationId: string): void {
    this.tickets.update((rows) =>
      rows.map((row) =>
        row.id === conversationId && row.unread > 0 ? { ...row, unread: 0 } : row
      )
    );
  }

  private clearUnread(conversationId: string): void {
    this.zeroUnread(conversationId);
    this.messaging
      .markRead(conversationId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ error: () => undefined });
  }

  send(body: string): void {
    const ticket = this.active();
    if (!body || !ticket) return;

    const localId = `pending-${Date.now()}`;
    const at = new Date().toISOString();
    this.messages.update((rows) => [
      ...rows,
      {
        id: localId,
        body,
        kind: 'TEXT',
        sender: null,
        mine: true,
        createdAt: at,
        pending: true,
        read: false,
      },
    ]);
    // The row moves with the bubble, not a round trip later.
    this.tickets.update((rows) =>
      withLastMessage(
        rows,
        ticket.id,
        { preview: body, at, sender: null, mine: true, read: false, pending: true, localId },
        'keep'
      )
    );

    this.messaging
      .send(ticket.id, body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resp) => {
          this.messages.update((rows) => settleMessage(rows, localId, resp.data));
          this.tickets.update((rows) =>
            settleLastMessage(rows, ticket.id, localId, resp.data)
          );
        },
        error: () => {
          this.messages.update((rows) =>
            rows.map((row) =>
              row.id === localId ? { ...row, pending: false, failed: true } : row
            )
          );
          this.tickets.update((rows) =>
            settleLastMessage(rows, ticket.id, localId, null)
          );
          this.toast.error('That reply did not send. Check your connection.');
        },
      });
  }

  private onStreamEvent(event: IStreamEvent): void {
    if (event.type === 'conversation:new') {
      this.loadQueue();
      return;
    }

    if (event.type === 'message:read') {
      this.applyReadReceipt(event);
      return;
    }

    if (event.type !== 'message:new') return;

    const { conversationId } = event.payload;

    // A ticket this session has not seen is a NEW one — refetch rather than
    // invent a row, so it arrives with the requester's real name attached.
    if (!this.tickets().some((t) => t.id === conversationId)) {
      this.loadQueue();
      return;
    }

    // The open ticket gets the bubble AND its row moves with it; any other
    // ticket moves up with one more unread.
    const isOpen = this.active()?.id === conversationId;
    this.tickets.update((rows) =>
      withLastMessage(rows, conversationId, lastMessageFrom(event), isOpen ? 'clear' : 'add')
    );

    if (isOpen) {
      this.messages.update((rows) => appendMessage(rows, messageFrom(event)));
      this.clearUnread(conversationId);
    }
  }

  private applyReadReceipt(event: IStreamEvent): void {
    const { conversationId } = event.payload;
    const readAt = new Date(event.payload.at ?? Date.now()).getTime();

    if (this.active()?.id === conversationId) {
      this.messages.update((rows) =>
        rows.map((row) =>
          row.mine && !row.read && new Date(row.createdAt).getTime() <= readAt
            ? { ...row, read: true }
            : row
        )
      );
    }
  }

  initials(ticket: IConversationSummary): string {
    return (ticket.title ?? '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('');
  }

  /** A preview safe to print — never raw ciphertext. See `readable-text.ts`. */
  previewOf(conversation: IConversationSummary): string {
    return readablePreview(conversation.lastMessage?.preview);
  }

  /** Time for today's tickets, a day for anything older. */
  stampFor(ticket: IConversationSummary): string {
    return listTimestamp(ticket.lastMessage?.at);
  }

  trackById = (_: number, item: { id: string }) => item.id;
}
