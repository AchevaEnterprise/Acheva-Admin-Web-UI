import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { finalize, Subscription } from 'rxjs';

import { formatNaira, toKobo } from '../../core/naira';
import { nairaInputValue } from '../../core/money-input';
import { MoneyInputDirective } from '../../shared/money-input.directive';
import { IPlatformSettings } from '../../core/models/admin.model';
import { PlatformSettingsService } from '../../core/services/platform-settings.service';
import { keepFresh, sameValues } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';

/**
 * Acheva's commercial terms — the figures WE set, in one place.
 *
 * ## What is NOT on this page
 *
 * The departmental dues amount. A **Head of Department** sets what their
 * department charges, in the staff portal; what lives here is only Acheva's
 * cut of each payment. Conflating the two would put a university's pricing in
 * our console, which is neither our decision nor our liability — and the
 * labels say so, because "dues fee" read on its own is genuinely ambiguous.
 *
 * Nor the transcript download fee: downloads became free on 2026-11-10.
 *
 * ## The split is shown, not just configured
 *
 * The field renders a live worked example in naira — the same figures the
 * server will compute — so whoever sets the price sees what a department
 * actually receives before saving.
 */
@Component({
  selector: 'app-fees',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MoneyInputDirective],
  templateUrl: './fees.html',
})
export class Fees implements OnInit {
  private readonly api = inject(PlatformSettingsService);
  private readonly toast = inject(ToastService);

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly current = signal<IPlatformSettings | null>(null);

  /** A mirror of the form, so the worked example recomputes as you type. */
  readonly duesFee = signal('');

  readonly form = new FormGroup({
    // Text with commas ("1,000"), read into kobo by `toKobo`. No negative
    // can be typed: the money box keeps digits and one decimal point.
    duesPlatformFeeNaira: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });

  /** A worked dues example at a representative ₦37,500 charge. */
  readonly duesExample = computed(() => {
    const charge = 3_750_000;
    const platform = toKobo(this.duesFee());
    return {
      charge,
      platform,
      department: charge - platform,
      /** A fee at or above the charge leaves the department nothing. */
      swallowsCharge: platform >= charge,
    };
  });

  readonly canSave = computed(
    () => !this.saving() && !this.duesExample().swallowsCharge,
  );

  private request?: Subscription;

  constructor() {
    keepFresh(() => this.load(true));
  }

  ngOnInit(): void {
    this.form.valueChanges.subscribe((value) => {
      this.duesFee.set(value.duesPlatformFeeNaira ?? '');
    });

    this.load();
  }

  private load(quiet = false): void {
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.loading.set(loud);
    this.request = this.api
      .current()
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (resp) => {
          const settings = resp.data;
          this.current.set(settings);
          // A fee being typed is not written over by a quiet reload.
          if (quiet && this.form.dirty) return;
          this.form.markAsPristine();
          this.form.patchValue({
            // A fee of nothing still reads "0", not an empty box.
            duesPlatformFeeNaira: nairaInputValue(settings.duesPlatformFeeKobo) || '0',
          });
        },
        error: () => {
          if (loud) this.toast.error('Could not load the fee settings.');
        },
      });
  }

  save(): void {
    if (this.form.invalid || !this.canSave()) return;
    this.saving.set(true);

    const raw = this.form.getRawValue();
    this.api
      .update({
        duesPlatformFeeKobo: toKobo(raw.duesPlatformFeeNaira),
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (resp) => {
          this.current.set(resp.data);
          if (sameValues(this.form.getRawValue(), raw)) this.form.markAsPristine();
          this.toast.success('Fees updated. New payments use these figures.');
        },
        error: (err) =>
          this.toast.error(
            err?.error?.message ?? 'Could not save the fee settings.',
          ),
      });
  }

  money(kobo: number): string {
    return formatNaira(kobo);
  }
}
