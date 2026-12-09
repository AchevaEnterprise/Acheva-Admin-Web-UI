import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

export interface INewHolderData {
  /** "Head of Department, Mathematics" · "DVC, FUTO". */
  readonly office: string;
  /** The outgoing holder's name, or null when the account never had one. */
  readonly current: string | null;
  /** The office's address — it stays with the post. */
  readonly email: string;
  /** A Head's or Dean's account is also cut from its holder's own account. */
  readonly unlinks: boolean;
}

/** What the admin confirmed: an optional note kept with the outgoing term. */
export interface INewHolderResult {
  readonly note: string | null;
}

/**
 * Recording a new holder of an office account (2026-12-08). The account and
 * its email stay with the post; the person changes. Says exactly what will
 * happen before it happens — it signs somebody out and cannot be undone by
 * the console.
 */
@Component({
  selector: 'app-new-holder-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="adm-dialog adm-dialog--wide">
      <h2>Record a new holder</h2>
      <p>{{ data.office }} · {{ data.email }}</p>

      <ul class="nh-list">
        <li>
          @if (data.current) {
            <span class="fw-500">{{ data.current }}</span> is kept on record as the holder until
            today. Results and documents they signed keep their name.
          } @else {
            The office's record so far is closed today. Anything signed before stays as it was.
          }
        </li>
        <li>
          Whoever is signed in to this account is signed out now{{
            data.unlinks ? ', and the account is unlinked from their own lecturer account' : ''
          }}.
        </li>
        <li>
          The next sign-in with <span class="fw-500">{{ data.email }}</span> must give the new
          holder's titles, name and a new password before anything opens.
        </li>
        <li>We email {{ data.email }} to say so.</li>
      </ul>

      <label>
        Note (optional)
        <textarea
          class="adm-input adm-textarea"
          maxlength="300"
          placeholder="e.g. Appointed by Senate, 1 December 2026"
          [value]="note()"
          (input)="note.set($any($event.target).value)"
        ></textarea>
      </label>

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">
          Cancel
        </button>
        <button type="button" class="adm-btn" (click)="confirm()">Record new holder</button>
      </div>
    </div>
  `,
  styles: `
    .nh-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 12px 0 0;
      padding-left: 18px;
      color: #374151;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
  `,
})
export class NewHolderDialog {
  readonly ref = inject(MatDialogRef<NewHolderDialog, INewHolderResult>);
  readonly data = inject<INewHolderData>(MAT_DIALOG_DATA);
  readonly note = signal('');

  confirm(): void {
    this.ref.close({ note: this.note().trim() || null });
  }
}
