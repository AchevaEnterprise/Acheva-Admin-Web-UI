import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { map, startWith } from 'rxjs';

import {
  IInvoiceDetails,
  IInvoiceDetailsAnswer,
  INVOICE_ADDRESS_LINES_MAX,
  INVOICE_EMAILS_MAX,
} from '../../core/models/invoice.model';
import { messageOf } from '../partners/partner-rules';
import { InvoicesAdminApiService } from './invoices-api.service';

export interface IBillToDialogData {
  readonly partnerId: string;
  readonly brand: string;
  readonly details: IInvoiceDetails | null;
  readonly fallbackName: string;
}

/** Plain enough to catch a slip; the API holds every address to the full rule. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Who a partner's invoices are made out to: the company as its accounts know
 * it, its address, RC number and TIN, and who else is emailed each invoice.
 * The partner's owners set these on their console; Acheva may step in (a
 * company renamed, say), and the owners are emailed when it does. A hand-kept
 * relative of the partner console's `bill-to-dialog.ts`.
 */
@Component({
  selector: 'app-bill-to-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <form class="adm-dialog btd" [formGroup]="form" (ngSubmit)="save()" novalidate data-testid="bill-to-form">
      <h2>Who {{ data.brand }}'s invoices are made out to</h2>
      <p>Invoices issued from now on carry these details. Invoices already issued keep the details they were issued with.</p>
      <p class="btd__step-in" role="note">
        {{ data.brand }}'s owners set these on their console. If you change them, the owners are emailed, and it shows on their
        Activity page.
      </p>

      <label>
        Company name
        <input class="adm-input btd__name" type="text" formControlName="legalName" maxlength="160" autocomplete="off"
               [placeholder]="data.fallbackName" data-testid="bill-to-name" />
      </label>

      <fieldset class="btd__group">
        <legend>Address</legend>
        <input class="adm-input btd__line" type="text" formControlName="line1" maxlength="120" placeholder="Line 1" aria-label="Address line 1" />
        <input class="adm-input btd__line" type="text" formControlName="line2" maxlength="120" placeholder="Line 2" aria-label="Address line 2" />
        <input class="adm-input btd__line" type="text" formControlName="line3" maxlength="120" placeholder="Line 3" aria-label="Address line 3" />
        <input class="adm-input btd__line" type="text" formControlName="line4" maxlength="120" placeholder="Line 4" aria-label="Address line 4" />
      </fieldset>

      <div class="btd__pair">
        <label>
          RC number
          <input class="adm-input btd__rc" type="text" formControlName="rcNumber" maxlength="40" placeholder="RC 1234567" />
        </label>
        <label>
          TIN
          <input class="adm-input btd__tin" type="text" formControlName="tin" maxlength="40" placeholder="12345678-0001" />
        </label>
      </div>

      <div class="btd__field">
        <span class="btd__label" id="btd-emails-label">Also email invoices to</span>
        @if (emails().length) {
          <ul class="btd__emails" aria-labelledby="btd-emails-label">
            @for (email of emails(); track email) {
              <li class="btd__email">
                <span class="btd__email-text">{{ email }}</span>
                <button type="button" class="adm-link-btn" [attr.aria-label]="'Remove ' + email" (click)="remove(email)">Remove</button>
              </li>
            }
          </ul>
        }
        @if (emails().length < emailsMax) {
          <div class="btd__add">
            <input class="adm-input btd__new-email" type="email" formControlName="newEmail" maxlength="254" autocomplete="off"
                   placeholder="accounts@theircompany.com" aria-labelledby="btd-emails-label" (keydown.enter)="add($event)" />
            <button type="button" class="adm-btn adm-btn--outline" [disabled]="!canAdd()" (click)="add()">Add</button>
          </div>
        }
        @if (emailProblem(); as problem) {
          <span class="btd__hint btd__error">{{ problem }}</span>
        } @else {
          <span class="btd__hint">Every invoice goes to {{ data.brand }}'s owners. Up to {{ emailsMax }} more addresses, an accounts mailbox say.</span>
        }
      </div>

      @if (problem(); as message) {
        <p class="btd__refused" role="alert">{{ message }}</p>
      }

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn" [disabled]="!canSave()" data-testid="bill-to-save">{{ saving() ? 'Saving…' : 'Save details' }}</button>
      </div>
    </form>
  `,
  styles: `
    .btd__step-in {
      margin: 0 0 4px;
      padding: 10px 12px;
      border: 1px solid #bcdcff;
      border-radius: 8px;
      background: rgb(119 187 255 / 12%);
      color: #1f2937;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .btd__group { display: flex; flex-direction: column; gap: 8px; margin: 14px 0 0; padding: 0; border: 0; min-width: 0; }
    .btd__group legend { margin-bottom: 6px; padding: 0; font-size: 0.8125rem; font-weight: 500; color: #374151; }
    .btd__pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
    .btd__field { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; }
    .btd__label { font-size: 0.8125rem; font-weight: 500; color: #374151; }
    .btd__hint { font-size: 0.75rem; font-weight: 400; color: #6b7280; line-height: 1.45; }
    .btd__error { color: #b91c1c; }
    .btd__emails { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
    .btd__email { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 6px 6px 12px;
      border: 1px solid #e5e7eb; border-radius: 8px; font-size: 0.875rem; color: #1f2937; }
    .btd__email-text { min-width: 0; overflow-wrap: anywhere; }
    .btd__add { display: flex; gap: 8px; }
    .btd__add .adm-input { flex: 1 1 auto; min-width: 0; }
    .btd__refused {
      margin: 14px 0 0;
      padding: 10px 14px;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    @media (width <= 599px) { .btd__pair { grid-template-columns: minmax(0, 1fr); } }
  `,
})
export class BillToDialog {
  readonly ref = inject(MatDialogRef<BillToDialog, IInvoiceDetailsAnswer>);
  readonly data = inject<IBillToDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesAdminApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly emailsMax = INVOICE_EMAILS_MAX;
  private readonly lines = [...(this.data.details?.addressLines ?? [])].slice(0, INVOICE_ADDRESS_LINES_MAX);

  readonly form = new FormGroup({
    legalName: new FormControl(this.data.details?.legalName ?? this.data.fallbackName, { nonNullable: true }),
    line1: new FormControl(this.lines[0] ?? '', { nonNullable: true }),
    line2: new FormControl(this.lines[1] ?? '', { nonNullable: true }),
    line3: new FormControl(this.lines[2] ?? '', { nonNullable: true }),
    line4: new FormControl(this.lines[3] ?? '', { nonNullable: true }),
    rcNumber: new FormControl(this.data.details?.rcNumber ?? '', { nonNullable: true }),
    tin: new FormControl(this.data.details?.tin ?? '', { nonNullable: true }),
    newEmail: new FormControl('', { nonNullable: true }),
  });

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(null), map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  readonly emails = signal<string[]>([...(this.data.details?.invoiceEmails ?? [])]);
  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);
  private readonly tried = signal(false);

  private readonly typed = computed(() => this.value().newEmail.trim().toLowerCase());
  readonly canAdd = computed(() => EMAIL.test(this.typed()) && !this.emails().includes(this.typed()));
  readonly emailProblem = computed(() => {
    const typed = this.typed();
    if (!typed) return null;
    if (this.emails().includes(typed)) return 'That address is on the list already.';
    if (this.tried() && !EMAIL.test(typed)) return 'That does not look like an email address.';
    return null;
  });
  readonly canSave = computed(() => !this.saving() && this.value().legalName.trim().length >= 2);

  add(event?: Event): void {
    event?.preventDefault();
    this.tried.set(true);
    if (!this.canAdd() || this.emails().length >= INVOICE_EMAILS_MAX) return;
    this.emails.update((list) => [...list, this.typed()]);
    this.form.controls.newEmail.setValue('');
    this.tried.set(false);
  }

  remove(email: string): void {
    this.emails.update((list) => list.filter((entry) => entry !== email));
  }

  save(): void {
    if (!this.canSave()) return;
    const v = this.form.getRawValue();
    // An address typed but not added is added: Save would otherwise drop it without a word.
    const pending = v.newEmail.trim().toLowerCase();
    if (pending) {
      if (!EMAIL.test(pending)) {
        this.tried.set(true);
        return;
      }
      if (!this.emails().includes(pending) && this.emails().length < INVOICE_EMAILS_MAX) {
        this.emails.update((list) => [...list, pending]);
        this.form.controls.newEmail.setValue('');
      }
    }
    this.saving.set(true);
    this.problem.set(null);
    this.api
      .setDetails(this.data.partnerId, {
        legalName: v.legalName.trim(),
        addressLines: [v.line1, v.line2, v.line3, v.line4].map((line) => line.trim()).filter(Boolean),
        rcNumber: v.rcNumber.trim() || null,
        tin: v.tin.trim() || null,
        invoiceEmails: this.emails(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => this.ref.close(answer),
        error: (err: unknown) => {
          this.saving.set(false);
          this.problem.set(messageOf(err, 'The details could not be saved. Please try again.'));
        },
      });
  }
}
