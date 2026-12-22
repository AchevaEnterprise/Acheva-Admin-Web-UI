import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { IAPIResponse } from '../../core/models/api-response.model';
import {
  AuditActorKind,
  IAssignableUniversity,
  IAuditPage,
  ICreatePartner,
  IDomainInput,
  IFeatureCeiling,
  IPartnerDetail,
  IPartnerRow,
  IPartnerTeam,
  ISentInvite,
  IUniversityDecision,
  IUniversityExport,
  IUpdatePartner,
  PartnerStatus,
  TeamChange,
} from './partners.model';

const OBJECT_ID = /^[0-9a-f]{24}$/i;
const AUDIT_CURSOR = /^\d{13}_[0-9a-f]{24}$/;

/** A refusal shaped like the API's 404, so pages read it the same way. */
const notFound = <T>(): Observable<T> =>
  throwError(() => ({ status: 404, error: { message: 'Partner not found.' } }));

/**
 * Acheva's side of white-label (`/partners/admin…`, ADMIN only). Every id
 * that goes into a path is checked first: a crafted address never reaches
 * the API as a path segment.
 */
@Injectable({ providedIn: 'root' })
export class PartnersApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.BASE_URL}/partners/admin`;

  list(query: { search?: string; status?: PartnerStatus | '' }): Observable<IAPIResponse<IPartnerRow[]>> {
    let params = new HttpParams();
    const search = query.search?.trim();
    if (search) params = params.set('search', search.slice(0, 80));
    if (query.status) params = params.set('status', query.status);
    return this.http.get<IAPIResponse<IPartnerRow[]>>(this.base, { params });
  }

  /** The partner and an emailed invite for its first owner. */
  create(body: ICreatePartner): Observable<IAPIResponse<IPartnerDetail>> {
    return this.http.post<IAPIResponse<IPartnerDetail>>(this.base, body);
  }

  detail(id: string): Observable<IAPIResponse<IPartnerDetail>> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.http.get<IAPIResponse<IPartnerDetail>>(`${this.base}/${id}`);
  }

  update(id: string, body: IUpdatePartner): Observable<IAPIResponse<IPartnerDetail>> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.http.patch<IAPIResponse<IPartnerDetail>>(`${this.base}/${id}`, body);
  }

  /**
   * A reason is required to suspend (the partner's team reads it), and a
   * decision for every university the partner holds.
   */
  setStatus(
    id: string,
    status: PartnerStatus,
    reason?: string,
    universities?: readonly IUniversityDecision[],
  ): Observable<IAPIResponse<IPartnerDetail>> {
    if (!OBJECT_ID.test(id)) return notFound();
    if (universities?.some((decision) => !OBJECT_ID.test(decision.schoolId))) return notFound();
    return this.http.patch<IAPIResponse<IPartnerDetail>>(`${this.base}/${id}/status`, {
      status,
      ...(reason ? { reason } : {}),
      ...(universities ? { universities: universities.map(({ schoolId, outcome }) => ({ schoolId, outcome })) } : {}),
    });
  }

  /** Export a university's data, then close it: nobody there signs in. */
  closeUniversity(id: string, schoolId: string, reason: string): Observable<IAPIResponse<IPartnerDetail>> {
    if (!OBJECT_ID.test(id) || !OBJECT_ID.test(schoolId)) return notFound();
    return this.http.post<IAPIResponse<IPartnerDetail>>(`${this.base}/${id}/universities/${schoolId}/close`, { reason });
  }

  /** Open a closed university again, served by Acheva. */
  reopenUniversity(schoolId: string): Observable<IAPIResponse<{ id: string; name: string; isActive: boolean }>> {
    if (!OBJECT_ID.test(schoolId)) return notFound();
    return this.http.post<IAPIResponse<{ id: string; name: string; isActive: boolean }>>(
      `${this.base}/universities/${schoolId}/reopen`,
      {},
    );
  }

  /** Prepare a failed export again. */
  retryExport(exportId: string): Observable<IAPIResponse<IUniversityExport>> {
    if (!OBJECT_ID.test(exportId)) return notFound();
    return this.http.post<IAPIResponse<IUniversityExport>>(`${this.base}/exports/${exportId}/retry`, {});
  }

  /** A ready export's ZIP, streamed by the API to admins only. */
  downloadExport(exportId: string): Observable<HttpResponse<Blob>> {
    if (!OBJECT_ID.test(exportId)) return notFound();
    return this.http.get(`${this.base}/exports/${exportId}/download`, { responseType: 'blob', observe: 'response' });
  }

  setFeatures(id: string, ceiling: IFeatureCeiling): Observable<IAPIResponse<IPartnerDetail>> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.http.put<IAPIResponse<IPartnerDetail>>(`${this.base}/${id}/features`, {
      allowed: [...ceiling.allowed],
      required: [...ceiling.required],
    });
  }

  setDomains(id: string, domains: readonly IDomainInput[]): Observable<IAPIResponse<IPartnerDetail>> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.http.put<IAPIResponse<IPartnerDetail>>(`${this.base}/${id}/domains`, { domains });
  }

  /** Universities still Acheva's own. */
  assignable(): Observable<IAPIResponse<IAssignableUniversity[]>> {
    return this.http.get<IAPIResponse<IAssignableUniversity[]>>(`${this.base}/assignable-universities`);
  }

  assignUniversity(id: string, schoolId: string): Observable<IAPIResponse<IPartnerDetail>> {
    if (!OBJECT_ID.test(id) || !OBJECT_ID.test(schoolId)) return notFound();
    return this.http.post<IAPIResponse<IPartnerDetail>>(`${this.base}/${id}/universities`, { schoolId });
  }

  /** Back to Acheva's own universities. */
  releaseUniversity(id: string, schoolId: string): Observable<IAPIResponse<IPartnerDetail>> {
    if (!OBJECT_ID.test(id) || !OBJECT_ID.test(schoolId)) return notFound();
    return this.http.delete<IAPIResponse<IPartnerDetail>>(`${this.base}/${id}/universities/${schoolId}`);
  }

  /** The invite is emailed; its link is never returned to whoever sent it. */
  invite(id: string, email: string, isOwner: boolean): Observable<IAPIResponse<ISentInvite>> {
    if (!OBJECT_ID.test(id)) return notFound();
    return this.http.post<IAPIResponse<ISentInvite>>(`${this.base}/${id}/invites`, { email, isOwner });
  }

  withdrawInvite(id: string, inviteId: string): Observable<IAPIResponse<{ withdrawn: boolean }>> {
    if (!OBJECT_ID.test(id) || !OBJECT_ID.test(inviteId)) return notFound();
    return this.http.delete<IAPIResponse<{ withdrawn: boolean }>>(`${this.base}/${id}/invites/${inviteId}`);
  }

  changeMember(id: string, memberId: string, change: TeamChange): Observable<IAPIResponse<IPartnerTeam>> {
    if (!OBJECT_ID.test(id) || !OBJECT_ID.test(memberId)) return notFound();
    return this.http.patch<IAPIResponse<IPartnerTeam>>(`${this.base}/${id}/team/${memberId}`, { change });
  }

  activity(
    id: string,
    query: { before?: string | null; actor?: AuditActorKind | null; limit?: number },
  ): Observable<IAPIResponse<IAuditPage>> {
    if (!OBJECT_ID.test(id)) return notFound();
    let params = new HttpParams().set('limit', String(query.limit ?? 30));
    if (query.before && AUDIT_CURSOR.test(query.before)) params = params.set('before', query.before);
    if (query.actor) params = params.set('actor', query.actor);
    return this.http.get<IAPIResponse<IAuditPage>>(`${this.base}/${id}/activity`, { params });
  }
}

export const isObjectId = (value: unknown): value is string => typeof value === 'string' && OBJECT_ID.test(value);
