import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';

import { emailDomainsProblem, parseDomains, serialPrefixProblem } from './partner-rules';
import { IPartnerDetail, IPartnerUniversity, IUniversityDecision, IUpdatePartner, UniversityOutcome } from './partners.model';

// ─── Suspend ──────────────────────────────────────────────────────────────────

export interface ISuspendResult {
  readonly reason: string;
  readonly universities: IUniversityDecision[];
}

/**
 * Suspending a partner (white-label §9, 2026-12-21): a reason its team reads
 * when the console refuses them, and a decision for EVERY university it
 * holds, so none is left running with nobody looking after it. Nothing is
 * chosen for the admin: each university needs its own click.
 */
@Component({
  selector: 'app-suspend-partner-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatRadioModule],
  template: `
    <form class="adm-dialog" [formGroup]="form" (ngSubmit)="save()" data-testid="partner-suspend-form">
      <h2>Suspend {{ data.name }}?</h2>
      <p>
        Its whole team is signed out on their next click and cannot sign in again until you lift
        it, and its addresses show Acheva's brand.
      </p>
      @if (universities.length) {
        <fieldset class="adm-choice psd__set" data-testid="partner-suspend-universities">
          <legend>Each of its universities</legend>
          <p class="psd__hint psd__lead">
            Choose what happens to each one first: none is left running with nobody looking after it.
          </p>
          @for (university of universities; track university.id) {
            <div class="psd__uni" [attr.data-testid]="'suspend-decision-' + university.id">
              <span class="psd__name" [id]="'psd-name-' + university.id">{{ university.name }}</span>
              <mat-radio-group
                [attr.aria-labelledby]="'psd-name-' + university.id"
                [value]="outcomes()[university.id]"
                (change)="decide(university.id, $event.value)"
              >
                <label class="adm-choice__opt">
                  <mat-radio-button value="MOVE_TO_ACHEVA" [attr.data-testid]="'suspend-move-' + university.id"></mat-radio-button>
                  <span>
                    <span class="adm-choice__title">Move to Acheva</span>
                    <span class="adm-choice__hint">It stays open, served by Acheva, with everything Acheva's own universities have.</span>
                  </span>
                </label>
                <label class="adm-choice__opt">
                  <mat-radio-button value="EXPORT_AND_CLOSE" [attr.data-testid]="'suspend-close-' + university.id"></mat-radio-button>
                  <span>
                    <span class="adm-choice__title">Export its data and close it</span>
                    <span class="adm-choice__hint">
                      Its records are packed for you to download, then its {{ people(university) }} can no longer sign in.
                    </span>
                  </span>
                </label>
              </mat-radio-group>
            </div>
          }
        </fieldset>
      }
      <label>
        Reason
        <textarea
          class="adm-input adm-textarea"
          rows="3"
          maxlength="1000"
          formControlName="reason"
          placeholder="e.g. The November invoice is unpaid."
          data-testid="partner-suspend-reason"
        ></textarea>
        <span class="psd__hint">Their team reads this when the console refuses them.</span>
      </label>
      @if (summary(); as line) {
        <p class="psd__summary" data-testid="partner-suspend-summary">{{ line }}</p>
      }
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn adm-btn--danger" [disabled]="!ready()" data-testid="partner-suspend-confirm">
          {{ confirmLabel() }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .psd__hint { font-size: 0.75rem; font-weight: 400; color: #6b7280; line-height: 1.45; }
    .psd__lead { margin: 0 0 8px; }
    .psd__set { display: flex; flex-direction: column; gap: 12px; }
    .psd__uni { padding: 12px; border: 1px solid #e5e7eb; border-radius: 8px; }
    .psd__name { display: block; margin-bottom: 4px; font-size: 0.875rem; font-weight: 500; color: #111827; }
    .psd__summary {
      margin: 0;
      padding: 8px 12px;
      border-radius: 8px;
      background: #eef6ff;
      color: #1f2937;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
  `,
})
export class SuspendPartnerDialog {
  readonly ref = inject(MatDialogRef<SuspendPartnerDialog, ISuspendResult>);
  readonly data = inject<IPartnerDetail>(MAT_DIALOG_DATA);
  /** What it holds now; a university already closed is not its any more. */
  readonly universities = this.data.universities.filter((university) => !university.closed);
  readonly outcomes = signal<Readonly<Record<string, UniversityOutcome>>>({});
  readonly form = new FormGroup({
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(5), Validators.pattern(/\S[\s\S]{3,}\S/)],
    }),
  });
  private readonly status = toSignal(this.form.statusChanges, { initialValue: this.form.status });

  private readonly closing = computed(
    () => this.universities.filter((university) => this.outcomes()[university.id] === 'EXPORT_AND_CLOSE').length,
  );
  private readonly decided = computed(() => this.universities.every((university) => !!this.outcomes()[university.id]));
  readonly ready = computed(() => this.status() === 'VALID' && this.decided());

  readonly confirmLabel = computed(() => {
    const closing = this.closing();
    if (!closing) return 'Suspend';
    return `Suspend and close ${closing === 1 ? '1 university' : `${closing} universities`}`;
  });

  /** What the click will do, once every university is decided. */
  readonly summary = computed(() => {
    if (!this.universities.length || !this.decided()) return null;
    const closing = this.closing();
    const moving = this.universities.length - closing;
    const move = moving === 1 ? '1 university moves to Acheva and stays open' : `${moving} universities move to Acheva and stay open`;
    if (!closing) return `${move}.`;
    const close =
      moving > 0
        ? closing === 1
          ? '1 is exported and closed'
          : `${closing} are exported and closed`
        : closing === 1
          ? '1 university is exported and closed'
          : `${closing} universities are exported and closed`;
    const after = closing === 1 ? 'Nobody there can sign in until you reopen it.' : 'Nobody there can sign in until you reopen them.';
    return moving > 0 ? `${move}; ${close}. ${after}` : `${close}. ${after}`;
  });

  people(university: IPartnerUniversity): string {
    const students = university.students === 1 ? '1 student' : `${university.students} students`;
    const staff = university.staff === 1 ? '1 member of staff' : `${university.staff} staff`;
    return `${students} and ${staff}`;
  }

  decide(schoolId: string, outcome: UniversityOutcome): void {
    this.outcomes.update((all) => ({ ...all, [schoolId]: outcome }));
  }

  save(): void {
    if (!this.ready()) return;
    this.ref.close({
      reason: this.form.getRawValue().reason.trim(),
      universities: this.universities.map((university) => ({ schoolId: university.id, outcome: this.outcomes()[university.id] })),
    });
  }
}

// ─── Close a university ───────────────────────────────────────────────────────

export interface ICloseData {
  readonly partner: string;
  readonly university: string;
  readonly people: string;
}

/**
 * Exporting a university's data and closing it: said plainly, a reason kept
 * with the closure, then confirmed by typing its name.
 */
@Component({
  selector: 'app-close-university-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <form class="adm-dialog" [formGroup]="form" (ngSubmit)="save()" data-testid="close-university-form">
      <h2>Close {{ data.university }}?</h2>
      <p>
        Its data is packed into a ZIP you download from this page. Then it is switched off: its
        {{ data.people }} are signed out at once and cannot sign in, and {{ data.partner }} no longer
        holds it. You can reopen it later, served by Acheva.
      </p>
      <label>
        Reason
        <textarea
          class="adm-input adm-textarea"
          rows="2"
          maxlength="1000"
          formControlName="reason"
          placeholder="e.g. The partner's contract ended."
          data-testid="close-university-reason"
        ></textarea>
        <span class="psd__hint">Kept with the closure and shown on {{ data.partner }}'s Activity page.</span>
      </label>
      <label>
        Type the university's name to confirm
        <input class="adm-input" formControlName="name" autocomplete="off" data-testid="close-university-name" />
      </label>
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn adm-btn--danger" [disabled]="!ready()" data-testid="close-university-confirm">
          Export and close
        </button>
      </div>
    </form>
  `,
  styles: `.psd__hint { font-size: 0.75rem; font-weight: 400; color: #6b7280; line-height: 1.45; }`,
})
export class CloseUniversityDialog {
  readonly ref = inject(MatDialogRef<CloseUniversityDialog, string>);
  readonly data = inject<ICloseData>(MAT_DIALOG_DATA);
  readonly form = new FormGroup({
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(5), Validators.pattern(/\S[\s\S]{3,}\S/)],
    }),
    name: new FormControl('', { nonNullable: true }),
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  private readonly status = toSignal(this.form.statusChanges, { initialValue: this.form.status });
  readonly ready = computed(
    () =>
      this.status() === 'VALID' &&
      sameName(this.value().name ?? '', this.data.university),
  );

  save(): void {
    if (!this.ready()) return;
    this.ref.close(this.form.getRawValue().reason.trim());
  }
}

const sameName = (typed: string, name: string): boolean =>
  typed.trim().toLowerCase().replace(/\s+/g, ' ') === name.trim().toLowerCase().replace(/\s+/g, ' ');

// ─── Edit details ─────────────────────────────────────────────────────────────

/** The partner's business name, serial prefix, team email domains and Acheva's note. */
@Component({
  selector: 'app-edit-partner-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <form class="adm-dialog adm-dialog--wide" [formGroup]="form" (ngSubmit)="save()" data-testid="partner-edit-form">
      <h2>Edit {{ data.name }}</h2>
      <p>What you change is on the partner's Activity page, except your note.</p>

      <label>
        Business name
        <input class="adm-input" formControlName="name" maxlength="120" data-testid="pe-name" />
      </label>

      @if (!data.isDefault) {
      <label>
        Serial prefix
        <input
          class="adm-input pe__prefix"
          formControlName="serialPrefix"
          maxlength="3"
          autocapitalize="characters"
          spellcheck="false"
          data-testid="pe-prefix"
        />
        @if (prefixError(); as problem) {
          <span class="pe__problem">{{ problem }}</span>
        } @else {
          <span class="pe__hint">New serials start with it. Documents already issued keep theirs.</span>
        }
      </label>

      <label>
        Team email domains <small class="pe__opt">optional</small>
        <input
          class="adm-input"
          formControlName="teamEmailDomains"
          maxlength="500"
          autocapitalize="off"
          spellcheck="false"
          data-testid="pe-domains"
        />
        @if (domainsError(); as problem) {
          <span class="pe__problem">{{ problem }}</span>
        } @else {
          <span class="pe__hint">
            New invites must be on these. People already on the team keep their accounts. Blank: any address.
          </span>
        }
      </label>
      }

      <label>
        Acheva's note <small class="pe__opt">only Acheva sees it</small>
        <textarea class="adm-input adm-textarea" formControlName="achevaNote" maxlength="1000" rows="3" data-testid="pe-note"></textarea>
      </label>

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn" [disabled]="!ready()" data-testid="pe-save">Save</button>
      </div>
    </form>
  `,
  styles: `
    .pe__opt { font-weight: 400; color: #6b7280; }
    .pe__hint { font-size: 0.75rem; font-weight: 400; line-height: 1.45; color: #6b7280; }
    .pe__problem { font-size: 0.75rem; font-weight: 400; line-height: 1.45; color: #b91c1c; }
    .pe__prefix { text-transform: uppercase; letter-spacing: 0.08em; }
  `,
})
export class EditPartnerDialog {
  readonly ref = inject(MatDialogRef<EditPartnerDialog, IUpdatePartner>);
  readonly data = inject<IPartnerDetail>(MAT_DIALOG_DATA);

  readonly form = new FormGroup({
    name: new FormControl(this.data.name, { nonNullable: true, validators: [Validators.required, Validators.minLength(2)] }),
    serialPrefix: new FormControl(this.data.serialPrefix, { nonNullable: true }),
    teamEmailDomains: new FormControl(this.data.teamEmailDomains.join(', '), { nonNullable: true }),
    achevaNote: new FormControl(this.data.achevaNote ?? '', { nonNullable: true }),
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  /** Acheva's own partner keeps ACV and has no team: only its name and note change. */
  readonly prefixError = computed(() =>
    this.data.isDefault ? null : serialPrefixProblem((this.value().serialPrefix ?? '').toUpperCase()),
  );
  readonly domainsError = computed(() =>
    this.data.isDefault ? null : emailDomainsProblem(parseDomains(this.value().teamEmailDomains ?? '')),
  );
  readonly ready = computed(
    () => (this.value().name ?? '').trim().length >= 2 && !this.prefixError() && !this.domainsError(),
  );

  /** Only what changed is sent, so the trail names only that. */
  save(): void {
    if (!this.ready()) return;
    const value = this.form.getRawValue();
    const changes: { -readonly [K in keyof IUpdatePartner]: IUpdatePartner[K] } = {};
    const name = value.name.trim();
    if (name !== this.data.name) changes.name = name;
    if (!this.data.isDefault) {
      const prefix = value.serialPrefix.trim().toUpperCase();
      if (prefix !== this.data.serialPrefix) changes.serialPrefix = prefix;
      const domains = parseDomains(value.teamEmailDomains);
      if (domains.join() !== this.data.teamEmailDomains.join()) changes.teamEmailDomains = domains;
    }
    const note = value.achevaNote.trim();
    if (note !== (this.data.achevaNote ?? '')) changes.achevaNote = note;
    this.ref.close(changes);
  }
}

// ─── Release a university ─────────────────────────────────────────────────────

export interface IReleaseData {
  readonly partner: string;
  readonly university: string;
}

/** Moving a university back to Acheva: said plainly, then confirmed by name. */
@Component({
  selector: 'app-release-university-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="adm-dialog">
      <h2>Move {{ data.university }} back to Acheva?</h2>
      <p>
        {{ data.partner }} stops seeing it in their console, and the features they chose for it are
        cleared: it has everything Acheva's own universities have. Its students and staff notice
        nothing else today.
      </p>
      <label>
        Type the university's name to confirm
        <input
          class="adm-input"
          [value]="typed()"
          (input)="typed.set($any($event.target).value)"
          autocomplete="off"
          data-testid="release-confirm-name"
        />
      </label>
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close(false)">Cancel</button>
        <button
          type="button"
          class="adm-btn adm-btn--danger"
          [disabled]="!matches()"
          (click)="ref.close(true)"
          data-testid="release-confirm"
        >
          Move to Acheva
        </button>
      </div>
    </div>
  `,
})
export class ReleaseUniversityDialog {
  readonly ref = inject(MatDialogRef<ReleaseUniversityDialog, boolean>);
  readonly data = inject<IReleaseData>(MAT_DIALOG_DATA);
  readonly typed = signal('');
  readonly matches = computed(() => sameName(this.typed(), this.data.university));
}
