import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { IAPIResponse } from '../../core/models/api-response.model';
import {
  IAchevaInvoiceDetail,
  IAchevaInvoicesPage,
  IInvoiceCsv,
  IInvoiceDetailsAnswer,
  IInvoiceDetailsInput,
  IInvoicePaymentInput,
  IInvoicePdf,
  IInvoicesPage,
  IInvoicesQuery,
  IInvoicesWaiting,
  IInvoicingSettingsAnswer,
  IInvoicingSettingsInput,
  IIssueRun,
  InvoiceStatusFilter,
} from '../../core/models/invoice.model';

const OBJECT_ID = /^[0-9a-f]{24}$/i;
/** A payment's or a message's id (the API makes them with randomUUID). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const STATUSES: ReadonlySet<InvoiceStatusFilter> = new Set(['all', 'open', 'overdue', 'paid', 'void']);

/** A refusal shaped like the API's 404, so pages read it the same way. */
const notFound = <T>(): Observable<T> => throwError(() => ({ status: 404, error: { message: 'No such invoice.' } }));

/**
 * Acheva's monthly invoices to partners (white-label §8): the desk across
 * every partner (`/partner-billing/admin/invoices…`) and one partner's own
 * (`/partners/admin/:id/invoices…`). ADMIN only. Every id that goes into a
 * path is checked first, so a crafted address never reaches the API as a
 * path segment.
 */
@Injectable({ providedIn: 'root' })
export class InvoicesAdminApiService {
  private readonly http = inject(HttpClient);
  private readonly desk = `${environment.BASE_URL}/partner-billing/admin/invoices`;
  private readonly partners = `${environment.BASE_URL}/partners/admin`;

  private data<T>(request: Observable<IAPIResponse<T>>): Observable<T> {
    return request.pipe(map((resp) => resp.data));
  }

  /** Every partner's invoices, newest first; the summary ignores the filters. */
  list(query: IInvoicesQuery): Observable<IAchevaInvoicesPage> {
    let params = pageParams(query);
    if (query.partner && OBJECT_ID.test(query.partner)) params = params.set('partner', query.partner);
    if (query.noticesOpen) params = params.set('notices', 'open');
    return this.data(this.http.get<IAPIResponse<IAchevaInvoicesPage>>(this.desk, { params }));
  }

  /** One partner's invoices, for its Billing page. */
  partnerList(partnerId: string, query: IInvoicesQuery): Observable<IInvoicesPage> {
    if (!OBJECT_ID.test(partnerId)) return notFound();
    return this.data(this.http.get<IAPIResponse<IInvoicesPage>>(`${this.partners}/${partnerId}/invoices`, { params: pageParams(query) }));
  }

  detail(id: string): Observable<IAchevaInvoiceDetail> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.get<IAPIResponse<IAchevaInvoiceDetail>>(`${this.desk}/${id}`));
  }

  /** The invoice as the partner received it. */
  pdf(id: string): Observable<IInvoicePdf> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.get<IAPIResponse<IInvoicePdf>>(`${this.desk}/${id}/pdf`));
  }

  /** Every student it billed or credited. */
  csv(id: string): Observable<IInvoiceCsv> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.get<IAPIResponse<IInvoiceCsv>>(`${this.desk}/${id}/csv`));
  }

  recordPayment(id: string, payment: IInvoicePaymentInput): Observable<IAchevaInvoiceDetail> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(
      this.http.post<IAPIResponse<IAchevaInvoiceDetail>>(`${this.desk}/${id}/payments`, {
        amountKobo: payment.amountKobo,
        method: payment.method,
        receivedOn: payment.receivedOn,
        ...(payment.reference ? { reference: payment.reference } : {}),
        ...(payment.note ? { note: payment.note } : {}),
      }),
    );
  }

  /** A payment recorded by mistake; the partner reads the reason. */
  cancelPayment(id: string, paymentId: string, reason: string): Observable<IAchevaInvoiceDetail> {
    if (!OBJECT_ID.test(id) || !UUID.test(paymentId)) return notFound();
    return this.data(this.http.post<IAPIResponse<IAchevaInvoiceDetail>>(`${this.desk}/${id}/payments/${paymentId}/cancel`, { reason }));
  }

  /** Only the partner's latest invoice, with no payments; the partner reads the reason. */
  voidInvoice(id: string, reason: string): Observable<IAchevaInvoiceDetail> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<IAchevaInvoiceDetail>>(`${this.desk}/${id}/void`, { reason }));
  }

  /** Email the partner's owners about an overdue invoice, with the PDF. */
  remind(id: string): Observable<IAchevaInvoiceDetail> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.data(this.http.post<IAPIResponse<IAchevaInvoiceDetail>>(`${this.desk}/${id}/remind`, {}));
  }

  /** The money in the partner's message has arrived: it is recorded as a payment. */
  confirmNotice(id: string, noticeId: string): Observable<IAchevaInvoiceDetail> {
    if (!OBJECT_ID.test(id) || !UUID.test(noticeId)) return notFound();
    return this.data(this.http.post<IAPIResponse<IAchevaInvoiceDetail>>(`${this.desk}/${id}/notices/${noticeId}/confirm`, {}));
  }

  declineNotice(id: string, noticeId: string, reason: string): Observable<IAchevaInvoiceDetail> {
    if (!OBJECT_ID.test(id) || !UUID.test(noticeId)) return notFound();
    return this.data(this.http.post<IAPIResponse<IAchevaInvoiceDetail>>(`${this.desk}/${id}/notices/${noticeId}/decline`, { reason }));
  }

  settings(): Observable<IInvoicingSettingsAnswer> {
    return this.data(this.http.get<IAPIResponse<IInvoicingSettingsAnswer>>(`${this.desk}/settings`));
  }

  setSettings(input: IInvoicingSettingsInput): Observable<IInvoicingSettingsAnswer> {
    return this.data(
      this.http.put<IAPIResponse<IInvoicingSettingsAnswer>>(`${this.desk}/settings`, {
        legalName: input.legalName,
        addressLines: input.addressLines,
        ...(input.rcNumber ? { rcNumber: input.rcNumber } : {}),
        ...(input.tin ? { tin: input.tin } : {}),
        email: input.email || null,
        ...(input.phone ? { phone: input.phone } : {}),
        dueDays: input.dueDays,
        vatBasisPoints: input.vatBasisPoints,
        ...(input.footerNote ? { footerNote: input.footerNote } : {}),
      }),
    );
  }

  /** Issue now: one partner, or every partner; the month just ended unless one is named. */
  issueNow(input: { partnerId?: string | null; month?: string | null }): Observable<IIssueRun> {
    if (input.partnerId && !OBJECT_ID.test(input.partnerId)) return notFound();
    return this.data(
      this.http.post<IAPIResponse<IIssueRun>>(`${this.desk}/run`, {
        ...(input.partnerId ? { partnerId: input.partnerId } : {}),
        ...(input.month && MONTH.test(input.month) ? { month: input.month } : {}),
      }),
    );
  }

  /** The menu badge's count. */
  waiting(): Observable<IInvoicesWaiting> {
    return this.data(this.http.get<IAPIResponse<IInvoicesWaiting>>(`${this.desk}/waiting`));
  }

  /** Who one partner's invoices are made out to. */
  details(partnerId: string): Observable<IInvoiceDetailsAnswer> {
    if (!OBJECT_ID.test(partnerId)) return notFound();
    return this.data(this.http.get<IAPIResponse<IInvoiceDetailsAnswer>>(`${this.partners}/${partnerId}/invoices/details`));
  }

  /** Acheva stepping in on the partner's details: its owners are emailed. */
  setDetails(partnerId: string, details: IInvoiceDetailsInput): Observable<IInvoiceDetailsAnswer> {
    if (!OBJECT_ID.test(partnerId)) return notFound();
    return this.data(
      this.http.put<IAPIResponse<IInvoiceDetailsAnswer>>(`${this.partners}/${partnerId}/invoices/details`, {
        legalName: details.legalName,
        addressLines: details.addressLines,
        ...(details.rcNumber ? { rcNumber: details.rcNumber } : {}),
        ...(details.tin ? { tin: details.tin } : {}),
        invoiceEmails: details.invoiceEmails,
      }),
    );
  }
}

function pageParams(query: IInvoicesQuery): HttpParams {
  let params = new HttpParams().set('limit', String(Math.min(Math.max(query.limit ?? 25, 1), 100)));
  if (query.page && query.page > 1) params = params.set('page', String(Math.floor(query.page)));
  if (query.status && query.status !== 'all' && STATUSES.has(query.status)) params = params.set('status', query.status);
  return params;
}

export const isInvoiceId = (value: unknown): value is string => typeof value === 'string' && OBJECT_ID.test(value);
