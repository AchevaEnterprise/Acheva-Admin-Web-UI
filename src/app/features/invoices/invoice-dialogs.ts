import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { map, Observable, startWith } from 'rxjs';

import { DAY_FIRST_DATES, dayOf, formatDay } from '../../core/day-first-date';
import {
  IAchevaInvoiceDetail,
  IInvoiceNotice,
  INVOICE_METHOD_LABELS,
  ManualPaymentMethod,
} from '../../core/models/invoice.model';
import { nairaInputValue, nairaInWords } from '../../core/money-input';
import { formatNaira, toKobo } from '../../core/naira';
import { MoneyInputDirective } from '../../shared/money-input.directive';
import { messageOf } from '../partners/partner-rules';
import { InvoicesAdminApiService } from './invoices-api.service';

const REASON_MIN = 5;

const METHOD_HINTS: Readonly<Record<ManualPaymentMethod, string>> = {
  BANK_TRANSFER: "Money that reached Acheva's account. Check the bank statement first.",
  WITHHOLDING_TAX:
    'Tax the partner withheld and paid to the tax office for Acheva. It counts as paid once Acheva holds the credit note.',
  WAIVED: 'Acheva lets the partner off this amount. Say why: their owners read it on the invoice.',
  OTHER: 'Any other way the money reached Acheva. Say how in the note.',
};

const DIALOG_STYLES = `
  .ivd__hint { font-size: 0.75rem; font-weight: 400; color: #6b7280; line-height: 1.45; }
  .ivd__error { color: #b91c1c; }
  .ivd__field { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; }
  .ivd__label { font-size: 0.8125rem; font-weight: 500; color: #374151; }
  .ivd__picker { width: 100%; }
  .ivd__facts { margin: 8px 0 0; }
  .ivd__refused {
    margin: 14px 0 0;
    padding: 10px 14px;
    border: 1px solid #fecaca;
    border-radius: 8px;
    background: #fef2f2;
    color: #991b1b;
    font-size: 0.8125rem;
    line-height: 1.5;
  }
  .ivd__note {
    margin: 0 0 4px;
    padding: 10px 12px;
    border: 1px solid #bcdcff;
    border-radius: 8px;
    background: rgb(119 187 255 / 12%);
    color: #1f2937;
    font-size: 0.8125rem;
    line-height: 1.5;
  }
`;

// ─── Record a payment ─────────────────────────────────────────────────────────

export interface IRecordPaymentData {
  readonly invoice: IAchevaInvoiceDetail;
}

/**
 * Money Acheva received against an invoice: a bank transfer, tax the
 * partner withheld (with the credit note's number), an amount Acheva waives
 * (with a reason the partner reads), or another way. Never more than is
 * left. The API checks every rule again and says what is wrong.
 */
@Component({
  selector: 'app-record-payment-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DAY_FIRST_DATES],
  imports: [ReactiveFormsModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, MoneyInputDirective],
  template: `
    <form class="adm-dialog ivd" [formGroup]="form" (ngSubmit)="save()" novalidate data-testid="invoice-payment-form">
      <h2>Record a payment on {{ invoice.number }}</h2>
      <p>{{ invoice.partner.name }} · {{ invoice.monthLabel }}. {{ naira(invoice.balanceKobo) }} left to pay.</p>

      <div class="ivd__field">
        <span class="ivd__label" id="ivd-method-label">How it was paid</span>
        <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
          <mat-select formControlName="method" aria-labelledby="ivd-method-label" data-testid="invoice-payment-method">
            @for (method of methods; track method) {
              <mat-option [value]="method">{{ methodLabels[method] }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <span class="ivd__hint">{{ methodHint() }}</span>
      </div>

      <label>
        {{ value().method === 'WAIVED' ? 'Amount waived (₦)' : 'Amount received (₦)' }}
        <input
          class="adm-input ivd__amount"
          type="text"
          appMoneyInput
          formControlName="amount"
          maxlength="16"
          data-testid="invoice-payment-amount"
        />
        @if (amountProblem(); as problem) {
          <span class="ivd__hint ivd__error">{{ problem }}</span>
        } @else {
          <span class="ivd__hint">{{ amountWords() || 'In naira and kobo.' }}</span>
        }
      </label>

      <div class="ivd__field">
        <span class="ivd__label" id="ivd-day-label">{{ value().method === 'WAIVED' ? 'Waived on' : 'Received on' }}</span>
        <mat-form-field appearance="outline" class="adm-mat ivd__picker" subscriptSizing="dynamic">
          <input
            matInput
            class="ivd__day"
            [matDatepicker]="dayPicker"
            [max]="today"
            formControlName="receivedOn"
            placeholder="DD/MM/YYYY"
            aria-labelledby="ivd-day-label"
            data-testid="invoice-payment-day"
          />
          <mat-datepicker-toggle matIconSuffix [for]="dayPicker" />
          <mat-datepicker #dayPicker />
        </mat-form-field>
        <span class="ivd__hint">Days are written day first, as 22/12/2026. Not later than today.</span>
      </div>

      <label>
        {{ referenceLabel() }}
        <input
          class="adm-input ivd__reference"
          type="text"
          formControlName="reference"
          maxlength="80"
          autocomplete="off"
          [placeholder]="value().method === 'WITHHOLDING_TAX' ? 'The number on the credit note' : 'As the bank statement shows it'"
          data-testid="invoice-payment-reference"
        />
      </label>

      <label>
        {{ value().method === 'WAIVED' ? 'Why it is waived' : 'Note (optional)' }}
        <textarea
          class="adm-input adm-textarea ivd__note-box"
          formControlName="note"
          maxlength="1000"
          rows="3"
          [placeholder]="value().method === 'WAIVED' ? 'For example: agreed at the review meeting of 12/01/2027.' : ''"
          data-testid="invoice-payment-note"
        ></textarea>
        <span class="ivd__hint">{{ invoice.partner.name }}'s owners read it on the invoice.</span>
      </label>

      @if (problem(); as message) {
        <p class="ivd__refused" role="alert" data-testid="invoice-payment-refused">{{ message }}</p>
      }

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn" [disabled]="!canSave()" data-testid="invoice-payment-save">
          {{ saving() ? 'Saving…' : 'Record payment' }}
        </button>
      </div>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class RecordPaymentDialog {
  readonly ref = inject(MatDialogRef<RecordPaymentDialog, IAchevaInvoiceDetail>);
  private readonly data = inject<IRecordPaymentData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesAdminApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly invoice = this.data.invoice;
  readonly naira = formatNaira;
  readonly today = new Date();
  // Never ONLINE: Paystack records those when they are paid.
  readonly methods: readonly ManualPaymentMethod[] = ['BANK_TRANSFER', 'WITHHOLDING_TAX', 'WAIVED', 'OTHER'];
  readonly methodLabels = INVOICE_METHOD_LABELS;

  readonly form = new FormGroup({
    method: new FormControl<ManualPaymentMethod>('BANK_TRANSFER', { nonNullable: true }),
    amount: new FormControl(nairaInputValue(this.invoice.balanceKobo), { nonNullable: true }),
    receivedOn: new FormControl<Date | null>(null),
    reference: new FormControl('', { nonNullable: true }),
    note: new FormControl('', { nonNullable: true }),
  });

  readonly value = toSignal(this.form.valueChanges.pipe(startWith(null), map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);

  readonly methodHint = computed(() => METHOD_HINTS[this.value().method]);
  readonly referenceLabel = computed(() => {
    switch (this.value().method) {
      case 'WITHHOLDING_TAX':
        return 'Credit note number';
      case 'BANK_TRANSFER':
        return 'Bank reference (optional)';
      default:
        return 'Reference (optional)';
    }
  });
  readonly amountKobo = computed(() => toKobo(this.value().amount));
  readonly amountWords = computed(() => (this.value().amount ? nairaInWords(this.amountKobo()) : ''));
  readonly amountProblem = computed(() => {
    if (!this.value().amount) return null;
    const kobo = this.amountKobo();
    if (kobo <= 0) return 'Enter the amount, in naira and kobo.';
    if (kobo > this.invoice.balanceKobo) return `That is more than the ${formatNaira(this.invoice.balanceKobo)} left on ${this.invoice.number}.`;
    return null;
  });
  readonly canSave = computed(() => {
    const v = this.value();
    if (this.saving() || this.amountKobo() <= 0 || this.amountProblem() || !dayOf(v.receivedOn)) return false;
    if (v.method === 'WITHHOLDING_TAX' && !v.reference.trim()) return false;
    if (v.method === 'WAIVED' && v.note.trim().length < REASON_MIN) return false;
    return true;
  });

  save(): void {
    if (!this.canSave()) return;
    const v = this.form.getRawValue();
    const receivedOn = dayOf(v.receivedOn);
    if (!receivedOn) return;
    this.saving.set(true);
    this.problem.set(null);
    this.api
      .recordPayment(this.invoice.id, {
        amountKobo: this.amountKobo(),
        method: v.method,
        receivedOn,
        reference: v.reference.trim() || null,
        note: v.note.trim() || null,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invoice) => this.ref.close(invoice),
        error: (err: unknown) => {
          this.saving.set(false);
          this.problem.set(messageOf(err, 'The payment could not be recorded. Please try again.'));
        },
      });
  }
}

// ─── A reason: cancel a payment, void an invoice, decline a message ──────────

export interface IInvoiceReasonData {
  readonly title: string;
  readonly intro: string;
  /** Label/value lines: what the action is about. */
  readonly facts?: readonly { readonly label: string; readonly value: string }[];
  readonly placeholder: string;
  readonly confirmLabel: string;
  readonly danger?: boolean;
  readonly testId: string;
  /** Sends the reason; the dialog shows a refusal in place and stays open. */
  readonly send: (reason: string) => Observable<IAchevaInvoiceDetail>;
}

/**
 * Every undoing on an invoice carries a reason the partner reads: a payment
 * cancelled, an invoice voided, a "we paid" message declined. The API's
 * refusal (a payment still on an invoice being voided, say) shows here,
 * and the dialog stays open.
 */
@Component({
  selector: 'app-invoice-reason-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <form class="adm-dialog ivd" [formGroup]="form" (ngSubmit)="save()" novalidate [attr.data-testid]="data.testId">
      <h2>{{ data.title }}</h2>
      <p>{{ data.intro }}</p>
      @if (data.facts?.length) {
        <dl class="adm-dl ivd__facts">
          @for (fact of data.facts; track fact.label) {
            <dt>{{ fact.label }}</dt>
            <dd>{{ fact.value }}</dd>
          }
        </dl>
      }
      <label>
        Reason
        <textarea
          class="adm-input adm-textarea ivd__reason"
          formControlName="reason"
          maxlength="1000"
          rows="3"
          [placeholder]="data.placeholder"
          [attr.data-testid]="data.testId + '-reason'"
        ></textarea>
        <span class="ivd__hint">The partner's owners read it. At least {{ reasonMin }} characters.</span>
      </label>
      @if (problem(); as message) {
        <p class="ivd__refused" role="alert" [attr.data-testid]="data.testId + '-refused'">{{ message }}</p>
      }
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button
          type="submit"
          class="adm-btn"
          [class.adm-btn--danger]="data.danger"
          [disabled]="!canSave()"
          [attr.data-testid]="data.testId + '-confirm'"
        >
          {{ saving() ? 'Saving…' : data.confirmLabel }}
        </button>
      </div>
    </form>
  `,
  styles: DIALOG_STYLES,
})
export class InvoiceReasonDialog {
  readonly ref = inject(MatDialogRef<InvoiceReasonDialog, IAchevaInvoiceDetail>);
  readonly data = inject<IInvoiceReasonData>(MAT_DIALOG_DATA);
  private readonly destroyRef = inject(DestroyRef);
  readonly reasonMin = REASON_MIN;

  readonly form = new FormGroup({ reason: new FormControl('', { nonNullable: true }) });
  private readonly reason = toSignal(this.form.controls.reason.valueChanges, { initialValue: '' });
  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);
  readonly canSave = computed(() => !this.saving() && this.reason().trim().length >= REASON_MIN);

  save(): void {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.problem.set(null);
    this.data
      .send(this.reason().trim())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invoice) => this.ref.close(invoice),
        error: (err: unknown) => {
          this.saving.set(false);
          this.problem.set(messageOf(err, 'That could not be saved. Please try again.'));
        },
      });
  }
}

// ─── Confirm a partner's "we paid" ────────────────────────────────────────────

export interface IConfirmNoticeData {
  readonly invoice: IAchevaInvoiceDetail;
  readonly notice: IInvoiceNotice;
}

/**
 * The money in a partner's message has reached Acheva's account: it is
 * recorded as a bank transfer received on the day they gave, with their
 * reference, and their owners are told.
 */
@Component({
  selector: 'app-confirm-notice-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="adm-dialog ivd" data-testid="invoice-confirm-notice">
      <h2>Confirm {{ data.invoice.partner.name }}'s payment?</h2>
      <p>Only once the money is in Acheva's account. It is recorded as a bank transfer, and their owners are told.</p>
      <dl class="adm-dl ivd__facts">
        <dt>Amount</dt>
        <dd>{{ naira(data.notice.amountKobo) }}</dd>
        <dt>Paid on</dt>
        <dd>{{ day(data.notice.paidOn) }}</dd>
        <dt>Their reference</dt>
        <dd>{{ data.notice.reference }}</dd>
        <dt>Invoice</dt>
        <dd>{{ data.invoice.number }} · {{ naira(data.invoice.balanceKobo) }} left to pay</dd>
      </dl>
      @if (problem(); as message) {
        <p class="ivd__refused" role="alert" data-testid="invoice-confirm-notice-refused">{{ message }}</p>
      }
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="button" class="adm-btn" [disabled]="saving()" (click)="confirm()" data-testid="invoice-confirm-notice-confirm">
          {{ saving() ? 'Confirming…' : 'The money is in: confirm' }}
        </button>
      </div>
    </div>
  `,
  styles: DIALOG_STYLES,
})
export class ConfirmNoticeDialog {
  readonly ref = inject(MatDialogRef<ConfirmNoticeDialog, IAchevaInvoiceDetail>);
  readonly data = inject<IConfirmNoticeData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesAdminApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly naira = formatNaira;
  readonly day = formatDay;
  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);

  confirm(): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.problem.set(null);
    this.api
      .confirmNotice(this.data.invoice.id, this.data.notice.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invoice) => this.ref.close(invoice),
        error: (err: unknown) => {
          this.saving.set(false);
          this.problem.set(messageOf(err, 'The payment could not be confirmed. Please try again.'));
        },
      });
  }
}
