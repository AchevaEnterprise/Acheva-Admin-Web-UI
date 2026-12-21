import { IIdentityCheckRow, IdentityCheckStatus } from '../../core/models/admin.model';

export const STATUS_TABS: readonly { status: IdentityCheckStatus; label: string }[] = [
  { status: 'PENDING_REVIEW', label: 'Waiting' },
  { status: 'VERIFIED', label: 'Confirmed' },
  { status: 'REJECTED', label: 'Rejected' },
];

export function statusLabel(row: Pick<IIdentityCheckRow, 'status' | 'method'>): string {
  switch (row.status) {
    case 'PENDING_REVIEW':
      return 'Waiting on Acheva';
    case 'VERIFIED':
      return row.method === 'AUTOMATIC' ? 'Confirmed by the photo check' : 'Confirmed by Acheva';
    case 'REJECTED':
      return 'Rejected';
    default:
      return 'Still trying';
  }
}

export function kindLabel(kind: IIdentityCheckRow['kind']): string {
  return kind === 'ALUMNUS' ? 'Alumnus' : 'Student';
}

/** Why it reached Acheva: they asked, or the three photo tries ran out. */
export function whyHere(row: Pick<IIdentityCheckRow, 'reviewAskedFor' | 'attemptCount'>): string {
  if (row.reviewAskedFor) return 'Asked for a person to check';
  return `After ${row.attemptCount} photo${row.attemptCount === 1 ? '' : 's'} the check could not confirm`;
}

/** "21/12/2026, 14:05": day first, as everywhere in the console. */
export function dayTime(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
