import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { formatDay } from '../../../core/day-first-date';
import { formatNaira } from '../../../core/naira';
import { IChargePeriodView, IChargeView } from './billing.model';

/**
 * One charge per student and its periods, each set with a date range
 * (white-label §8, the user: "a date range picker should be provided to
 * select when fee should apply"). On Acheva's side both are editable:
 * Acheva's own charge, and the partner's when Acheva steps in.
 *
 * The partner console's `features/billing/charge-card.ts` is the same card
 * for the partner: keep the two in step.
 */
@Component({
  selector: 'app-billing-charge-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="adm-card bcc" [attr.aria-labelledby]="headingId()" [attr.data-testid]="testId()">
      <div class="bcc__head">
        <h3 [id]="headingId()" class="adm-section-title">{{ heading() }}</h3>
        @if (editable()) {
          <button type="button" class="adm-btn adm-btn--outline bcc__add" (click)="addPeriod.emit()" [attr.data-testid]="testId() + '-add'">
            Add a period
          </button>
        }
      </div>
      <p class="bcc__note">{{ note() }}</p>

      <div class="bcc__today">
        <span class="bcc__hint">Today</span>
        <span class="bcc__amount" [attr.data-testid]="testId() + '-today'">
          {{ view().current ? naira(view().current!.amountKobo) : 'No charge' }}
        </span>
        @if (view().current; as current) {
          <span class="bcc__hint">{{ current.endsOn ? 'until ' + day(current.endsOn) : 'with no last day' }}</span>
        }
      </div>

      @if (live().length) {
        <ul class="bcc__list">
          @for (period of live(); track period.id) {
            <li class="bcc__row" [attr.data-testid]="testId() + '-period'">
              <div class="bcc__text">
                <span class="bcc__row-amount">{{ naira(period.amountKobo) }} a student</span>
                <span class="bcc__hint">{{ span(period) }}</span>
              </div>
              <span class="bcc__aside">
                <span
                  class="adm-chip"
                  [class.adm-chip--brand]="period.stage === 'CURRENT'"
                  [class.adm-chip--tint]="period.stage === 'FUTURE'"
                >
                  {{ period.stage === 'CURRENT' ? 'Applies now' : 'Coming' }}
                </span>
                @if (editable()) {
                  @if (period.stage === 'CURRENT') {
                    <button type="button" class="adm-link-btn" (click)="endPeriod.emit(period)">Set last day</button>
                  } @else {
                    <button type="button" class="adm-link-btn" (click)="changePeriod.emit(period)">Change</button>
                    <button type="button" class="adm-link-btn bcc__remove" (click)="removePeriod.emit(period)">Remove</button>
                  }
                }
              </span>
            </li>
          }
        </ul>
      } @else {
        <p class="adm-empty bcc__empty">{{ emptyText() }}</p>
      }

      @if (view().gaps.length && live().length) {
        <div class="bcc__gaps" [attr.data-testid]="testId() + '-gaps'">
          <span class="bcc__label">Days with no charge</span>
          <ul>
            @for (gap of view().gaps; track gap) {
              <li>{{ gap }}</li>
            }
          </ul>
          <span class="bcc__hint">{{ gapNote() }}</span>
        </div>
      }

      @if (ended().length) {
        <details class="bcc__ended">
          <summary>Ended periods ({{ ended().length }})</summary>
          <ul class="bcc__plain">
            @for (period of ended(); track period.id) {
              <li>{{ period.label }}</li>
            }
          </ul>
        </details>
      }
    </section>
  `,
  styles: `
    .bcc__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .bcc__head .adm-section-title { margin: 0; }
    .bcc__add { min-height: 40px; }
    .bcc__note { margin: 8px 0 16px; color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .bcc__hint { color: #6b7280; font-size: 0.75rem; line-height: 1.45; }
    .bcc__label { font-size: 0.8125rem; font-weight: 500; color: #374151; }
    .bcc__today {
      display: flex;
      align-items: baseline;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 12px;
      padding: 12px 14px;
      border-radius: 10px;
      background: rgb(119 187 255 / 10%);
    }
    .bcc__amount { font-size: 1.25rem; font-weight: 500; color: #1f2937; }
    .bcc__list { margin: 0; padding: 0; list-style: none; }
    .bcc__row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding: 12px 0;
      border-bottom: 1px solid #f3f4f6;
    }
    .bcc__row:last-child { border-bottom: none; }
    .bcc__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .bcc__row-amount { font-size: 0.875rem; font-weight: 500; color: #1f2937; }
    .bcc__aside { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .bcc__remove { border-color: #d8315b; color: #d8315b; }
    .bcc__empty { padding: 24px 8px; }
    .bcc__gaps {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-top: 12px;
      padding: 12px 14px;
      border: 1px solid rgb(119 187 255 / 60%);
      border-radius: 10px;
      font-size: 0.8125rem;
      color: #12508f;
    }
    .bcc__gaps ul { margin: 2px 0; padding-left: 18px; }
    .bcc__ended { margin-top: 12px; font-size: 0.8125rem; color: #374151; }
    .bcc__ended summary { display: flex; align-items: center; min-height: 44px; color: #2793ff; cursor: pointer; }
    .bcc__plain { margin: 4px 0 0; padding-left: 18px; color: #4b5563; }
    @media (max-width: 999px) {
      .bcc__aside .adm-link-btn { min-height: 44px; }
      .bcc__add { min-height: 44px; }
    }
  `,
})
export class BillingChargeCard {
  readonly heading = input.required<string>();
  readonly headingId = input.required<string>();
  readonly testId = input.required<string>();
  readonly note = input('');
  readonly gapNote = input('');
  readonly emptyText = input('No periods yet.');
  readonly view = input.required<IChargeView>();
  readonly editable = input(false);

  readonly addPeriod = output<void>();
  readonly changePeriod = output<IChargePeriodView>();
  readonly endPeriod = output<IChargePeriodView>();
  readonly removePeriod = output<IChargePeriodView>();

  readonly naira = formatNaira;
  readonly day = formatDay;

  readonly live = computed(() => this.view().periods.filter((period) => period.stage !== 'PAST'));
  readonly ended = computed(() =>
    this.view()
      .periods.filter((period) => period.stage === 'PAST')
      .reverse(),
  );

  span(period: IChargePeriodView): string {
    return period.endsOn
      ? `From ${formatDay(period.startsOn)} to ${formatDay(period.endsOn)}`
      : `From ${formatDay(period.startsOn)}, with no last day`;
  }
}
