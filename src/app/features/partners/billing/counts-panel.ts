import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { finalize, switchMap } from 'rxjs';

import { formatDay } from '../../../core/day-first-date';
import { formatNaira } from '../../../core/naira';
import { keepFresh } from '../../../core/live-data';
import { ToastService } from '../../../core/services/toast.service';
import { Pager } from '../../../shared/pager';
import { Skeleton } from '../../../shared/skeleton';
import { messageOf } from '../partner-rules';
import { PartnerBillingApiService } from './billing-api.service';
import { ICountedStudent, ICounts, ICountsRow, IPage } from './billing.model';

type PaidFilter = 'all' | 'yes' | 'no';

const count = (n: number): string => n.toLocaleString('en-GB');

/**
 * Who is counted for the charge per student (white-label §8): everyone on
 * a university's roll that session, once, at the charges in force the day
 * they were counted. The partner owes Acheva's charge for each of them,
 * paid or not (the user, 2026-12-22); what reached Acheva through
 * students' payments is taken off.
 */
@Component({
  selector: 'app-billing-counts-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatFormFieldModule, MatSelectModule, Pager, Skeleton],
  template: `
    <section class="adm-card bcp" aria-labelledby="bcp-title" data-testid="billing-counts">
      <div class="bcp__head">
        <h3 id="bcp-title" class="adm-section-title">Students counted</h3>
        <div class="bcp__tools">
          @if (counts().sessions.length > 1) {
            <div class="adm-field bcp__session">
              <span class="adm-field__label" id="bcp-session-label">Session</span>
              <mat-form-field appearance="outline" class="adm-mat" subscriptSizing="dynamic">
                <mat-select
                  [value]="session()"
                  (selectionChange)="session.set($event.value); close()"
                  aria-labelledby="bcp-session-label"
                  data-testid="billing-counts-session"
                >
                  <mat-option value="">Every session</mat-option>
                  @for (one of counts().sessions; track one) {
                    <mat-option [value]="one">{{ one }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </div>
          }
          <button
            type="button"
            class="adm-btn adm-btn--outline bcp__count"
            [disabled]="counting() || !live()"
            (click)="countNow()"
            data-testid="billing-count-now"
          >
            {{ counting() ? 'Counting…' : 'Count now' }}
          </button>
        </div>
      </div>
      @if (!live()) {
        <p class="bcp__not-live" role="note" data-testid="billing-counts-not-live">
          {{ brand() }} is not live, so nobody is counted for now. Their students are counted once they are live.
        </p>
      }
      <p class="bcp__hint bcp__rule">
        Everyone on {{ brand() }}'s universities' rolls is counted once a session while Acheva's charge applies: every six
        hours, when a student opens the charge, or now. {{ brand() }} owes Acheva's charge for each of them, paid or not;
        what reached Acheva through students' payments is taken off.
      </p>

      @if (rows().length) {
        <div class="bcp__totals" data-testid="billing-counts-totals">
          <div class="bcp__total">
            <span class="bcp__figure">{{ count(totals().counted) }}</span>
            <span class="bcp__hint">students counted</span>
          </div>
          <div class="bcp__total">
            <span class="bcp__figure">{{ count(totals().paid) }}</span>
            <span class="bcp__hint">paid</span>
          </div>
          <div class="bcp__total">
            <span class="bcp__figure">{{ naira(totals().achevaChargeKobo) }}</span>
            <span class="bcp__hint">Acheva's charge</span>
          </div>
          <div class="bcp__total">
            <span class="bcp__figure">{{ naira(totals().achevaPaidKobo) }}</span>
            <span class="bcp__hint">reached Acheva</span>
          </div>
          <div class="bcp__total">
            <span class="bcp__figure" data-testid="billing-counts-owed">{{ naira(totals().achevaOwedKobo) }}</span>
            <span class="bcp__hint">{{ brand() }} still owes</span>
          </div>
        </div>

        <div class="bcp__wrap">
          <table class="adm-table adm-table--rows">
            <thead>
              <tr>
                <th>University</th>
                <th>Session</th>
                <th>Counted</th>
                <th>Paid</th>
                <th>Acheva's charge</th>
                <th>Reached Acheva</th>
                <th>Owed to Acheva</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.school.id + row.session) {
                <tr
                  tabindex="0"
                  [attr.aria-expanded]="isOpen(row)"
                  (click)="toggle(row)"
                  (keydown.enter)="toggle(row)"
                  [attr.data-testid]="'billing-counts-row-' + row.school.id"
                >
                  <td>
                    {{ row.school.name }}
                    @if (row.splitProblems) {
                      <span class="adm-cell-sub bcp__warn">
                        {{ row.splitProblems }} {{ row.splitProblems === 1 ? 'payment' : 'payments' }} did not reach Acheva in full
                      </span>
                    }
                  </td>
                  <td data-label="Session">{{ row.session }}</td>
                  <td data-label="Counted">{{ count(row.counted) }}</td>
                  <td data-label="Paid">{{ count(row.paid) }}</td>
                  <td data-label="Acheva's charge">{{ naira(row.achevaChargeKobo) }}</td>
                  <td data-label="Reached Acheva">{{ naira(row.achevaPaidKobo) }}</td>
                  <td data-label="Owed to Acheva">{{ naira(row.achevaOwedKobo) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (open(); as row) {
          <div class="bcp__students" aria-live="polite" data-testid="billing-counts-students">
            <div class="bcp__students-head">
              <h4 class="bcp__students-title">{{ row.school.name }} · {{ row.session }}</h4>
              <button type="button" class="adm-link-btn" (click)="close()">Close</button>
            </div>
            <div class="adm-tabs" role="group" aria-label="Which students">
              @for (choice of paidChoices; track choice.value) {
                <button
                  type="button"
                  class="adm-tab"
                  [class.adm-tab--on]="paid() === choice.value"
                  [attr.aria-pressed]="paid() === choice.value"
                  (click)="setPaid(choice.value)"
                  [attr.data-testid]="'billing-counts-paid-' + choice.value"
                >
                  {{ choice.label }}
                </button>
              }
            </div>
            @if (studentsFailed(); as problem) {
              <div class="adm-empty">
                <p class="m-0">The students could not be loaded. {{ problem }}</p>
                <button type="button" class="adm-link-btn mt-2" (click)="loadStudents()">Retry</button>
              </div>
            } @else if (students(); as page) {
              @if (page.items.length) {
                <div class="bcp__wrap">
                  <table class="adm-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Counted</th>
                        <th>Charge</th>
                        <th>Acheva's part</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (student of page.items; track student.id) {
                        <tr>
                          <td>
                            {{ student.name ?? 'A student' }}
                            <span class="adm-cell-sub">{{ student.registrationNumber }}</span>
                            @if (student.splitProblem) {
                              <span class="adm-cell-sub bcp__warn">{{ student.splitProblem }}</span>
                            }
                          </td>
                          <td data-label="Counted">{{ day(student.countedOn) }}</td>
                          <td data-label="Charge">{{ naira(student.partnerChargeKobo + student.achevaChargeKobo) }}</td>
                          <td data-label="Acheva's part">{{ naira(student.achevaChargeKobo) }}</td>
                          <td class="adm-aside">
                            <span class="adm-chip" [class.adm-chip--tint]="!!student.paidAt" [class.adm-chip--muted]="!student.paidAt">
                              {{ student.paidAt ? 'Paid' : 'Not paid' }}
                            </span>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                <app-pager [page]="page.page" [limit]="page.limit" [total]="page.total" (pageChange)="goTo($event)" />
              } @else {
                <p class="adm-empty">No students here.</p>
              }
            } @else {
              <div class="bcp__loading" aria-busy="true">
                <app-skeleton height="2.25rem" />
                <app-skeleton height="2.25rem" />
              </div>
            }
          </div>
        }
      } @else {
        <p class="adm-empty bcp__empty" data-testid="billing-counts-empty">
          Nobody is counted yet. Students are counted from the day Acheva's charge applies to {{ brand() }}.
        </p>
      }
    </section>
  `,
  styles: `
    .bcp__head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .bcp__head .adm-section-title { margin: 0 0 4px; }
    .bcp__tools { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
    .bcp__session { min-width: 200px; margin: 0; }
    .bcp__count { min-height: 44px; }
    .bcp__hint { color: #6b7280; font-size: 0.75rem; line-height: 1.45; }
    .bcp__rule { display: block; margin: 8px 0 16px; }
    .bcp__totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .bcp__total { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 10px; background: rgb(119 187 255 / 10%); }
    .bcp__figure { font-size: 1.0625rem; font-weight: 500; color: #1f2937; overflow-wrap: anywhere; }
    .bcp__wrap { overflow-x: auto; }
    .bcp__warn { color: #b91c1c; }
    .bcp__students { margin-top: 20px; padding-top: 16px; border-top: 1px solid #e5e7eb; }
    .bcp__students-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .bcp__students-title { margin: 0; font-size: 0.9375rem; font-weight: 500; }
    .bcp__loading { display: flex; flex-direction: column; gap: 10px; }
    .bcp__empty { padding: 32px 16px; }
    .bcp__not-live {
      margin: 12px 0 0;
      padding: 10px 14px;
      border: 1px solid #bcdcff;
      border-radius: 8px;
      background: rgb(119 187 255 / 12%);
      color: #1f2937;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
  `,
})
export class BillingCountsPanel {
  private readonly api = inject(PartnerBillingApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly partnerId = input.required<string>();
  readonly brand = input.required<string>();
  readonly counts = input.required<ICounts>();
  /** Only a live partner's students are counted (the API says 0 otherwise). */
  readonly live = input(true);
  readonly changed = output<ICounts>();

  /** '' is every session (Material shows a null choice as an empty box). */
  readonly session = signal('');
  readonly open = signal<ICountsRow | null>(null);
  readonly paid = signal<PaidFilter>('all');
  readonly students = signal<IPage<ICountedStudent> | null>(null);
  readonly studentsFailed = signal<string | null>(null);
  readonly counting = signal(false);
  private page = 1;
  /** Only the newest request's answer is shown: a slow older one is dropped. */
  private request = 0;

  readonly count = count;
  readonly naira = formatNaira;
  readonly day = formatDay;
  readonly paidChoices: readonly { value: PaidFilter; label: string }[] = [
    { value: 'all', label: 'Everyone' },
    { value: 'no', label: 'Not paid' },
    { value: 'yes', label: 'Paid' },
  ];

  readonly rows = computed(() => {
    const session = this.session();
    return this.counts().universities.filter((row) => !session || row.session === session);
  });
  readonly totals = computed(() =>
    this.rows().reduce(
      (sum, row) => ({
        counted: sum.counted + row.counted,
        paid: sum.paid + row.paid,
        achevaChargeKobo: sum.achevaChargeKobo + row.achevaChargeKobo,
        achevaPaidKobo: sum.achevaPaidKobo + row.achevaPaidKobo,
        achevaOwedKobo: sum.achevaOwedKobo + row.achevaOwedKobo,
      }),
      { counted: 0, paid: 0, achevaChargeKobo: 0, achevaPaidKobo: 0, achevaOwedKobo: 0 },
    ),
  );

  constructor() {
    keepFresh(() => this.loadStudents(true));
  }

  countNow(): void {
    if (this.counting()) return;
    this.counting.set(true);
    const id = this.partnerId();
    this.api
      .countNow(id)
      .pipe(
        switchMap((answer) => {
          this.toast.success(
            answer.counted === 1 ? '1 more student counted.' : answer.counted ? `${count(answer.counted)} more students counted.` : 'Everyone is already counted.',
          );
          return this.api.counts(id);
        }),
        finalize(() => this.counting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (counts) => {
          this.changed.emit(counts);
          // A university left open (or opened while counting) shows who was counted just now too.
          if (this.open()) {
            this.page = 1;
            this.loadStudents();
          }
        },
        error: (err: unknown) => this.toast.error(messageOf(err, 'The students could not be counted. Please try again.')),
      });
  }

  isOpen(row: ICountsRow): boolean {
    const open = this.open();
    return !!open && open.school.id === row.school.id && open.session === row.session;
  }

  toggle(row: ICountsRow): void {
    if (this.isOpen(row)) {
      this.close();
      return;
    }
    this.open.set(row);
    this.paid.set('all');
    this.page = 1;
    this.loadStudents();
  }

  close(): void {
    this.request += 1;
    this.open.set(null);
  }

  setPaid(value: PaidFilter): void {
    this.paid.set(value);
    this.page = 1;
    this.loadStudents();
  }

  goTo(page: number): void {
    this.page = page;
    this.loadStudents();
  }

  loadStudents(quiet = false): void {
    const row = this.open();
    if (!row) return;
    if (!quiet) {
      this.students.set(null);
      this.studentsFailed.set(null);
    }
    const paid = this.paid();
    const request = ++this.request;
    this.api
      .countedStudents(this.partnerId(), row.school.id, {
        session: row.session,
        page: this.page,
        paid: paid === 'all' ? null : paid,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (request !== this.request) return;
          this.studentsFailed.set(null);
          this.students.set(page);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves the list on screen.
          if (request !== this.request || (quiet && this.students())) return;
          this.studentsFailed.set(messageOf(err, 'Please try again.'));
        },
      });
  }
}
