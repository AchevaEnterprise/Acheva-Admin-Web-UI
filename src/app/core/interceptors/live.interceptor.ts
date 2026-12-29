import { HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';

import { LiveData } from '../live-data';

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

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

/** Every save that goes through refreshes what is on screen (see LiveData). */
export const liveInterceptor: HttpInterceptorFn = (req, next) => {
  if (!changesData(req)) return next(req);
  const live = inject(LiveData);
  return next(req).pipe(
    tap((event) => {
      if (event instanceof HttpResponse) live.changed();
    }),
  );
};
