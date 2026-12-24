import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { filter, finalize, switchMap } from 'rxjs';

import { ToastService } from '../../../core/services/toast.service';
import { dayTime, messageOf } from '../partner-rules';
import { PartnerBillingApiService } from './billing-api.service';
import { IStopDialogData, StopCheckoutsDialog } from './billing-dialogs';
import { IPayoutLine, IPayoutsStatus, PayoutState } from './billing.model';

const STATE_LABEL: Readonly<Record<PayoutState, string>> = {
  READY: 'Set up',
  NOT_MADE: 'Set up at its first payment',
  PROBLEM: 'Needs attention',
};

interface IPayoutGroup {
  readonly id: string;
  readonly school: string;
  readonly lines: IPayoutLine[];
}

/**
 * Dues and school fees at a partner's universities, as Acheva watches them
 * (white-label §8). Once the partner is live and has connected its
 * Paystack, each payment goes whole to its payout account through a
 * subaccount Acheva makes on the partner's Paystack; whenever anything is
 * not right, it goes through Acheva's Paystack instead. Acheva checks the
 * subaccounts, stops them with a reason the partner's owners read, and
 * resumes them, which puts every subaccount back first.
 */
@Component({
  selector: 'app-billing-payouts-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="adm-card bpo" aria-labelledby="bpo-title" data-testid="billing-payouts">
      <div class="bpo__head">
        <h3 id="bpo-title" class="adm-section-title">Dues and school fees</h3>
        <span
          class="adm-chip"
          [class.adm-chip--brand]="onPartner()"
          [class.adm-chip--outline]="!onPartner()"
          data-testid="billing-payouts-routing"
        >
          {{ onPartner() ? 'On their Paystack' : "Through Acheva's Paystack" }}
        </span>
      </div>
      <p class="bpo__hint">
        Once {{ brand() }} is live and has connected its Paystack, students at its universities pay departmental dues and
        school fees there. Each payment goes whole to its payout account, through a subaccount Acheva sets up on their
        Paystack: neither {{ brand() }} nor Acheva keeps any of it, and students pay Paystack's charge on top. Whenever
        anything is not right, they go through Acheva's Paystack instead.
      </p>

      @if (status().stopped; as stopped) {
        <div class="bpo__stopped" role="alert" data-testid="billing-payouts-stopped">
          <p class="m-0">Through Acheva's Paystack since {{ when(stopped.at) }}. Why: {{ stopped.reason }}</p>
        </div>
      } @else if (status().reason; as reason) {
        <p class="bpo__reason" data-testid="billing-payouts-reason">{{ reason }}</p>
      }

      @if (groups().length) {
        @for (group of groups(); track group.id) {
          <h4 class="bpo__school">{{ group.school }}</h4>
          <ul class="bpo__lines">
            @for (line of group.lines; track line.id) {
              <li class="bpo__line" data-testid="billing-payout-line" [attr.data-payout]="line.id">
                <div class="bpo__line-head">
                  <span class="bpo__label">{{ heading(line) }}</span>
                  <span
                    class="adm-chip"
                    [class.adm-chip--tint]="line.state === 'READY'"
                    [class.adm-chip--outline]="line.state === 'NOT_MADE'"
                    [class.adm-chip--muted]="line.state === 'PROBLEM'"
                    data-testid="billing-payout-state"
                  >
                    {{ stateLabel(line) }}
                  </span>
                </div>
                <span class="bpo__hint">{{ account(line) }}</span>
                @if (line.subaccountCode) {
                  <span class="bpo__hint">Subaccount <span class="bpo__mono">{{ line.subaccountCode }}</span>{{ line.madeAt ? ', made ' + when(line.madeAt) : '' }}</span>
                }
                @if (line.problem) {
                  <span class="bpo__note bpo__note--problem" data-testid="billing-payout-problem">{{ line.problem }}</span>
                } @else if (line.lastError) {
                  <span class="bpo__note">The last payment went through Acheva's Paystack. {{ line.lastError }}</span>
                } @else if (line.state === 'READY' && line.checkedAt) {
                  <span class="bpo__hint">Checked {{ when(line.checkedAt) }}</span>
                }
              </li>
            }
          </ul>
        }
      } @else {
        <p class="bpo__hint bpo__none">
          None of {{ brand() }}'s universities has a payout account yet. Each department's Head sets the account its dues
          are paid into, and Acheva sets each university's school-fees account.
        </p>
      }

      @if (problem(); as message) {
        <p class="bpo__problem" role="alert" data-testid="billing-payouts-problem">{{ message }}</p>
      }

      @if (connected()) {
        <div class="bpo__actions">
          <button
            type="button"
            class="adm-btn adm-btn--outline"
            [disabled]="busy()"
            (click)="check()"
            data-testid="billing-payouts-check"
          >
            {{ busy() === 'check' ? 'Asking Paystack…' : 'Check now' }}
          </button>
          @if (status().stopped) {
            <button type="button" class="adm-btn" [disabled]="busy()" (click)="resume()" data-testid="billing-payouts-resume">
              {{ busy() === 'resume' ? 'Putting the subaccounts back…' : 'Resume on their Paystack' }}
            </button>
          } @else {
            <button
              type="button"
              class="adm-btn adm-btn--danger"
              [disabled]="busy()"
              (click)="stop()"
              data-testid="billing-payouts-stop"
            >
              Stop on their Paystack…
            </button>
          }
        </div>
      }
    </section>
  `,
  styles: `
    .bpo__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
    .bpo__head .adm-section-title { margin: 0; }
    .bpo__hint { display: block; margin: 0; color: #6b7280; font-size: 0.75rem; line-height: 1.45; overflow-wrap: anywhere; }
    .bpo__stopped {
      margin: 16px 0;
      padding: 10px 14px;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .bpo__reason {
      margin: 16px 0;
      padding: 10px 14px;
      border-radius: 8px;
      background: rgb(119 187 255 / 14%);
      color: #12508f;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .bpo__school { margin: 16px 0 4px; font-size: 0.875rem; font-weight: 500; color: #1f2937; }
    .bpo__lines { margin: 0; padding: 0; list-style: none; }
    .bpo__line { display: flex; flex-direction: column; gap: 4px; padding: 12px 0; border-bottom: 1px solid #f3f4f6; }
    .bpo__line:last-child { border-bottom: none; }
    .bpo__line-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .bpo__label { font-size: 0.875rem; color: #1f2937; }
    .bpo__mono { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; }
    .bpo__note { font-size: 0.8125rem; color: #374151; overflow-wrap: anywhere; }
    .bpo__note--problem { color: #991b1b; }
    .bpo__none { margin-top: 16px; }
    .bpo__problem {
      margin: 16px 0 0;
      padding: 10px 14px;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.8125rem;
    }
    .bpo__actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 16px; }
    .bpo__actions .adm-btn { min-height: 44px; }
    /* On a phone the actions stack at one width, as on the Paystack panel. */
    @media (max-width: 599px) {
      .bpo__actions { flex-direction: column; align-items: stretch; }
    }
  `,
})
export class BillingPayoutsPanel {
  private readonly api = inject(PartnerBillingApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly partnerId = input.required<string>();
  readonly brand = input.required<string>();
  readonly status = input.required<IPayoutsStatus>();
  /** Whether the partner has connected its Paystack: there is nothing to check or stop until it has. */
  readonly connected = input(false);
  readonly changed = output<IPayoutsStatus>();

  readonly busy = signal<'check' | 'resume' | 'stop' | null>(null);
  readonly problem = signal<string | null>(null);
  readonly when = dayTime;

  readonly onPartner = computed(() => this.status().routing === 'PARTNER');

  /** One list per university, in the API's order (school fees first, then each department's dues). */
  readonly groups = computed<IPayoutGroup[]>(() => {
    const groups: { id: string; school: string; lines: IPayoutLine[] }[] = [];
    for (const line of this.status().payouts) {
      const last = groups[groups.length - 1];
      if (last && last.id === line.school.id) last.lines.push(line);
      else groups.push({ id: line.school.id, school: line.school.name, lines: [line] });
    }
    return groups;
  });

  heading(line: IPayoutLine): string {
    if (line.purpose === 'SCHOOL_FEES') return 'School fees';
    return line.department ? `Dues to ${line.department.name}` : 'Dues';
  }

  /** "CHIBUIKE ADA · ACCESS BANK · …6789": the number is never shown whole. */
  account(line: IPayoutLine): string {
    return [line.accountName ?? 'Account name not confirmed', line.bank, line.accountNumberHint].filter(Boolean).join(' · ');
  }

  stateLabel(line: IPayoutLine): string {
    return STATE_LABEL[line.state] ?? line.state;
  }

  check(): void {
    if (this.busy()) return;
    this.busy.set('check');
    this.problem.set(null);
    this.api
      .checkPayouts(this.partnerId())
      .pipe(
        finalize(() => this.busy.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          this.changed.emit(status);
          const made = status.payouts.filter((line) => line.subaccountCode).length;
          if (!made) this.toast.success('Nothing to check yet: no subaccount has been made on their Paystack.');
          else if (status.payouts.some((line) => line.state === 'PROBLEM')) {
            this.problem.set("A subaccount no longer checks out, so dues and school fees go through Acheva's Paystack until you resume them.");
          } else this.toast.success(made === 1 ? 'Checked: the subaccount settles where it should.' : `Checked: all ${made} subaccounts settle where they should.`);
        },
        error: (err: unknown) => this.problem.set(messageOf(err, 'Paystack could not be reached. Try again in a minute.')),
      });
  }

  resume(): void {
    if (this.busy()) return;
    this.busy.set('resume');
    this.problem.set(null);
    this.api
      .resumePayouts(this.partnerId())
      .pipe(
        finalize(() => this.busy.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          this.changed.emit(status);
          this.toast.success(`Dues and school fees go through ${this.brand()}'s Paystack again. Their owners have been told.`);
        },
        // The API puts each subaccount back first and says which one is still wrong.
        error: (err: unknown) => this.problem.set(messageOf(err, 'They could not be resumed. Try again in a minute.')),
      });
  }

  stop(): void {
    if (this.busy()) return;
    this.problem.set(null);
    this.dialog
      .open<StopCheckoutsDialog, IStopDialogData, string>(StopCheckoutsDialog, {
        data: { brand: this.brand(), payouts: true },
        width: '520px',
        maxWidth: '96vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(
        filter((reason): reason is string => typeof reason === 'string' && reason.length > 0),
        switchMap((reason) => {
          this.busy.set('stop');
          return this.api.stopPayouts(this.partnerId(), reason).pipe(finalize(() => this.busy.set(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          this.changed.emit(status);
          this.toast.success("Stopped: dues and school fees go through Acheva's Paystack. Their owners have been told why.");
        },
        error: (err: unknown) => this.problem.set(messageOf(err, 'They could not be stopped. Please try again.')),
      });
  }
}
