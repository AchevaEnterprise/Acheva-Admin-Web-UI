import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Subject, Subscription, debounceTime, distinctUntilChanged, finalize } from 'rxjs';
import {
  AccountStatusFilter,
  IDirectoryLecturer,
  ILecturerQuery,
  LecturerRole,
} from '../../core/models/admin.model';
import { WIDE_DIALOG } from '../../core/dialog';
import { AdminApiService } from '../../core/services/admin-api.service';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import {
  ROLE_LABELS,
  ROLE_OPTIONS,
  advisorCohort,
  holderName,
  holdsOffice,
  lecturerName,
  officesOf,
} from '../../core/people';
import { INewHolderData, INewHolderResult, NewHolderDialog } from '../../shared/new-holder-dialog';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { Pager } from '../../shared/pager';
import { PhoneFilters } from '../../shared/phone-filters';
import { IPlacement, PlacementFilter } from '../../shared/placement-filter';
import { SkeletonTable } from '../../shared/skeleton';

const PAGE_SIZE = 20;

// ─── Detail dialog ──────────────────────────────────────────────────────────

@Component({
  selector: 'app-lecturer-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  styles: `
    .nh-term {
      display: block;
      & + .nh-term { margin-top: 8px; }
    }
  `,
  template: `
    <div class="adm-dialog adm-dialog--wide">
      <h2>{{ heading() }}</h2>
      <p>{{ lecturer.email }}</p>

      <div class="adm-chip-row mt-2">
        @for (role of offices; track role) {
          <span class="adm-chip" [class.adm-chip--brand]="$first" [class.adm-chip--tint]="!$first">
            {{ roleLabels[role] }}
          </span>
        }
      </div>

      <h3 class="adm-section-title">Where they sit</h3>
      <dl class="adm-dl">
        <dt>School</dt>
        <dd>{{ lecturer.school?.name ?? '—' }}</dd>
        <dt>Faculty</dt>
        <dd>{{ lecturer.faculty?.name ?? '—' }}</dd>
        <dt>Department</dt>
        <dd>{{ lecturer.department?.name ?? '—' }}</dd>
        @if (cohort) {
          <dt>Advises</dt>
          <dd>{{ cohort }}</dd>
        }
      </dl>

      @if (isOffice) {
        <!-- The account belongs to the office; its holder changes (2026-12-08). -->
        <h3 class="adm-section-title">Office holder</h3>
        <dl class="adm-dl">
          <dt>Now</dt>
          <dd>
            @if (row().mustUpdateProfile) {
              <span class="adm-chip adm-chip--outline">Awaiting the new holder</span>
              <span class="adm-cell-sub">Their next sign-in asks for their titles, name and a new password.</span>
            } @else {
              {{ currentHolder() ?? 'No name given yet' }}
            }
          </dd>
          @if (!row().mustUpdateProfile) {
            <dt>Since</dt>
            <dd>{{ since() ? (since() | date: 'dd/MM/yyyy') : '—' }}</dd>
          }
          @if (formerHolders().length) {
            <dt>Before</dt>
            <dd>
              @for (term of formerHolders(); track term.to) {
                <span class="nh-term">
                  {{ holderName(term) ?? 'Name not recorded' }}
                  <span class="adm-cell-sub">
                    {{ term.from ? (term.from | date: 'MM/yyyy') : '—' }} to
                    {{ term.to | date: 'MM/yyyy' }}{{ term.note ? ' · ' + term.note : '' }}
                  </span>
                </span>
              }
            </dd>
          }
        </dl>
      }

      <h3 class="adm-section-title">Account</h3>
      <dl class="adm-dl">
        <dt>Status</dt>
        <dd>{{ active() ? 'Active' : 'Deactivated' }}</dd>
        <dt>Email</dt>
        <dd>{{ lecturer.emailVerified ? 'Verified' : 'Not verified yet' }}</dd>
        <dt>Joined</dt>
        <dd>{{ lecturer.createdAt ? (lecturer.createdAt | date: 'dd/MM/yyyy') : '—' }}</dd>
      </dl>

      <div class="adm-dialog__actions">
        @if (isOffice && !row().mustUpdateProfile) {
          <button
            type="button"
            class="adm-btn adm-btn--outline"
            [disabled]="saving()"
            (click)="recordNewHolder()"
          >
            Record a new holder
          </button>
        }
        <button
          type="button"
          class="adm-btn adm-btn--outline"
          [class.adm-btn--danger]="active()"
          [disabled]="saving()"
          (click)="toggleActive()"
        >
          {{ active() ? 'Deactivate account' : 'Reactivate account' }}
        </button>
        <button type="button" class="adm-btn" (click)="ref.close()">Done</button>
      </div>
    </div>
  `,
})
export class LecturerDialog {
  readonly ref = inject(MatDialogRef<LecturerDialog, boolean>);
  readonly lecturer = inject<IDirectoryLecturer>(MAT_DIALOG_DATA);
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  readonly roleLabels = ROLE_LABELS;
  readonly holderName = holderName;
  /** The row as it stands — replaced when a new holder is recorded. */
  readonly row = signal<IDirectoryLecturer>(this.lecturer);
  readonly isOffice = holdsOffice(this.lecturer);
  readonly currentHolder = computed(() => {
    const row = this.row();
    return holderName(row);
  });
  readonly since = computed(() => this.row().holderSince ?? this.row().createdAt ?? null);
  /** Newest first. */
  readonly formerHolders = computed(() => [...(this.row().formerHolders ?? [])].reverse());
  readonly name = lecturerName(this.lecturer);
  readonly heading = computed(() => lecturerName(this.row()));
  readonly offices = officesOf(this.lecturer);
  readonly cohort = advisorCohort(this.lecturer);
  readonly active = signal(this.lecturer.isActive !== false);
  readonly saving = signal(false);

  /** A new Head or Dean has taken office (2026-12-08). */
  recordNewHolder(): void {
    const row = this.row();
    const office = this.offices.includes('DEAN')
      ? `Dean${row.faculty?.name ? `, ${row.faculty.name}` : ''}`
      : `Head of Department${row.department?.name ? `, ${row.department.name}` : ''}`;
    const data: INewHolderData = {
      office,
      current: holderName(row),
      email: row.email,
      unlinks: true,
    };
    this.dialog
      .open(NewHolderDialog, { ...WIDE_DIALOG, data })
      .afterClosed()
      .subscribe((result: INewHolderResult | undefined) => {
        if (!result) return;
        this.saving.set(true);
        this.api
          .recordNewHolder(row._id, result.note)
          .pipe(finalize(() => this.saving.set(false)))
          .subscribe({
            next: (resp) => {
              if (resp.data) this.row.set({ ...row, ...resp.data });
              this.toast.success('New holder recorded. Their next sign-in asks for their details.');
            },
            error: (err) =>
              this.toast.error(err?.error?.message ?? 'Could not record the new holder.'),
          });
      });
  }

  toggleActive(): void {
    const deactivating = this.active();
    const data: IConfirmData = deactivating
      ? {
          title: `Deactivate ${this.name}?`,
          message:
            'They are signed out on their next action and cannot sign in again until reactivated. ' +
            'Nothing they have done is deleted.',
          confirmLabel: 'Deactivate',
          destructive: true,
        }
      : {
          title: `Reactivate ${this.name}?`,
          message: 'They will be able to sign in again.',
          confirmLabel: 'Reactivate',
        };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed: boolean) => {
        if (!confirmed) return;
        this.saving.set(true);
        this.api
          .setLecturerActive(this.lecturer._id, !deactivating)
          .pipe(finalize(() => this.saving.set(false)))
          .subscribe({
            next: () => {
              this.active.set(!deactivating);
              this.toast.success(deactivating ? 'Account deactivated.' : 'Account reactivated.');
            },
            error: (err) =>
              this.toast.error(err?.error?.message ?? 'Could not change the account.'),
          });
      });
  }
}

// ─── Page ───────────────────────────────────────────────────────────────────

@Component({
  selector: 'app-lecturers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, PlacementFilter, Pager, PhoneFilters, SkeletonTable, MatFormFieldModule, MatSelectModule],
  templateUrl: './lecturers.html',
})
export class Lecturers implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  readonly roleLabels = ROLE_LABELS;
  readonly roleOptions = ROLE_OPTIONS;
  readonly name = lecturerName;
  readonly offices = officesOf;

  /**
   * Where they sit: the department, or — for a Dean, who has none — the
   * faculty (the user, 2026-12-09: "I can't see the Dean's faculty").
   */
  placement(row: IDirectoryLecturer): string {
    if (this.leadsWithFaculty(row)) return row.faculty?.name ?? '—';
    return row.department?.name ?? row.faculty?.name ?? '—';
  }

  /** The faculty under a department, then the university. */
  placementSub(row: IDirectoryLecturer): string | null {
    const parts = [
      row.department && !this.leadsWithFaculty(row) ? row.faculty?.name : null,
      row.school?.acronym || row.school?.name,
    ].filter((part): part is string => !!part);
    return parts.length ? parts.join(' · ') : null;
  }

  /** A Dean answers for the faculty, whatever department the record names. */
  private leadsWithFaculty(row: IDirectoryLecturer): boolean {
    return row.role === 'DEAN' && !!row.faculty;
  }

  readonly rows = signal<IDirectoryLecturer[]>([]);
  readonly total = signal(0);
  readonly loading = signal(true);
  readonly query = signal<ILecturerQuery>({ page: 1, limit: PAGE_SIZE });

  private readonly search$ = new Subject<string>();
  private request?: Subscription;

  constructor() {
    keepFresh(() => this.load(true));
  }

  ngOnInit(): void {
    this.search$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((search) => this.patch({ search: search.trim() || undefined }));
    this.load();
  }

  onPlacement(placement: IPlacement): void {
    this.patch({ ...placement });
  }

  onRole(value: LecturerRole | ''): void {
    this.patch({ role: value || undefined });
  }

  onStatus(value: AccountStatusFilter | ''): void {
    this.patch({ status: value || undefined });
  }

  onSearch(event: Event): void {
    this.search$.next((event.target as HTMLInputElement).value);
  }

  goTo(page: number): void {
    this.query.update((query) => ({ ...query, page }));
    this.load();
  }

  open(lecturer: IDirectoryLecturer): void {
    this.dialog.open(LecturerDialog, { ...WIDE_DIALOG, data: lecturer });
  }

  /** Any filter change starts again from the first page. */
  private patch(change: Partial<ILecturerQuery>): void {
    this.query.update((query) => ({ ...query, ...change, page: 1 }));
    this.load();
  }

  private load(quiet = false): void {
    // A quiet reload that overtakes the first load still shows as loading.
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.loading.set(loud);
    this.request = this.api
      .lecturers(this.query())
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (resp) => {
          this.rows.set(resp.data?.data ?? []);
          this.total.set(resp.data?.total ?? 0);
        },
        error: (err) => {
          if (loud) this.toast.error(err?.error?.message ?? 'Could not load lecturers.');
        },
      });
  }
}
