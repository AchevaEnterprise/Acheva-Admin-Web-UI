import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';

import { IIdentityAttempt, IIdentityCheck } from '../../core/models/admin.model';
import { AdminApiService } from '../../core/services/admin-api.service';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { Skeleton } from '../../shared/skeleton';
import { messageOf } from '../logs/ticket-form-dialog';
import { dayTime, kindLabel, statusLabel, whyHere } from './identity-labels';

// ─── Reject dialog ────────────────────────────────────────────────────────────

/** Why an ID is rejected: the person reads these words on their next sign-in. */
@Component({
  selector: 'app-reject-identity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <!-- [formGroup] is what makes (ngSubmit) fire; without it the page reloads. -->
    <form class="adm-dialog" [formGroup]="form" (ngSubmit)="save()">
      <h2>Reject {{ data.fullName }}'s ID</h2>
      <p>
        They get three new photo tries, with your reason shown above them, and an email
        saying so. Their portal stays closed until an ID is confirmed.
      </p>
      <label class="adm-field">
        <span class="adm-field__label">Reason</span>
        <textarea
          class="adm-input adm-textarea"
          rows="3"
          maxlength="300"
          placeholder="e.g. The name on this card is not yours."
          formControlName="reason"
          data-testid="identity-reject-reason"
        ></textarea>
      </label>
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button
          type="submit"
          class="adm-btn"
          [disabled]="form.invalid"
          data-testid="identity-reject-confirm"
        >
          Reject
        </button>
      </div>
    </form>
  `,
})
export class RejectIdentityDialog {
  readonly ref = inject(MatDialogRef<RejectIdentityDialog, string>);
  readonly data = inject<IIdentityCheck>(MAT_DIALOG_DATA);
  readonly form = new FormGroup({
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(5)],
    }),
  });

  save(): void {
    if (this.form.invalid) return;
    this.ref.close(this.form.getRawValue().reason.trim());
  }
}

// ─── One check ────────────────────────────────────────────────────────────────

/**
 * One person's ID check: who they are on the record, each photo they sent
 * with what the photo check found, and Confirm / Reject while it waits.
 */
@Component({
  selector: 'app-identity-check-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Skeleton],
  template: `
    <p class="adm-back m-0 mb-3 acva-para-1">
      <a routerLink="/identity-checks" class="text-neutral-500">← All ID checks</a>
    </p>

    @if (loading() && !check()) {
      <section class="adm-card">
        <app-skeleton width="30%" height="1.25rem" />
        <app-skeleton width="70%" height="1rem" class="mt-3" />
        <app-skeleton width="100%" height="12rem" class="mt-4" />
      </section>
    } @else if (check(); as c) {
      <div class="adm-page-head adm-page-head--record">
        <div>
          <p class="acva-para-1 text-neutral-500 m-0">{{ kind(c.kind) }} · ID check</p>
          <h2 class="acva-heading-5 fw-500 m-0" data-testid="identity-detail-name">{{ c.fullName }}</h2>
        </div>
        <span
          class="adm-chip"
          data-testid="identity-detail-status"
          [class.adm-chip--brand]="c.status === 'PENDING_REVIEW'"
          [class.adm-chip--tint]="c.status === 'VERIFIED'"
          [class.adm-chip--muted]="c.status === 'REJECTED'"
        >
          {{ label(c) }}
        </span>
      </div>

      <div class="icd">
        <div class="icd__main">
          <section class="adm-card">
            <h3 class="adm-section-title">On the record</h3>
            <dl class="adm-dl">
              <dt>Name</dt>
              <dd>{{ c.fullName }}</dd>
              <dt>Registration number</dt>
              <dd>{{ c.registrationNumber ?? '—' }}</dd>
              <dt>University</dt>
              <dd>{{ c.school?.name ?? '—' }}</dd>
              <dt>Email</dt>
              <dd>{{ c.email ?? '—' }}</dd>
            </dl>
            <p class="icd__hint">
              The ID must be theirs and carry at least two of these names. A school or staff
              ID card does not count.
            </p>
          </section>

          <section class="adm-card mt-4">
            <h3 class="adm-section-title">Photos sent ({{ c.attempts.length }})</h3>
            @if (c.attempts.length === 0) {
              <p class="icd__muted m-0">No photo yet: they asked for a person before trying.</p>
            }
            @for (attempt of c.attempts; track attempt.index) {
              <article class="icd__photo" [attr.data-testid]="'identity-attempt-' + attempt.index">
                <header class="icd__photo-head">
                  <span class="fw-500">Photo {{ attempt.index + 1 }}</span>
                  <span class="icd__muted">{{ when(attempt.at) }}</span>
                  <span
                    class="adm-chip"
                    [class.adm-chip--tint]="attempt.passed"
                    [class.adm-chip--outline]="!attempt.passed"
                  >
                    {{ attempt.passed ? 'Text matched' : 'Text did not match' }}
                  </span>
                </header>
                <dl class="adm-dl">
                  <dt>Looked like</dt>
                  <dd>{{ attempt.documentLabel ?? 'No identity document recognised' }}</dd>
                  <dt>Names found</dt>
                  <dd>{{ attempt.matchedNames.length ? attempt.matchedNames.join(', ') : 'None' }}</dd>
                </dl>
                @if (attempt.reasons.length) {
                  <ul class="icd__reasons">
                    @for (reason of attempt.reasons; track $index) {
                      <li>{{ reason }}</li>
                    }
                  </ul>
                }
                @if (attempt.hasImage) {
                  @if (images()[attempt.index]; as src) {
                    <img
                      class="icd__img"
                      [src]="src"
                      [alt]="photoAlt(attempt, c)"
                      data-testid="identity-photo"
                    />
                  } @else if (imageFailed()[attempt.index]) {
                    <p class="icd__muted m-0">This photo could not be loaded.</p>
                  } @else {
                    <app-skeleton width="100%" height="10rem" />
                  }
                } @else {
                  <p class="icd__muted m-0">
                    Photo unavailable. Photos are deleted after a decision.
                  </p>
                }
              </article>
            }
          </section>
        </div>

        <aside class="adm-card icd__side">
          @if (c.status === 'PENDING_REVIEW') {
            <h3 class="adm-section-title">Decide</h3>
            <p class="icd__muted">{{ why(c) }}, {{ when(c.reviewRequestedAt) }}.</p>
            <p class="icd__muted">
              A text match does not establish authenticity. Verify the original ID in person
              or through the issuing authority before confirming.
            </p>
            <label class="adm-field">
              <span class="adm-field__label">Independent verification method</span>
              <select class="adm-input" [value]="source() ?? ''" (change)="setSource($event)">
                <option value="">Choose a method</option>
                <option value="ISSUER_VERIFICATION">Issuing authority verification</option>
                <option value="IN_PERSON_ORIGINAL">Original ID inspected in person</option>
              </select>
            </label>
            <label class="icd__muted">
              <input type="checkbox" [checked]="attested()" (change)="setAttested($event)" />
              I independently verified this person's identity using the method above.
            </label>
            <div class="icd__actions">
              <button
                type="button"
                class="adm-btn"
                [disabled]="busy() || !source() || !attested()"
                data-testid="identity-approve"
                (click)="approve(c)"
              >
                Confirm it's them
              </button>
              <button
                type="button"
                class="adm-btn adm-btn--outline"
                [disabled]="busy()"
                data-testid="identity-reject"
                (click)="reject(c)"
              >
                Reject
              </button>
            </div>
          } @else {
            <h3 class="adm-section-title">Outcome</h3>
            <dl class="adm-dl">
              <dt>Status</dt>
              <dd>{{ label(c) }}</dd>
              <dt>Decided</dt>
              <dd>{{ when(c.decidedAt) }}</dd>
              @if (c.verificationSource) {
                <dt>Verification method</dt>
                <dd>{{ c.verificationSource === 'ISSUER_VERIFICATION' ? 'Issuing authority' : 'Original ID inspected in person' }}</dd>
              }
              @if (c.decisionReason) {
                <dt>Reason given</dt>
                <dd data-testid="identity-detail-reason">{{ c.decisionReason }}</dd>
              }
            </dl>
          }
        </aside>
      </div>
    } @else {
      <p class="adm-empty">This ID check could not be found.</p>
    }
  `,
  styles: `
    .icd {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 300px;
      gap: 24px;
      align-items: start;
    }
    @media (max-width: 1100px) {
      .icd { grid-template-columns: 1fr; }
      .icd__side { order: -1; }
    }
    .icd__hint, .icd__muted { color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .icd__hint { margin: 12px 0 0; }
    .icd__photo { padding: 16px 0; border-top: 1px solid #f3f4f6; }
    .icd__photo:first-of-type { border-top: none; padding-top: 0; }
    .icd__photo-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin-bottom: 12px;
      font-size: 0.875rem;
    }
    .icd__reasons {
      margin: 12px 0;
      padding-left: 18px;
      color: #374151;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .icd__img {
      display: block;
      max-width: 100%;
      max-height: 480px;
      margin-top: 12px;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      object-fit: contain;
      background: #f9fafb;
    }
    .icd__actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .icd__actions .adm-btn { min-height: 44px; }
  `,
})
export class IdentityCheckDetail {
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly check = signal<IIdentityCheck | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  /** Object URLs for each kept photo, by attempt index. */
  readonly images = signal<Record<number, string>>({});
  readonly imageFailed = signal<Record<number, boolean>>({});
  private urls: string[] = [];

  readonly kind = kindLabel;
  readonly label = statusLabel;
  readonly why = whyHere;
  readonly when = dayTime;
  readonly source = signal<'ISSUER_VERIFICATION' | 'IN_PERSON_ORIGINAL' | null>(null);
  readonly attested = signal(false);

  setSource(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.source.set(value === 'ISSUER_VERIFICATION' || value === 'IN_PERSON_ORIGINAL' ? value : null);
    this.attested.set(false);
  }

  setAttested(event: Event): void {
    this.attested.set((event.target as HTMLInputElement).checked);
  }

  constructor() {
    keepFresh(() => this.lookAgain());
    this.destroyRef.onDestroy(() => this.dropImages());
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id');
      if (id) this.load(id);
    });
  }

  photoAlt(attempt: IIdentityAttempt, c: IIdentityCheck): string {
    return `Photo ${attempt.index + 1} of ${c.fullName}'s ID`;
  }

  approve(c: IIdentityCheck): void {
    const verificationSource = this.source();
    if (!verificationSource || !this.attested()) return;
    const data: IConfirmData = {
      title: `Confirm ${c.fullName}?`,
      message:
        'Confirm only after independently verifying the original ID. Their portal opens at once and they are emailed.',
      confirmLabel: "Confirm it's them",
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((yes) => {
        if (yes) this.decide(c, { decision: 'APPROVE', verificationSource }, `${c.fullName} is confirmed.`);
      });
  }

  reject(c: IIdentityCheck): void {
    this.dialog
      .open(RejectIdentityDialog, { data: c, width: '520px', maxWidth: '92vw' })
      .afterClosed()
      .subscribe((reason?: string) => {
        if (reason) this.decide(c, { decision: 'REJECT', reason }, `${c.fullName}'s ID was rejected.`);
      });
  }

  private decide(
    c: IIdentityCheck,
    body: { decision: 'APPROVE' | 'REJECT'; reason?: string; verificationSource?: 'ISSUER_VERIFICATION' | 'IN_PERSON_ORIGINAL' },
    done: string,
  ): void {
    this.busy.set(true);
    this.api
      .decideIdentityCheck(c.id, body)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (resp) => {
          this.toast.success(done);
          this.dropImages();
          this.check.set(resp.data);
        },
        error: (err) => {
          this.toast.error(messageOf(err, 'Could not save the decision.'));
          // Another admin may have decided it: show what stands now.
          this.load(c.id);
        },
      });
  }

  /**
   * Shown afresh only when it was decided, or another photo came, since it
   * opened: the photos and the answers being chosen stay as they are.
   */
  private lookAgain(): void {
    const shown = this.check();
    if (!shown || this.loading() || this.busy()) return;
    this.api
      .identityCheck(shown.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ data }) => {
          if (this.check() !== shown || this.busy()) return;
          if (data.status !== shown.status || data.attempts.length !== shown.attempts.length) {
            this.load(shown.id);
          }
        },
        error: () => undefined,
      });
  }

  private load(id: string): void {
    this.source.set(null);
    this.attested.set(false);
    this.loading.set(true);
    this.api
      .identityCheck(id)
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (resp) => {
          this.dropImages();
          this.check.set(resp.data);
          for (const attempt of resp.data.attempts) this.loadImage(id, attempt);
        },
        error: () => this.check.set(null),
      });
  }

  private loadImage(id: string, attempt: IIdentityAttempt): void {
    if (!attempt.hasImage) return;
    this.api
      .identityCheckImage(id, attempt.index)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          this.urls.push(url);
          this.images.update((all) => ({ ...all, [attempt.index]: url }));
        },
        error: () => this.imageFailed.update((all) => ({ ...all, [attempt.index]: true })),
      });
  }

  private dropImages(): void {
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls = [];
    this.images.set({});
    this.imageFailed.set({});
  }
}
