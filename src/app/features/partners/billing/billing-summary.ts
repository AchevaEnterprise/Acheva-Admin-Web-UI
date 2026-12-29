import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { formatNaira } from '../../../core/naira';
import { Skeleton } from '../../../shared/skeleton';
import { PartnerBillingApiService } from './billing-api.service';
import { IBillingOverview } from './billing.model';

/**
 * A partner's billing in four lines, on its page's side column, with the
 * way to the whole of it (`/partners/:id/billing`). It loads on its own, so
 * a slow or failed answer never holds the partner's page back.
 */
@Component({
  selector: 'app-partner-billing-summary',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Skeleton],
  template: `
    <section class="adm-card" data-testid="partner-billing-card">
      <h3 class="adm-section-title">Billing</h3>
      @if (overview(); as data) {
        <dl class="adm-dl pbs__dl">
          <dt>Acheva's charge</dt>
          <dd data-testid="partner-billing-acheva">{{ today(data.charges.achevaCharge.current?.amountKobo) }}</dd>
          <dt>Their charge</dt>
          <dd>{{ today(data.charges.partnerCharge.current?.amountKobo) }}</dd>
          <dt>Paystack</dt>
          <dd data-testid="partner-billing-paystack">{{ paystack() }}</dd>
          <dt>Owed to Acheva</dt>
          <dd>{{ naira(data.counts.totals.achevaOwedKobo) }}</dd>
        </dl>
      } @else if (failed()) {
        <p class="pbs__muted m-0">Billing could not be loaded here. Open it to try again.</p>
      } @else {
        <app-skeleton width="80%" height="1rem" />
        <app-skeleton width="60%" height="1rem" class="mt-2" />
      }
      <div class="pbs__actions">
        <a class="adm-btn adm-btn--outline pbs__open" [routerLink]="['/partners', partnerId(), 'billing']" data-testid="partner-billing-open">
          Open billing
        </a>
      </div>
    </section>
  `,
  styles: `
    .pbs__dl { grid-template-columns: max-content minmax(0, 1fr); column-gap: 12px; }
    .pbs__muted { color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .pbs__actions { display: flex; margin-top: 16px; }
    .pbs__open { min-height: 44px; text-decoration: none; }
  `,
})
export class PartnerBillingSummary {
  private readonly api = inject(PartnerBillingApiService);

  readonly partnerId = input.required<string>();
  /** Bumped by the page after a change, so the summary reads afresh. */
  readonly version = input(0);

  readonly overview = signal<IBillingOverview | null>(null);
  readonly failed = signal(false);
  private request?: Subscription;

  readonly naira = formatNaira;

  readonly paystack = computed(() => {
    const status = this.overview()?.paystack;
    if (!status?.connected) return 'Not connected';
    if (status.stopped) return 'Payments stopped';
    return status.checkoutsOpen ? 'Taking payments' : 'Payments paused';
  });

  constructor() {
    effect(() => {
      const id = this.partnerId();
      this.version();
      untracked(() => this.load(id));
    });
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
  }

  /** A template's `current?.amountKobo` is null, not undefined, when there is no period today. */
  today(kobo: number | null | undefined): string {
    return kobo == null ? 'None today' : `${formatNaira(kobo)} a student`;
  }

  private load(id: string): void {
    this.request?.unsubscribe();
    this.request = this.api.overview(id).subscribe({
      next: (overview) => {
        this.failed.set(false);
        this.overview.set(overview);
      },
      error: () => this.failed.set(true),
    });
  }
}
