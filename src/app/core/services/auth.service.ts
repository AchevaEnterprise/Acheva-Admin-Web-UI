import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { JwtHelperService } from '@auth0/angular-jwt';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { IAPIResponse } from '../models/api-response.model';
import { IAdminProfile } from '../models/admin.model';
import {
  deviceKey,
  IDeviceCodeRequired,
  IDeviceCodeResent,
  isDeviceCodeRequired,
} from '../security/device-sign-in';

const TOKEN_KEY = 'acheva-admin-token';
const ACCOUNT_KEY = 'acheva-admin-account';

interface ISignInResponse extends IAdminProfile {
  accessToken: string;
  refreshToken?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly jwt = new JwtHelperService();

  readonly account = signal<IAdminProfile | null>(null);

  get token(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  get isAuthenticated(): boolean {
    const token = this.token;
    if (!token) return false;
    // A token that is not a JWT at all makes the helper THROW, failing the
    // route guard on a blank page. Unreadable means signed out.
    try {
      return !this.jwt.isTokenExpired(token);
    } catch {
      return false;
    }
  }

  /**
   * A session — or, on a browser this admin has not remembered (2026-12-20),
   * the code step: nothing is stored until the emailed code comes back.
   */
  signIn(email: string, password: string): Observable<IAdminProfile | IDeviceCodeRequired> {
    return this.http
      .post<IAPIResponse<ISignInResponse | IDeviceCodeRequired>>(`${environment.BASE_URL}/auth/admins/login`, {
        email,
        password,
        deviceKey: deviceKey(),
      })
      .pipe(map((resp) => (isDeviceCodeRequired(resp.data) ? resp.data : this.adopt(resp.data))));
  }

  /** The code from the email; the answer is the session the password would have given. */
  verifyDeviceCode(challengeId: string, code: string, rememberDevice: boolean): Observable<IAdminProfile> {
    return this.http
      .post<IAPIResponse<ISignInResponse>>(`${environment.BASE_URL}/auth/device-code/verify`, {
        challengeId,
        code,
        rememberDevice,
        deviceKey: deviceKey(),
      })
      .pipe(map((resp) => this.adopt(resp.data)));
  }

  /** A new code to the same address, at most once a minute. */
  resendDeviceCode(challengeId: string): Observable<IDeviceCodeResent> {
    return this.http
      .post<IAPIResponse<IDeviceCodeResent>>(`${environment.BASE_URL}/auth/device-code/resend`, {
        challengeId,
        deviceKey: deviceKey(),
      })
      .pipe(map((resp) => resp.data));
  }

  /** This app keeps no refresh token: the console signs in again each day. */
  private adopt(data: ISignInResponse): IAdminProfile {
    const { accessToken, refreshToken: _refresh, ...profile } = data;
    localStorage.setItem(TOKEN_KEY, accessToken);
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(profile));
    this.account.set(profile);
    return profile;
  }

  loadInitialSession(): void {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    if (raw) this.account.set(JSON.parse(raw) as IAdminProfile);
  }

  /**
   * Ends the session on the server as well as locally.
   *
   * Local state is cleared FIRST and unconditionally: a logout that waits on
   * the network could be refused, and leaving someone signed in because a
   * request failed is the worse outcome. The server call is best-effort — it
   * revokes the refresh token so a captured one cannot outlive the session.
   *
   * No refresh token is sent because this app does not keep one (see the
   * sign-in handler, which discards it). The server therefore ends every admin
   * session rather than one device — the right reading of "log me out" when
   * the client cannot say which session it is.
   */
  signOut(): void {
    const token = this.token;

    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(ACCOUNT_KEY);
    this.account.set(null);
    void this.router.navigate(['/login']);

    if (!token) return;

    this.http
      .post(
        `${environment.BASE_URL}/auth/logout`,
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      )
      .subscribe({ error: () => undefined });
  }
}
