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
  /** Every key the partner connected, newest first: the record to reconcile each Paystack account with. */
  readonly keys: readonly IPaystackKeyLine[];
  /** Payments from before keys were recorded, which name no key. */
  readonly paymentsWithoutKey: IKeyPayments | null;
  /** How many days a replaced key is kept to confirm the payments started on it. */
  readonly keptDays: number;
}

/**
 * IN_USE: the key connected now. KEPT: replaced, and kept to confirm the
 * payments started on it. REFUSED: replaced, and Paystack no longer
 * accepts it. DELETED: replaced, and its time kept is over. A key's record
 * and its payments stay whatever its state.
 */
export type PaystackKeyState = 'IN_USE' | 'KEPT' | 'REFUSED' | 'DELETED';

/** The payments taken through one key. */
export interface IKeyPayments {
  readonly completed: number;
  /** What students paid through it, Paystack's charge included: what that account's dashboard shows. */
  readonly paidKobo: number;
  readonly pending: number;
  /** Pending, and no key on record can confirm them. */
  readonly unconfirmed: number;
}

/** One Paystack key the partner connected. Never the key itself: its hint. */
export interface IPaystackKeyLine {
  /** Null only for a connection whose record is not made yet. */
  readonly id: string | null;
  /** 1 for the first key, 2 for the next: "Key 2". */
  readonly seq: number;
  readonly keyHint: string;
  readonly mode: 'test' | 'live';
  readonly current: boolean;
  readonly state: PaystackKeyState;
  readonly connectedAt: string;
  readonly connectedBy: { readonly kind: 'PARTNER' | 'ACHEVA'; readonly name: string } | null;
  readonly retiredAt: string | null;
  readonly retiredBy: { readonly kind: 'PARTNER' | 'ACHEVA'; readonly name: string } | null;
  /** Until when a replaced key is kept. */
  readonly keptUntil: string | null;
  readonly deletedAt: string | null;
  readonly refusedAt: string | null;
  /** Whether it reached the same Paystack account as the key before it; null when that could not be seen. */
  readonly sameAccountAsBefore: boolean | null;
  readonly achevaSubaccountCode: string | null;
  readonly payments: IKeyPayments;
}

export type PayoutPurpose = 'SCHOOL_FEES' | 'DEPARTMENT_DUES';
/** READY: its subaccount is on the partner's Paystack; NOT_MADE: made at the first payment; PROBLEM: it no longer checks out. */
export type PayoutState = 'READY' | 'NOT_MADE' | 'PROBLEM';

/** A university's or a department's payout account, and its subaccount on the partner's Paystack. */
export interface IPayoutLine {
  /** The payout account's id. */
  readonly id: string;
  readonly purpose: PayoutPurpose;
  /** "dues to Mathematics", "school fees to FUTO" */
  readonly label: string;
  readonly school: { readonly id: string; readonly name: string };
  readonly department: { readonly id: string; readonly name: string } | null;
  readonly accountName: string | null;
  /** As the bank list writes it: "ACCESS BANK". */
  readonly bank: string | null;
  /** "…6789": never the whole number. */
  readonly accountNumberHint: string | null;
  readonly subaccountCode: string | null;
  readonly state: PayoutState;
  readonly problem: string | null;
  /** Why the last payment went through Acheva's Paystack instead, if it did. */
  readonly lastError: string | null;
  readonly checkedAt: string | null;
  readonly madeAt: string | null;
}

/**
 * Dues and school fees at the partner's universities: on the partner's
 * Paystack once it is live and connected, each to its own payout account,
 * and through Acheva's Paystack whenever anything is not right.
 */
export interface IPayoutsStatus {
  readonly routing: 'PARTNER' | 'ACHEVA';
  /** Why they go through Acheva's Paystack, when they do. */
  readonly reason: string | null;
  /** Stopped by a check that failed, or by Acheva; only Acheva resumes them. */
  readonly stopped: { readonly at: string; readonly reason: string } | null;
  readonly payouts: IPayoutLine[];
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
  readonly payouts: IPayoutsStatus;
}

export type PaymentStatus = 'PENDING' | 'COMPLETED' | 'FAILED';
/** The Payments page lists one kind at a time; the charge per student when none is named. */
export type PaymentKind = 'SERVICE_CHARGE' | 'DUES' | 'SCHOOL_FEES';

export interface IPaymentRow {
  readonly kind: PaymentKind;
  readonly reference: string;
  readonly status: PaymentStatus;
  readonly at: string | null;
  readonly createdAt: string | null;
  readonly payer: { readonly name: string | null; readonly registrationNumber: string | null };
  readonly university: string | null;
  readonly department: string | null;
  readonly session: string | null;
  /** The dues plan's name, "School fees 2025/2026", or "Service charge". */
  readonly paidToward: string;
  readonly chargeKobo: number;
  readonly partnerShareKobo: number;
  readonly achevaShareKobo: number;
  /** Dues and school fees: the whole amount, to the payout account. */
  readonly universityShareKobo: number;
  readonly processingFeeKobo: number;
  readonly totalKobo: number;
  /** What the check of a dues or school-fees payment found on the partner's Paystack, if anything. */
  readonly payoutNote: string | null;
  /** The Paystack key its checkout was opened with; null for payments from before keys were recorded. */
  readonly paystackKey: { readonly id: string; readonly hint: string; readonly seq: number } | null;
  /** While pending: no key on record can confirm it, with why. */
  readonly unconfirmed: { readonly at: string | null; readonly note: string } | null;
}

export interface IPaymentsPage extends IPage<IPaymentRow> {
  readonly kind: PaymentKind;
  readonly completed: {
    readonly count: number;
    readonly chargeKobo: number;
    readonly partnerShareKobo: number;
    readonly achevaShareKobo: number;
    readonly universityShareKobo: number;
    readonly processingFeeKobo: number;
  };
}

export interface IPaymentsQuery {
  readonly kind?: PaymentKind | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly school?: string | null;
  readonly session?: string | null;
  readonly status?: PaymentStatus | null;
  /** A key's id, or `NONE` for the payments from before keys were recorded. */
  readonly key?: string | null;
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
