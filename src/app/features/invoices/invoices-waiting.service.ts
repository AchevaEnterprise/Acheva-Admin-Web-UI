import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, interval, merge, of, startWith, switchMap } from 'rxjs';

import { LiveData } from '../../core/live-data';
import { IInvoicesWaiting } from '../../core/models/invoice.model';
import { InvoicesAdminApiService } from './invoices-api.service';

/** How often the menu badge asks what waits on Acheva. */
const POLL_MS = 60_000;

/**
 * The Invoices badge (white-label §8): partners' "we paid" messages Acheva
 * has not answered, and invoices past their due day. Polled like the bell,
 * and read again after every save so the count moves at once.
 * A failed poll keeps the last count and the next poll tries again.
 */
@Injectable({ providedIn: 'root' })
export class InvoicesWaitingService {
  private readonly api = inject(InvoicesAdminApiService);
  private readonly live = inject(LiveData);
  private started = false;

  readonly waiting = signal<IInvoicesWaiting>({ notices: 0, overdue: 0 });
  readonly count = computed(() => this.waiting().notices + this.waiting().overdue);
  readonly label = computed(() => (this.count() > 99 ? '99+' : String(this.count())));
  /** "2 messages to answer, 1 overdue" for a screen reader. */
  readonly aria = computed(() => {
    const { notices, overdue } = this.waiting();
    const parts: string[] = [];
    if (notices) parts.push(`${notices} ${notices === 1 ? 'message' : 'messages'} to answer`);
    if (overdue) parts.push(`${overdue} overdue`);
    return parts.join(', ');
  });

  /** Called once by the shell; later calls do nothing. */
  start(destroyRef: DestroyRef): void {
    if (this.started) return;
    this.started = true;
    destroyRef.onDestroy(() => (this.started = false));
    merge(interval(POLL_MS), this.live.refresh$)
      .pipe(
        startWith(0),
        // Caught inside, so one failed poll never ends the polling.
        switchMap(() => this.api.waiting().pipe(catchError(() => of(null)))),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe((waiting) => {
        if (waiting) this.waiting.set(waiting);
      });
  }

  refresh(): void {
    this.api.waiting().subscribe({ next: (waiting) => this.waiting.set(waiting), error: () => undefined });
  }
}
