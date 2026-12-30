import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, filter, fromEvent } from 'rxjs';

/** Saves that finish together make one refresh. */
const SETTLE_MS = 50;
/** Coming back to the tab refreshes it, but not on every quick switch. */
const AWAY_MS = 10_000;
/**
 * Someone else's change reaches every open screen at the same moment. Each
 * waits its own short while, so they do not all ask the API at once.
 */
const HEARD_MS = 500;
const SPREAD_MS = 4_000;

/** One round of reading again what is on screen. */
export interface Refresh {
  /** It follows a save made here, so the person is waiting to see it. */
  readonly saved: boolean;
  /** Its requests still out. */
  open: number;
  /** The person has been told that it failed. */
  told: boolean;
}

/**
 * Says when what is on screen should be read again: after anything is
 * created, changed or deleted here (the live interceptor reports it), when
 * the API says someone else changed something (the message stream reports
 * it), and when the person comes back to the tab.
 *
 * Nothing is stored here. A refresh is the page's own request again, so
 * there is no copy to clear at sign-out or when the office changes.
 *
 * A new page calls `keepFresh(() => this.load(true))` in its constructor and
 * does not call `load()` after a save: the save announces itself.
 *
 * The live interceptor tries a refresh that fails again, and says so when it
 * leaves a save unseen.
 *
 * A hand-kept copy lives in each portal. Change one, change all. Only
 * `SPREAD_MS` may differ: wider where more people are signed in at once.
 */
@Injectable({ providedIn: 'root' })
export class LiveData {
  private readonly page = inject(DOCUMENT);
  private readonly changes = new Subject<void>();
  private readonly refreshes = new Subject<void>();
  private lastRefresh = Date.now();
  private last?: Refresh;
  /** Something was saved here since the last refresh. */
  private saved = false;

  /** When someone else's change was last heard of. */
  private heardAt = 0;
  /** Heard of while the tab was away, or not read: refresh on the way back. */
  private missed = false;
  private timer?: ReturnType<typeof setTimeout>;

  readonly refresh$ = this.refreshes.asObservable();

  /** Set while the pages send their requests again, for the interceptors. */
  refreshing: Refresh | null = null;

  constructor() {
    this.changes.pipe(debounceTime(SETTLE_MS), takeUntilDestroyed()).subscribe(() => {
      this.lastRefresh = Date.now();
      this.missed = false;
      // This one replaces requests still out, and takes on their save.
      const unseen = !!this.last?.open && this.last.saved && !this.last.told;
      this.last = { saved: this.saved || unseen, open: 0, told: false };
      this.saved = false;
      this.within(this.last, () => this.refreshes.next());
    });

    fromEvent(this.page, 'visibilitychange')
      .pipe(
        filter(() => this.visible() && (this.missed || Date.now() - this.lastRefresh >= AWAY_MS)),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.changes.next());
  }

  /** Something was created, changed or deleted here. */
  changed(): void {
    this.saved = true;
    this.changes.next();
  }

  /** Sends requests as part of a refresh. */
  within<T>(refresh: Refresh, send: () => T): T {
    const before = this.refreshing;
    this.refreshing = refresh;
    try {
      return send();
    } finally {
      this.refreshing = before;
    }
  }

  /** Part of a refresh could not be read. True when the person should hear of it. */
  failed(refresh: Refresh): boolean {
    this.missed = true;
    if (!refresh.saved || refresh.told) return false;
    refresh.told = true;
    return true;
  }

  /**
   * Someone else changed something, or the stream was down and may have
   * missed it. One refresh covers everything heard of before it is sent.
   */
  heard(): void {
    this.heardAt = Date.now();
    this.timer ??= setTimeout(
      () => {
        this.timer = undefined;
        // A save here, or coming back to the tab, already asked again.
        if (this.lastRefresh > this.heardAt) return;
        if (this.visible()) this.changes.next();
        else this.missed = true;
      },
      HEARD_MS + Math.random() * SPREAD_MS,
    );
  }

  private visible(): boolean {
    return this.page.visibilityState === 'visible';
  }
}

/**
 * Keep a page fresh for as long as it is open. Call it in the constructor
 * with the page's quiet reload: one that shows no skeleton, leaves what is on
 * screen when it fails, and never writes over a form being filled in.
 */
export function keepFresh(reload: () => void): void {
  inject(LiveData)
    .refresh$.pipe(takeUntilDestroyed())
    .subscribe(() => reload());
}

/** Nothing typed since: the form holds exactly what was sent. */
export function sameValues(now: object, sent: object): boolean {
  return JSON.stringify(now) === JSON.stringify(sent);
}
