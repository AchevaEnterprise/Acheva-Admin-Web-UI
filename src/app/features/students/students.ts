import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe, TitleCasePipe } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Subject, Subscription, debounceTime, distinctUntilChanged, finalize } from 'rxjs';
import { LEVELS } from '../../core/constants';
import {
  AccountStatusFilter,
  IDirectoryStudent,
  IStudentQuery,
} from '../../core/models/admin.model';
import { WIDE_DIALOG } from '../../core/dialog';
import {
  describeRegistrationNumberLength,
  normaliseRegistrationNumber,
  REGISTRATION_NUMBER_LENGTH,
  RegistrationNumberFormat,
  registrationNumberMismatch,
  registrationNumberProblem,
} from '../../core/registration-number-format';
import { AdminApiService } from '../../core/services/admin-api.service';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { Pager } from '../../shared/pager';
import { PhoneFilters } from '../../shared/phone-filters';
import { IPlacement, PlacementFilter } from '../../shared/placement-filter';
import { SkeletonTable } from '../../shared/skeleton';

const PAGE_SIZE = 20;

/** What each required detail is called on screen. */
const DETAIL_LABELS: Readonly<Record<string, string>> = {
  sex: 'Sex',
  dateOfBirth: 'Date of birth',
  nationality: 'Nationality',
  stateOfOrigin: 'State of origin',
  modeOfEntry: 'Mode of entry',
};

const MODE_OF_ENTRY_LABELS: Readonly<Record<string, string>> = {
  UME: 'UME',
  UTME: 'UTME',
  DIRECT_ENTRY: 'Direct Entry',
  TRANSFER: 'Transfer',
  INTER_UNIVERSITY: 'Inter-university transfer',
  PRE_DEGREE: 'Pre-degree',
};

/**
 * "300", "Extra Year 2", "Awaiting final results" or "Graduated" — never the
 * raw EXCEPTION level.
 */
export function studentStanding(student: IDirectoryStudent): string {
  if (student.academicStanding === 'GRADUATED') return 'Graduated';
  if (student.academicStanding === 'AWAITING_RESULTS') return 'Awaiting final results';
  if (student.academicStanding === 'EXTRA_YEAR' || student.level === 'EXCEPTION') {
    return `Extra Year ${Math.max(student.extraYear ?? 0, 1)}`;
  }
  return student.level;
}

/**
 * A calendar date stored at UTC midnight, as DD/MM/YYYY from its own day —
 * formatting it in local time would show the day before west of Greenwich.
 */
function dayFirst(value: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—';
}

// ─── Detail dialog ──────────────────────────────────────────────────────────

@Component({
  selector: 'app-student-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, ReactiveFormsModule, TitleCasePipe],
  template: `
    <div class="adm-dialog adm-dialog--wide">
      <h2>{{ student.fullName | titlecase }}</h2>
      <p>{{ regNo() }} · {{ student.email || 'No email on record' }}</p>

      <h3 class="adm-section-title">Where they are</h3>
      <dl class="adm-dl">
        <dt>School</dt>
        <dd>{{ student.school?.name ?? '—' }}</dd>
        <dt>Faculty</dt>
        <dd>{{ student.faculty?.name ?? '—' }}</dd>
        <dt>Department</dt>
        <dd>{{ student.department?.name ?? '—' }}</dd>
        <dt>Level</dt>
        <dd>
          {{ standing }}
          @if (student.graduatedSession) {
            <span class="adm-cell-sub">Graduated in {{ student.graduatedSession }}</span>
          }
        </dd>
        <dt>Intake</dt>
        <dd>
          {{ student.admissionYear ?? '—' }}
          @if (student.originalAdmissionYear) {
            <span class="adm-cell-sub">Admitted {{ student.originalAdmissionYear }}</span>
          }
        </dd>
      </dl>

      <h3 class="adm-section-title">Personal details</h3>
      @if (student.missingDetails.length) {
        <p class="m-0 mb-2" style="font-size: 0.8125rem; color: #2793ff">
          Not given yet: {{ missingLabels }}. They will be asked when they next sign in.
        </p>
      }
      <dl class="adm-dl">
        <dt>Sex</dt>
        <dd>{{ sex }}</dd>
        <dt>Date of birth</dt>
        <dd>{{ dateOfBirth }}</dd>
        <dt>Nationality</dt>
        <dd>{{ student.nationality || '—' }}</dd>
        <dt>State of origin</dt>
        <dd>{{ student.stateOfOrigin || '—' }}</dd>
        <dt>Mode of entry</dt>
        <dd>{{ modeOfEntry }}</dd>
        <dt>Option</dt>
        <dd>{{ student.programmeOption || 'None' }}</dd>
      </dl>

      @if (student.transferredFrom?.length) {
        <h3 class="adm-section-title">Transferred from</h3>
        <dl class="adm-dl">
          @for (leg of student.transferredFrom; track leg.transferredAt) {
            <dt>{{ leg.transferredAt | date: 'dd/MM/yyyy' }}</dt>
            <dd>
              {{ leg.department?.name ?? 'A department' }}, {{ leg.level }} level
              @if (leg.session) {
                <span class="adm-cell-sub">Left after {{ leg.session }}</span>
              }
            </dd>
          }
        </dl>
      }

      <h3 class="adm-section-title">Account</h3>
      <dl class="adm-dl">
        <dt>Status</dt>
        <dd>
          {{ student.isActive === false ? 'Deactivated' : 'Active' }}
          @if (student.isActive === false && student.deactivatedAt) {
            <span class="adm-cell-sub">Since {{ student.deactivatedAt | date: 'dd/MM/yyyy' }}</span>
          }
        </dd>
        <dt>Email</dt>
        <dd>{{ student.emailVerified ? 'Verified' : 'Not verified yet' }}</dd>
      </dl>

      @if (correcting()) {
        <h3 class="adm-section-title">Correct the registration number</h3>
        <p class="m-0" style="font-size: 0.8125rem; color: #6b7280">
          Changes the student and every result entry that carries the number, in one step.
        </p>
        <label>
          New registration number
          <input
            #regNoInput
            class="adm-input"
            [formControl]="newRegNo"
            [placeholder]="rule() ? 'e.g. ' + rule()!.format.example : ''"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            aria-describedby="regno-rule"
            (blur)="regNoLeft.set(true)"
          />
          @if (regNoProblem(); as problem) {
            <span id="regno-rule" class="student-dialog__rule student-dialog__rule--bad" role="alert">
              {{ problem }}
            </span>
          } @else if (ruleHint(); as hint) {
            <span id="regno-rule" class="student-dialog__rule">{{ hint }}</span>
          } @else if (ruleLoaded()) {
            <span id="regno-rule" class="student-dialog__rule">
              {{ student.school?.name ?? 'This university' }} has no registration-number rule yet,
              so the number is not checked. Set one on the Schools page.
            </span>
          }
        </label>
      }

      <div class="adm-dialog__actions">
        @if (correcting()) {
          <button type="button" class="adm-btn adm-btn--outline" (click)="correcting.set(false)">
            Cancel
          </button>
          <button
            type="button"
            class="adm-btn"
            [disabled]="newRegNo.invalid || saving()"
            (click)="saveRegNo()"
          >
            {{ saving() ? 'Saving…' : 'Save number' }}
          </button>
        } @else {
          <button type="button" class="adm-btn adm-btn--outline" (click)="correcting.set(true)">
            Correct registration number
          </button>
          <button type="button" class="adm-btn" (click)="ref.close()">Done</button>
        }
      </div>
    </div>
  `,
  styles: `
    .student-dialog__rule {
      font-size: 0.75rem;
      font-weight: 400;
      line-height: 1.45;
      color: #6b7280;
    }
    .student-dialog__rule--bad { color: #b91c1c; }
  `,
})
export class StudentDialog {
  readonly ref = inject(MatDialogRef<StudentDialog, boolean>);
  readonly student = inject<IDirectoryStudent>(MAT_DIALOG_DATA);
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  readonly regNo = signal(this.student.registrationNumber);
  readonly standing = studentStanding(this.student);
  readonly correcting = signal(false);
  readonly saving = signal(false);

  /** The student's university's rule; null until loaded, or when it has none. */
  readonly rule = signal<{ format: RegistrationNumberFormat; label: string } | null>(null);
  readonly ruleLoaded = signal(false);

  readonly newRegNo = new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.required,
      Validators.maxLength(REGISTRATION_NUMBER_LENGTH.max),
      (control: AbstractControl) => this.fitsTheRule(control),
    ],
  });

  private readonly typedRegNo = toSignal(this.newRegNo.valueChanges, { initialValue: '' });

  /** "FUTO registration numbers are 11 digits, e.g. 20171048835." */
  readonly ruleHint = computed(() => {
    const rule = this.rule();
    if (!rule) return null;
    const length = describeRegistrationNumberLength(rule.format);
    return `${rule.label} registration numbers are ${length}, e.g. ${rule.format.example}.`;
  });

  /** Left the box once — a short number is then finished, not half-typed. */
  readonly regNoLeft = signal(false);

  /**
   * A new number is held to the rule — the server refuses one that does not
   * fit. A wrong character or one too many is said at once; too few waits
   * until the box is left.
   */
  readonly regNoProblem = computed(() => {
    const rule = this.rule();
    const typed = normaliseRegistrationNumber(this.typedRegNo());
    if (!rule || !typed) return null;
    const problem = registrationNumberProblem(rule.format, typed, rule.label);
    const stillTyping =
      !this.regNoLeft() &&
      typed.length < rule.format.minLength &&
      !registrationNumberMismatch({ ...rule.format, minLength: 1 }, typed);
    return problem && !stillTyping ? problem : null;
  });

  /**
   * Opening the correction puts the caret in the box and brings it to the
   * middle. Focus alone does not scroll: the box is inside the scroll area,
   * just under the sticky Cancel / Save bar, where nobody can see it.
   */
  private readonly regNoInput = viewChild<ElementRef<HTMLInputElement>>('regNoInput');

  constructor() {
    effect(() => {
      const input = this.regNoInput()?.nativeElement;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });

    const schoolId = this.student.school?._id;
    if (!schoolId) return;
    this.api.school(schoolId).subscribe({
      next: (resp) => {
        const school = resp.data;
        const format = school?.registrationNumberFormat;
        if (school && format) {
          this.rule.set({ format, label: school.acronym?.trim() || school.name });
          this.newRegNo.updateValueAndValidity();
        }
        this.ruleLoaded.set(true);
      },
      error: () => this.ruleLoaded.set(true),
    });
  }

  readonly sex =
    this.student.sex === 'MALE' ? 'Male' : this.student.sex === 'FEMALE' ? 'Female' : '—';
  readonly dateOfBirth = dayFirst(this.student.dateOfBirth);
  readonly modeOfEntry = this.student.modeOfEntry
    ? (MODE_OF_ENTRY_LABELS[this.student.modeOfEntry] ?? this.student.modeOfEntry)
    : '—';
  readonly missingLabels = this.student.missingDetails
    .map((field) => DETAIL_LABELS[field] ?? field)
    .join(', ');

  private fitsTheRule(control: AbstractControl): ValidationErrors | null {
    const rule = this.rule();
    const typed = normaliseRegistrationNumber(control.value);
    if (!rule || !typed) return null;
    return registrationNumberProblem(rule.format, typed) ? { registrationNumberFormat: true } : null;
  }

  saveRegNo(): void {
    // Stored as the rule stores it: no spaces, capitals.
    const next = this.rule()
      ? normaliseRegistrationNumber(this.newRegNo.value)
      : this.newRegNo.value.trim();
    if (!next) return;
    const data: IConfirmData = {
      title: 'Change the registration number?',
      message: `${this.regNo()} becomes ${next} on the student and on every result that lists them.`,
      confirmLabel: 'Change it',
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed: boolean) => {
        if (!confirmed) return;
        this.saving.set(true);
        this.api
          .changeRegNo(this.student._id, next)
          .pipe(finalize(() => this.saving.set(false)))
          .subscribe({
            next: (resp) => {
              this.regNo.set(resp.data.newRegNo);
              this.correcting.set(false);
              this.newRegNo.reset();
              const entries = resp.data.entriesUpdated;
              this.toast.success(
                `Registration number changed. ${entries} result ${entries === 1 ? 'entry' : 'entries'} updated.`,
              );
            },
            error: (err) =>
              this.toast.error(err?.error?.message ?? 'Could not change the number.'),
          });
      });
  }
}

// ─── Page ───────────────────────────────────────────────────────────────────

@Component({
  selector: 'app-students',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PlacementFilter, Pager, PhoneFilters, SkeletonTable, TitleCasePipe, MatFormFieldModule, MatSelectModule],
  templateUrl: './students.html',
})
export class Students implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  readonly levels = LEVELS;
  readonly standing = studentStanding;
  readonly rows = signal<IDirectoryStudent[]>([]);
  readonly total = signal(0);
  readonly loading = signal(true);
  readonly query = signal<IStudentQuery>({ page: 1, limit: PAGE_SIZE });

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

  onLevel(value: string): void {
    this.patch({ level: value || undefined });
  }

  onDetails(value: 'COMPLETE' | 'MISSING' | ''): void {
    this.patch({ details: value || undefined });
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

  open(student: IDirectoryStudent): void {
    this.dialog.open(StudentDialog, { ...WIDE_DIALOG, data: student });
  }

  private patch(change: Partial<IStudentQuery>): void {
    this.query.update((query) => ({ ...query, ...change, page: 1 }));
    this.load();
  }

  private load(quiet = false): void {
    // A quiet reload that overtakes the first load still shows as loading.
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.loading.set(loud);
    this.request = this.api
      .students(this.query())
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (resp) => {
          this.rows.set(resp.data?.data ?? []);
          this.total.set(resp.data?.total ?? 0);
        },
        error: (err) => {
          if (loud) this.toast.error(err?.error?.message ?? 'Could not load students.');
        },
      });
  }
}
