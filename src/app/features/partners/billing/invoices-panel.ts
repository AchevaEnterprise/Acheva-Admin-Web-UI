import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';

import { formatDay } from '../../../core/day-first-date';
import { invoiceChip, invoiceStatusText } from '../../../core/invoice-format';
import { IInvoiceDetails, IInvoiceDetailsAnswer, IInvoiceListItem, IInvoicesPage } from '../../../core/models/invoice.model';
import { formatNaira } from '../../../core/naira';
import { keepFresh } from '../../../core/live-data';
import { ToastService } from '../../../core/services/toast.service';
import { Skeleton } from '../../../shared/skeleton';
import { BillToDialog, IBillToDialogData } from '../../invoices/bill-to-dialog';
import { IIssueNowData, IssueNowDialog } from '../../invoices/invoice-desk-dialogs';
import { InvoicesAdminApiService } from '../../invoices/invoices-api.service';
import { dayTime, messageOf } from '../partner-rules';

/** How many of the partner's invoices the panel lists; the desk has the rest. */
const SHOWN = 6;

/**
 * A partner's invoices on its Billing page (white-label §8): where they
 * stand, the latest few, who they are made out to (the partner's owners set
 * it; Acheva may step in), and Issue now for this partner. The desk at
 * `/invoices` has every invoice and the actions on each.
 */
@Component({
  selector: 'app-billing-invoices-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Skeleton],
  template: `
    <section class="adm-card bip" aria-labelledby="bip-title" data-testid="billing-invoices">
      <div class="bip__head">
        <h3 id="bip-title" class="adm-section-title">Invoices</h3>
        <div class="bip__head-actions">
          <a class="adm-link-btn" [routerLink]="['/invoices']" [queryParams]="{ partner: partnerId() }" data-testid="billing-invoices-all">
            All their invoices
          </a>
          <button type="button" class="adm-btn adm-btn--outline bip__issue" (click)="issueNow()" data-testid="billing-invoices-issue">
            Issue now…
          </button>
        </div>
      </div>
      <p class="bip__hint bip__intro">
        Acheva invoices {{ brand() }} as each month ends: its charge for every student counted, less what reached Acheva from
        the students who paid. Their owners are emailed each invoice, with the PDF.
      </p>

      @if (failed(); as problem) {
        <div class="adm-empty">
          <p class="m-0">The invoices could not be loaded. {{ problem }}</p>
          <button type="button" class="adm-link-btn mt-2" (click)="load()">Retry</button>
        </div>
      } @else if (page(); as data) {
        <div class="bip__totals" data-testid="billing-invoices-summary">
          <div class="bip__total">
            <span class="bip__figure">{{ naira(data.summary.outstandingKobo) }}</span>
            <span class="bip__hint">to collect on {{ data.summary.open }} {{ data.summary.open === 1 ? 'invoice' : 'invoices' }}</span>
          </div>
          <div class="bip__total" [class.bip__total--due]="data.summary.overdue > 0">
            <span class="bip__figure">{{ naira(data.summary.overdueKobo) }}</span>
            <span class="bip__hint">overdue</span>
          </div>
          <div class="bip__total">
            <span class="bip__figure">{{ data.summary.openNotices }}</span>
            <span class="bip__hint">{{ data.summary.openNotices === 1 ? 'message' : 'messages' }} to answer</span>
          </div>
          @if (data.summary.creditKobo > 0) {
            <div class="bip__total">
              <span class="bip__figure">{{ naira(data.summary.creditKobo) }}</span>
              <span class="bip__hint">credit for their next invoice</span>
            </div>
          }
        </div>

        @if (data.items.length) {
          <div class="bip__wrap">
            <table class="adm-table adm-table--rows" data-testid="billing-invoices-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Due</th>
                  <th>Total</th>
                  <th>To pay</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                @for (row of data.items; track row.id) {
                  <tr tabindex="0" (click)="open(row)" (keydown.enter)="open(row)">
                    <td>
                      <a class="bip__number" [routerLink]="['/invoices', row.id]" (click)="$event.stopPropagation()">{{ row.number }}</a>
                      <span class="adm-cell-sub">{{ row.monthLabel }}</span>
                    </td>
                    <td data-label="Due">{{ day(row.dueOn) }}</td>
                    <td data-label="Total">{{ naira(row.totalKobo) }}</td>
                    <td data-label="To pay">{{ row.status === 'VOID' ? '—' : naira(row.balanceKobo) }}</td>
                    <td class="adm-aside">
                      <span class="adm-chip-row">
                        <span [class]="'adm-chip adm-chip--' + chip(row)">{{ statusText(row) }}</span>
                        @if (row.openNotice) {
                          <span class="adm-chip adm-chip--brand">Message to answer</span>
                        }
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (data.total > data.items.length) {
            <p class="bip__hint bip__more">
              The latest {{ data.items.length }} of {{ data.total }}.
              <a [routerLink]="['/invoices']" [queryParams]="{ partner: partnerId() }">See them all</a>
            </p>
          }
        } @else {
          <p class="adm-empty bip__empty" data-testid="billing-invoices-empty">
            No invoices yet. The first is issued when a month ends with students counted.
          </p>
        }
      } @else {
        <div class="bip__loading" aria-busy="true">
          <app-skeleton height="2.5rem" />
          <app-skeleton height="2.5rem" />
        </div>
      }

      <div class="bip__bill-to" data-testid="billing-bill-to">
        <div class="bip__head">
          <h4 class="bip__sub">Made out to</h4>
          @if (details()) {
            <button type="button" class="adm-link-btn" (click)="changeDetails()" data-testid="billing-bill-to-change">Change…</button>
          }
        </div>
        @if (details(); as answer) {
          @if (answer.details; as d) {
            <p class="bip__party-name" data-testid="billing-bill-to-name">{{ d.legalName }}</p>
            @for (line of d.addressLines; track $index) {
              <p class="bip__party-line">{{ line }}</p>
            }
            @if (idsLine(d); as ids) {
              <p class="bip__party-line">{{ ids }}</p>
            }
            <p class="bip__hint bip__gap">
              Emailed to their owners{{ d.invoiceEmails.length ? ' and ' + d.invoiceEmails.join(', ') : '' }}.
              @if (d.updatedAt) {
                Last changed {{ when(d.updatedAt) }}{{ d.updatedBy ? ' by ' + d.updatedBy : '' }}.
              }
            </p>
          } @else {
            <p class="bip__party-line" data-testid="billing-bill-to-name">{{ answer.fallbackName }}</p>
            <p class="bip__hint bip__gap">
              Their owners have not given their company's details, so invoices are made out to the name Acheva set them up with.
              They add them on their console's Invoices page.
            </p>
          }
        } @else if (detailsFailed()) {
          <p class="bip__hint">The details could not be loaded. <button type="button" class="adm-link-btn" (click)="loadDetails()">Retry</button></p>
        } @else {
          <app-skeleton height="3rem" />
        }
      </div>
    </section>
  `,
  styles: `
    .bip__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .bip__head .adm-section-title { margin: 0; }
    .bip__head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .bip__issue { min-height: 44px; }
    .bip__hint { color: #6b7280; font-size: 0.75rem; line-height: 1.45; }
    .bip__intro { display: block; margin: 8px 0 16px; }
    .bip__totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .bip__total { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 10px; background: rgb(119 187 255 / 10%); }
    .bip__total--due { background: rgb(119 187 255 / 22%); }
    .bip__figure { font-size: 1.0625rem; font-weight: 500; color: #1f2937; overflow-wrap: anywhere; }
    .bip__wrap { overflow-x: auto; }
    .bip__number { color: #2793ff; font-weight: 500; text-decoration: none; }
    .bip__number:hover { text-decoration: underline; }
    .bip__more { display: block; margin: 10px 0 0; }
    .bip__more a { color: #2793ff; }
    .bip__empty { padding: 24px 8px; }
    .bip__loading { display: flex; flex-direction: column; gap: 12px; }
    .bip__bill-to { margin-top: 20px; padding-top: 16px; border-top: 1px solid #f3f4f6; }
    .bip__sub { margin: 0; font-size: 0.8125rem; font-weight: 500; color: #374151; }
    .bip__party-name { margin: 8px 0 2px; font-size: 0.875rem; font-weight: 500; color: #1f2937; overflow-wrap: anywhere; }
    .bip__party-line { margin: 0; font-size: 0.8125rem; color: #374151; line-height: 1.5; overflow-wrap: anywhere; }
    .bip__gap { display: block; margin-top: 8px; }
    @media (width <= 999px) {
      .bip__number, .bip__more a { display: inline-flex; align-items: center; min-height: 44px; }
    }
  `,
})
export class BillingInvoicesPanel {
  private readonly api = inject(InvoicesAdminApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly partnerId = input.required<string>();
  readonly brand = input.required<string>();

  readonly page = signal<IInvoicesPage | null>(null);
  readonly failed = signal<string | null>(null);
  readonly details = signal<IInvoiceDetailsAnswer | null>(null);
  readonly detailsFailed = signal(false);
  private request = 0;

  readonly naira = formatNaira;
  readonly day = formatDay;
  readonly when = dayTime;
  readonly chip = invoiceChip;
  readonly statusText = invoiceStatusText;

  constructor() {
    keepFresh(() => {
      this.load(true);
      this.loadDetails(true);
    });
    // The first load waits for the partner's id, and a new partner starts afresh.
    effect(() => {
      this.partnerId();
      untracked(() => {
        this.page.set(null);
        this.details.set(null);
        this.load();
        this.loadDetails();
      });
    });
  }

  /** "RC 1234567 · TIN 123", as the PDF prints it, whether or not the RC was typed with its prefix. */
  idsLine(details: IInvoiceDetails): string {
    return [details.rcNumber ? `RC ${details.rcNumber.replace(/^RC\s*/i, '')}` : '', details.tin ? `TIN ${details.tin}` : '']
      .filter(Boolean)
      .join(' · ');
  }

  load(quiet = false): void {
    if (!quiet) this.failed.set(null);
    const request = ++this.request;
    this.api
      .partnerList(this.partnerId(), { limit: SHOWN })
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

  loadDetails(quiet = false): void {
    if (!quiet) this.detailsFailed.set(false);
    this.api
      .details(this.partnerId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => {
          this.detailsFailed.set(false);
          this.details.set(answer);
        },
        error: () => {
          if (!quiet || !this.details()) this.detailsFailed.set(true);
        },
      });
  }

  open(row: IInvoiceListItem): void {
    void this.router.navigate(['/invoices', row.id]);
  }

  changeDetails(): void {
    const answer = this.details();
    if (!answer) return;
    this.dialog
      .open<BillToDialog, IBillToDialogData, IInvoiceDetailsAnswer>(BillToDialog, {
        data: { partnerId: this.partnerId(), brand: this.brand(), details: answer.details, fallbackName: answer.fallbackName },
        autoFocus: 'first-tabbable',
        width: '560px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (!saved) return;
        this.details.set(saved);
        this.toast.success(`Saved. ${this.brand()}'s owners have been told, and invoices from now on carry these details.`);
      });
  }

  issueNow(): void {
    this.dialog.open<IssueNowDialog, IIssueNowData, boolean>(IssueNowDialog, {
      data: { partners: [{ id: this.partnerId(), name: this.brand() }], partnerId: this.partnerId() },
      autoFocus: 'first-tabbable',
      width: '520px',
      maxWidth: '96vw',
    });
  }
}
