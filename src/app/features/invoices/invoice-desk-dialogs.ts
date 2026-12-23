import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { map, startWith } from 'rxjs';

import { percentText } from '../../core/invoice-format';
import {
  IInvoicePartner,
  IInvoicingSettingsAnswer,
  IIssueRun,
  INVOICE_ADDRESS_LINES_MAX,
  INVOICE_DUE_DAYS_MAX,
  INVOICE_VAT_MAX_BASIS_POINTS,
} from '../../core/models/invoice.model';
import { messageOf } from '../partners/partner-rules';
import { InvoicesAdminApiService } from './invoices-api.service';

/** Plain enough to catch a slip; the API holds the address to the full rule. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** "7.5", "7.50", "0", "25": a percentage with at most two decimals. */
const PERCENT = /^(\d{1,2})(?:\.(\d{1,2}))?$/;

/** "7.5" → 750 basis points, by reading the digits (never `× 100` on a float). Null when it is not a percentage. */
export function basisPointsOf(text: string): number | null {
  const match = PERCENT.exec(text.trim().replace(/%$/, '').trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number(`${match[2] ?? ''}00`.slice(0, 2));
}

/** 750 → "7.5", for the box. */
function percentBox(basisPoints: number): string {
  return percentText(basisPoints).replace(/%$/, '');
}

const DESK_STYLES = `
  .idd__hint { font-size: 0.75rem; font-weight: 400; color: #6b7280; line-height: 1.45; }
  .idd__error { color: #b91c1c; }
  .idd__group { display: flex; flex-direction: column; gap: 8px; margin: 14px 0 0; padding: 0; border: 0; min-width: 0; }
  .idd__group legend { margin-bottom: 6px; padding: 0; font-size: 0.8125rem; font-weight: 500; color: #374151; }
  .idd__pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
  .idd__field { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; }
  .idd__label { font-size: 0.8125rem; font-weight: 500; color: #374151; }
  .idd__pay-to {
    margin: 14px 0 0;
    padding: 10px 12px;
    border: 1px solid #bcdcff;
    border-radius: 8px;
    background: rgb(119 187 255 / 12%);
    color: #1f2937;
    font-size: 0.8125rem;
    line-height: 1.5;
  }
  .idd__refused {
    margin: 14px 0 0;
    padding: 10px 14px;
    border: 1px solid #fecaca;
    border-radius: 8px;
    background: #fef2f2;
    color: #991b1b;
    font-size: 0.8125rem;
    line-height: 1.5;
  }
  .idd__outcome { display: flex; flex-direction: column; gap: 6px; margin: 14px 0 0; padding: 0; list-style: none; }
  .idd__outcome li { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 8px; font-size: 0.8125rem; color: #1f2937; }
  .idd__outcome a { color: #2793ff; }
  @media (width <= 599px) { .idd__pair { grid-template-columns: minmax(0, 1fr); } }
`;

// ─── Acheva on its invoices ───────────────────────────────────────────────────

/**
 * How Acheva appears on its invoices (its legal name, address, RC number,
 * TIN, accounts email and phone), its terms (days to pay, VAT) and the line
 * at the foot of each. Invoices already issued keep what they were issued
 * with. Where partners pay is Acheva's settlement account, set on the
 * Partners page.
 */
@Component({
  selector: 'app-invoice-settings-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <form class="adm-dialog idd" [formGroup]="form" (ngSubmit)="save()" novalidate data-testid="invoice-settings-form">
      <h2>Acheva on its invoices</h2>
      <p>Invoices issued from now on carry these. Invoices already issued keep what they were issued with.</p>

      <label>
        Acheva's name
        <input class="adm-input idd__name" type="text" formControlName="legalName" maxlength="160" autocomplete="organization"
               placeholder="As the company is registered" data-testid="invoice-settings-name" />
      </label>

      <fieldset class="idd__group">
        <legend>Address</legend>
        <input class="adm-input idd__line" type="text" formControlName="line1" maxlength="120" placeholder="Line 1" aria-label="Address line 1" />
        <input class="adm-input idd__line" type="text" formControlName="line2" maxlength="120" placeholder="Line 2" aria-label="Address line 2" />
        <input class="adm-input idd__line" type="text" formControlName="line3" maxlength="120" placeholder="Line 3" aria-label="Address line 3" />
        <input class="adm-input idd__line" type="text" formControlName="line4" maxlength="120" placeholder="Line 4" aria-label="Address line 4" />
      </fieldset>

      <div class="idd__pair">
        <label>
          RC number
          <input class="adm-input idd__rc" type="text" formControlName="rcNumber" maxlength="40" placeholder="RC 1234567" />
        </label>
        <label>
          TIN
          <input class="adm-input idd__tin" type="text" formControlName="tin" maxlength="40" placeholder="12345678-0001" />
        </label>
        <label>
          Accounts email
          <input class="adm-input idd__email" type="email" formControlName="email" maxlength="254" autocomplete="off"
                 placeholder="accounts@acheva.app" />
          @if (emailProblem()) {
            <span class="idd__hint idd__error">That does not look like an email address.</span>
          }
        </label>
        <label>
          Phone
          <input class="adm-input idd__phone" type="text" formControlName="phone" maxlength="40" autocomplete="off" placeholder="+234 …" />
        </label>
        <label>
          Days to pay
          <input class="adm-input idd__due" type="text" inputmode="numeric" formControlName="dueDays" maxlength="2"
                 data-testid="invoice-settings-due" />
          @if (dueProblem(); as problem) {
            <span class="idd__hint idd__error">{{ problem }}</span>
          } @else {
            <span class="idd__hint">From the day an invoice is issued to the day it is due.</span>
          }
        </label>
        <label>
          VAT (%)
          <input class="adm-input idd__vat" type="text" inputmode="decimal" formControlName="vat" maxlength="5"
                 data-testid="invoice-settings-vat" />
          @if (vatProblem(); as problem) {
            <span class="idd__hint idd__error">{{ problem }}</span>
          } @else {
            <span class="idd__hint">On each invoice's subtotal. 0 for none.</span>
          }
        </label>
      </div>

      <label>
        Line at the foot of each invoice (optional)
        <textarea class="adm-input adm-textarea idd__footer" formControlName="footerNote" maxlength="500" rows="2"
                  placeholder="For example: Thank you for your business."></textarea>
      </label>

      @if (data.payTo; as payTo) {
        <p class="idd__pay-to">
          Partners pay into Acheva's settlement account: {{ payTo.bankName }} · {{ payTo.accountNumber }} ·
          {{ payTo.accountName }}. Change it on the <a routerLink="/partners" (click)="ref.close()">Partners</a> page.
        </p>
      } @else {
        <p class="idd__pay-to" role="note">
          Acheva's settlement account is not set, so invoices cannot say where to pay. Set it on the
          <a routerLink="/partners" (click)="ref.close()">Partners</a> page.
        </p>
      }

      @if (problem(); as message) {
        <p class="idd__refused" role="alert" data-testid="invoice-settings-refused">{{ message }}</p>
      }

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn" [disabled]="!canSave()" data-testid="invoice-settings-save">
          {{ saving() ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </form>
  `,
  styles: DESK_STYLES,
})
export class InvoiceSettingsDialog {
  readonly ref = inject(MatDialogRef<InvoiceSettingsDialog, IInvoicingSettingsAnswer>);
  readonly data = inject<IInvoicingSettingsAnswer>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesAdminApiService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly current = this.data.settings;
  private readonly lines = [...this.current.addressLines].slice(0, INVOICE_ADDRESS_LINES_MAX);

  readonly form = new FormGroup({
    legalName: new FormControl(this.current.legalName, { nonNullable: true }),
    line1: new FormControl(this.lines[0] ?? '', { nonNullable: true }),
    line2: new FormControl(this.lines[1] ?? '', { nonNullable: true }),
    line3: new FormControl(this.lines[2] ?? '', { nonNullable: true }),
    line4: new FormControl(this.lines[3] ?? '', { nonNullable: true }),
    rcNumber: new FormControl(this.current.rcNumber ?? '', { nonNullable: true }),
    tin: new FormControl(this.current.tin ?? '', { nonNullable: true }),
    email: new FormControl(this.current.email ?? '', { nonNullable: true }),
    phone: new FormControl(this.current.phone ?? '', { nonNullable: true }),
    dueDays: new FormControl(String(this.current.dueDays), { nonNullable: true }),
    vat: new FormControl(percentBox(this.current.vatBasisPoints), { nonNullable: true }),
    footerNote: new FormControl(this.current.footerNote ?? '', { nonNullable: true }),
  });

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(null), map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);

  private readonly dueDays = computed(() => (/^\d{1,2}$/.test(this.value().dueDays.trim()) ? Number(this.value().dueDays.trim()) : null));
  private readonly vatBasisPoints = computed(() => basisPointsOf(this.value().vat));

  readonly emailProblem = computed(() => {
    const email = this.value().email.trim();
    return email.length > 0 && !EMAIL.test(email);
  });
  readonly dueProblem = computed(() => {
    const days = this.dueDays();
    if (days === null || days < 1) return 'Give partners at least a day to pay.';
    if (days > INVOICE_DUE_DAYS_MAX) return `${INVOICE_DUE_DAYS_MAX} days at most.`;
    return null;
  });
  readonly vatProblem = computed(() => {
    const bp = this.vatBasisPoints();
    if (bp === null) return 'Give VAT as a percentage, as 7.5.';
    if (bp > INVOICE_VAT_MAX_BASIS_POINTS) return 'VAT cannot be above 25%.';
    return null;
  });
  readonly canSave = computed(
    () =>
      !this.saving() &&
      this.value().legalName.trim().length >= 2 &&
      !this.emailProblem() &&
      !this.dueProblem() &&
      !this.vatProblem(),
  );

  save(): void {
    const dueDays = this.dueDays();
    const vatBasisPoints = this.vatBasisPoints();
    if (!this.canSave() || dueDays === null || vatBasisPoints === null) return;
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.problem.set(null);
    this.api
      .setSettings({
        legalName: v.legalName.trim(),
        addressLines: [v.line1, v.line2, v.line3, v.line4].map((line) => line.trim()).filter(Boolean),
        rcNumber: v.rcNumber.trim() || null,
        tin: v.tin.trim() || null,
        email: v.email.trim().toLowerCase() || null,
        phone: v.phone.trim() || null,
        dueDays,
        vatBasisPoints,
        footerNote: v.footerNote.trim() || null,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => this.ref.close(answer),
        error: (err: unknown) => {
          this.saving.set(false);
          this.problem.set(messageOf(err, 'The settings could not be saved. Please try again.'));
        },
      });
  }
}

// ─── Issue now ────────────────────────────────────────────────────────────────

export interface IIssueNowData {
  /** Partners that can be invoiced (never Acheva itself). */
  readonly partners: readonly IInvoicePartner[];
  /** Preselected, when opened from one partner's page. */
  readonly partnerId?: string | null;
}

interface IMonthOption {
  readonly value: string;
  readonly label: string;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The twelve months before this one in Lagos, newest first: the months that can be invoiced. */
export function completedMonths(now = new Date()): IMonthOption[] {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit' }).formatToParts(now);
  let year = Number(parts.find((part) => part.type === 'year')?.value);
  let month = Number(parts.find((part) => part.type === 'month')?.value);
  const months: IMonthOption[] = [];
  for (let i = 0; i < 12; i += 1) {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
    months.push({ value: `${year}-${String(month).padStart(2, '0')}`, label: `${MONTH_NAMES[month - 1]} ${year}` });
  }
  return months;
}

/**
 * Issue invoices now rather than at the next hourly sweep: every partner or
 * one, for the month just ended or an earlier one. Months only move
 * forward, so a partner already invoiced for that month (or a later one) is
 * skipped, and the dialog says why for each.
 */
@Component({
  selector: 'app-issue-now-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatSelectModule, RouterLink],
  template: `
    <form class="adm-dialog idd" [formGroup]="form" (ngSubmit)="run()" novalidate data-testid="invoice-issue-form">
      <h2>Issue invoices now</h2>
      <p>
        Invoices are issued by themselves as each month ends. Issue now to send one sooner. Each partner's owners are
        emailed theirs, with the PDF.
      </p>

      @if (!outcome()) {
        <div class="idd__field">
          <span class="idd__label" id="idd-partner-label">Partner</span>
          <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
            <mat-select formControlName="partnerId" aria-labelledby="idd-partner-label" data-testid="invoice-issue-partner">
              <mat-option value="">Every partner</mat-option>
              @for (partner of data.partners; track partner.id) {
                <mat-option [value]="partner.id">{{ partner.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
        <div class="idd__field">
          <span class="idd__label" id="idd-month-label">Month</span>
          <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
            <mat-select formControlName="month" aria-labelledby="idd-month-label" data-testid="invoice-issue-month">
              @for (month of months; track month.value) {
                <mat-option [value]="month.value">{{ month.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <span class="idd__hint">
            A month is invoiced once it ends, and months only move forward: a partner already invoiced for it, or for a
            later month, is skipped.
          </span>
        </div>
      } @else {
        @let done = outcome()!;
        <ul class="idd__outcome" data-testid="invoice-issue-outcome">
          @for (row of done.issued; track row.id) {
            <li>
              <span>
                <a [routerLink]="['/invoices', row.id]" (click)="ref.close(true)">{{ row.number }}</a> issued to {{ row.partner }}
                for {{ done.monthLabel }}.
              </span>
            </li>
          }
          @for (row of done.skipped; track row.partner) {
            <li>
              <span>{{ row.partner }}: not issued.</span>
              <span class="idd__hint">{{ row.reason }}</span>
            </li>
          }
          @if (!done.issued.length && !done.skipped.length) {
            <li>Nothing to invoice for {{ done.monthLabel }}: no partner has students counted.</li>
          }
        </ul>
      }

      @if (problem(); as message) {
        <p class="idd__refused" role="alert" data-testid="invoice-issue-refused">{{ message }}</p>
      }

      <div class="adm-dialog__actions">
        @if (outcome()) {
          <button type="button" class="adm-btn" (click)="ref.close(!!outcome()?.issued?.length)" data-testid="invoice-issue-close">
            Close
          </button>
        } @else {
          <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close(false)">Cancel</button>
          <button type="submit" class="adm-btn" [disabled]="running()" data-testid="invoice-issue-run">
            {{ running() ? 'Issuing…' : 'Issue' }}
          </button>
        }
      </div>
    </form>
  `,
  styles: DESK_STYLES,
})
export class IssueNowDialog {
  readonly ref = inject(MatDialogRef<IssueNowDialog, boolean>);
  readonly data = inject<IIssueNowData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesAdminApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly months = completedMonths();
  readonly form = new FormGroup({
    partnerId: new FormControl(this.data.partnerId ?? '', { nonNullable: true }),
    month: new FormControl(this.months[0].value, { nonNullable: true }),
  });
  readonly running = signal(false);
  readonly problem = signal<string | null>(null);
  readonly outcome = signal<IIssueRun | null>(null);

  run(): void {
    if (this.running()) return;
    const { partnerId, month } = this.form.getRawValue();
    this.running.set(true);
    this.problem.set(null);
    this.api
      .issueNow({ partnerId: partnerId || null, month })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (outcome) => {
          this.running.set(false);
          this.outcome.set(outcome);
        },
        error: (err: unknown) => {
          this.running.set(false);
          this.problem.set(messageOf(err, 'The invoices could not be issued. Please try again.'));
        },
      });
  }
}
