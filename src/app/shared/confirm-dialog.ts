import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { filter, Observable } from 'rxjs';

export interface IConfirmData {
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
}

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="adm-dialog">
      <h2>{{ data.title }}</h2>
      <p>{{ data.message }}</p>
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close(false)">
          Cancel
        </button>
        <button
          type="button"
          class="adm-btn"
          [class.adm-btn--danger]="data.destructive"
          (click)="ref.close(true)"
        >
          {{ data.confirmLabel ?? 'Confirm' }}
        </button>
      </div>
    </div>
  `,
})
export class ConfirmDialog {
  readonly ref = inject(MatDialogRef<ConfirmDialog, boolean>);
  readonly data = inject<IConfirmData>(MAT_DIALOG_DATA);
}

/**
 * Asks before a change takes effect (the user, 2026-12-26: every switch and
 * status change confirms first). Emits once, and only when they confirm; on
 * a phone the dialog opens as a bottom sheet.
 */
export function confirmFirst(dialog: MatDialog, data: IConfirmData): Observable<true> {
  return dialog
    .open<ConfirmDialog, IConfirmData, boolean>(ConfirmDialog, { data, autoFocus: false })
    .afterClosed()
    .pipe(filter((confirmed): confirmed is true => confirmed === true));
}

/** The words for switching a school, faculty, department or option on or off. */
export function switchConfirm(kind: string, name: string, turningOn: boolean): IConfirmData {
  return turningOn
    ? {
        title: `Enable ${name}?`,
        message: `This ${kind} becomes available again. You can disable it at any time.`,
        confirmLabel: 'Enable',
      }
    : {
        title: `Disable ${name}?`,
        message: `This ${kind} is switched off. Nothing in it is deleted, and you can enable it again at any time.`,
        confirmLabel: 'Disable',
        destructive: true,
      };
}
