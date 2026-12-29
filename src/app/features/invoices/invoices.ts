import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map, Subscription } from 'rxjs';

import { formatDay } from '../../core/day-first-date';
import { invoiceChip, invoiceStatusText, percentText } from '../../core/invoice-format';
import {
  IAchevaInvoiceListItem,
  IAchevaInvoicesPage,
  IInvoicePartner,
  IInvoicingSettingsAnswer,
  InvoiceStatusFilter,
} from '../../core/models/invoice.model';
import { formatNaira } from '../../core/naira';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { Pager } from '../../shared/pager';
import { Skeleton, SkeletonTable } from '../../shared/skeleton';
import { dayTime, messageOf } from '../partners/partner-rules';
import { isObjectId, PartnersApiService } from '../partners/partners-api.service';
import { IIssueNowData, InvoiceSettingsDialog, IssueNowDialog } from './invoice-desk-dialogs';
import { InvoicesAdminApiService } from './invoices-api.service';
import { InvoicesWaitingService } from './invoices-waiting.service';

const LIMIT = 25;

interface ITab {
  readonly status: InvoiceStatusFilter;
  readonly label: string;
}

const TABS: readonly ITab[] = [
  { status: 'all', label: 'All' },
  { status: 'open', label: 'To collect' },
  { status: 'overdue', label: 'Overdue' },
  { status: 'paid', label: 'Paid' },
  { status: 'void', label: 'Void' },
];
const STATUSES = new Set<string>(TABS.map((tab) => tab.status));

/**
 * Acheva's invoices to partners (white-label §8; the user, 2026-12-23: "i
 * want it monthly"). Each partner is invoiced as each month ends for
 * Acheva's charge on every student counted at its universities, less what
 * reached Acheva from the students who paid. Here Acheva follows what is
 * owed and overdue across partners, answers their "we paid" messages, sets
 * how it appears on invoices, and can issue one now.
 */
@Component({
  selector: 'app-invoices',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, MatFormFieldModule, MatSelectModule, Pager, Skeleton, SkeletonTable],
  templateUrl: './invoices.html',
  styleUrl: './invoices.scss',
})
export class Invoices {
  private readonly api = inject(InvoicesAdminApiService);
  private readonly partnersApi = inject(PartnersApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly waiting = inject(InvoicesWaitingService);

  readonly tabs = TABS;
  readonly status = signal<InvoiceStatusFilter>('all');
  readonly partner = signal<string | null>(null);
  readonly noticesOpen = signal(false);
  readonly pageNumber = signal(1);

  readonly page = signal<IAchevaInvoicesPage | null>(null);
  readonly failed = signal<string | null>(null);
  readonly loading = signal(true);
  readonly settings = signal<IInvoicingSettingsAnswer | null>(null);
  readonly partners = signal<IInvoicePartner[]>([]);

  /** The partner picker: "" is every partner (Material reads null as no choice). */
  readonly partnerControl = new FormControl<string>('', { nonNullable: true });

  readonly naira = formatNaira;
  readonly day = formatDay;
  readonly when = dayTime;
  readonly chip = invoiceChip;
  readonly statusText = invoiceStatusText;
  readonly percent = percentText;

  readonly summary = computed(() => this.page()?.summary ?? null);
  readonly filtered = computed(() => this.status() !== 'all' || !!this.partner() || this.noticesOpen());
  readonly partnerName = computed(() => this.partners().find((p) => p.id === this.partner())?.name ?? null);

  private request?: Subscription;

  constructor() {
    keepFresh(() => {
      this.load(true);
      this.loadSettings();
    });
    // The filters live in the address, so Back from an invoice returns to them.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const status = params.get('status') ?? 'all';
      const partner = params.get('partner');
      const page = Number(params.get('page'));
      this.status.set(STATUSES.has(status) ? (status as InvoiceStatusFilter) : 'all');
      this.partner.set(isObjectId(partner) ? partner : null);
      this.noticesOpen.set(params.get('notices') === 'open');
      this.pageNumber.set(Number.isInteger(page) && page > 1 ? page : 1);
      this.partnerControl.setValue(this.partner() ?? '', { emitEvent: false });
      this.load();
    });
    this.partnerControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((partner) => {
      this.navigate({ partner: partner || null, page: null });
    });
    this.loadSettings();
    this.partnersApi
      .list({})
      .pipe(
        map((resp) => (resp.data ?? []).filter((row) => !row.isDefault).map((row) => ({ id: row.id, name: row.brandName || row.name }))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (partners) => this.partners.set(partners), error: () => undefined });
    this.destroyRef.onDestroy(() => this.request?.unsubscribe());
  }

  private navigate(params: Record<string, string | null>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: params, queryParamsHandling: 'merge' });
  }

  choose(status: InvoiceStatusFilter): void {
    this.navigate({ status: status === 'all' ? null : status, page: null });
  }

  toggleNotices(on: boolean): void {
    this.navigate({ notices: on ? 'open' : null, page: null });
  }

  showNotices(): void {
    this.navigate({ notices: 'open', status: null, page: null });
  }

  clear(): void {
    this.navigate({ status: null, partner: null, notices: null, page: null });
  }

  goTo(page: number): void {
    this.navigate({ page: page > 1 ? String(page) : null });
  }

  open(row: IAchevaInvoiceListItem): void {
    void this.router.navigate(['/invoices', row.id]);
  }

  load(quiet = false): void {
    // A quiet reload that overtakes the first load still shows as loading.
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.loading.set(loud);
    if (loud) this.failed.set(null);
    this.request = this.api
      .list({
        status: this.status(),
        partner: this.partner(),
        noticesOpen: this.noticesOpen(),
        page: this.pageNumber(),
        limit: LIMIT,
      })
      .subscribe({
        next: (page) => {
          this.failed.set(null);
          this.page.set(page);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (!loud) return;
          this.failed.set(messageOf(err, 'The invoices could not be loaded. Please try again.'));
        },
      });
    if (!quiet) this.waiting.refresh();
  }

  private loadSettings(): void {
    this.api
      .settings()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (answer) => this.settings.set(answer), error: () => undefined });
  }

  openSettings(): void {
    const answer = this.settings();
    if (!answer) return;
    this.dialog
      .open<InvoiceSettingsDialog, IInvoicingSettingsAnswer, IInvoicingSettingsAnswer>(InvoiceSettingsDialog, {
        data: answer,
        autoFocus: 'first-tabbable',
        width: '600px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (!saved) return;
        this.settings.set(saved);
        this.toast.success('Saved. Invoices issued from now on carry these.');
      });
  }

  issueNow(): void {
    this.dialog.open<IssueNowDialog, IIssueNowData, boolean>(IssueNowDialog, {
      data: { partners: this.partners(), partnerId: this.partner() },
      autoFocus: 'first-tabbable',
      width: '520px',
      maxWidth: '96vw',
    });
  }

  emptyLine(): string {
    if (this.noticesOpen()) return 'No message from a partner waits on Acheva.';
    switch (this.status()) {
      case 'open':
        return 'Nothing to collect: every invoice is paid.';
      case 'overdue':
        return 'Nothing is overdue.';
      case 'paid':
        return 'No invoice has been paid yet.';
      case 'void':
        return 'No invoice has been voided.';
      default:
        return this.partner()
          ? `${this.partnerName() ?? 'This partner'} has no invoices yet. One is issued as each month ends, once students are counted.`
          : 'No invoices yet. Each partner is invoiced as each month ends, for the students counted at its universities.';
    }
  }
}
