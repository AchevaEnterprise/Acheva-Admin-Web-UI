import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { catchError, from, map, mergeMap, of, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  decryptBody,
  encryptBody,
  isEnvelope,
  PAYLOAD_HEADER,
  PAYLOAD_VERSION,
  payloadEnabled,
} from './payload-crypto';

/**
 * Encrypts JSON request bodies to the API and decrypts its answers —
 * successes and refusals alike (2026-12-13). Registered LAST, nearest the
 * network, so every other interceptor (errors, retry, auth) sees plain data.
 * Files (FormData, Blob) travel as they are; the answer to them is still
 * encrypted.
 */
export const payloadInterceptor: HttpInterceptorFn = (req, next) => {
  if (!payloadEnabled() || !req.url.startsWith(environment.BASE_URL)) return next(req);

  const asked = req.clone({ setHeaders: { [PAYLOAD_HEADER]: PAYLOAD_VERSION } });
  const send = (outgoing: typeof req) =>
    next(outgoing).pipe(
      mergeMap((event) =>
        event instanceof HttpResponse && isEnvelope(event.body)
          ? from(decryptBody(event.body)).pipe(map((body) => event.clone({ body })))
          : of(event)
      ),
      catchError((err: unknown) =>
        err instanceof HttpErrorResponse && isEnvelope(err.error)
          ? from(decryptBody(err.error)).pipe(
              mergeMap((error) =>
                throwError(
                  () =>
                    new HttpErrorResponse({
                      error,
                      headers: err.headers,
                      status: err.status,
                      statusText: err.statusText,
                      url: err.url ?? undefined,
                    })
                )
              )
            )
          : throwError(() => err)
      )
    );

  const body: unknown = req.body;
  const plainJson =
    body !== null &&
    typeof body === 'object' &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    !(body instanceof ArrayBuffer) &&
    !(body instanceof URLSearchParams);
  if (!plainJson) return send(asked);
  return from(encryptBody(body)).pipe(switchMap((envelope) => send(asked.clone({ body: envelope }))));
};
