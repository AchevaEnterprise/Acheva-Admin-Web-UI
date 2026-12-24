import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { filter, finalize, switchMap } from 'rxjs';

import { ToastService } from '../../../core/services/toast.service';
import { dayTime, messageOf } from '../partner-rules';
import { PartnerBillingApiService } from './billing-api.service';
import { StopCheckoutsDialog } from './billing-dialogs';
import { IPaystackStatus } from './billing.model';
import { BillingPaystackKeys } from './paystack-keys';

/**
 * The partner's own Paystack, as Acheva watches it (white-label §8).
 * Students pay the charge per student into the partner's account, and
 * Paystack splits Acheva's share to Acheva's subaccount on it. Only the
 * partner's owners connect the key; Acheva sets its share up again, stops
 * students' payments when the split is wrong, and resumes them.
 */
@Component({
  selector: 'app-billing-paystack-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BillingPaystackKeys],
  template: `
    <section class="adm-card bps" aria-labelledby="bps-title" data-testid="billing-paystack">
      <div class="bps__head">
        <h3 id="bps-title" class="adm-section-title">Their Paystack</h3>
        @if (status().connected) {
          <span
            class="adm-chip"
            [class.adm-chip--brand]="status().checkoutsOpen"
            [class.adm-chip--outline]="!status().checkoutsOpen"
            data-testid="billing-paystack-state"
          >
            {{ status().checkoutsOpen ? 'Taking payments' : 'Payments paused' }}
          </span>
        } @else {
          <span class="adm-chip adm-chip--muted" data-testid="billing-paystack-state">Not connected</span>
        }
      </div>

      @if (status().stopped; as stopped) {
        <div class="bps__stopped" role="alert" data-testid="billing-paystack-stopped">
          <p class="m-0">Students cannot pay since {{ when(stopped.at) }}. Why: {{ stopped.reason }}</p>
        </div>
      }

      @if (status().connected) {
        <dl class="adm-dl bps__facts">
          <dt>Secret key</dt>
          <dd>
            <span class="bps__mono">{{ status().keyHint }}</span>
            <span class="adm-chip adm-chip--tint bps__mode">{{ status().mode === 'live' ? 'Live' : 'Test' }}</span>
          </dd>
          <dt>Connected</dt>
          <dd>{{ when(status().connectedAt) }}{{ status().connectedBy ? ' by ' + status().connectedBy!.name : '' }}</dd>
          <dt>Acheva's share</dt>
          <dd data-testid="billing-paystack-share">
            @if (status().achevaSubaccountReady) {
              Acheva's subaccount is set up on their Paystack.
            } @else {
              Not set up{{ status().achevaProblem ? ': ' + status().achevaProblem : '.' }}
            }
          </dd>
          <dt>Last check</dt>
          <dd data-testid="billing-paystack-guard">
            @switch (status().guard.state) {
              @case ('OK') {
                Settling to Acheva's account, checked {{ when(status().guard.checkedAt) }}.
              }
              @case ('PROBLEM') {
                {{ status().guard.problem }}
              }
              @default {
                Checked when a student first pays.
              }
            }
          </dd>
          <dt>Webhook URL</dt>
          <dd class="bps__mono">{{ status().webhookUrl }}</dd>
        </dl>
        <p class="bps__hint">
          Their owners set the webhook URL in their Paystack dashboard. Acheva also asks Paystack every minute, so a payment
          is recorded either way.
        </p>
        @if (status().keys.length) {
          <app-billing-paystack-keys [status]="status()" />
        }
        @if (problem(); as message) {
          <p class="bps__problem" role="alert" data-testid="billing-paystack-problem">{{ message }}</p>
        }
        <div class="bps__actions">
          <button
            type="button"
            class="adm-btn adm-btn--outline"
            [disabled]="busy()"
            (click)="repair()"
            data-testid="billing-paystack-repair"
          >
            {{ busy() === 'repair' ? 'Checking…' : "Set up Acheva's share again" }}
          </button>
          @if (status().stopped) {
            <button type="button" class="adm-btn" [disabled]="busy()" (click)="resume()" data-testid="billing-paystack-resume">
              {{ busy() === 'resume' ? 'Checking the split…' : 'Resume payments' }}
            </button>
          } @else {
            <button
              type="button"
              class="adm-btn adm-btn--danger"
              [disabled]="busy()"
              (click)="stop()"
              data-testid="billing-paystack-stop"
            >
              Stop payments…
            </button>
          }
        </div>
      } @else {
        <p class="bps__hint m-0">
          {{ brand() }}'s owners connect their own Paystack from their console. Until they do, their students cannot pay the
          charge per student, though they are still counted.
        </p>
      }
    </section>
  `,
  styles: `
    .bps__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
    .bps__head .adm-section-title { margin: 0; }
    .bps__stopped {
      margin-bottom: 16px;
      padding: 10px 14px;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .bps__facts { margin-bottom: 12px; }
    .bps__mono { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 0.75rem; overflow-wrap: anywhere; }
    .bps__mode { margin-left: 8px; }
    .bps__hint { margin: 0 0 16px; color: #6b7280; font-size: 0.75rem; line-height: 1.45; }
    .bps__problem {
      margin: 0 0 16px;
      padding: 10px 14px;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.8125rem;
    }
    .bps__actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
    .bps__actions .adm-btn { min-height: 44px; }
    /* On a phone the actions stack at one width, instead of two ragged right-aligned buttons. */
    @media (max-width: 599px) {
      .bps__actions { flex-direction: column; align-items: stretch; }
    }
  `,
})
export class BillingPaystackPanel {
  private readonly api = inject(PartnerBillingApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly partnerId = input.required<string>();
  readonly brand = input.required<string>();
  readonly status = input.required<IPaystackStatus>();
  readonly changed = output<IPaystackStatus>();

  readonly busy = signal<'repair' | 'resume' | 'stop' | null>(null);
  readonly problem = signal<string | null>(null);
  readonly when = dayTime;

  repair(): void {
    if (this.busy()) return;
    this.busy.set('repair');
    this.problem.set(null);
    this.api
      .repair(this.partnerId())
      .pipe(
        finalize(() => this.busy.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          this.changed.emit(status);
          if (status.achevaSubaccountReady) this.toast.success("Acheva's share is set up on their Paystack.");
          else this.problem.set(status.achevaProblem ?? "Acheva's share could not be set up yet.");
        },
        error: (err: unknown) => this.problem.set(messageOf(err, 'Paystack could not be reached. Try again in a minute.')),
      });
  }

  resume(): void {
    if (this.busy()) return;
    this.busy.set('resume');
    this.problem.set(null);
    this.api
      .resume(this.partnerId())
      .pipe(
        finalize(() => this.busy.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          this.changed.emit(status);
          this.toast.success('Students can pay again.');
        },
        // The API checks the split first and says what is wrong with it.
        error: (err: unknown) => this.problem.set(messageOf(err, 'Payments could not be resumed. Try again in a minute.')),
      });
  }

  stop(): void {
    if (this.busy()) return;
    this.problem.set(null);
    this.dialog
      .open<StopCheckoutsDialog, { brand: string }, string>(StopCheckoutsDialog, {
        data: { brand: this.brand() },
        width: '520px',
        maxWidth: '96vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(
        filter((reason): reason is string => typeof reason === 'string' && reason.length > 0),
        switchMap((reason) => {
          this.busy.set('stop');
          return this.api.stop(this.partnerId(), reason).pipe(finalize(() => this.busy.set(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (status) => {
          this.changed.emit(status);
          this.toast.success("Stopped. Their owners have been told why.");
        },
        error: (err: unknown) => this.problem.set(messageOf(err, 'Payments could not be stopped. Please try again.')),
      });
  }
}
