import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, map, Subscription } from 'rxjs';

import { formatNaira } from '../../../core/naira';
import { keepFresh } from '../../../core/live-data';
import { ToastService } from '../../../core/services/toast.service';
import { Skeleton } from '../../../shared/skeleton';
import { dayTime, messageOf } from '../partner-rules';
import { IPartnerDetail } from '../partners.model';
import { isObjectId, PartnersApiService } from '../partners-api.service';
import { PartnerBillingApiService } from './billing-api.service';
import { ChargeSide, IBillingOverview, IChargeHistoryRow, IChargePeriodView, ICounts, IPaystackStatus, IPayoutsStatus } from './billing.model';
import { BillingChargeCard } from './charge-card';
import { BillingCountsPanel } from './counts-panel';
import { BillingInvoicesPanel } from './invoices-panel';
import { BillingPaymentsPanel } from './payments-panel';
import { BillingPaystackPanel } from './paystack-panel';
import { BillingPayoutsPanel } from './payouts-panel';
import { BillingPeriodDialog, IPeriodDialogData, PeriodDialogResult, PeriodMode } from './period-dialog';

const ACTION_WORD: Readonly<Record<IChargeHistoryRow['action'], string>> = {
  ADDED: 'Added a period',
  CHANGED: 'Changed a period',
  REMOVED: 'Removed a period',
};

/**
 * One partner's billing, on Acheva's side (white-label §8). The partner
 * charges its students per student; Acheva charges per student too, as
 * agreed with the partner; each student pays both together, as one
 * "Service charge" that never names Acheva, into the partner's own
 * Paystack, which splits Acheva's share to Acheva. Here Acheva sets its
 * own charge, may step in on the partner's, watches the split on the
 * partner's Paystack, counts the students and reads the payments.
 */
@Component({
  selector: 'app-partner-billing',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    Skeleton,
    BillingChargeCard,
    BillingPaystackPanel,
    BillingPayoutsPanel,
    BillingCountsPanel,
    BillingPaymentsPanel,
    BillingInvoicesPanel,
  ],
  template: `
    <p class="adm-back m-0 mb-3 acva-para-1">
      @if (partnerId(); as id) {
        <a [routerLink]="['/partners', id]" class="text-neutral-500">← {{ partner()?.name ?? 'The partner' }}</a>
      } @else {
        <a routerLink="/partners" class="text-neutral-500">← All partners</a>
      }
    </p>

    @if (failed(); as problem) {
      <section class="adm-card">
        <p class="adm-empty m-0" data-testid="billing-failed">{{ problem }}</p>
        @if (partnerId()) {
          <div class="pb__retry">
            <button type="button" class="adm-link-btn" (click)="load()">Retry</button>
          </div>
        }
      </section>
    } @else if (partner() && overview()) {
      @let p = partner()!;
      @let data = overview()!;
      <div class="adm-page-head adm-page-head--record">
        <div>
          <p class="acva-para-1 text-neutral-500 m-0">Billing · charge per student</p>
          <h2 class="acva-heading-5 fw-500 m-0" data-testid="billing-partner-name">{{ p.name }}</h2>
        </div>
      </div>

      <div class="pb">
        <section class="adm-card" aria-labelledby="pb-pays" data-testid="billing-student-pays">
          <h3 id="pb-pays" class="adm-section-title">What a student pays</h3>
          @if (!data.charges.countingToday) {
            <p class="pb__lead">Nobody is counted today.</p>
            <p class="pb__hint m-0">
              Students are counted only while Acheva's charge applies. Add a period to Acheva's charge below, as agreed with
              {{ brand() }}: from its first day, everyone on their universities' rolls is counted once a session, and can pay.
            </p>
          } @else if (price(); as today) {
            <p class="pb__lead">
              A student counted today pays <span class="pb__total" data-testid="billing-student-total">{{ naira(today.totalKobo) }}</span>
            </p>
            <dl class="adm-dl pb__parts">
              <dt>{{ brand() }}'s charge</dt>
              <dd>{{ naira(today.partnerShareKobo) }}</dd>
              <dt>Acheva's charge</dt>
              <dd>{{ naira(today.achevaShareKobo) }}</dd>
              <dt>Paystack's charge</dt>
              <dd>{{ naira(today.processingFeeKobo) }}, added for the student</dd>
            </dl>
            <p class="pb__hint m-0">
              Students see one line, "Service charge", and pay it whenever they like: it has no deadline and holds nothing back.
              {{ brand() }} owes Acheva its charge for every student counted, whether or not they pay.
            </p>
          } @else {
            <p class="pb__lead">Nothing to pay today.</p>
            <p class="pb__hint m-0">Both charges are ₦0 today, so students counted today owe nothing.</p>
          }
        </section>

        <div class="pb__charges">
          <app-billing-charge-card
            heading="Acheva's charge per student"
            headingId="pb-acheva"
            testId="billing-charge-acheva"
            [note]="achevaNote()"
            gapNote="Nobody new is counted on these days."
            emptyText="No charge set yet, so nobody is counted."
            [view]="data.charges.achevaCharge"
            [editable]="true"
            (addPeriod)="openPeriod('ACHEVA', 'ADD')"
            (changePeriod)="openPeriod('ACHEVA', 'CHANGE', $event)"
            (endPeriod)="openPeriod('ACHEVA', 'END', $event)"
            (removePeriod)="openPeriod('ACHEVA', 'REMOVE', $event)"
          />
          <app-billing-charge-card
            [heading]="partnerHeading()"
            headingId="pb-partner"
            testId="billing-charge-partner"
            note="Set by their owners. You can step in: they are emailed each change and its reason, and it is on their Activity page."
            gapNote="On these days a student counted pays only Acheva's charge."
            emptyText="Their owners have not set a charge yet, so a student counted pays only Acheva's charge."
            [view]="data.charges.partnerCharge"
            [editable]="true"
            (addPeriod)="openPeriod('PARTNER', 'ADD')"
            (changePeriod)="openPeriod('PARTNER', 'CHANGE', $event)"
            (endPeriod)="openPeriod('PARTNER', 'END', $event)"
            (removePeriod)="openPeriod('PARTNER', 'REMOVE', $event)"
          />
        </div>

        <app-billing-paystack-panel
          [partnerId]="p.id"
          [brand]="brand()"
          [status]="data.paystack"
          (changed)="paystackChanged($event)"
        />

        <app-billing-payouts-panel
          [partnerId]="p.id"
          [brand]="brand()"
          [status]="data.payouts"
          [connected]="data.paystack.connected"
          (changed)="payoutsChanged($event)"
        />

        <app-billing-counts-panel
          [partnerId]="p.id"
          [brand]="brand()"
          [counts]="data.counts"
          [live]="p.status === 'LIVE'"
          (changed)="countsChanged($event)"
        />

        <app-billing-payments-panel
          [partnerId]="p.id"
          [brand]="brand()"
          [universities]="universities()"
          [sessions]="data.counts.sessions"
          [paystack]="data.paystack"
        />

        <app-billing-invoices-panel [partnerId]="p.id" [brand]="brand()" />

        <section class="adm-card" aria-labelledby="pb-history" data-testid="billing-history">
          <h3 id="pb-history" class="adm-section-title">Changes to the charges</h3>
          @if (data.charges.history.length) {
            <ol class="pb__events">
              @for (row of data.charges.history; track row.id) {
                <li class="pb__event">
                  <div class="pb__event-head">
                    <span class="pb__event-what">{{ actionWord[row.action] }} · {{ sideLabel(row) }}</span>
                    <span class="pb__hint">{{ when(row.at) }}</span>
                  </div>
                  <span class="pb__event-detail">
                    @if (row.before && row.after) {
                      {{ row.before }} → {{ row.after }}
                    } @else {
                      {{ row.after ?? row.before }}
                    }
                  </span>
                  <span class="pb__hint">By {{ row.actor.kind === 'ACHEVA' ? 'Acheva' : row.actor.name + ' at ' + brand() }} · Reason: {{ row.reason }}</span>
                </li>
              }
            </ol>
          } @else {
            <p class="adm-empty pb__empty">No changes yet.</p>
          }
        </section>
      </div>
    } @else {
      <div class="pb" aria-busy="true">
        <section class="adm-card">
          <app-skeleton width="30%" height="1.25rem" />
          <app-skeleton width="70%" height="1rem" class="mt-3" />
        </section>
        <section class="adm-card"><app-skeleton height="8rem" /></section>
        <section class="adm-card"><app-skeleton height="8rem" /></section>
      </div>
    }
  `,
  styles: `
    .pb { display: flex; flex-direction: column; gap: 24px; min-width: 0; }
    .pb__retry { display: flex; justify-content: center; }
    .pb__lead { margin: 0 0 12px; font-size: 0.9375rem; color: #1f2937; }
    .pb__total { font-size: 1.375rem; font-weight: 500; color: #2793ff; }
    .pb__parts { margin-bottom: 12px; }
    .pb__hint { color: #6b7280; font-size: 0.75rem; line-height: 1.45; }
    .pb__charges { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
    .pb__events { margin: 0; padding: 0; list-style: none; }
    .pb__event { display: flex; flex-direction: column; gap: 4px; padding: 12px 0; border-bottom: 1px solid #f3f4f6; }
    .pb__event:last-child { border-bottom: none; }
    .pb__event-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .pb__event-what { font-size: 0.875rem; font-weight: 500; color: #1f2937; }
    .pb__event-detail { font-size: 0.8125rem; color: #374151; overflow-wrap: anywhere; }
    .pb__empty { padding: 24px 8px; }
    @media (max-width: 1199px) { .pb__charges { grid-template-columns: minmax(0, 1fr); } }
  `,
})
export class PartnerBilling {
  private readonly partners = inject(PartnersApiService);
  private readonly api = inject(PartnerBillingApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly partnerId = signal<string | null>(null);
  readonly partner = signal<IPartnerDetail | null>(null);
  readonly overview = signal<IBillingOverview | null>(null);
  readonly failed = signal<string | null>(null);
  private request?: Subscription;

  readonly naira = formatNaira;
  readonly when = dayTime;
  readonly actionWord = ACTION_WORD;

  /** The name the partner's people know it by, as the API's trail writes it. */
  readonly brand = computed(() => {
    const p = this.partner();
    return p ? p.brandName || p.name : 'The partner';
  });
  readonly partnerHeading = computed(() => `${this.brand()}'s charge per student`);
  readonly achevaNote = computed(
    () =>
      `What Acheva charges ${this.brand()} for each student counted, as agreed with them. Students are counted only while it applies. Their owners are emailed every change.`,
  );
  readonly price = computed(() => this.overview()?.charges.studentPaysToday ?? null);
  readonly universities = computed(() =>
    (this.partner()?.universities ?? []).filter((university) => !university.closed).map(({ id, name }) => ({ id, name })),
  );

  constructor() {
    keepFresh(() => this.load(true));
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id');
      this.partner.set(null);
      this.overview.set(null);
      // A crafted address never reaches the API as a path segment.
      this.partnerId.set(isObjectId(id) ? id : null);
      this.load();
    });
    this.destroyRef.onDestroy(() => this.request?.unsubscribe());
  }

  load(quiet = false): void {
    const id = this.partnerId();
    this.request?.unsubscribe();
    if (!quiet) this.failed.set(null);
    if (!id) {
      this.failed.set('This partner could not be found.');
      return;
    }
    this.request = forkJoin({
      partner: this.partners.detail(id).pipe(map((resp) => resp.data)),
      overview: this.api.overview(id),
    }).subscribe({
      next: ({ partner, overview }) => {
        this.failed.set(null);
        this.partner.set(partner);
        this.overview.set(overview);
      },
      error: (err: unknown) => {
        // A failed quiet reload leaves the figures on screen.
        if (quiet && this.overview()) return;
        const status = (err as { status?: unknown } | null)?.status;
        // Acheva's own universities are billed nobody per student: its partner has no billing.
        this.failed.set(
          status === 404
            ? 'This partner has no billing: it could not be found, or it is Acheva itself, whose universities are billed nobody per student.'
            : messageOf(err, 'Billing could not be loaded. Please try again.'),
        );
      },
    });
  }

  openPeriod(side: ChargeSide, mode: PeriodMode, period: IChargePeriodView | null = null): void {
    const p = this.partner();
    const data = this.overview();
    if (!p || !data) return;
    const dialogData: IPeriodDialogData = {
      partnerId: p.id,
      brand: this.brand(),
      side,
      mode,
      period,
      today: data.charges.today,
      version: data.charges.version,
    };
    this.dialog
      .open<BillingPeriodDialog, IPeriodDialogData, PeriodDialogResult>(BillingPeriodDialog, {
        data: dialogData,
        autoFocus: 'first-tabbable',
        // A set width: sized from its content, a dialog grows to its longest
        // unwrapped line and leaves the form short of its right edge.
        width: '520px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (!result) return;
        if (result.kind === 'reload') {
          this.load();
          return;
        }
        const current = this.overview();
        if (current) this.overview.set({ ...current, charges: result.charges });
        this.toast.success(`Saved. ${this.brand()}'s owners have been told.`);
      });
  }

  paystackChanged(status: IPaystackStatus): void {
    const current = this.overview();
    if (current) this.overview.set({ ...current, paystack: status });
    // Stopping or resuming the charge per student changes where dues and school fees go too.
    const id = this.partnerId();
    if (!id) return;
    this.api
      .payouts(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (payouts) => this.payoutsChanged(payouts), error: () => undefined });
  }

  payoutsChanged(payouts: IPayoutsStatus): void {
    const current = this.overview();
    if (current) this.overview.set({ ...current, payouts });
  }

  countsChanged(counts: ICounts): void {
    const current = this.overview();
    if (current) this.overview.set({ ...current, counts });
  }

  sideLabel(row: IChargeHistoryRow): string {
    return row.side === 'ACHEVA' ? "Acheva's charge" : `${this.brand()}'s charge`;
  }
}
