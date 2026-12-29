import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandlerFn,
  HttpInterceptorFn,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, defer, finalize, retry, tap, throwError, timer } from 'rxjs';

import { LiveData, Refresh } from '../live-data';
import { ToastService } from '../services/toast.service';

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** When a refresh that failed is tried again. */
const RETRY_MS = [1_500, 3_000];

/**
 * Sent as a write, but nothing a page shows changes: signing in, checks made
 * while typing, read marks, and the support desk, which has its own stream.
 */
const CHANGES_NOTHING = [
  /\/auth\//,
  /\/messaging\//,
  /\/notifications\//,
  /\/registration-number-format\/check/,
  /\/curriculum\/entry\/check/,
  /\/accounts\/resolve/,
];

export function changesData(req: HttpRequest<unknown>): boolean {
  if (!WRITES.has(req.method)) return false;
  // A dry run asks what a change would do; nothing is saved.
  if ((req.body as { dryRun?: unknown } | null)?.dryRun === true) return false;
  return !CHANGES_NOTHING.some((path) => path.test(req.url));
}

/** Worth another try: no answer, too many requests, or the server failed. */
const mayPass = (err: unknown): boolean =>
  err instanceof HttpErrorResponse && (err.status === 0 || err.status === 429 || err.status >= 500);

/**
 * A page reading itself again. It is tried again when it fails. If it still
 * fails after a save made here, the old value would stay on screen as if the
 * save were lost, so the person is told, once for the whole page.
 */
function readAgain(
  req: HttpRequest<unknown>,
  next: HttpHandlerFn,
  refresh: Refresh,
): Observable<HttpEvent<unknown>> {
  const live = inject(LiveData);
  const toast = inject(ToastService);
  refresh.open++;
  return defer(() => live.within(refresh, () => next(req))).pipe(
    retry({
      count: RETRY_MS.length,
      delay: (err, tries) => (mayPass(err) ? timer(RETRY_MS[tries - 1]) : throwError(() => err)),
    }),
    tap({
      error: (err) => {
        if (mayPass(err) && live.failed(refresh)) {
          toast.error(
            'Your change was saved, but this page could not refresh. Reload it to see the change.',
          );
        }
      },
    }),
    finalize(() => refresh.open--),
  );
}

/** Every save that goes through refreshes what is on screen (see LiveData). */
export const liveInterceptor: HttpInterceptorFn = (req, next) => {
  const live = inject(LiveData);
  if (live.refreshing && req.method === 'GET') return readAgain(req, next, live.refreshing);
  if (!changesData(req)) return next(req);
  return next(req).pipe(
    tap((event) => {
      if (event instanceof HttpResponse) live.changed();
    }),
  );
};
