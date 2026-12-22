import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { finalize } from 'rxjs';

import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { CloseUniversityDialog, ICloseData, IReleaseData, ReleaseUniversityDialog } from './partner-dialogs';
import { day, messageOf } from './partner-rules';
import { IAssignableUniversity, IPartnerDetail, IPartnerUniversity } from './partners.model';
import { PartnersApiService } from './partners-api.service';

/**
 * The universities a partner holds. Acheva gives it one of its own, moves
 * one back, or exports one's data and closes it (white-label §9). On
 * Acheva's own page a closed university can be reopened.
 */
@Component({
  selector: 'app-partner-universities',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatFormFieldModule, MatSelectModule],
  template: `
    <section class="adm-card" data-testid="partner-universities">
      <h3 class="adm-section-title">Universities ({{ partner().universities.length }})</h3>

      @if (!partner().universities.length) {
        <p class="pu__muted m-0">None yet. Give {{ partner().brandName }} one of Acheva's own below.</p>
      } @else {
        <div class="pu__wrap">
          <table class="adm-table">
            <thead>
              <tr>
                <th>University</th>
                <th>Students</th>
                <th>Staff</th>
                <th>Features on</th>
                @if (!partner().isDefault) {
                  <th>Joined</th>
                  <th><span class="pu__sr">Actions</span></th>
                } @else if (anyClosed()) {
                  <th><span class="pu__sr">Actions</span></th>
                }
              </tr>
            </thead>
            <tbody>
              @for (university of partner().universities; track university.id) {
                <tr [attr.data-testid]="'university-' + university.id">
                  <td>
                    {{ university.name }}
                    @if (university.acronym || !university.isActive) {
                      <span class="adm-cell-sub">
                        {{ university.acronym }}{{ university.acronym && !university.isActive ? ' · ' : '' }}{{ university.isActive ? '' : university.closed ? 'Closed: its data was exported' : 'Switched off' }}
                      </span>
                    }
                  </td>
                  <td data-label="Students">{{ university.students }}</td>
                  <td data-label="Staff">{{ university.staff }}</td>
                  <td data-label="Features on">
                    {{ university.features.length }} of {{ partner().features.allowed.length }}
                    @if (university.chosen === null && !partner().isDefault) {
                      <span class="adm-cell-sub">Not chosen yet: everything allowed is on</span>
                    }
                  </td>
                  @if (!partner().isDefault) {
                    <td data-label="Joined">{{ date(university.joinedAt) }}</td>
                    <td class="adm-row-actions">
                      <button
                        type="button"
                        class="adm-link-btn"
                        [disabled]="busy()"
                        [attr.data-testid]="'release-' + university.id"
                        (click)="release(university)"
                      >
                        Move to Acheva
                      </button>
                      <button
                        type="button"
                        class="adm-link-btn pu__danger"
                        [disabled]="busy()"
                        [attr.data-testid]="'close-' + university.id"
                        (click)="close(university)"
                      >
                        Close…
                      </button>
                    </td>
                  } @else if (anyClosed()) {
                    <td class="adm-row-actions">
                      @if (university.closed) {
                        <button
                          type="button"
                          class="adm-link-btn"
                          [disabled]="busy()"
                          [attr.data-testid]="'reopen-' + university.id"
                          (click)="reopen(university)"
                        >
                          Reopen…
                        </button>
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (partner().isDefault) {
        <p class="pu__muted pu__foot">
          Every university not given to a partner is Acheva's own. Give one to a partner from that
          partner's page.
        </p>
      } @else if (partner().status === 'SUSPENDED') {
        <p class="pu__muted pu__foot">Lift the suspension before giving {{ partner().brandName }} another university.</p>
      } @else {
        <form class="pu__give" (submit)="$event.preventDefault(); assign()">
          <div class="adm-field pu__field">
            <span class="adm-field__label" id="pu-give-label">Give a university</span>
            <mat-form-field appearance="outline" class="adm-mat">
              <mat-select
                aria-labelledby="pu-give-label"
                placeholder="{{ assignable().length ? 'Choose one of Acheva’s own' : 'None left: every university has a partner' }}"
                [value]="picked()"
                [disabled]="!assignable().length || busy()"
                (selectionChange)="picked.set($event.value)"
                data-testid="assign-pick"
              >
                @for (school of assignable(); track school.id) {
                  <mat-option [value]="school.id">
                    {{ school.name }}{{ school.acronym ? ' (' + school.acronym + ')' : '' }}{{ school.isActive ? '' : ' · switched off' }}
                  </mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>
          <button type="submit" class="adm-btn" [disabled]="!picked() || busy()" data-testid="assign-give">
            Give to {{ partner().brandName }}
          </button>
        </form>
        <p class="pu__muted pu__foot">
          Its people see no change today. {{ partner().brandName }}'s team then chooses its features,
          within what you allow.
        </p>
      }
    </section>
  `,
  styles: `
    .pu__muted { color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .pu__foot { margin: 12px 0 0; }
    .pu__wrap { overflow-x: auto; }
    .pu__give { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; margin-top: 16px; }
    .pu__field { flex: 1 1 280px; margin-bottom: 0; }
    .pu__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .adm-row-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .pu__danger { border-color: #b91c1c; color: #b91c1c; }
  `,
})
export class PartnerUniversities {
  private readonly api = inject(PartnersApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  readonly partner = input.required<IPartnerDetail>();
  readonly changed = output<IPartnerDetail>();
  /** Something changed that the partner's answer does not carry: read it again. */
  readonly reload = output<void>();

  readonly assignable = signal<IAssignableUniversity[]>([]);
  readonly picked = signal<string | null>(null);
  readonly busy = signal(false);
  readonly date = day;

  private readonly partnerId = computed(() => this.partner().id);
  private readonly isDefault = computed(() => this.partner().isDefault);
  readonly anyClosed = computed(() => this.partner().universities.some((university) => university.closed));

  constructor() {
    // Read again each time the partner changes: a university given here
    // leaves the list, and one moved back returns to it.
    effect(() => {
      this.partner();
      if (!this.isDefault()) this.loadAssignable();
    });
  }

  assign(): void {
    const schoolId = this.picked();
    if (!schoolId || this.busy()) return;
    const school = this.assignable().find((each) => each.id === schoolId);
    this.busy.set(true);
    this.api
      .assignUniversity(this.partnerId(), schoolId)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (resp) => {
          this.picked.set(null);
          this.toast.success(`${school?.name ?? 'The university'} now belongs to ${this.partner().brandName}.`);
          this.changed.emit(resp.data);
        },
        error: (err) => this.toast.error(messageOf(err, 'The university could not be given.')),
      });
  }

  release(university: IPartnerUniversity): void {
    const data: IReleaseData = { partner: this.partner().brandName, university: university.name };
    this.dialog
      .open(ReleaseUniversityDialog, { data, width: '520px', maxWidth: '92vw' })
      .afterClosed()
      .subscribe((yes?: boolean) => {
        if (!yes) return;
        this.busy.set(true);
        this.api
          .releaseUniversity(this.partnerId(), university.id)
          .pipe(finalize(() => this.busy.set(false)))
          .subscribe({
            next: (resp) => {
              this.toast.success(`${university.name} is Acheva's own again.`);
              this.changed.emit(resp.data);
            },
            error: (err) => this.toast.error(messageOf(err, 'The university could not be moved.')),
          });
      });
  }

  /** Export its data, then close it: everyone there is signed out. */
  close(university: IPartnerUniversity): void {
    const people = `${university.students === 1 ? '1 student' : `${university.students} students`} and ${
      university.staff === 1 ? '1 member of staff' : `${university.staff} staff`
    }`;
    const data: ICloseData = { partner: this.partner().brandName, university: university.name, people };
    this.dialog
      .open(CloseUniversityDialog, { data, width: '520px', maxWidth: '92vw' })
      .afterClosed()
      .subscribe((reason?: string) => {
        if (!reason) return;
        this.busy.set(true);
        this.api
          .closeUniversity(this.partnerId(), university.id, reason)
          .pipe(finalize(() => this.busy.set(false)))
          .subscribe({
            next: (resp) => {
              this.toast.success(`${university.name} is closed. Its data is being exported.`);
              this.changed.emit(resp.data);
            },
            error: (err) => this.toast.error(messageOf(err, 'The university could not be closed.')),
          });
      });
  }

  /** Open a closed university again, served by Acheva. */
  reopen(university: IPartnerUniversity): void {
    const data: IConfirmData = {
      title: `Reopen ${university.name}?`,
      message: 'It opens again at once, served by Acheva: its students and staff can sign in again. Its export is kept.',
      confirmLabel: 'Reopen',
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((yes?: boolean) => {
        if (!yes) return;
        this.busy.set(true);
        this.api
          .reopenUniversity(university.id)
          .pipe(finalize(() => this.busy.set(false)))
          .subscribe({
            next: () => {
              this.toast.success(`${university.name} is open again.`);
              this.reload.emit();
            },
            error: (err) => this.toast.error(messageOf(err, 'The university could not be reopened.')),
          });
      });
  }

  private loadAssignable(): void {
    this.api
      .assignable()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resp) => {
          const rows = resp.data ?? [];
          this.assignable.set(rows);
          if (this.picked() && !rows.some((row) => row.id === this.picked())) this.picked.set(null);
        },
        error: () => this.assignable.set([]),
      });
  }
}
