import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, Subscription } from 'rxjs';

import { keepFresh } from '../../core/live-data';
import { IIdentityCheckRow, IdentityCheckStatus } from '../../core/models/admin.model';
import { AdminApiService } from '../../core/services/admin-api.service';
import { SkeletonTable } from '../../shared/skeleton';
import { IdentityWaitingService } from './identity-waiting.service';
import { STATUS_TABS, dayTime, kindLabel, statusLabel, whyHere } from './identity-labels';

const STATUSES = new Set<string>(STATUS_TABS.map((tab) => tab.status));

/**
 * ID checks (2026-12-21): students and alumni whose ID the photo check could
 * not confirm at sign-up, waiting on an Acheva admin. The text read from each
 * photo is never kept; the photos are, until the check is decided.
 */
@Component({
  selector: 'app-identity-checks',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SkeletonTable],
  template: `
    <div class="adm-page-head">
      <div>
        <h2 class="acva-heading-5 fw-500 m-0">ID checks</h2>
        <p class="acva-para-1 text-neutral-500 m-0">
          Students and alumni whose ID the photo check could not confirm at sign-up. Look at
          their photos, then confirm them or reject with a reason they will read.
        </p>
      </div>
    </div>

    <section class="adm-card" data-testid="identity-queue">
      <div class="adm-tabs" role="tablist" aria-label="ID checks by status">
        @for (tab of tabs; track tab.status) {
          <button
            type="button"
            role="tab"
            class="adm-tab"
            [class.adm-tab--on]="status() === tab.status"
            [attr.aria-selected]="status() === tab.status"
            [attr.data-testid]="'identity-tab-' + tab.status"
            (click)="choose(tab.status)"
          >
            {{ tab.label }}
            @if (tab.status === 'PENDING_REVIEW') {
              <span class="adm-tab__count">{{ waiting.count() }}</span>
            }
          </button>
        }
      </div>

      @if (loading()) {
        <app-skeleton-table [cols]="5" [rows]="4" />
      } @else if (rows().length === 0) {
        <p class="adm-empty" data-testid="identity-empty">{{ emptyLine() }}</p>
      } @else {
        <div class="ic__wrap">
          <table class="adm-table adm-table--rows">
            <thead>
              <tr>
                <th>Person</th>
                <th>University</th>
                <th>Photos</th>
                <th>{{ status() === 'PENDING_REVIEW' ? 'Waiting since' : 'Decided' }}</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.id) {
                <tr
                  tabindex="0"
                  [attr.data-testid]="'identity-row-' + row.id"
                  (click)="open(row)"
                  (keydown.enter)="open(row)"
                >
                  <td>
                    {{ row.fullName }}
                    <span class="adm-cell-sub">
                      {{ kind(row.kind) }} · {{ row.registrationNumber ?? 'No number' }}
                    </span>
                  </td>
                  <td data-label="University">{{ row.school?.name ?? '—' }}</td>
                  <td data-label="Photos">
                    {{ row.attemptCount }}
                    @if (row.status === 'PENDING_REVIEW') {
                      <span class="adm-cell-sub">{{ why(row) }}</span>
                    }
                  </td>
                  <td data-label="When">
                    {{ when(row.status === 'PENDING_REVIEW' ? row.reviewRequestedAt : row.decidedAt) }}
                  </td>
                  <td class="adm-aside">
                    <span
                      class="adm-chip"
                      [class.adm-chip--brand]="row.status === 'PENDING_REVIEW'"
                      [class.adm-chip--tint]="row.status === 'VERIFIED'"
                      [class.adm-chip--muted]="row.status === 'REJECTED'"
                    >
                      {{ label(row) }}
                    </span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: `
    .ic__wrap { overflow-x: auto; }
  `,
})
export class IdentityChecks {
  private readonly api = inject(AdminApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly waiting = inject(IdentityWaitingService);

  readonly tabs = STATUS_TABS;
  readonly status = signal<IdentityCheckStatus>('PENDING_REVIEW');
  readonly rows = signal<IIdentityCheckRow[]>([]);
  readonly loading = signal(true);

  readonly kind = kindLabel;
  readonly label = statusLabel;
  readonly why = whyHere;
  readonly when = dayTime;

  private request?: Subscription;

  constructor() {
    keepFresh(() => this.load(true));
    // The tab lives in the address, so Back from a check returns to it.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const wanted = params.get('status') ?? 'PENDING_REVIEW';
      this.status.set(STATUSES.has(wanted) ? (wanted as IdentityCheckStatus) : 'PENDING_REVIEW');
      this.load();
    });
  }

  choose(status: IdentityCheckStatus): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { status: status === 'PENDING_REVIEW' ? null : status },
    });
  }

  open(row: IIdentityCheckRow): void {
    void this.router.navigate(['/identity-checks', row.id]);
  }

  emptyLine(): string {
    switch (this.status()) {
      case 'PENDING_REVIEW':
        return 'Nobody is waiting. When the photo check cannot confirm someone, they appear here.';
      case 'VERIFIED':
        return 'No confirmed IDs yet.';
      default:
        return 'No rejected IDs.';
    }
  }

  private load(quiet = false): void {
    // A quiet reload that overtakes the first load still shows as loading.
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.loading.set(loud);
    if (!quiet && this.status() === 'PENDING_REVIEW') this.waiting.refresh();
    this.request = this.api
      .identityChecks(this.status())
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (resp) => this.rows.set(resp.data ?? []),
        error: () => {
          if (loud) this.rows.set([]);
        },
      });
  }
}
