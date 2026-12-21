import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { IAPIResponse } from '../models/api-response.model';
import { IAccountDevice } from '../security/device-sign-in';

/** The browsers on the signed-in account (2026-12-20) — `GET /devices`. */
@Injectable({ providedIn: 'root' })
export class DevicesService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.BASE_URL}/devices`;

  list(): Observable<IAccountDevice[]> {
    return this.http.get<IAPIResponse<IAccountDevice[]>>(this.url).pipe(map((resp) => resp.data ?? []));
  }

  /** Signs that browser out at once and forgets it. */
  remove(id: string): Observable<unknown> {
    return this.http.delete(`${this.url}/${id}`);
  }

  /** Every browser but this one. */
  signOutOthers(): Observable<unknown> {
    return this.http.post(`${this.url}/sign-out-others`, {});
  }
}
