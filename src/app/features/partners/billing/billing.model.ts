/**
 * A partner's billing (white-label §8), as `/partners/admin/:id/billing…`
 * answers it on Acheva's side. Money is integer KOBO everywhere; days are
 * Lagos days, `YYYY-MM-DD`.
 *
 * A hand-kept copy of the partner console's `core/models/billing.model.ts`
 * (the two read the same answers), plus Acheva's settlement account at the
 * end. Change one, change both.
 */

export type ChargeSide = 'PARTNER' | 'ACHEVA';
export type PeriodStage = 'PAST' | 'CURRENT' | 'FUTURE';

export interface IChargePeriod {
  readonly id: string;
  readonly amountKobo: number;
  readonly startsOn: string;
  /** Null: no end. */
  readonly endsOn: string | null;
}

export interface IChargePeriodView extends IChargePeriod {
  readonly stage: PeriodStage;
  /** "₦1,500.00 from 22/12/2026, with no end" */
  readonly label: string;
}

export interface IChargeView {
  readonly periods: IChargePeriodView[];
  readonly current: IChargePeriod | null;
  /** "No charge from 01/09/2027 to 30/09/2027." */
  readonly gaps: string[];
}

export interface IServiceChargePrice {
  readonly chargeKobo: number;
  readonly partnerShareKobo: number;
  readonly achevaShareKobo: number;
  readonly processingFeeKobo: number;
  readonly totalKobo: number;
}

export interface IChargeHistoryRow {
  readonly id: string;
  readonly side: ChargeSide;
  readonly action: 'ADDED' | 'CHANGED' | 'REMOVED';
  readonly before: string | null;
  readonly after: string | null;
  readonly reason: string;
  readonly actor: { readonly kind: 'PARTNER' | 'ACHEVA'; readonly name: string };
  readonly at: string;
}

export interface ICharges {
  readonly today: string;
  readonly version: number;
  readonly partnerCharge: IChargeView;
  readonly achevaCharge: IChargeView;
  /** What a student counted today pays. Null while nobody is counted or nothing is charged. */
  readonly studentPaysToday: IServiceChargePrice | null;
  /** Students are counted only while Acheva's charge is in force. */
  readonly countingToday: boolean;
  readonly history: IChargeHistoryRow[];
}

export interface IChargeChange {
  readonly kind: 'ADD' | 'CHANGE' | 'REMOVE';
  readonly id?: string;
  readonly amountKobo?: number;
  readonly startsOn?: string;
  readonly endsOn?: string | null;
  readonly reason?: string;
  readonly version: number;
  readonly dryRun?: boolean;
}

export interface IChargeDryRun {
  readonly dryRun: true;
  readonly gaps: string[];
  readonly before: string | null;
  readonly after: string | null;
}

export interface IPaystackStatus {
  readonly connected: boolean;
  readonly keyHint: string | null;
  readonly mode: 'test' | 'live' | null;
  readonly connectedAt: string | null;
  readonly connectedBy: { readonly kind: 'PARTNER' | 'ACHEVA'; readonly name: string } | null;
  readonly achevaSubaccountReady: boolean;
  readonly achevaProblem: string | null;
  readonly guard: { readonly state: 'OK' | 'PROBLEM' | 'UNCHECKED'; readonly checkedAt: string | null; readonly problem: string | null };
  readonly stopped: { readonly at: string; readonly reason: string } | null;
  readonly webhookUrl: string;
  readonly checkoutsOpen: boolean;
}

export interface ICountsRow {
  readonly school: { readonly id: string; readonly name: string };
  readonly session: string;
  readonly counted: number;
  readonly paid: number;
  readonly unpaid: number;
  readonly achevaChargeKobo: number;
  readonly achevaPaidKobo: number;
  readonly achevaOwedKobo: number;
  readonly partnerChargeKobo: number;
  readonly partnerPaidKobo: number;
  readonly splitProblems: number;
}

export interface ICountsTotals {
  readonly counted: number;
  readonly paid: number;
  readonly achevaChargeKobo: number;
  readonly achevaPaidKobo: number;
  readonly achevaOwedKobo: number;
  readonly partnerChargeKobo: number;
  readonly partnerPaidKobo: number;
}

export interface ICounts {
  readonly universities: ICountsRow[];
  readonly totals: ICountsTotals;
  readonly sessions: string[];
}

export interface ICountedStudent {
  readonly id: string;
  readonly name: string | null;
  readonly registrationNumber: string | null;
  readonly countedOn: string;
  readonly achevaChargeKobo: number;
  readonly partnerChargeKobo: number;
  readonly paidAt: string | null;
  readonly achevaPaidKobo: number;
  readonly splitProblem: string | null;
}

export interface IPage<T> {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly items: T[];
}

export interface IBillingOverview {
  readonly charges: ICharges;
  readonly paystack: IPaystackStatus;
  readonly counts: ICounts;
}

export type PaymentStatus = 'PENDING' | 'COMPLETED' | 'FAILED';

export interface IPaymentRow {
  readonly reference: string;
  readonly status: PaymentStatus;
  readonly at: string | null;
  readonly createdAt: string | null;
  readonly payer: { readonly name: string | null; readonly registrationNumber: string | null };
  readonly university: string | null;
  readonly session: string | null;
  readonly chargeKobo: number;
  readonly partnerShareKobo: number;
  readonly achevaShareKobo: number;
  readonly processingFeeKobo: number;
  readonly totalKobo: number;
}

export interface IPaymentsPage extends IPage<IPaymentRow> {
  readonly completed: {
    readonly count: number;
    readonly chargeKobo: number;
    readonly partnerShareKobo: number;
    readonly achevaShareKobo: number;
    readonly processingFeeKobo: number;
  };
}

export interface IPaymentsQuery {
  readonly from?: string | null;
  readonly to?: string | null;
  readonly school?: string | null;
  readonly session?: string | null;
  readonly status?: PaymentStatus | null;
  readonly page?: number;
  readonly limit?: number;
}

/** The bank account Acheva's share of every partner's charge settles to. */
export interface ISettlementAccount {
  readonly bankCode: string;
  readonly accountNumber: string;
  readonly accountName: string;
  readonly updatedAt: string | null;
}

export interface ISettlement {
  readonly account: ISettlementAccount | null;
  /** After a change: the connected partners whose subaccount was made again on it. */
  readonly partnersUpdated?: number;
}
