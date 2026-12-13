import { MatDialog } from '@angular/material/dialog';
import { map, Observable, of } from 'rxjs';
import { ConfirmDialog, IConfirmData } from '../shared/confirm-dialog';
import { ICurriculumEntryCheck } from './models/admin.model';

/**
 * A semester's minimum load can never be below what its students must take:
 * the compulsory courses plus the required electives (the user,
 * 2026-12-13). When a course would push that above the minimum, the admin
 * is asked to raise it — and nothing is saved if they say no.
 */
export interface IMinimumDecision {
  readonly proceed: boolean;
  /** Sent with the save as `raiseMinimumTo` once the admin agreed. */
  readonly raiseMinimumTo?: number;
}

export function askToRaiseMinimum(
  dialog: MatDialog,
  check: ICurriculumEntryCheck | null | undefined,
  onRefused: (message: string) => void,
): Observable<IMinimumDecision> {
  if (!check) return of({ proceed: true });
  if (check.code === 'REQUIRED_ABOVE_CAP') {
    onRefused(check.message ?? 'This semester would carry more than 24 compulsory units.');
    return of({ proceed: false });
  }
  if (!check.raiseNeeded) return of({ proceed: true });
  return dialog
    .open<ConfirmDialog, IConfirmData, boolean>(ConfirmDialog, {
      data: {
        title: "Raise the semester's minimum?",
        message:
          `${check.message ?? ''} Saving raises it from ${check.currentMinimum} ` +
          `to ${check.requiredMinimum} units.`,
        confirmLabel: `Raise to ${check.requiredMinimum} and save`,
      },
    })
    .afterClosed()
    .pipe(
      map((ok) =>
        ok ? { proceed: true, raiseMinimumTo: check.requiredMinimum } : { proceed: false },
      ),
    );
}

/** One line per semester an import left out, for the confirm dialog. */
export function refusedSemesters(
  rows: ReadonlyArray<{
    department: string;
    level: string;
    semester: string;
    currentMinimum: number;
    requiredMinimum: number;
  }>,
): string {
  return rows
    .map(
      (row) =>
        `${row.department}, ${row.level} Level ${row.semester.toLowerCase()}: ` +
        `minimum ${row.currentMinimum}, courses ${row.requiredMinimum}`,
    )
    .join('; ');
}
