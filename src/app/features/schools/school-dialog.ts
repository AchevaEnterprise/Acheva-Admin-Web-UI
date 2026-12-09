import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import {
  IRegistrationNumberCheck,
  ISchool,
  ISchoolPayload,
} from '../../core/models/admin.model';
import { AdminApiService } from '../../core/services/admin-api.service';
import {
  describeRegistrationNumberFormat,
  normaliseRegistrationNumber,
  REGISTRATION_NUMBER_LENGTH,
  RegistrationNumberCharacters,
  RegistrationNumberFormat,
  registrationNumberFormatProblem,
  registrationNumberLengthProblem,
  registrationNumberMismatch,
} from '../../core/registration-number-format';

type LengthMode = 'EXACT' | 'RANGE';

type ExistingCheck =
  | { readonly state: 'idle' }
  | { readonly state: 'checking' }
  | { readonly state: 'done'; readonly result: IRegistrationNumberCheck }
  | { readonly state: 'failed' };

/**
 * Create/Edit School — the school's details and, since 2026-12-08, how it
 * writes registration numbers (FUTO: always 11 digits; IMSU: IMS/201/1156).
 *
 * The admin types ONE real number first and the rule fills itself in from it
 * — numbers only or mixed, and its length — until they change the rule by
 * hand (a range, say). Every number a Course Advisor adds, an admin corrects
 * or a student signs up with is then held to it; students already on the
 * roll keep theirs. On an existing school the rule is checked against the
 * students already there before it is saved.
 */
@Component({
  selector: 'app-school-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatRadioModule],
  template: `
    <form class="adm-dialog adm-dialog--wide school-dialog" [formGroup]="form" (ngSubmit)="save()">
      <h2>{{ school ? 'Edit School' : 'Create School' }}</h2>
      <p>Enter the details of the institution to register it in the system</p>

      <label>
        School Name
        <input
          class="adm-input"
          formControlName="name"
          placeholder="e.g Federal University of Technology, Owerri"
        />
      </label>

      <div class="school-dialog__pair">
        <label>
          School Acronym
          <input class="adm-input" formControlName="acronym" placeholder="e.g FUTO" />
        </label>
        <label>
          Location
          <input class="adm-input" formControlName="address" placeholder="e.g Owerri, Imo" />
        </label>
      </div>

      <label>
        School Logo
        <span class="school-dialog__dropzone">
          Logo upload arrives with file storage (S3/Cloudinary) — coming soon.
        </span>
      </label>

      <!-- ── Registration numbers ─────────────────────────────────────── -->
      <section class="school-dialog__regno" aria-labelledby="regno-title">
        <h3 id="regno-title">Registration numbers</h3>
        <p class="school-dialog__lead">
          How {{ schoolLabel() }} writes a student's registration number. Every number a
          Course Advisor adds, or a student signs up with, is checked against it.
        </p>

        <label>
          A real registration number from {{ schoolLabel() }}
          <input
            class="adm-input school-dialog__example"
            formControlName="example"
            placeholder="e.g 20171048835 or IMS/201/1156"
            autocomplete="off"
            spellcheck="false"
            aria-describedby="regno-example-note"
          />
          @if (exampleVerdict(); as verdict) {
            <span
              id="regno-example-note"
              class="school-dialog__note"
              [class.school-dialog__note--ok]="verdict.ok"
              [class.school-dialog__note--bad]="!verdict.ok"
              role="status"
            >
              {{ verdict.ok ? '✓ ' : '' }}{{ verdict.text }}
            </span>
          } @else {
            <span id="regno-example-note" class="school-dialog__note">
              Type one and the rule below fills itself in. Change the rule if numbers here
              vary.
            </span>
          }
        </label>

        <fieldset class="adm-choice">
          <legend>What a number is made of</legend>
          <mat-radio-group
            class="school-dialog__cards"
            formControlName="characters"
            aria-label="What a registration number is made of"
          >
            <label class="adm-choice__opt">
              <mat-radio-button [value]="DIGITS"></mat-radio-button>
              <span>
                <span class="adm-choice__title">Numbers only</span>
                <span class="adm-choice__hint">e.g. 20171048835</span>
              </span>
            </label>
            <label class="adm-choice__opt">
              <mat-radio-button [value]="MIXED"></mat-radio-button>
              <span>
                <span class="adm-choice__title">Letters, numbers and / - .</span>
                <span class="adm-choice__hint">e.g. IMS/201/1156</span>
              </span>
            </label>
          </mat-radio-group>
        </fieldset>

        <fieldset class="adm-choice">
          <legend>
            Length <small>— every character counts, slashes included</small>
          </legend>
          <mat-radio-group
            class="school-dialog__cards"
            formControlName="lengthMode"
            aria-label="How long a registration number is"
          >
            <label class="adm-choice__opt">
              <mat-radio-button value="EXACT"></mat-radio-button>
              <span>
                <span class="adm-choice__title">Always the same length</span>
                <span class="adm-choice__hint">Like FUTO: 11 digits, every time</span>
              </span>
            </label>
            <label class="adm-choice__opt">
              <mat-radio-button value="RANGE"></mat-radio-button>
              <span>
                <span class="adm-choice__title">Between two lengths</span>
                <span class="adm-choice__hint">e.g. at least 10, at most 11</span>
              </span>
            </label>
          </mat-radio-group>
        </fieldset>

        <div class="school-dialog__lengths">
          @if (form.controls.lengthMode.value === 'EXACT') {
            <label class="school-dialog__len">
              <span class="school-dialog__len-label">Exactly</span>
              <input
                class="adm-input"
                type="number"
                inputmode="numeric"
                [min]="LIMITS.min"
                [max]="LIMITS.max"
                formControlName="exactLength"
                aria-label="Exact length"
              />
              <span class="school-dialog__unit">{{ unit() }}</span>
            </label>
          } @else {
            <label class="school-dialog__len">
              <span class="school-dialog__len-label">At least</span>
              <input
                class="adm-input"
                type="number"
                inputmode="numeric"
                [min]="LIMITS.min"
                [max]="LIMITS.max"
                formControlName="minLength"
                aria-label="Shortest length"
              />
            </label>
            <label class="school-dialog__len">
              <span class="school-dialog__len-label">At most</span>
              <input
                class="adm-input"
                type="number"
                inputmode="numeric"
                [min]="LIMITS.min"
                [max]="LIMITS.max"
                formControlName="maxLength"
                aria-label="Longest length"
              />
              <span class="school-dialog__unit">{{ unit() }}</span>
            </label>
          }
        </div>
        @if (lengthProblem(); as problem) {
          <p class="school-dialog__note school-dialog__note--bad" role="alert">{{ problem }}</p>
        }

        @if (summary(); as text) {
          <div class="school-dialog__summary" aria-live="polite">
            <span class="school-dialog__summary-label">Students and advisors will be asked for</span>
            <span class="school-dialog__summary-rule">{{ text }}</span>
            @if (example()) {
              <span class="school-dialog__summary-example">e.g. {{ example() }}</span>
            }
          </div>
        }

        @if (school) {
          <div class="school-dialog__existing" aria-live="polite">
            @switch (existing().state) {
              @case ('checking') {
                <span>Checking the numbers of students already at {{ schoolLabel() }}…</span>
              }
              @case ('failed') {
                <span>Could not check the students already at {{ schoolLabel() }}.</span>
              }
              @case ('done') {
                @if (existingResult(); as r) {
                  @if (r.students === 0) {
                    <span>No students at {{ schoolLabel() }} yet.</span>
                  } @else if (r.notFitting === 0) {
                    <span>
                      <span class="fw-500">All {{ r.students.toLocaleString() }}</span>
                      students' numbers at {{ schoolLabel() }} fit this rule.
                    </span>
                  } @else {
                    <span>
                      <span class="fw-500">
                        {{ r.notFitting.toLocaleString() }} of {{ r.students.toLocaleString() }}
                      </span>
                      existing numbers do not fit — e.g. {{ r.examples.join(', ') }}. Those
                      students keep their numbers; the rule applies to numbers added from now on.
                    </span>
                  }
                }
              }
            }
          </div>
        }
      </section>

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">
          Cancel
        </button>
        <button type="submit" class="adm-btn" [disabled]="!canSave()">
          {{ school ? 'Save Changes' : 'Create School' }}
        </button>
      </div>
    </form>
  `,
  styles: `
    // Headings stop at 500; button labels are 400 (the user, 2026-12-09).
    .school-dialog {
      h2 { font-weight: 500; }
      .adm-btn { font-weight: 400; }
    }

    .school-dialog__pair {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: 16px;
    }

    .school-dialog__dropzone {
      border: 1.5px dashed #d1d5db;
      border-radius: 10px;
      padding: 28px 16px;
      text-align: center;
      color: #9ca3af;
      font-weight: 400;
      font-size: 0.8125rem;
    }

    .school-dialog__regno {
      margin-top: 24px;
      padding-top: 20px;
      border-top: 1px solid #eef0f3;

      h3 {
        margin: 0;
        font-size: 0.9375rem;
        font-weight: 500;
        color: #111827;
      }
    }

    .school-dialog__lead {
      margin: 4px 0 0;
      font-size: 0.8125rem;
      line-height: 1.5;
      color: #6b7280;
    }

    .school-dialog__example {
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.02em;
      text-transform: uppercase;

      &::placeholder { text-transform: none; letter-spacing: 0; }
    }

    // Two cards side by side; each card is the whole tap target.
    .school-dialog__cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .school-dialog__lengths {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 24px;
      margin-top: 12px;
    }

    // Beats '.adm-dialog label', which stacks a label's children.
    .school-dialog .school-dialog__len {
      flex-direction: row;
      align-items: center;
      gap: 10px;
      margin-top: 0;
      font-weight: 400;
      color: #374151;

      .adm-input { width: 84px; text-align: center; }
    }

    .school-dialog__len-label { min-width: 0; }
    .school-dialog__unit { color: #6b7280; }

    .school-dialog__note {
      font-size: 0.75rem;
      font-weight: 400;
      line-height: 1.45;
      color: #6b7280;
    }

    p.school-dialog__note { margin: 8px 0 0; }
    .school-dialog__note--ok { color: #2793ff; font-weight: 500; }
    .school-dialog__note--bad { color: #b91c1c; }

    // The rule read back in the words everyone else will see.
    .school-dialog__summary {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 4px 10px;
      margin-top: 20px;
      padding: 14px 16px;
      border-radius: 8px;
      background: rgb(119 187 255 / 12%);
      border: 1px solid rgb(119 187 255 / 45%);
    }

    .school-dialog__summary-label {
      flex-basis: 100%;
      font-size: 0.75rem;
      color: #6b7280;
    }

    .school-dialog__summary-rule {
      font-size: 0.9375rem;
      font-weight: 500;
      color: #2793ff;
    }

    .school-dialog__summary-example {
      font-size: 0.875rem;
      color: #374151;
      font-variant-numeric: tabular-nums;
    }

    .school-dialog__existing {
      margin-top: 12px;
      font-size: 0.8125rem;
      line-height: 1.5;
      color: #4b5563;

      &:empty { display: none; }
    }

    @media (max-width: 560px) {
      .school-dialog__pair,
      .school-dialog__cards {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class SchoolDialog {
  readonly ref = inject(MatDialogRef<SchoolDialog, ISchoolPayload>);
  readonly school = inject<ISchool | null>(MAT_DIALOG_DATA);
  private readonly api = inject(AdminApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly DIGITS = RegistrationNumberCharacters.DIGITS;
  readonly MIXED = RegistrationNumberCharacters.MIXED;
  readonly LIMITS = REGISTRATION_NUMBER_LENGTH;

  private readonly saved = this.school?.registrationNumberFormat;

  form = new FormGroup({
    name: new FormControl(this.school?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(3)],
    }),
    acronym: new FormControl(this.school?.acronym ?? '', { nonNullable: true }),
    address: new FormControl(this.school?.address ?? '', { nonNullable: true }),
    example: new FormControl(this.saved?.example ?? '', { nonNullable: true }),
    characters: new FormControl<RegistrationNumberCharacters>(
      this.saved?.characters ?? RegistrationNumberCharacters.DIGITS,
      { nonNullable: true },
    ),
    lengthMode: new FormControl<LengthMode>(
      this.saved && this.saved.minLength !== this.saved.maxLength ? 'RANGE' : 'EXACT',
      { nonNullable: true },
    ),
    exactLength: new FormControl<number | null>(this.saved?.maxLength ?? 11),
    minLength: new FormControl<number | null>(this.saved?.minLength ?? 10),
    maxLength: new FormControl<number | null>(this.saved?.maxLength ?? 11),
  });

  private readonly value = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() },
  );

  /** The rule as the form now states it. */
  readonly format = computed<RegistrationNumberFormat>(() => {
    const v = this.value();
    const exact = v.lengthMode === 'EXACT';
    return {
      characters: v.characters,
      minLength: toLength(exact ? v.exactLength : v.minLength),
      maxLength: toLength(exact ? v.exactLength : v.maxLength),
      example: v.example,
    };
  });

  readonly example = computed(() => normaliseRegistrationNumber(this.format().example));

  readonly unit = computed(() =>
    this.format().characters === RegistrationNumberCharacters.DIGITS ? 'digits' : 'characters',
  );

  readonly schoolLabel = computed(() => {
    const v = this.value();
    return v.acronym.trim() || v.name.trim() || 'this university';
  });

  readonly lengthProblem = computed(() => {
    const { minLength, maxLength } = this.format();
    return registrationNumberLengthProblem(minLength, maxLength);
  });

  /** Under the example box: does it fit the rule beneath it? */
  readonly exampleVerdict = computed<{ ok: boolean; text: string } | null>(() => {
    if (!this.example()) return null;
    if (this.lengthProblem()) return null;
    const mismatch = registrationNumberMismatch(this.format(), this.example());
    return mismatch
      ? { ok: false, text: mismatch }
      : { ok: true, text: `${this.example()} fits the rule.` };
  });

  readonly ruleProblem = computed(() => registrationNumberFormatProblem(this.format()));

  readonly summary = computed(() =>
    this.lengthProblem() ? null : describeRegistrationNumberFormat(this.format()),
  );

  readonly existing = signal<ExistingCheck>({ state: 'idle' });
  readonly existingResult = computed(() => {
    const check = this.existing();
    return check.state === 'done' ? check.result : null;
  });

  private readonly formValid = toSignal(
    this.form.statusChanges.pipe(map(() => this.form.valid)),
    { initialValue: this.form.valid },
  );

  readonly canSave = computed(() => this.formValid() && !this.ruleProblem());

  constructor() {
    this.followTheExample();
    this.carryLengthsAcrossModes();
    this.checkExistingNumbers();
  }

  save(): void {
    if (!this.canSave()) return;
    const { name, acronym, address } = this.form.getRawValue();
    const format = this.format();
    this.ref.close({
      name: name.trim(),
      acronym: acronym.trim() || undefined,
      address: address.trim() || undefined,
      registrationNumberFormat: {
        characters: format.characters,
        minLength: format.minLength,
        maxLength: format.maxLength,
        example: normaliseRegistrationNumber(format.example),
      },
    });
  }

  /**
   * Until the admin sets the rule by hand, it follows the example: digits
   * only → "Numbers only", anything else → mixed; its length → exactly that.
   * A saved rule is never overwritten — editing one starts "by hand".
   */
  private followTheExample(): void {
    const c = this.form.controls;
    c.example.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((typed) => {
        const setByHand =
          !!this.saved ||
          c.characters.dirty ||
          c.lengthMode.dirty ||
          c.exactLength.dirty ||
          c.minLength.dirty ||
          c.maxLength.dirty;
        const number = normaliseRegistrationNumber(typed);
        if (setByHand || !number) return;

        const length = Math.min(Math.max(number.length, this.LIMITS.min), this.LIMITS.max);
        c.characters.setValue(
          /^[0-9]+$/.test(number)
            ? RegistrationNumberCharacters.DIGITS
            : RegistrationNumberCharacters.MIXED,
        );
        c.lengthMode.setValue('EXACT');
        c.exactLength.setValue(length);
        c.minLength.setValue(Math.max(length - 1, this.LIMITS.min));
        c.maxLength.setValue(length);
      });
  }

  /**
   * Switching "same length" ↔ "between" keeps the number in view: 11 becomes
   * "at least 10, at most 11", and back to exactly the longest.
   */
  private carryLengthsAcrossModes(): void {
    const c = this.form.controls;
    c.lengthMode.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((mode) => {
        if (!c.lengthMode.dirty) return;
        if (mode === 'RANGE') {
          const exact = toLength(c.exactLength.value);
          if (Number.isInteger(exact)) {
            c.minLength.setValue(Math.max(exact - 1, this.LIMITS.min));
            c.maxLength.setValue(exact);
          }
        } else {
          const longest = toLength(c.maxLength.value);
          if (Number.isInteger(longest)) c.exactLength.setValue(longest);
        }
      });
  }

  /**
   * On an existing school, ask how its students' numbers fare under the rule
   * as it is being set — debounced, and only for a rule that holds together.
   * Nothing is saved by asking.
   */
  private checkExistingNumbers(): void {
    const school = this.school;
    if (!school) return;
    toObservable(this.format)
      .pipe(
        map((format) => ({
          ...format,
          example: normaliseRegistrationNumber(format.example),
        })),
        filter((format) => !registrationNumberFormatProblem(format)),
        // The example does not change which students fit; only the rule does.
        distinctUntilChanged(
          (a, b) =>
            a.characters === b.characters &&
            a.minLength === b.minLength &&
            a.maxLength === b.maxLength,
        ),
        debounceTime(350),
        tap(() => this.existing.set({ state: 'checking' })),
        switchMap((format) =>
          this.api.checkRegistrationNumbers(school._id, format).pipe(
            map((resp): ExistingCheck => ({ state: 'done', result: resp.data })),
            catchError(() => of<ExistingCheck>({ state: 'failed' })),
          ),
        ),
        startWith<ExistingCheck>({ state: 'idle' }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((check) => this.existing.set(check));
  }
}

/** A length box's value as a number; blank reads as NaN so the rule refuses it. */
function toLength(value: number | string | null): number {
  return value === null || value === '' ? Number.NaN : Number(value);
}
