import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, filter, fromEvent, share, tap } from 'rxjs';

/** Saves that finish together make one refresh. */
const SETTLE_MS = 50;
/** Coming back to the tab refreshes it, but not on every quick switch. */
const AWAY_MS = 10_000;

/**
 * Says when what is on screen should be read again: after anything is
 * created, changed or deleted (the live interceptor reports it), and when
 * the admin comes back to the tab.
 *
 * Nothing is stored here. A refresh is the page's own request again, so
 * there is no copy to clear at sign-out or when the school changes.
 *
 * A hand-kept copy lives in each portal. Change one, change all.
 */
@Injectable({ providedIn: 'root' })
export class LiveData {
  private readonly changes = new Subject<void>();
  private lastRefresh = Date.now();

  readonly refresh$ = this.changes.pipe(
    debounceTime(SETTLE_MS),
    tap(() => (this.lastRefresh = Date.now())),
    share(),
  );

  constructor() {
    const page = inject(DOCUMENT);
    fromEvent(page, 'visibilitychange')
      .pipe(
        filter(
          () => page.visibilityState === 'visible' && Date.now() - this.lastRefresh >= AWAY_MS,
        ),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.changes.next());
  }

  /** Something was created, changed or deleted. */
  changed(): void {
    this.changes.next();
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
