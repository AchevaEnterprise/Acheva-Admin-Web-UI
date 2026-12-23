import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { catchError, debounceTime, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import { DAY_FIRST_DATES, dateOfDay, dayOf, formatDay } from '../../../core/day-first-date';
import { nairaInputValue, nairaInWords } from '../../../core/money-input';
import { formatNaira, toKobo } from '../../../core/naira';
import { MoneyInputDirective } from '../../../shared/money-input.directive';
import { messageOf } from '../partner-rules';
import { PartnerBillingApiService } from './billing-api.service';
import { ChargeSide, IChargeChange, IChargePeriodView, ICharges } from './billing.model';

/** The most a charge per student may be: ₦500,000 (the API's `CHARGE_MAX_KOBO`). */
const MAX_KOBO = 50_000_000;
const REASON_MIN = 5;

export type PeriodMode = 'ADD' | 'CHANGE' | 'END' | 'REMOVE';

export interface IPeriodDialogData {
  readonly partnerId: string;
  /** The partner's brand, as its people know it. */
  readonly brand: string;
  /** ACHEVA: Acheva's own charge. PARTNER: Acheva stepping in on the partner's. */
  readonly side: ChargeSide;
  readonly mode: PeriodMode;
  /** The period changed, ended or removed; null when adding. */
  readonly period: IChargePeriodView | null;
  /** Today in Lagos, as the API counts it. */
  readonly today: string;
  /** The charges' version the page shows. */
  readonly version: number;
}

export type PeriodDialogResult = { readonly kind: 'saved'; readonly charges: ICharges } | { readonly kind: 'reload' };

type Preview =
  | { readonly state: 'idle' }
  | { readonly state: 'checking' }
  | { readonly state: 'ok'; readonly gaps: string[] }
  | { readonly state: 'refused'; readonly message: string };

/**
 * Adding, changing, ending or removing a period of a charge per student,
 * on Acheva's side (white-label §8): Acheva's own charge for the partner,
 * as agreed with them, or the partner's charge when Acheva steps in. Each
 * draft is checked by the API as it is made (a dry run that writes
 * nothing), so the dialog says which days would be left with no charge,
 * and refuses what the rules refuse, before anything is saved. The
 * partner's owners are emailed every change Acheva makes, with its reason,
 * and it is on their Activity page.
 *
 * The partner console's `features/billing/period-dialog.ts` is the same
 * dialog for the partner's own owners: keep the two in step.
 */
@Component({
  selector: 'app-billing-period-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DAY_FIRST_DATES],
  imports: [ReactiveFormsModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MoneyInputDirective],
  template: `
    <form class="adm-dialog bpd" [formGroup]="form" (ngSubmit)="save()" novalidate data-testid="billing-period-form">
      <h2>{{ title }}</h2>
      <p class="bpd__which" data-testid="billing-period-which">{{ which }}</p>
      <p>{{ intro }}</p>

      @if (data.side === 'PARTNER') {
        <p class="bpd__step-in" role="note" data-testid="billing-period-step-in">
          You are stepping in on {{ data.brand }}'s own charge. Their owners are emailed the change and its reason, and it
          shows on their Activity page.
        </p>
      }

      @if (mode === 'ADD' || mode === 'CHANGE') {
        <label>
          Charge per student (₦)
          <input
            class="adm-input bpd__amount"
            type="text"
            appMoneyInput
            formControlName="amount"
            maxlength="12"
            placeholder="1,500"
            data-testid="billing-period-amount"
          />
          @if (amountProblem(); as problem) {
            <span class="bpd__hint bpd__error">{{ problem }}</span>
          } @else {
            <span class="bpd__hint">{{ amountWords() || amountHint }}</span>
          }
        </label>

        <div class="bpd__field">
          <span class="bpd__label" id="bpd-range-label">When it applies</span>
          <mat-form-field appearance="outline" class="adm-mat bpd__picker" subscriptSizing="dynamic">
            <mat-date-range-input [rangePicker]="rangePicker" [min]="minDate" aria-labelledby="bpd-range-label">
              <input matStartDate class="bpd__start" formControlName="start" placeholder="First day" />
              <input matEndDate class="bpd__end" formControlName="end" placeholder="Last day" />
            </mat-date-range-input>
            <mat-datepicker-toggle matIconSuffix [for]="rangePicker" />
            <mat-date-range-picker #rangePicker />
          </mat-form-field>
          <label class="adm-check bpd__no-end">
            <input type="checkbox" formControlName="noEnd" data-testid="billing-period-no-end" />
            No last day: it applies until one is set
          </label>
          <span class="bpd__hint">Days are written day first, as 22/12/2026. The first day is today or later.</span>
        </div>
      }

      @if (mode === 'END') {
        <dl class="adm-dl bpd__facts">
          <dt>Charge</dt>
          <dd>{{ naira(period!.amountKobo) }} a student</dd>
          <dt>Started</dt>
          <dd>{{ day(period!.startsOn) }}</dd>
        </dl>
        <div class="bpd__field">
          <span class="bpd__label" id="bpd-end-label">Last day</span>
          <mat-form-field appearance="outline" class="adm-mat bpd__picker" subscriptSizing="dynamic">
            <input
              matInput
              class="bpd__end"
              [matDatepicker]="endPicker"
              [min]="minDate"
              formControlName="end"
              placeholder="DD/MM/YYYY"
              aria-labelledby="bpd-end-label"
            />
            <mat-datepicker-toggle matIconSuffix [for]="endPicker" />
            <mat-datepicker #endPicker />
          </mat-form-field>
          <label class="adm-check bpd__no-end">
            <input type="checkbox" formControlName="noEnd" data-testid="billing-period-no-end" />
            No last day: it applies until one is set
          </label>
          <span class="bpd__hint">
            A period that has started keeps its amount, because students were counted at it. End it, then add a new period
            from the next day.
          </span>
        </div>
      }

      @if (mode === 'REMOVE') {
        <dl class="adm-dl bpd__facts">
          <dt>Period</dt>
          <dd>{{ period!.label }}</dd>
        </dl>
      }

      <label>
        Reason
        <textarea
          class="adm-input adm-textarea bpd__reason"
          formControlName="reason"
          maxlength="1000"
          rows="3"
          [placeholder]="reasonPlaceholder"
          data-testid="billing-period-reason"
        ></textarea>
        <span class="bpd__hint">{{ data.brand }}'s owners read it with the change. At least {{ reasonMin }} characters.</span>
      </label>

      @switch (preview().state) {
        @case ('checking') {
          <p class="bpd__hint bpd__preview" aria-live="polite">Checking…</p>
        }
        @case ('ok') {
          <div class="bpd__preview" aria-live="polite" data-testid="billing-period-preview">
            @if (previewGaps().length) {
              <span class="bpd__label">Days with no charge after this</span>
              <ul class="bpd__gaps">
                @for (gap of previewGaps(); track gap) {
                  <li>{{ gap }}</li>
                }
              </ul>
              <span class="bpd__hint">{{ gapNote }}</span>
            } @else {
              <p class="bpd__hint m-0">After this, a charge applies every day from today on.</p>
            }
          </div>
        }
        @case ('refused') {
          <div class="bpd__refused" role="alert" data-testid="billing-period-refused">
            <p class="m-0">{{ refusal() }}</p>
            @if (stale() && !problem()) {
              <button type="button" class="adm-link-btn" (click)="reload()">Reload the charges</button>
            }
          </div>
        }
      }

      @if (problem(); as message) {
        <div class="bpd__refused" role="alert" data-testid="billing-period-problem">
          <p class="m-0">{{ message }}</p>
          @if (stale()) {
            <button type="button" class="adm-link-btn" (click)="reload()">Reload the charges</button>
          }
        </div>
      }

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button
          type="submit"
          class="adm-btn"
          [class.adm-btn--danger]="mode === 'REMOVE'"
          [disabled]="!canSave()"
          data-testid="billing-period-save"
        >
          {{ saving() ? 'Saving…' : saveLabel }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .bpd > p.bpd__which { margin: 2px 0 6px; color: #374151; font-size: 0.8125rem; font-weight: 500; }
    .bpd__step-in {
      margin: 0 0 4px;
      padding: 10px 12px;
      border: 1px solid #bcdcff;
      border-radius: 8px;
      background: rgb(119 187 255 / 12%);
      color: #1f2937;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .bpd__field { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; }
    .bpd__label { font-size: 0.8125rem; font-weight: 500; color: #374151; }
    .bpd__hint { font-size: 0.75rem; font-weight: 400; color: #6b7280; line-height: 1.45; }
    .bpd__error { color: #b91c1c; }
    .bpd__picker { width: 100%; }
    /* A label inside the dialog stacks its children; the box sits beside its words. The phone rule
       centres a lone table-cell box, so the words are held to the left here. */
    .bpd .adm-check.bpd__no-end { flex-direction: row; justify-content: flex-start; align-self: flex-start; margin-top: 4px; font-weight: 400; }
    .bpd__facts { margin: 8px 0 0; }
    .bpd__preview { display: flex; flex-direction: column; gap: 4px; margin: 14px 0 0; }
    .bpd__gaps { margin: 2px 0; padding-left: 18px; font-size: 0.8125rem; color: #12508f; }
    .bpd__gaps li { margin-bottom: 2px; }
    .bpd__refused {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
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
export class BillingPeriodDialog {
  readonly ref = inject(MatDialogRef<BillingPeriodDialog, PeriodDialogResult>);
  readonly data = inject<IPeriodDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(PartnerBillingApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = this.data.mode;
  readonly period = this.data.period;
  readonly reasonMin = REASON_MIN;
  readonly naira = formatNaira;
  readonly day = formatDay;
  readonly minDate = dateOfDay(this.data.today);

  private readonly acheva = this.data.side === 'ACHEVA';
  readonly title = {
    ADD: 'Add a period',
    CHANGE: 'Change a period',
    END: 'Set the last day',
    REMOVE: 'Remove a period',
  }[this.mode];
  readonly which = this.acheva
    ? `Acheva's charge per student for ${this.data.brand}`
    : `${this.data.brand}'s charge per student`;
  readonly intro = {
    ADD: this.acheva
      ? `What Acheva charges ${this.data.brand} for each student counted, as agreed with them, from a first day, to a last day or with no end. Periods may not overlap.`
      : `What each student pays ${this.data.brand} for a session, from a first day, to a last day or with no end. Periods may not overlap.`,
    CHANGE: 'This period has not started yet, so its amount and its days can still change.',
    END: 'The charge stops after this day. Students counted before it keep the charge they were counted at.',
    REMOVE: this.acheva
      ? "This period has not started yet. Removing it leaves those days to Acheva's other periods, or to no charge."
      : `This period has not started yet. Removing it leaves those days to ${this.data.brand}'s other periods, or to no charge.`,
  }[this.mode];
  readonly amountHint = this.acheva
    ? `What Acheva takes for each student counted. ${this.data.brand}'s charge and Paystack's are added to it.`
    : `What a student counted pays ${this.data.brand}. Acheva's charge and Paystack's are added to it.`;
  readonly gapNote = this.acheva
    ? "Students are counted only while Acheva's charge applies, so nobody new is counted on these days."
    : "On these days a student counted pays only Acheva's charge.";
  readonly reasonPlaceholder = this.acheva
    ? 'For example: as agreed with them for the 2026/2027 session'
    : 'For example: at their request, by email on 22/12/2026';
  readonly saveLabel = { ADD: 'Add period', CHANGE: 'Save changes', END: 'Save last day', REMOVE: 'Remove period' }[this.mode];

  readonly form = new FormGroup({
    amount: new FormControl(this.period ? nairaInputValue(this.period.amountKobo) || '0' : '', { nonNullable: true }),
    start: new FormControl<Date | null>(dateOfDay(this.period?.startsOn)),
    end: new FormControl<Date | null>(dateOfDay(this.period?.endsOn)),
    noEnd: new FormControl(this.period ? this.period.endsOn === null : false, { nonNullable: true }),
    reason: new FormControl('', { nonNullable: true }),
  });

  private readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(this.form.getRawValue()),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);
  readonly stale = signal(false);
  readonly preview = signal<Preview>({ state: 'idle' });
  readonly previewGaps = computed(() => {
    const state = this.preview();
    return state.state === 'ok' ? state.gaps : [];
  });
  readonly refusal = computed(() => {
    const state = this.preview();
    return state.state === 'refused' ? state.message : '';
  });

  readonly amountKobo = computed(() => toKobo(this.value().amount));
  readonly amountWords = computed(() => (this.value().amount ? nairaInWords(this.amountKobo()) : ''));
  readonly amountProblem = computed(() => {
    if (!this.value().amount) return null;
    if (this.amountKobo() > MAX_KOBO) return `The charge cannot be more than ${formatNaira(MAX_KOBO)} a student.`;
    return null;
  });

  /** The change as the API takes it, or null while the draft is incomplete or changes nothing. */
  readonly change = computed<Omit<IChargeChange, 'version' | 'reason'> | null>(() => {
    const v = this.value();
    const endsOn = v.noEnd ? null : dayOf(v.end);
    if (this.mode === 'REMOVE') return { kind: 'REMOVE', id: this.period!.id };
    if (this.mode === 'END') {
      if (!v.noEnd && !endsOn) return null;
      if (endsOn === (this.period!.endsOn ?? null)) return null;
      return { kind: 'CHANGE', id: this.period!.id, endsOn };
    }
    const startsOn = dayOf(v.start);
    if (!v.amount || !startsOn || this.amountProblem()) return null;
    if (!v.noEnd && !endsOn) return null;
    const amountKobo = this.amountKobo();
    if (this.mode === 'ADD') return { kind: 'ADD', amountKobo, startsOn, endsOn };
    const before = this.period!;
    if (amountKobo === before.amountKobo && startsOn === before.startsOn && endsOn === before.endsOn) return null;
    return { kind: 'CHANGE', id: before.id, amountKobo, startsOn, endsOn };
  });

  readonly reasonOk = computed(() => this.value().reason.trim().length >= REASON_MIN);
  readonly canSave = computed(
    () => !this.saving() && this.change() !== null && this.reasonOk() && this.preview().state === 'ok',
  );

  constructor() {
    // "No last day" and a last day are one choice: ticking it clears the
    // day, picking a day unticks it.
    this.form.controls.noEnd.valueChanges.pipe(takeUntilDestroyed()).subscribe((noEnd) => {
      if (noEnd && this.form.controls.end.value) this.form.controls.end.setValue(null);
    });
    this.form.controls.end.valueChanges.pipe(takeUntilDestroyed()).subscribe((end) => {
      if (end && this.form.controls.noEnd.value) this.form.controls.noEnd.setValue(false);
    });

    // Each complete draft is checked by the API (nothing is written).
    this.form.valueChanges
      .pipe(
        startWith(null),
        debounceTime(400),
        map(() => {
          const change = this.change();
          return change ? JSON.stringify(change) : null;
        }),
        // Typing the reason changes nothing the API checks: no new dry run.
        distinctUntilChanged(),
        switchMap((key) => {
          if (!key) return of<Preview>({ state: 'idle' });
          this.preview.set({ state: 'checking' });
          const change = JSON.parse(key) as Omit<IChargeChange, 'version'>;
          return this.api
            .changeCharge(this.data.partnerId, this.data.side, { ...change, version: this.data.version, dryRun: true })
            .pipe(
              map((answer): Preview => ({ state: 'ok', gaps: answer.gaps ?? [] })),
              catchError((err: unknown) => of<Preview>(this.refused(err))),
            );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((preview) => this.preview.set(preview));
  }

  save(): void {
    const change = this.change();
    if (!change || !this.canSave()) return;
    this.saving.set(true);
    this.problem.set(null);
    this.api
      .changeCharge(this.data.partnerId, this.data.side, {
        ...change,
        reason: this.value().reason.trim(),
        version: this.data.version,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (charges) => this.ref.close({ kind: 'saved', charges }),
        error: (err: unknown) => {
          this.saving.set(false);
          this.stale.set(statusOf(err) === 409);
          this.problem.set(messageOf(err, 'The change could not be saved. Please try again.'));
        },
      });
  }

  reload(): void {
    this.ref.close({ kind: 'reload' });
  }

  private refused(err: unknown): Preview {
    if (statusOf(err) === 409) {
      this.stale.set(true);
      return { state: 'refused', message: 'The charges changed since you opened the page. Reload them, then try again.' };
    }
    return { state: 'refused', message: messageOf(err, 'This change is not allowed.') };
  }
}

/** An HttpErrorResponse's status, or the API service's own 404 shape. */
function statusOf(err: unknown): number | null {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
}
