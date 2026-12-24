import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  catchError,
  concat,
  distinctUntilChanged,
  finalize,
  map,
  merge,
  Observable,
  of,
  startWith,
  Subject,
  switchMap,
  timer,
} from 'rxjs';

import { IBank } from '../../../core/models/admin.model';
import { AdminApiService } from '../../../core/services/admin-api.service';
import { ToastService } from '../../../core/services/toast.service';
import { messageOf } from '../partner-rules';
import { PartnerBillingApiService } from './billing-api.service';
import { ISettlement, ISettlementAccount } from './billing.model';

const REASON_RULE = [Validators.required, Validators.minLength(5), Validators.maxLength(400), Validators.pattern(/\S[\s\S]{3,}\S/)];

// ─── Stop students' payments ──────────────────────────────────────────────────

/** What the stop dialog is for: the charge per student, or (`payouts`) dues and school fees on the partner's Paystack. */
export interface IStopDialogData {
  readonly brand: string;
  readonly payouts?: boolean;
}

/**
 * Stopping students' payments of a partner's charge per student (white-label
 * §8: the guard on Acheva's split), or, with `payouts`, sending dues and
 * school fees at its universities through Acheva's Paystack instead of the
 * partner's. Its owners read the reason on their Billing page and in an
 * email; Acheva resumes either once it checks out.
 */
@Component({
  selector: 'app-stop-checkouts-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <form class="adm-dialog" [formGroup]="form" (ngSubmit)="save()" data-testid="stop-checkouts-form">
      @if (data.payouts) {
        <h2>Stop dues and school fees on their Paystack?</h2>
        <p>
          Until you resume them, students at {{ data.brand }}'s universities pay departmental dues and school fees
          through Acheva's Paystack, as before {{ data.brand }} connected its own. Students can still pay, and nothing
          already paid changes.
        </p>
      } @else {
        <h2>Stop students' payments?</h2>
        <p>
          {{ data.brand }}'s students cannot pay the charge per student until you resume it. Nothing already paid changes,
          and students are still counted.
        </p>
      }
      <label>
        Reason
        <textarea
          class="adm-input adm-textarea"
          rows="3"
          maxlength="400"
          formControlName="reason"
          [placeholder]="placeholder"
          data-testid="stop-checkouts-reason"
        ></textarea>
        <span class="bsd__hint">{{ data.brand }}'s owners read it on their Billing page and in an email.</span>
      </label>
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn adm-btn--danger" [disabled]="status() !== 'VALID'" data-testid="stop-checkouts-confirm">
          {{ data.payouts ? 'Stop on their Paystack' : 'Stop payments' }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .bsd__hint { font-size: 0.75rem; font-weight: 400; color: #6b7280; line-height: 1.45; }
  `,
})
export class StopCheckoutsDialog {
  readonly ref = inject(MatDialogRef<StopCheckoutsDialog, string>);
  readonly data = inject<IStopDialogData>(MAT_DIALOG_DATA);
  readonly placeholder = this.data.payouts
    ? 'For example: a subaccount on their Paystack settles to another bank account.'
    : "For example: Acheva's share is not reaching Acheva's account.";
  readonly form = new FormGroup({ reason: new FormControl('', { nonNullable: true, validators: REASON_RULE }) });
  readonly status = toSignal(this.form.statusChanges, { initialValue: this.form.status });

  save(): void {
    if (this.form.invalid) return;
    this.ref.close(this.form.getRawValue().reason.trim());
  }
}

// ─── Acheva's settlement account ──────────────────────────────────────────────

/** The name on the account, as far as the bank has told us. */
type NameLookup =
  | { readonly state: 'idle' }
  | { readonly state: 'checking' }
  | { readonly state: 'found'; readonly key: string; readonly name: string }
  | { readonly state: 'not-found' }
  | { readonly state: 'failed'; readonly reason: string };

/**
 * The bank account Acheva's share of every partner's charge per student
 * settles to (white-label §8). The bank names the holder as the number is
 * typed, as on the school-fees payout dialog; on save the API asks again,
 * then sets Acheva's share up afresh on every connected partner's Paystack.
 */
@Component({
  selector: 'app-settlement-account-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatSelectModule],
  template: `
    <form class="adm-dialog" [formGroup]="form" (ngSubmit)="save()" data-testid="settlement-form">
      <h2>Acheva's settlement account</h2>
      <p>
        Acheva's share of every partner's charge per student settles here: Paystack splits it off each student's payment
        on the partner's own Paystack. Saving sets Acheva's share up again on every partner's Paystack that is connected.
      </p>
      <div class="adm-field bsa__field">
        <span class="adm-field__label" id="bsa-bank-label">Bank</span>
        <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
          <mat-select formControlName="bankCode" placeholder="Choose the bank" aria-labelledby="bsa-bank-label" data-testid="settlement-bank">
            @for (bank of banks(); track bank.bankCode) {
              <mat-option [value]="bank.bankCode">{{ bank.bankName }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
      <label class="adm-field bsa__field">
        <span class="adm-field__label">Account number</span>
        <input
          class="adm-input"
          formControlName="accountNumber"
          inputmode="numeric"
          maxlength="10"
          placeholder="10 digits"
          data-testid="settlement-number"
        />
      </label>
      <div class="adm-field bsa__field">
        <span class="adm-field__label">Account name</span>
        <div class="sf-name" aria-live="polite" data-testid="settlement-name">
          @if (resolvedName(); as name) {
            <div class="sf-name__box sf-name__box--found">
              <svg class="sf-name__icon" viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="10" />
                <path d="M5.8 10.3l2.7 2.7 5.7-5.9" />
              </svg>
              <span class="sf-name__text">
                <span class="sf-name__value">{{ name }}</span>
                <span class="sf-name__note">The name on the account, from the bank</span>
              </span>
            </div>
          } @else if (lookup().state === 'checking') {
            <div class="sf-name__box">
              <span class="sf-name__spinner" aria-hidden="true"></span>
              <span class="sf-name__muted">Finding the name on this account…</span>
            </div>
          } @else if (lookup().state === 'not-found') {
            <div class="sf-name__box sf-name__box--problem">
              No account with this number at {{ bankName() }}. Check the number and the bank.
            </div>
          } @else if (failedBecause()) {
            <div class="sf-name__box sf-name__box--problem">
              <span>{{ failedBecause() }}</span>
              <button type="button" class="sf-name__retry" (click)="retry$.next()">Try again</button>
            </div>
          } @else {
            <div class="sf-name__box">
              <span class="sf-name__muted">Choose the bank and enter the 10-digit number: the name on the account appears here.</span>
            </div>
          }
        </div>
      </div>
      @if (problem(); as message) {
        <p class="bsa__problem" role="alert" data-testid="settlement-problem">{{ message }}</p>
      }
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn" [disabled]="!resolvedName() || saving()" data-testid="settlement-save">
          {{ saving() ? 'Saving…' : 'Save account' }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .bsa__field { margin: 14px 0 0; }
    .bsa__problem {
      margin: 14px 0 0;
      padding: 10px 14px;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
  `,
})
export class SettlementAccountDialog implements OnInit {
  readonly ref = inject(MatDialogRef<SettlementAccountDialog, ISettlement>);
  readonly data = inject<{ readonly account: ISettlementAccount | null }>(MAT_DIALOG_DATA);
  private readonly admin = inject(AdminApiService);
  private readonly api = inject(PartnerBillingApiService);
  private readonly toast = inject(ToastService);

  readonly banks = signal<IBank[]>([]);
  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);
  readonly lookup = signal<NameLookup>({ state: 'idle' });
  readonly retry$ = new Subject<void>();
  private readonly bankCode = signal(this.data.account?.bankCode ?? '');

  readonly resolvedName = computed(() => {
    const lookup = this.lookup();
    return lookup.state === 'found' ? lookup.name : null;
  });
  readonly failedBecause = computed(() => {
    const lookup = this.lookup();
    return lookup.state === 'failed' ? lookup.reason : null;
  });
  readonly bankName = computed(() => this.banks().find((bank) => bank.bankCode === this.bankCode())?.bankName ?? 'that bank');

  readonly form = new FormGroup({
    bankCode: new FormControl(this.data.account?.bankCode ?? '', { nonNullable: true, validators: [Validators.required] }),
    accountNumber: new FormControl(this.data.account?.accountNumber ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\d{10}$/)],
    }),
  });

  constructor() {
    // `switchMap` drops an answer for details no longer on screen, so a slow
    // reply never puts one name under another number.
    const details$ = this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.details()),
      distinctUntilChanged(),
    );
    merge(details$, this.retry$.pipe(map(() => this.details())))
      .pipe(
        switchMap((key) => {
          this.bankCode.set(this.form.controls.bankCode.value);
          this.problem.set(null);
          if (!key) return of<NameLookup>({ state: 'idle' });
          const saved = this.data.account;
          if (saved && `${saved.bankCode}|${saved.accountNumber}` === key) {
            return of<NameLookup>({ state: 'found', key, name: saved.accountName });
          }
          return concat(of<NameLookup>({ state: 'checking' }), timer(250).pipe(switchMap(() => this.ask(key))));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((lookup) => this.lookup.set(lookup));
  }

  ngOnInit(): void {
    this.admin.banks().subscribe({
      next: (resp) => this.banks.set(resp.data ?? []),
      error: () => this.toast.error('Could not load the list of banks.'),
    });
  }

  /** `bankCode|accountNumber` once both are complete, else null. */
  private details(): string | null {
    const { bankCode, accountNumber } = this.form.getRawValue();
    return bankCode && /^\d{10}$/.test(accountNumber.trim()) ? `${bankCode}|${accountNumber.trim()}` : null;
  }

  private ask(key: string): Observable<NameLookup> {
    const [bankCode, accountNumber] = key.split('|');
    return this.admin.resolveAccount({ bankCode, accountNumber }).pipe(
      map((resp): NameLookup => ({ state: 'found', key, name: resp.data.accountName })),
      // 400 is the bank's answer (no such account); anything else is us
      // failing to ask, which "Try again" can fix.
      catchError((err: HttpErrorResponse) =>
        of<NameLookup>(
          err.status === 400
            ? { state: 'not-found' }
            : {
                state: 'failed',
                reason:
                  err.status === 503 && typeof err.error?.message === 'string'
                    ? err.error.message
                    : 'Couldn’t reach the bank to confirm the name.',
              },
        ),
      ),
    );
  }

  save(): void {
    if (this.form.invalid || !this.resolvedName() || this.saving()) return;
    this.saving.set(true);
    this.problem.set(null);
    const { bankCode, accountNumber } = this.form.getRawValue();
    this.api
      .setSettlement({ bankCode, accountNumber: accountNumber.trim() })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (settlement) => this.ref.close(settlement),
        error: (err: unknown) => this.problem.set(messageOf(err, 'The account could not be saved. Please try again.')),
      });
  }
}
