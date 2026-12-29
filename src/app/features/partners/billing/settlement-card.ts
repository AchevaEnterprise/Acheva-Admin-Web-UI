import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { filter, finalize, switchMap } from 'rxjs';

import { IBank } from '../../../core/models/admin.model';
import { AdminApiService } from '../../../core/services/admin-api.service';
import { keepFresh } from '../../../core/live-data';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../../shared/confirm-dialog';
import { Skeleton } from '../../../shared/skeleton';
import { dayTime, messageOf } from '../partner-rules';
import { PartnerBillingApiService } from './billing-api.service';
import { SettlementAccountDialog } from './billing-dialogs';
import { ISettlement, ISettlementAccount } from './billing.model';

/**
 * Acheva's side of every partner's charge per student, on the Partners
 * page (white-label §8): the bank account Acheva's share settles to, and
 * counting every live partner's students now instead of at the next sweep.
 */
@Component({
  selector: 'app-partner-settlement-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Skeleton],
  template: `
    <section class="adm-card psc" aria-labelledby="psc-title" data-testid="settlement-card">
      <div class="psc__head">
        <div>
          <h3 id="psc-title" class="adm-section-title">Acheva's share of the charge per student</h3>
          <p class="psc__muted m-0">
            Each student pays a partner's charge and Acheva's together, on the partner's own Paystack. Paystack splits
            Acheva's share to this account on every payment.
          </p>
        </div>
      </div>

      @if (loaded()) {
        @if (account(); as acc) {
          <dl class="adm-dl psc__dl" data-testid="settlement-account">
            <dt>Account name</dt>
            <dd>{{ acc.accountName }}</dd>
            <dt>Account number</dt>
            <dd>{{ acc.accountNumber }}</dd>
            <dt>Bank</dt>
            <dd>{{ bankName(acc) }}</dd>
            @if (acc.updatedAt) {
              <dt>Set</dt>
              <dd>{{ when(acc.updatedAt) }}</dd>
            }
          </dl>
        } @else {
          <p class="psc__missing" role="note" data-testid="settlement-missing">
            Not set yet. Until it is, Acheva's share cannot be set up on any partner's Paystack, so their students cannot pay
            the charge per student.
          </p>
        }
      } @else if (failed(); as problem) {
        <p class="psc__muted m-0">{{ problem }}</p>
      } @else {
        <app-skeleton width="60%" height="1rem" />
        <app-skeleton width="40%" height="1rem" class="mt-2" />
      }

      <div class="psc__actions">
        <button
          type="button"
          class="adm-btn adm-btn--outline"
          [disabled]="counting()"
          (click)="countAll()"
          data-testid="settlement-count-all"
        >
          {{ counting() ? 'Counting…' : 'Count every partner now' }}
        </button>
        <button type="button" class="adm-btn" [disabled]="!loaded()" (click)="change()" data-testid="settlement-change">
          {{ account() ? 'Change account' : 'Set account' }}
        </button>
      </div>
    </section>
  `,
  styles: `
    .psc__head { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
    .psc__head .adm-section-title { margin: 0 0 6px; }
    .psc__muted { color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .psc__dl { max-width: 560px; }
    .psc__missing {
      margin: 0;
      padding: 10px 14px;
      border: 1px solid #bcdcff;
      border-radius: 8px;
      background: rgb(119 187 255 / 12%);
      color: #1f2937;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .psc__actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 16px; }
    .psc__actions .adm-btn { min-height: 44px; }
  `,
})
export class PartnerSettlementCard {
  private readonly api = inject(PartnerBillingApiService);
  private readonly admin = inject(AdminApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly settlement = signal<ISettlement | null>(null);
  readonly failed = signal<string | null>(null);
  readonly counting = signal(false);
  private readonly banks = signal<IBank[]>([]);

  readonly loaded = computed(() => this.settlement() !== null);
  readonly account = computed(() => this.settlement()?.account ?? null);
  readonly when = dayTime;

  constructor() {
    this.load();
    keepFresh(() => this.load());
    // Only to name the bank: a failed list leaves its code on screen.
    this.admin
      .banks()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (resp) => this.banks.set(resp.data ?? []), error: () => this.banks.set([]) });
  }

  private load(): void {
    this.api
      .settlement()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (settlement) => {
          this.failed.set(null);
          this.settlement.set(settlement);
        },
        // Once it has loaded, a failed reload leaves it on screen.
        error: (err: unknown) => {
          if (!this.loaded()) this.failed.set(messageOf(err, "Acheva's settlement account could not be loaded."));
        },
      });
  }

  bankName(account: ISettlementAccount): string {
    return this.banks().find((bank) => bank.bankCode === account.bankCode)?.bankName ?? `Bank code ${account.bankCode}`;
  }

  change(): void {
    this.dialog
      .open<SettlementAccountDialog, { account: ISettlementAccount | null }, ISettlement>(SettlementAccountDialog, {
        data: { account: this.account() },
        width: '560px',
        maxWidth: '96vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((settlement) => {
        if (!settlement?.account) return;
        this.settlement.set({ account: settlement.account });
        const partners = settlement.partnersUpdated ?? 0;
        this.toast.success(
          partners
            ? `Saved: ${settlement.account.accountName}. Acheva's share was set up again on ${partners === 1 ? "1 partner's" : `${partners} partners'`} Paystack.`
            : `Saved: ${settlement.account.accountName}.`,
        );
      });
  }

  countAll(): void {
    if (this.counting()) return;
    const data: IConfirmData = {
      title: 'Count every partner now?',
      message:
        "Everyone on each live partner's universities' rolls who is not counted yet this session is counted now, at today's charges. It also runs every six hours by itself.",
      confirmLabel: 'Count now',
    };
    this.dialog
      .open<ConfirmDialog, IConfirmData, boolean>(ConfirmDialog, { data, width: '480px', maxWidth: '96vw' })
      .afterClosed()
      .pipe(
        filter((yes): yes is true => yes === true),
        switchMap(() => {
          this.counting.set(true);
          return this.api.countAll().pipe(finalize(() => this.counting.set(false)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ counted }) =>
          this.toast.success(
            counted === 1 ? '1 more student counted.' : counted ? `${counted.toLocaleString('en-GB')} more students counted.` : 'Everyone is already counted.',
          ),
        error: (err: unknown) => this.toast.error(messageOf(err, 'The students could not be counted. Please try again.')),
      });
  }
}
