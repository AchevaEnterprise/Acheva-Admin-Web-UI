import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, interval, merge, of, startWith, switchMap } from 'rxjs';

import { LiveData } from '../../core/live-data';
import { AdminApiService } from '../../core/services/admin-api.service';

/** How often the menu badge asks how many IDs wait on Acheva. */
const POLL_MS = 60_000;

/**
 * The ID checks badge (2026-12-21): how many students and alumni wait on an
 * Acheva admin to look at their ID photos. Polled like the bell, and read
 * again after every save so the count drops at once.
 */
@Injectable({ providedIn: 'root' })
export class IdentityWaitingService {
  private readonly api = inject(AdminApiService);
  private readonly live = inject(LiveData);
  private started = false;

  readonly count = signal(0);
  readonly label = computed(() => (this.count() > 99 ? '99+' : String(this.count())));

  /** Called once by the shell; later calls do nothing. */
  start(destroyRef: DestroyRef): void {
    if (this.started) return;
    this.started = true;
    destroyRef.onDestroy(() => (this.started = false));
    merge(interval(POLL_MS), this.live.refresh$)
      .pipe(
        startWith(0),
        // Caught inside, so one failed poll never ends the polling.
        switchMap(() => this.api.identityChecksWaiting().pipe(catchError(() => of(null)))),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe((resp) => {
        if (resp) this.count.set(resp.data?.count ?? 0);
      });
  }

  refresh(): void {
    this.api.identityChecksWaiting().subscribe({
      next: (resp) => this.count.set(resp.data?.count ?? 0),
      error: () => undefined,
    });
  }
}
