import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval, startWith, switchMap } from 'rxjs';

import { AdminApiService } from '../../core/services/admin-api.service';

/** How often the menu badge asks how many IDs wait on Acheva. */
const POLL_MS = 60_000;

/**
 * The ID checks badge (2026-12-21): how many students and alumni wait on an
 * Acheva admin to look at their ID photos. Polled like the bell; the pages
 * call `refresh()` after a decision so the count drops at once.
 */
@Injectable({ providedIn: 'root' })
export class IdentityWaitingService {
  private readonly api = inject(AdminApiService);
  private started = false;

  readonly count = signal(0);
  readonly label = computed(() => (this.count() > 99 ? '99+' : String(this.count())));

  /** Called once by the shell; later calls do nothing. */
  start(destroyRef: DestroyRef): void {
    if (this.started) return;
    this.started = true;
    destroyRef.onDestroy(() => (this.started = false));
    interval(POLL_MS)
      .pipe(
        startWith(0),
        switchMap(() => this.api.identityChecksWaiting()),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe({ next: (resp) => this.count.set(resp.data?.count ?? 0), error: () => undefined });
  }

  refresh(): void {
    this.api.identityChecksWaiting().subscribe({
      next: (resp) => this.count.set(resp.data?.count ?? 0),
      error: () => undefined,
    });
  }
}
