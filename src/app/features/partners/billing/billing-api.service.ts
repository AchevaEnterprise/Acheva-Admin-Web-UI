import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { IAPIResponse } from '../../../core/models/api-response.model';
import {
  ChargeSide,
  IBillingOverview,
  IChargeChange,
  IChargeDryRun,
  ICharges,
  ICountedStudent,
  ICounts,
  IPage,
  IPaymentsPage,
  IPaymentsQuery,
  IPaystackStatus,
  IPayoutsStatus,
  ISettlement,
  PaymentKind,
} from './billing.model';

const OBJECT_ID = /^[0-9a-f]{24}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SESSION = /^\d{4}\/\d{4}$/;
const KINDS: readonly PaymentKind[] = ['SERVICE_CHARGE', 'DUES', 'SCHOOL_FEES'];

/** A refusal shaped like the API's 404, so pages read it the same way. */
const notFound = <T>(): Observable<T> => throwError(() => ({ status: 404, error: { message: 'Partner not found.' } }));

/**
 * A partner's billing on Acheva's side (white-label §8): both charges
 * (Acheva sets its own and may step in on the partner's), the partner's
 * Paystack and the guard on Acheva's split, the counts and the payments;
 * and Acheva's own settlement account. ADMIN only. Every id that goes into
 * a path is checked first, so a crafted address never reaches the API as a
 * path segment.
 */
@Injectable({ providedIn: 'root' })
export class PartnerBillingApiService {
  private readonly http = inject(HttpClient);
  private readonly partners = `${environment.BASE_URL}/partners/admin`;
  private readonly settings = `${environment.BASE_URL}/partner-billing/admin`;

  private data<T>(request: Observable<IAPIResponse<T>>): Observable<T> {
    return request.pipe(map((resp) => resp.data));
  }

  private base(id: string): string {
    return `${this.partners}/${id}/billing`;
  }

  overview(id: string): Observable<IBillingOverview> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.get<IAPIResponse<IBillingOverview>>(this.base(id)));
  }

  /**
   * A change to one of the two charges; with `dryRun`, only what it would
   * leave (nothing is written). A change to the partner's charge is Acheva
   * stepping in: the partner's owners are told, and it is on their Activity.
   */
  changeCharge(id: string, side: ChargeSide, change: IChargeChange & { dryRun: true }): Observable<IChargeDryRun>;
  changeCharge(id: string, side: ChargeSide, change: IChargeChange): Observable<ICharges>;
  changeCharge(id: string, side: ChargeSide, change: IChargeChange): Observable<ICharges | IChargeDryRun> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<ICharges | IChargeDryRun>>(`${this.base(id)}/charges`, { ...change, side }));
  }

  /** Make Acheva's subaccount on the partner's Paystack again, then check it. */
  repair(id: string): Observable<IPaystackStatus> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<IPaystackStatus>>(`${this.base(id)}/paystack/repair`, {}));
  }

  /** Let students pay again, once Acheva's split checks out. */
  resume(id: string): Observable<IPaystackStatus> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<IPaystackStatus>>(`${this.base(id)}/paystack/resume`, {}));
  }

  /** Stop students' payments of the charge; the partner's owners read the reason. */
  stop(id: string, reason: string): Observable<IPaystackStatus> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<IPaystackStatus>>(`${this.base(id)}/paystack/stop`, { reason }));
  }

  /** Dues and school fees at the partner's universities: where they go, and each payout account's subaccount. */
  payouts(id: string): Observable<IPayoutsStatus> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.get<IAPIResponse<IPayoutsStatus>>(`${this.base(id)}/payouts`));
  }

  /** Ask Paystack where each subaccount settles now; one re-pointed stops them. */
  checkPayouts(id: string): Observable<IPayoutsStatus> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<IPayoutsStatus>>(`${this.base(id)}/payouts/check`, {}));
  }

  /** Send dues and school fees through Acheva's Paystack; the partner's owners read the reason. */
  stopPayouts(id: string, reason: string): Observable<IPayoutsStatus> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<IPayoutsStatus>>(`${this.base(id)}/payouts/stop`, { reason }));
  }

  /** Put every subaccount back to its payout account and send them through the partner's Paystack again. */
  resumePayouts(id: string): Observable<IPayoutsStatus> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<IPayoutsStatus>>(`${this.base(id)}/payouts/resume`, {}));
  }

  /** Count the partner's students now instead of at the next sweep. */
  countNow(id: string): Observable<{ counted: number }> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<{ counted: number }>>(`${this.base(id)}/count`, {}));
  }

  counts(id: string, session?: string | null): Observable<ICounts> {
    if (!OBJECT_ID.test(id)) return notFound();
    let params = new HttpParams();
    if (session && SESSION.test(session)) params = params.set('session', session);
    return this.data(this.http.get<IAPIResponse<ICounts>>(`${this.base(id)}/counts`, { params }));
  }

  countedStudents(
    id: string,
    schoolId: string,
    query: { session: string; page?: number; paid?: 'yes' | 'no' | null },
  ): Observable<IPage<ICountedStudent>> {
    if (!OBJECT_ID.test(id) || !OBJECT_ID.test(schoolId) || !SESSION.test(query.session)) return notFound();
    let params = new HttpParams().set('session', query.session).set('limit', '50');
    if (query.page) params = params.set('page', String(query.page));
    if (query.paid) params = params.set('paid', query.paid);
    return this.data(this.http.get<IAPIResponse<IPage<ICountedStudent>>>(`${this.base(id)}/counts/${schoolId}`, { params }));
  }

  payments(id: string, query: IPaymentsQuery): Observable<IPaymentsPage> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.get<IAPIResponse<IPaymentsPage>>(`${this.base(id)}/payments`, { params: paymentParams(query) }));
  }

  /** The payments as a spreadsheet, every row the filters keep. */
  paymentsCsv(id: string, query: IPaymentsQuery): Observable<{ filename: string; content: string }> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(
      this.http.get<IAPIResponse<{ filename: string; content: string }>>(`${this.base(id)}/payments/csv`, {
        params: paymentParams(query),
      }),
    );
  }

  /** Where Acheva's share settles, for every partner. */
  settlement(): Observable<ISettlement> {
    return this.data(this.http.get<IAPIResponse<ISettlement>>(`${this.settings}/settlement`));
  }

  /** The bank names the holder; every connected partner's subaccount is made again on it. */
  setSettlement(body: { bankCode: string; accountNumber: string }): Observable<ISettlement> {
    return this.data(this.http.put<IAPIResponse<ISettlement>>(`${this.settings}/settlement`, body));
  }

  /** Count every live partner's students now. */
  countAll(): Observable<{ counted: number }> {
    return this.data(this.http.post<IAPIResponse<{ counted: number }>>(`${this.settings}/count`, {}));
  }
}

function paymentParams(query: IPaymentsQuery): HttpParams {
  let params = new HttpParams().set('limit', String(query.limit ?? 50));
  if (query.kind && KINDS.includes(query.kind)) params = params.set('kind', query.kind);
  if (query.page) params = params.set('page', String(query.page));
  if (query.from && DAY.test(query.from)) params = params.set('from', query.from);
  if (query.to && DAY.test(query.to)) params = params.set('to', query.to);
  if (query.school && OBJECT_ID.test(query.school)) params = params.set('school', query.school);
  if (query.session && SESSION.test(query.session)) params = params.set('session', query.session);
  if (query.status) params = params.set('status', query.status);
  // A key's id, or NONE: the payments from before keys were recorded.
  if (query.key && (query.key === 'NONE' || OBJECT_ID.test(query.key))) params = params.set('key', query.key);
  return params;
}
