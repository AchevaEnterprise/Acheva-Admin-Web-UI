import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { formatDay } from '../../core/day-first-date';
import { bytesOf, invoiceChip, invoiceStatusText, percentText, saveFile, signedNaira } from '../../core/invoice-format';
import {
  IAchevaInvoiceDetail,
  IInvoiceNotice,
  IInvoiceParty,
  IInvoicePayment,
  InvoiceNoticeStatus,
} from '../../core/models/invoice.model';
import { formatNaira } from '../../core/naira';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { Skeleton } from '../../shared/skeleton';
import { dayTime, messageOf } from '../partners/partner-rules';
import {
  ConfirmNoticeDialog,
  IConfirmNoticeData,
  IInvoiceReasonData,
  InvoiceReasonDialog,
  IRecordPaymentData,
  RecordPaymentDialog,
} from './invoice-dialogs';
import { InvoicesAdminApiService, isInvoiceId } from './invoices-api.service';

const NOTICE_LABEL: Readonly<Record<InvoiceNoticeStatus, string>> = {
  OPEN: 'To answer',
  CONFIRMED: 'Confirmed',
  DECLINED: 'Declined',
};

/** The PDF's note on the charges (`invoice-pdf.ts`'s NOTE_ON_CHARGES), told of the partner rather than to it. */
const NOTE_ON_CHARGES =
  "Acheva's charge is owed for every student counted at the partner's universities, paid or not. Where a student paid the service charge, Acheva's share reached Acheva directly and only the rest is billed. A student who pays after being invoiced is credited on the next invoice.";

/**
 * One invoice, on Acheva's side (white-label §8): what it bills, what has
 * been paid, the partner's "we paid" messages and everything that happened
 * to it. Acheva records money received (or tax withheld, or a waiver),
 * cancels a payment recorded by mistake, confirms or declines the
 * partner's messages, sends a reminder when it is overdue, and voids the
 * partner's latest invoice. Each undoing carries a reason the partner
 * reads, and the partner's owners are emailed.
 */
@Component({
  selector: 'app-invoice-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Skeleton],
  templateUrl: './invoice-detail.html',
  styleUrl: './invoice-detail.scss',
})
export class InvoiceDetail {
  private readonly api = inject(InvoicesAdminApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly invoiceId = signal<string | null>(null);
  readonly invoice = signal<IAchevaInvoiceDetail | null>(null);
  readonly failed = signal<string | null>(null);
  readonly notFound = signal(false);
  readonly downloading = signal<'pdf' | 'csv' | null>(null);
  readonly reminding = signal(false);
  private request?: Subscription;

  readonly naira = formatNaira;
  readonly signed = signedNaira;
  readonly day = formatDay;
  readonly when = dayTime;
  readonly chip = invoiceChip;
  readonly statusText = invoiceStatusText;
  readonly percent = percentText;
  readonly noticeLabel = NOTICE_LABEL;
  readonly noteOnCharges = NOTE_ON_CHARGES;

  readonly payable = computed(() => {
    const inv = this.invoice();
    return !!inv && (inv.status === 'ISSUED' || inv.status === 'PART_PAID') && inv.balanceKobo > 0;
  });
  readonly charges = computed(() => (this.invoice()?.lines ?? []).filter((line) => line.kind === 'CHARGE'));
  readonly adjustments = computed(() => (this.invoice()?.lines ?? []).filter((line) => line.kind === 'ADJUSTMENT'));
  readonly openNotices = computed(() => (this.invoice()?.notices ?? []).filter((notice) => notice.status === 'OPEN'));
  readonly livePayments = computed(() => (this.invoice()?.payments ?? []).filter((payment) => !payment.cancelled).length);
  /** Whether the partner can pay this online, said to Acheva. */
  readonly onlineState = computed(() => {
    const inv = this.invoice();
    if (!inv || !this.payable()) return null;
    const online = inv.online;
    if (online.available) {
      return online.maxKobo < online.balanceKobo
        ? `${inv.partner.name}'s owners can pay up to ${formatNaira(online.maxKobo)} of it online until you answer their message.`
        : `${inv.partner.name}'s owners can pay it online, on Acheva's Paystack.`;
    }
    if (online.closedBecause === 'OFF') return "Paying online is off: the API has no Paystack key for Acheva's own account.";
    if (online.closedBecause === 'WAITING_ON_NOTICE') return 'Paying online waits on your answer to their message about the rest.';
    return null;
  });

  constructor() {
    keepFresh(() => this.load(true));
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id');
      this.invoice.set(null);
      // A crafted address never reaches the API as a path segment.
      this.invoiceId.set(isInvoiceId(id) ? id : null);
      this.load();
    });
    this.destroyRef.onDestroy(() => this.request?.unsubscribe());
  }

  load(quiet = false): void {
    const id = this.invoiceId();
    this.request?.unsubscribe();
    if (!quiet) {
      this.failed.set(null);
      this.notFound.set(false);
    }
    if (!id) {
      this.notFound.set(true);
      return;
    }
    this.request = this.api.detail(id).subscribe({
      next: (invoice) => {
        this.failed.set(null);
        this.notFound.set(false);
        this.invoice.set(invoice);
      },
      error: (err: unknown) => {
        // A failed quiet reload leaves the invoice on screen.
        if (quiet && this.invoice()) return;
        if ((err as { status?: number } | null)?.status === 404) this.notFound.set(true);
        else this.failed.set(messageOf(err, 'The invoice could not be loaded. Please try again.'));
      },
    });
  }

  /** The answer of an action is the invoice as it now stands. */
  private updated(invoice: IAchevaInvoiceDetail | undefined, message: string): void {
    if (!invoice) return;
    this.invoice.set(invoice);
    this.toast.success(message);
  }

  /** "Acheva Technologies Ltd", the address, "RC 1234567 · TIN 123": a party as the PDF prints it. */
  partyLines(party: IInvoiceParty): string[] {
    const lines = [...party.addressLines];
    const ids = [party.rcNumber ? `RC ${party.rcNumber.replace(/^RC\s*/i, '')}` : null, party.tin ? `TIN ${party.tin}` : null].filter(
      (part): part is string => !!part,
    );
    if (ids.length) lines.push(ids.join(' · '));
    const contact = [party.email, party.phone].filter((part): part is string => !!part);
    if (contact.length) lines.push(contact.join(' · '));
    return lines;
  }

  download(kind: 'pdf' | 'csv'): void {
    const inv = this.invoice();
    if (!inv || this.downloading()) return;
    this.downloading.set(kind);
    const done = () => this.downloading.set(null);
    const failed = (err: unknown) => {
      done();
      this.toast.error(messageOf(err, 'The download could not be prepared. Please try again.'));
    };
    if (kind === 'pdf') {
      this.api
        .pdf(inv.id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (file) => {
            done();
            saveFile(file.filename, bytesOf(file.contentBase64), 'application/pdf', `${inv.number}.pdf`);
          },
          error: failed,
        });
    } else {
      this.api
        .csv(inv.id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (file) => {
            done();
            saveFile(file.filename, file.content, 'text/csv;charset=utf-8', `${inv.number}-students.csv`);
          },
          error: failed,
        });
    }
  }

  recordPayment(): void {
    const inv = this.invoice();
    if (!inv || !this.payable()) return;
    this.dialog
      .open<RecordPaymentDialog, IRecordPaymentData, IAchevaInvoiceDetail>(RecordPaymentDialog, {
        data: { invoice: inv },
        autoFocus: 'first-tabbable',
        width: '520px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((invoice) =>
        this.updated(
          invoice,
          invoice?.status === 'PAID'
            ? `Recorded. ${invoice.number} is paid, and ${invoice.partner.name}'s owners have been told.`
            : `Recorded. ${invoice?.partner.name ?? 'The partner'}'s owners have been told.`,
        ),
      );
  }

  cancelPayment(payment: IInvoicePayment): void {
    const inv = this.invoice();
    if (!inv) return;
    const online = payment.method === 'ONLINE';
    this.reason({
      title: `Cancel this payment on ${inv.number}?`,
      intro: online
        ? `This was paid online, and the money is in Acheva's Paystack. Cancel it only once it has been refunded from Paystack's dashboard: what it paid is then owed again, and ${inv.partner.name}'s owners are told why.`
        : `Only a payment recorded by mistake. What it paid is owed again, and ${inv.partner.name}'s owners are told why.`,
      facts: [
        { label: 'Payment', value: `${formatNaira(payment.amountKobo)} · ${payment.methodLabel}` },
        { label: 'Received', value: formatDay(payment.receivedOn) + (payment.reference ? ` · reference ${payment.reference}` : '') },
      ],
      placeholder: online ? 'For example: refunded from Paystack, paid by the wrong card.' : 'For example: recorded against the wrong invoice.',
      confirmLabel: 'Cancel payment',
      danger: true,
      testId: 'invoice-cancel-payment',
      send: (reason) => this.api.cancelPayment(inv.id, payment.id, reason),
      success: 'Cancelled. The amount is owed again.',
    });
  }

  voidInvoice(): void {
    const inv = this.invoice();
    if (!inv) return;
    this.reason({
      title: `Void ${inv.number}?`,
      intro: `Nothing on it is owed any more, and the students it billed go on ${inv.partner.name}'s next invoice. Only a partner's latest invoice, with no payments, can be voided. ${inv.partner.name}'s owners are emailed the reason.`,
      facts: [
        { label: 'Month', value: inv.monthLabel },
        { label: 'Total', value: formatNaira(inv.totalKobo) },
      ],
      placeholder: 'For example: issued before the charge was agreed.',
      confirmLabel: 'Void invoice',
      danger: true,
      testId: 'invoice-void',
      send: (reason) => this.api.voidInvoice(inv.id, reason),
      success: `Voided. ${inv.partner.name}'s owners have been told.`,
    });
  }

  confirmNotice(notice: IInvoiceNotice): void {
    const inv = this.invoice();
    if (!inv) return;
    this.dialog
      .open<ConfirmNoticeDialog, IConfirmNoticeData, IAchevaInvoiceDetail>(ConfirmNoticeDialog, {
        data: { invoice: inv, notice },
        autoFocus: 'first-tabbable',
        width: '480px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((invoice) => this.updated(invoice, `Confirmed and recorded. ${inv.partner.name}'s owners have been told.`));
  }

  declineNotice(notice: IInvoiceNotice): void {
    const inv = this.invoice();
    if (!inv) return;
    this.reason({
      title: `Decline ${inv.partner.name}'s message?`,
      intro: 'When the money has not reached Acheva. They read your reason on the invoice, and can tell Acheva again.',
      facts: [
        { label: 'They say they paid', value: `${formatNaira(notice.amountKobo)} on ${formatDay(notice.paidOn)}` },
        { label: 'Their reference', value: notice.reference },
      ],
      placeholder: 'For example: no transfer with this reference reached Acheva’s account.',
      confirmLabel: 'Decline',
      danger: true,
      testId: 'invoice-decline-notice',
      send: (reason) => this.api.declineNotice(inv.id, notice.id, reason),
      success: `Declined. ${inv.partner.name}'s owners have been told.`,
    });
  }

  remind(): void {
    const inv = this.invoice();
    if (!inv || this.reminding()) return;
    this.reminding.set(true);
    this.api
      .remind(inv.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invoice) => {
          this.reminding.set(false);
          this.updated(invoice, `Reminder sent to ${invoice.partner.name}'s owners, with the invoice.`);
        },
        error: (err: unknown) => {
          this.reminding.set(false);
          this.toast.error(messageOf(err, 'The reminder could not be sent. Please try again.'));
        },
      });
  }

  private reason(data: IInvoiceReasonData & { readonly success: string }): void {
    this.dialog
      .open<InvoiceReasonDialog, IInvoiceReasonData, IAchevaInvoiceDetail>(InvoiceReasonDialog, {
        data,
        autoFocus: 'first-tabbable',
        width: '520px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((invoice) => this.updated(invoice, data.success));
  }
}
