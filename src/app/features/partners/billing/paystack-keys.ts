import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { formatNaira } from '../../../core/naira';
import { day, dayTime } from '../partner-rules';
import { IKeyPayments, IPaystackKeyLine, IPaystackStatus } from './billing.model';

const count = (n: number): string => n.toLocaleString('en-GB');

/**
 * Every Paystack key the partner has connected, newest first, as Acheva
 * reads it (white-label §8, 2026-12-24; the user: "changing paystack should
 * not give a clean record, we should have our own record to reconcile
 * with"). A relative of the partner console's `paystack-keys.ts`: the same
 * facts in the third person, plus Acheva's subaccount on each account. A
 * replaced key is kept for a while to confirm the payments students started
 * on it, then deleted; its record and its payments stay.
 */
@Component({
  selector: 'app-billing-paystack-keys',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bpk" data-testid="billing-paystack-keys">
      <h4 class="bpk__title" id="bpk-title">Keys on record</h4>
      <p class="bpk__hint bpk__intro">
        Every key they connected, with the payments it took (service charge, dues and school fees). A replaced key is
        kept for {{ status().keptDays }} days to confirm payments started on it, then deleted; its record and payments
        stay.
      </p>
      <ul class="bpk__list" aria-labelledby="bpk-title">
        @for (key of status().keys; track key.seq) {
          <li class="bpk__key" [attr.data-key-seq]="key.seq">
            <div class="bpk__line">
              <span class="bpk__name">Key {{ key.seq }}</span>
              <span class="bpk__mono">{{ key.keyHint }}</span>
              <span
                class="adm-chip"
                [class.adm-chip--brand]="key.state === 'IN_USE'"
                [class.adm-chip--tint]="key.state === 'KEPT'"
                [class.adm-chip--outline]="key.state === 'REFUSED'"
                [class.adm-chip--muted]="key.state === 'DELETED'"
                data-testid="billing-paystack-key-state"
              >
                {{ stateLabel(key) }}
              </span>
            </div>
            <p class="bpk__facts">
              {{ key.mode === 'live' ? 'Live' : 'Test' }} key, connected {{ when(key.connectedAt) }}{{ key.connectedBy ? ' by ' + key.connectedBy.name : '' }}.
              @if (key.retiredAt) {
                Replaced {{ when(key.retiredAt) }}{{ key.retiredBy ? ' by ' + key.retiredBy.name : '' }}.
              }
            </p>
            @if (accountLine(key); as line) {
              <p class="bpk__facts" data-testid="billing-paystack-key-account">{{ line }}</p>
            }
            @if (key.achevaSubaccountCode) {
              <p class="bpk__facts">Acheva's subaccount on that account: <span class="bpk__mono">{{ key.achevaSubaccountCode }}</span></p>
            }
            @if (key.state === 'REFUSED') {
              <p class="bpk__facts">Paystack no longer accepts this key, so payments started on it are checked with their other keys.</p>
            }
            <p class="bpk__payments" data-testid="billing-paystack-key-payments">{{ paymentsLine(key.payments) }}</p>
          </li>
        }
        @if (status().paymentsWithoutKey; as older) {
          <li class="bpk__key" data-key-seq="none">
            <div class="bpk__line"><span class="bpk__name">From before keys were recorded</span></div>
            <p class="bpk__payments" data-testid="billing-paystack-key-payments">{{ paymentsLine(older) }}</p>
          </li>
        }
      </ul>
    </div>
  `,
  styles: `
    .bpk { margin: 4px 0 16px; }
    .bpk__title { margin: 0 0 4px; font-size: 0.875rem; font-weight: 500; color: #1f2937; }
    .bpk__hint { color: #6b7280; font-size: 0.75rem; line-height: 1.45; }
    .bpk__intro { margin: 0 0 10px; }
    .bpk__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .bpk__key { padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 10px; display: flex; flex-direction: column; gap: 4px; }
    .bpk__line { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
    .bpk__name { font-weight: 500; font-size: 0.8125rem; color: #1f2937; }
    .bpk__mono { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 0.75rem; color: #374151; overflow-wrap: anywhere; }
    .bpk__facts { margin: 0; font-size: 0.75rem; color: #4b5563; line-height: 1.5; }
    .bpk__payments { margin: 0; font-size: 0.8125rem; color: #1f2937; }
  `,
})
export class BillingPaystackKeys {
  readonly status = input.required<IPaystackStatus>();
  readonly when = dayTime;

  stateLabel(key: IPaystackKeyLine): string {
    switch (key.state) {
      case 'IN_USE':
        return 'In use';
      case 'KEPT':
        return key.keptUntil ? `Kept until ${day(key.keptUntil)}` : 'Kept';
      case 'REFUSED':
        return 'Refused by Paystack';
      default:
        return key.deletedAt ? `Deleted ${day(key.deletedAt)}` : 'Deleted';
    }
  }

  accountLine(key: IPaystackKeyLine): string | null {
    if (key.seq <= 1 || key.sameAccountAsBefore === null) return null;
    return key.sameAccountAsBefore
      ? `On the same Paystack account as key ${key.seq - 1}.`
      : `On a different Paystack account from key ${key.seq - 1}.`;
  }

  paymentsLine(payments: IKeyPayments): string {
    const parts = [`${count(payments.completed)} paid${payments.completed ? `, ${formatNaira(payments.paidKobo)}` : ''}`];
    // A payment no key can confirm is still pending: it is counted once, as not confirmed.
    const waiting = payments.pending - payments.unconfirmed;
    if (waiting > 0) parts.push(`${count(waiting)} waiting`);
    if (payments.unconfirmed) parts.push(`${count(payments.unconfirmed)} not confirmed`);
    return parts.join(' · ');
  }
}
