import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime } from 'rxjs';

import { DAY_FIRST_DATES, dayOf } from '../../../core/day-first-date';
import { formatNaira } from '../../../core/naira';
import { keepFresh } from '../../../core/live-data';
import { ToastService } from '../../../core/services/toast.service';
import { Pager } from '../../../shared/pager';
import { Skeleton } from '../../../shared/skeleton';
import { dayTime, messageOf } from '../partner-rules';
import { PartnerBillingApiService } from './billing-api.service';
import { IPaymentRow, IPaymentsPage, IPaymentsQuery, IPaystackStatus, PaymentKind, PaymentStatus } from './billing.model';

const STATUS_LABEL: Record<PaymentStatus, string> = { COMPLETED: 'Paid', PENDING: 'Waiting', FAILED: 'Not paid' };

const KIND_TABS: readonly { readonly key: PaymentKind; readonly label: string }[] = [
  { key: 'SERVICE_CHARGE', label: 'Service charge' },
  { key: 'DUES', label: 'Departmental dues' },
  { key: 'SCHOOL_FEES', label: 'School fees' },
];
const LIMIT = 50;

const count = (n: number): string => n.toLocaleString('en-GB');

/**
 * Payments taken on the partner's Paystack (white-label §8), each with
 * Paystack's reference, so Acheva can check them against the partner's own
 * Payments page. One kind at a time: the charge per student (split between
 * the partner and Acheva), and the dues and school fees its universities'
 * students paid there, which go whole to the payout accounts. Dues and fees
 * that went through Acheva's Paystack are not on the partner's, so not here.
 */
@Component({
  selector: 'app-billing-payments-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DAY_FIRST_DATES],
  imports: [ReactiveFormsModule, MatDatepickerModule, MatFormFieldModule, MatSelectModule, Pager, Skeleton],
  template: `
    <section class="adm-card bpp" aria-labelledby="bpp-title" data-testid="billing-payments">
      <div class="bpp__head">
        <h3 id="bpp-title" class="adm-section-title">Payments</h3>
        <button
          type="button"
          class="adm-btn adm-btn--outline bpp__csv"
          [disabled]="downloading() || !page()?.total"
          (click)="download()"
          data-testid="billing-payments-csv"
        >
          {{ downloading() ? 'Preparing…' : 'Download CSV' }}
        </button>
      </div>
      <p class="bpp__hint bpp__intro" data-testid="billing-payments-intro">
        @switch (kind()) {
          @case ('DUES') {
            Departmental dues {{ brand() }}'s students paid on their Paystack, each whole to its department's account.
          }
          @case ('SCHOOL_FEES') {
            School fees {{ brand() }}'s students paid on their Paystack, each whole to its university's account.
          }
          @default {
            The service charge as {{ brand() }}'s students paid it on their Paystack.
          }
        }
        Each reference matches their Paystack dashboard.
      </p>

      <div class="adm-tabs bpp__kinds" role="tablist" aria-label="Which payments">
        @for (option of kinds; track option.key) {
          <button
            type="button"
            class="adm-tab"
            role="tab"
            [class.adm-tab--on]="kind() === option.key"
            [attr.aria-selected]="kind() === option.key"
            (click)="choose(option.key)"
            [attr.data-testid]="'billing-payments-kind-' + option.key"
          >
            {{ option.label }}
          </button>
        }
      </div>

      <form class="bpp__filters" [formGroup]="filters" novalidate>
        <div class="adm-field bpp__field">
          <span class="adm-field__label" id="bpp-range-label">Dates</span>
          <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
            <mat-date-range-input [rangePicker]="rangePicker" aria-labelledby="bpp-range-label">
              <input matStartDate class="bpp__from" formControlName="from" placeholder="From" />
              <input matEndDate class="bpp__to" formControlName="to" placeholder="To" />
            </mat-date-range-input>
            <mat-datepicker-toggle matIconSuffix [for]="rangePicker" />
            <mat-date-range-picker #rangePicker />
          </mat-form-field>
        </div>
        <div class="adm-field bpp__field">
          <span class="adm-field__label" id="bpp-school-label">University</span>
          <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
            <mat-select formControlName="school" aria-labelledby="bpp-school-label" data-testid="billing-payments-school">
              <mat-option value="">Every university</mat-option>
              @for (school of universities(); track school.id) {
                <mat-option [value]="school.id">{{ school.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
        <div class="adm-field bpp__field">
          <span class="adm-field__label" id="bpp-session-label">Session</span>
          <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
            <mat-select formControlName="session" aria-labelledby="bpp-session-label" data-testid="billing-payments-session">
              <mat-option value="">Every session</mat-option>
              @for (session of sessions(); track session) {
                <mat-option [value]="session">{{ session }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
        @if (keyOptions().length > 1) {
          <div class="adm-field bpp__field">
            <span class="adm-field__label" id="bpp-key-label">Paystack key</span>
            <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
              <mat-select formControlName="key" aria-labelledby="bpp-key-label" data-testid="billing-payments-key">
                <mat-option value="">Every key</mat-option>
                @for (option of keyOptions(); track option.value) {
                  <mat-option [value]="option.value">{{ option.label }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>
        }
        <div class="adm-field bpp__field">
          <span class="adm-field__label" id="bpp-status-label">Status</span>
          <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
            <mat-select formControlName="status" aria-labelledby="bpp-status-label" data-testid="billing-payments-status">
              <mat-option value="">Every status</mat-option>
              <mat-option value="COMPLETED">Paid</mat-option>
              <mat-option value="PENDING">Waiting</mat-option>
              <mat-option value="FAILED">Not paid</mat-option>
            </mat-select>
          </mat-form-field>
        </div>
        @if (filtered()) {
          <button type="button" class="adm-link-btn bpp__clear" (click)="clear()">Clear</button>
        }
      </form>

      @if (failed(); as problem) {
        <div class="adm-empty">
          <p class="m-0">The payments could not be loaded. {{ problem }}</p>
          <button type="button" class="adm-link-btn mt-2" (click)="load()">Retry</button>
        </div>
      } @else if (page(); as data) {
        <div class="bpp__totals" data-testid="billing-payments-totals">
          <div class="bpp__total">
            <span class="bpp__figure">{{ count(data.completed.count) }}</span>
            <span class="bpp__hint">{{ data.completed.count === 1 ? 'payment' : 'payments' }} received</span>
          </div>
          @if (data.kind === 'SERVICE_CHARGE') {
            <div class="bpp__total">
              <span class="bpp__figure">{{ naira(data.completed.achevaShareKobo) }}</span>
              <span class="bpp__hint">split to Acheva</span>
            </div>
            <div class="bpp__total">
              <span class="bpp__figure">{{ naira(data.completed.partnerShareKobo) }}</span>
              <span class="bpp__hint">{{ brand() }}'s share</span>
            </div>
          } @else {
            <div class="bpp__total">
              <span class="bpp__figure">{{ naira(data.completed.universityShareKobo) }}</span>
              <span class="bpp__hint">{{ data.kind === 'DUES' ? 'paid to the departments' : 'paid to the universities' }}</span>
            </div>
          }
          <div class="bpp__total">
            <span class="bpp__figure">{{ naira(data.completed.processingFeeKobo) }}</span>
            <span class="bpp__hint">Paystack's charge, paid by students</span>
          </div>
        </div>

        @if (data.items.length) {
          <div class="bpp__wrap">
            <table class="adm-table" data-testid="billing-payments-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Date</th>
                  <th>University</th>
                  @if (data.kind === 'SERVICE_CHARGE') {
                    <th>Charge</th>
                    <th>Acheva's share</th>
                  } @else {
                    <th>Department</th>
                    @if (data.kind === 'DUES') {
                      <th>Paid toward</th>
                    }
                    <th>{{ data.kind === 'DUES' ? 'Paid to the department' : 'Paid to the university' }}</th>
                    <th>Paystack's charge</th>
                  }
                  <th>Status</th>
                  @if (keyOptions().length > 1) {
                    <th>Paystack key</th>
                  }
                  <th>Paystack reference</th>
                </tr>
              </thead>
              <tbody>
                @for (row of data.items; track row.reference) {
                  <tr>
                    <td>
                      {{ row.payer.name ?? 'A student' }}
                      <span class="adm-cell-sub">{{ row.payer.registrationNumber }}</span>
                    </td>
                    <td data-label="Date">{{ when(row.at ?? row.createdAt) }}</td>
                    <td data-label="University">
                      {{ row.university ?? '' }}
                      @if (row.session) {
                        <span class="adm-cell-sub">{{ row.session }}</span>
                      }
                    </td>
                    @if (data.kind === 'SERVICE_CHARGE') {
                      <td data-label="Charge">{{ naira(row.chargeKobo) }}</td>
                      <td data-label="Acheva's share">{{ naira(row.achevaShareKobo) }}</td>
                    } @else {
                      <td data-label="Department">{{ row.department ?? '' }}</td>
                      @if (data.kind === 'DUES') {
                        <td data-label="Paid toward">{{ row.paidToward }}</td>
                      }
                      <td [attr.data-label]="data.kind === 'DUES' ? 'Paid to the department' : 'Paid to the university'">
                        {{ naira(row.universityShareKobo) }}
                        @if (row.payoutNote) {
                          <span class="adm-cell-sub bpp__note">{{ row.payoutNote }}</span>
                        }
                      </td>
                      <td data-label="Paystack's charge">{{ naira(row.processingFeeKobo) }}</td>
                    }
                    <td class="adm-aside">
                      <span
                        class="adm-chip"
                        [class.adm-chip--tint]="row.status === 'COMPLETED'"
                        [class.adm-chip--outline]="row.status === 'PENDING'"
                        [class.adm-chip--muted]="row.status === 'FAILED'"
                      >
                        {{ statusLabel(row) }}
                      </span>
                      @if (row.unconfirmed; as mark) {
                        <span class="adm-cell-sub bpp__unconfirmed" data-testid="billing-payment-unconfirmed">{{ mark.note }}</span>
                      }
                    </td>
                    @if (keyOptions().length > 1) {
                      <td data-label="Paystack key" class="bpp__key">
                        @if (row.paystackKey; as key) {
                          Key {{ key.seq }}
                          <span class="adm-cell-sub bpp__ref">{{ key.hint }}</span>
                        } @else {
                          <span class="adm-cell-sub">Before keys were recorded</span>
                        }
                      </td>
                    }
                    <td data-label="Reference" class="bpp__ref">{{ row.reference }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-pager [page]="data.page" [limit]="data.limit" [total]="data.total" (pageChange)="goTo($event)" />
        } @else {
          <p class="adm-empty" data-testid="billing-payments-empty">
            {{ filtered() ? 'No payments match. Try other dates or filters.' : emptyText() }}
          </p>
        }
      } @else {
        <div class="bpp__loading" aria-busy="true">
          <app-skeleton height="2.5rem" />
          <app-skeleton height="2.5rem" />
        </div>
      }
    </section>
  `,
  styles: `
    .bpp__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .bpp__head .adm-section-title { margin: 0; }
    .bpp__csv { min-height: 44px; }
    .bpp__hint { color: #6b7280; font-size: 0.75rem; line-height: 1.45; }
    .bpp__intro { display: block; margin: 8px 0 16px; }
    .bpp__note, .bpp__unconfirmed { max-width: 320px; white-space: normal; }
    .bpp__filters {
      display: grid;
      grid-template-columns: minmax(240px, 1.4fr) repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
      align-items: end;
      margin-bottom: 16px;
    }
    .bpp__field { margin: 0; }
    .bpp__clear { align-self: end; justify-self: start; margin-bottom: 6px; }
    .bpp__key { white-space: nowrap; }
    .bpp__totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .bpp__total { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 10px; background: rgb(119 187 255 / 10%); }
    .bpp__figure { font-size: 1.0625rem; font-weight: 500; color: #1f2937; overflow-wrap: anywhere; }
    .bpp__wrap { overflow-x: auto; }
    .bpp__ref { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 0.75rem; color: #4b5563; overflow-wrap: anywhere; }
    .bpp__loading { display: flex; flex-direction: column; gap: 12px; }
    @media (max-width: 1199px) { .bpp__filters { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 999px) { .bpp__filters { grid-template-columns: minmax(0, 1fr); } }
  `,
})
export class BillingPaymentsPanel {
  private readonly api = inject(PartnerBillingApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly partnerId = input.required<string>();
  readonly brand = input.required<string>();
  readonly universities = input<readonly { id: string; name: string }[]>([]);
  readonly sessions = input<readonly string[]>([]);
  /** Their Paystack, with every key on record: the key filter and column, once there is more than one. */
  readonly paystack = input<IPaystackStatus | null>(null);

  readonly filters = new FormGroup({
    from: new FormControl<Date | null>(null),
    to: new FormControl<Date | null>(null),
    // "Every …" is the empty string, not null: Material reads a null option
    // as no choice at all and shows an empty box.
    school: new FormControl<string>('', { nonNullable: true }),
    session: new FormControl<string>('', { nonNullable: true }),
    status: new FormControl<PaymentStatus | ''>('', { nonNullable: true }),
    // A key's id, or NONE for the payments from before keys were recorded.
    key: new FormControl<string>('', { nonNullable: true }),
  });

  readonly kinds = KIND_TABS;
  readonly kind = signal<PaymentKind>('SERVICE_CHARGE');
  readonly page = signal<IPaymentsPage | null>(null);
  readonly failed = signal<string | null>(null);
  readonly downloading = signal(false);
  readonly filtered = signal(false);
  private pageNumber = 1;

  /** "Key 2 · sk_live_…a1B2 (in use)", newest first, and the payments from before keys were recorded. */
  keyOptions(): { value: string; label: string }[] {
    const status = this.paystack();
    const options = (status?.keys ?? [])
      .filter((key) => key.id)
      .map((key) => ({ value: key.id!, label: `Key ${key.seq} · ${key.keyHint}${key.current ? ' (in use)' : ''}` }));
    if (status?.paymentsWithoutKey) options.push({ value: 'NONE', label: 'From before keys were recorded' });
    return options;
  }
  private request = 0;

  readonly count = count;
  readonly naira = formatNaira;
  readonly when = dayTime;

  constructor() {
    keepFresh(() => this.load(true));
    this.filters.valueChanges.pipe(debounceTime(250), takeUntilDestroyed()).subscribe(() => {
      this.pageNumber = 1;
      this.load();
    });
    // The first load waits for the partner's id, and a new partner starts afresh.
    effect(() => {
      this.partnerId();
      untracked(() => {
        this.pageNumber = 1;
        this.load();
      });
    });
  }

  private query(): IPaymentsQuery {
    const value = this.filters.getRawValue();
    return {
      kind: this.kind(),
      from: dayOf(value.from),
      to: dayOf(value.to),
      school: value.school || null,
      session: value.session || null,
      status: value.status || null,
      key: value.key || null,
      page: this.pageNumber,
      limit: LIMIT,
    };
  }

  load(quiet = false): void {
    const query = this.query();
    this.filtered.set(Boolean(query.from || query.to || query.school || query.session || query.status || query.key));
    if (!quiet) this.failed.set(null);
    const request = ++this.request;
    this.api
      .payments(this.partnerId(), query)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (request !== this.request) return;
          this.failed.set(null);
          this.page.set(page);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves the list on screen.
          if (request !== this.request || (quiet && this.page())) return;
          this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  goTo(page: number): void {
    this.pageNumber = page;
    this.load();
  }

  choose(kind: PaymentKind): void {
    if (kind === this.kind()) return;
    this.kind.set(kind);
    this.pageNumber = 1;
    this.page.set(null);
    this.load();
  }

  emptyText(): string {
    switch (this.kind()) {
      case 'DUES':
        return "No payments yet. When students pay departmental dues on their Paystack, each payment appears here with its Paystack reference. Dues paid through Acheva's Paystack are not listed.";
      case 'SCHOOL_FEES':
        return "No payments yet. When students pay school fees on their Paystack, each payment appears here with its Paystack reference. Fees paid through Acheva's Paystack, or at the bank, are not listed.";
      default:
        return 'No payments yet. When students pay the service charge, each payment appears here with its Paystack reference.';
    }
  }

  clear(): void {
    this.filters.reset({ from: null, to: null, school: '', session: '', status: '', key: '' });
  }

  statusLabel(row: IPaymentRow): string {
    // Pending, and no key on record can confirm it: the note under it says why.
    if (row.unconfirmed) return 'Not confirmed';
    return STATUS_LABEL[row.status] ?? row.status;
  }

  download(): void {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.api
      .paymentsCsv(this.partnerId(), { ...this.query(), page: undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ filename, content }) => {
          this.downloading.set(false);
          const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
          const link = document.createElement('a');
          link.href = url;
          link.download = /^[\w.-]+\.csv$/.test(filename) ? filename : 'payments.csv';
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
        error: (err: unknown) => {
          this.downloading.set(false);
          this.toast.error(messageOf(err, 'The download could not be prepared. Please try again.'));
        },
      });
  }
}
