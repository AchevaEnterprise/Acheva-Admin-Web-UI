import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatRadioModule } from '@angular/material/radio';
import { Subscription, finalize, switchMap } from 'rxjs';
import { SEMESTERS } from '../../core/constants';
import { askToRaiseMinimum, refusedSemesters } from '../../core/curriculum-minimum';
import { levelsFor } from '../../core/department-levels';
import { activeOptions } from '../../core/department-options';
import {
  IBlockMinimum,
  ICurriculumImportReport,
  ICurriculumRow,
  IDepartment,
  IDepartmentOption,
  IFaculty,
  ISchool,
} from '../../core/models/admin.model';
import { AdminApiService } from '../../core/services/admin-api.service';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { WIDE_DIALOG } from '../../core/dialog';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { SkeletonTable } from '../../shared/skeleton';
import {
  CourseDeleteDialog,
  CourseDeleteOutcome,
  CourseEditDialog,
  ICourseDialogData,
} from './course-edit-dialogs';

// ─── Create Course dialog (per Figma) ────────────────────────────────────────

interface ICourseDialogContext {
  schools: ISchool[];
}

@Component({
  selector: 'app-course-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatSelectModule, MatRadioModule],
  template: `
    <form class="adm-dialog" [formGroup]="form" (ngSubmit)="save()">
      <h2>Create Course</h2>
      <p>Complete the fields below to set up your course</p>

      <label>
        Semester
        <mat-form-field appearance="outline" class="adm-mat">
          <mat-select formControlName="semester" placeholder="Choose a semester">
            @for (semester of semesters; track semester) {
              <mat-option [value]="semester">{{ semester }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </label>

      <label>
        Course Title
        <input class="adm-input" formControlName="courseTitle" placeholder="Fill a course title" />
      </label>

      <label>
        Course Code
        <input class="adm-input" formControlName="courseCode" placeholder="Fill a course code" />
      </label>

      <label>
        School
        <mat-form-field appearance="outline" class="adm-mat">
          <mat-select formControlName="school" placeholder="Choose a School" (selectionChange)="onSchool()">
            @for (school of context.schools; track school._id) {
              <mat-option [value]="school._id">{{ school.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </label>

      <label>
        Faculty
        <mat-form-field appearance="outline" class="adm-mat">
          <mat-select formControlName="faculty" placeholder="Choose a faculty" (selectionChange)="onFaculty()">
            @for (faculty of faculties(); track faculty._id) {
              <mat-option [value]="faculty._id">{{ faculty.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </label>

      <label>
        Department
        <mat-form-field appearance="outline" class="adm-mat">
          <mat-select formControlName="department" placeholder="Choose a department" (selectionChange)="onDepartment()">
            @for (department of departments(); track department._id) {
              <mat-option [value]="department._id">{{ department.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </label>

      <label>
        Level
        <mat-form-field appearance="outline" class="adm-mat">
          <mat-select formControlName="level" placeholder="Choose a Level">
            @for (level of levels(); track level) {
              <mat-option [value]="level">{{ level }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </label>

      <fieldset class="adm-choice">
        <legend>Course Type</legend>
        <mat-radio-group formControlName="assessmentShape" aria-label="Course type">
          <label class="adm-choice__opt">
            <mat-radio-button value="THEORY"></mat-radio-button>
            <span>
              <span class="adm-choice__title">Test and exam</span>
              <span class="adm-choice__hint">The usual shape — with an optional practical score.</span>
            </span>
          </label>
          <label class="adm-choice__opt">
            <mat-radio-button value="PRACTICAL_ONLY"></mat-radio-button>
            <span>
              <span class="adm-choice__title">Practical only</span>
              <span class="adm-choice__hint">Records a practical score alone — the lecturer is shown no test or exam column.</span>
            </span>
          </label>
        </mat-radio-group>
      </fieldset>

      <fieldset class="adm-choice">
        <legend>Classification <small>in the department's curriculum</small></legend>
        <mat-radio-group formControlName="classification" aria-label="Classification">
          <label class="adm-choice__opt">
            <mat-radio-button value="COMPULSORY"></mat-radio-button>
            <span>
              <span class="adm-choice__title">Compulsory</span>
              <span class="adm-choice__hint">Every student at this level takes it.</span>
            </span>
          </label>
          <label class="adm-choice__opt">
            <mat-radio-button value="ELECTIVE"></mat-radio-button>
            <span>
              <span class="adm-choice__title">Elective</span>
              <span class="adm-choice__hint">Students choose it, on its own or from a group.</span>
            </span>
          </label>
          <label class="adm-choice__opt">
            <mat-radio-button value="SIWES"></mat-radio-button>
            <span>
              <span class="adm-choice__title">SIWES</span>
              <span class="adm-choice__hint">Industrial training — exempt from the unit cap.</span>
            </span>
          </label>
        </mat-radio-group>
      </fieldset>

      @if (form.controls.classification.value === 'ELECTIVE') {
        <label>
          Elective Group (optional — "choose N of these")
          <input class="adm-input" formControlName="electiveGroup" placeholder="e.g 300-1-A (leave empty for a free elective)" />
        </label>
        @if (form.controls.electiveGroup.value) {
          <label>
            Minimum required from the group
            <input class="adm-input" style="width: 90px" type="number" min="1" formControlName="groupMinRequired" />
          </label>
        }
      }

      @if (departmentOptions().length > 0) {
        <label>
          Option <small>(leave empty if every student takes it)</small>
          <mat-form-field appearance="outline" class="adm-mat">
            <mat-select formControlName="options" multiple placeholder="Every student">
              @for (option of departmentOptions(); track option._id) {
                <mat-option [value]="option._id">{{ option.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <span class="acva-caption text-neutral-500">
            Pick an option when only its students take this course. Acheva registers it for
            them alone.
          </span>
        </label>
      }

      <label>
        Course Load
        <span style="display: flex; align-items: center; gap: 10px">
          <input
            class="adm-input"
            style="width: 90px"
            type="number"
            min="0"
            max="12"
            formControlName="courseLoad"
          />
          <button type="button" class="adm-btn adm-btn--outline" style="padding: 8px 12px" (click)="bump(-1)">−</button>
          <button type="button" class="adm-btn" style="padding: 8px 12px" (click)="bump(1)">＋</button>
        </span>
      </label>

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn" [disabled]="form.invalid">Create Course</button>
      </div>
    </form>
  `,
})
export class CourseDialog {
  readonly ref = inject(MatDialogRef<CourseDialog>);
  readonly context = inject<ICourseDialogContext>(MAT_DIALOG_DATA);
  private readonly api = inject(AdminApiService);

  readonly semesters = SEMESTERS;
  faculties = signal<IFaculty[]>([]);
  departments = signal<IDepartment[]>([]);
  private readonly departmentId = signal('');
  /** The chosen department's levels — a 4-level programme offers no 500. */
  readonly levels = computed(() =>
    levelsFor(this.departments().find((d) => d._id === this.departmentId())),
  );
  /** The chosen department's live options (Pure / Industrial Mathematics…). */
  readonly departmentOptions = computed(() =>
    activeOptions(this.departments().find((d) => d._id === this.departmentId())),
  );

  form = new FormGroup({
    semester: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    courseTitle: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    courseCode: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    school: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    faculty: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    department: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    level: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    courseLoad: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(12)],
    }),
    assessmentShape: new FormControl('THEORY', { nonNullable: true }),
    classification: new FormControl('COMPULSORY', { nonNullable: true }),
    electiveGroup: new FormControl('', { nonNullable: true }),
    groupMinRequired: new FormControl(1, { nonNullable: true }),
    options: new FormControl<string[]>([], { nonNullable: true }),
  });

  onSchool(): void {
    const schoolId = this.form.controls.school.value;
    this.form.patchValue({ faculty: '', department: '' });
    this.departments.set([]);
    if (schoolId) {
      this.api.faculties(schoolId).subscribe({
        next: (resp) => this.faculties.set(resp.data ?? []),
      });
    }
  }

  onDepartment(): void {
    this.departmentId.set(this.form.controls.department.value);
    this.form.patchValue({ options: [] });
    if (!this.levels().includes(this.form.controls.level.value)) {
      this.form.patchValue({ level: '' });
    }
  }

  onFaculty(): void {
    const facultyId = this.form.controls.faculty.value;
    this.form.patchValue({ department: '' });
    this.departmentId.set('');
    if (facultyId) {
      this.api.departments(facultyId).subscribe({
        next: (resp) => this.departments.set(resp.data ?? []),
      });
    }
  }

  bump(delta: number): void {
    const current = this.form.controls.courseLoad.value ?? 0;
    this.form.controls.courseLoad.setValue(
      Math.min(12, Math.max(0, current + delta)),
    );
  }

  save(): void {
    if (this.form.invalid) return;
    this.ref.close(this.form.getRawValue());
  }
}

// ─── Which option a curriculum row is for (2026-12-12) ───────────────────────

interface IRowOptionsContext {
  row: ICurriculumRow;
  departmentOptions: IDepartmentOption[];
}

@Component({
  selector: 'app-curriculum-option-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatSelectModule],
  template: `
    <form class="adm-dialog" (submit)="$event.preventDefault(); save()">
      <h2>Option for {{ context.row.course.courseCode }}</h2>
      <p>
        Leave it empty if every student at this level takes the course. Pick an option when only
        its students do: Acheva then registers it for them alone, as
        {{ context.row.courseType.toLowerCase() }}.
      </p>
      <div class="adm-field">
        <span class="adm-field__label" id="row-options-label">Option</span>
        <mat-form-field appearance="outline" class="adm-mat">
          <mat-select
            [formControl]="options"
            multiple
            placeholder="Every student"
            aria-labelledby="row-options-label"
          >
            @for (option of context.departmentOptions; track option._id) {
              <mat-option [value]="option._id">{{ option.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn">Save</button>
      </div>
    </form>
  `,
})
export class CurriculumOptionDialog {
  readonly ref = inject(MatDialogRef<CurriculumOptionDialog>);
  readonly context = inject<IRowOptionsContext>(MAT_DIALOG_DATA);
  readonly options = new FormControl<string[]>([...(this.context.row.options ?? [])], {
    nonNullable: true,
  });

  save(): void {
    this.ref.close(this.options.value);
  }
}

// ─── Page: curriculum manager ────────────────────────────────────────────────

@Component({
  selector: 'app-courses',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatFormFieldModule, MatSelectModule, SkeletonTable],
  templateUrl: './courses.html',
  styles: [
    // The option's name, then Change (2026-12-29): every row is the same width,
    // so the buttons share one column and a long name wraps beside its button.
    '.cur-option { display: flex; align-items: center; gap: 8px; max-width: 240px; }',
    '.cur-option__name { flex: 1 1 auto; min-width: 0; overflow-wrap: break-word; }',
    '.cur-option .adm-link-btn { flex: 0 0 auto; }',
    // On a phone the row is a card: the option takes a full line, with Change
    // at the card's right edge, above Edit and Delete.
    `@media (width <= 999px) {
      .adm-table:not(.sf-table) tbody td[data-label].cur-option-cell { display: flex; flex: 1 1 100%; align-items: center; gap: 4px; }
      .cur-option { flex: 1 1 auto; min-width: 0; max-width: none; }
    }`,
    // Edit and Delete (2026-12-26): 8 px apart, kept on one line and to the
    // right of the row; on a phone the row is a card and they sit at its foot.
    'td.cur-actions-cell { text-align: right; white-space: nowrap; }',
    '.cur-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 8px; }',
    '.block-min-warning { background: rgba(119, 187, 255, 0.18); color: #1f2937; padding: 8px 12px; border-radius: 8px; }',
  ],
})
export class Courses implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  readonly semesters = SEMESTERS;

  schools = signal<ISchool[]>([]);
  faculties = signal<IFaculty[]>([]);
  departments = signal<IDepartment[]>([]);
  rows = signal<ICurriculumRow[]>([]);
  report = signal<ICurriculumImportReport | null>(null);
  loading = signal(false);
  importing = signal(false);

  selectedSchoolId = signal('');
  selectedFacultyId = signal('');
  selectedDepartmentId = signal('');
  selectedLevel = signal<string>('100');
  selectedSemester = signal<string>('1ST SEMESTER');
  /** The selected department's levels — its own count, else 100 to 500. */
  readonly levels = computed(() =>
    levelsFor(this.departments().find((d) => d._id === this.selectedDepartmentId())),
  );
  /** The selected department's live options — empty when it has none. */
  readonly departmentOptions = computed(() =>
    activeOptions(this.departments().find((d) => d._id === this.selectedDepartmentId())),
  );
  /** The selected block's minimum unit load (override or the global 15). */
  blockMinUnits = signal<number>(15);
  /** What the block's minimum must at least be, and what was set. */
  blockMinimum = signal<IBlockMinimum | null>(null);
  savingBlockMin = signal(false);
  /** The minimum typed is below what every student must take (2026-12-13). */
  readonly blockMinTooLow = computed(() => {
    const minimum = this.blockMinimum();
    return !!minimum && this.blockMinUnits() < minimum.requiredUnits;
  });
  /** A minimum set before the rule, below what the courses now need. */
  readonly blockMinStale = computed(() => {
    const minimum = this.blockMinimum();
    return !!minimum && (minimum.setMinUnits ?? 15) < minimum.requiredUnits;
  });

  private request?: Subscription;

  constructor() {
    keepFresh(() => this.load(true));
  }

  ngOnInit(): void {
    this.api.schools().subscribe({
      next: (resp) => {
        this.schools.set(resp.data ?? []);
        const first = resp.data?.[0];
        if (first) {
          this.selectedSchoolId.set(first._id);
          this.loadFaculties();
        }
      },
    });
  }

  /**
   * School → Faculty → Department.
   *
   * This used to flatten every faculty's departments into one list, which
   * meant scrolling an entire institution's departments to find one — and,
   * because each faculty was fetched in parallel and merged as it arrived,
   * the list order (and the auto-selected first item) was nondeterministic.
   */
  private loadFaculties(): void {
    this.faculties.set([]);
    this.departments.set([]);
    this.api.faculties(this.selectedSchoolId()).subscribe({
      next: (resp) => {
        const faculties = resp.data ?? [];
        this.faculties.set(faculties);
        const first = faculties[0];
        if (first) {
          this.selectedFacultyId.set(first._id);
          this.loadDepartments();
        }
      },
    });
  }

  private loadDepartments(): void {
    this.departments.set([]);
    const facultyId = this.selectedFacultyId();
    if (!facultyId) return;
    this.api.departments(facultyId).subscribe({
      next: (resp) => {
        const departments = resp.data ?? [];
        this.departments.set(departments);
        const first = departments[0];
        if (first) {
          this.selectedDepartmentId.set(first._id);
          this.load();
        }
      },
    });
  }

  onSchoolChange(schoolId: string): void {
    this.selectedSchoolId.set(schoolId);
    this.selectedFacultyId.set('');
    this.selectedDepartmentId.set('');
    this.rows.set([]);
    this.loadFaculties();
  }

  onFacultyChange(facultyId: string): void {
    this.selectedFacultyId.set(facultyId);
    this.selectedDepartmentId.set('');
    this.rows.set([]);
    this.loadDepartments();
  }

  onDepartmentChange(departmentId: string): void {
    this.selectedDepartmentId.set(departmentId);
    // A 4-level department has no 500 Level to stay on.
    if (!this.levels().includes(this.selectedLevel())) this.selectedLevel.set('100');
    this.load();
  }

  setLevel(level: string): void {
    this.selectedLevel.set(level);
    this.load();
  }

  setSemester(semester: string): void {
    this.selectedSemester.set(semester);
    this.load();
  }

  load(quiet = false): void {
    if (!this.selectedSchoolId() || !this.selectedDepartmentId()) return;
    // A quiet reload that overtakes the first load still shows as loading.
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.request = new Subscription();
    this.request.add(
      this.api
        .blockMinUnits(
          this.selectedDepartmentId(),
          this.selectedLevel(),
          this.selectedSemester(),
        )
        .subscribe({
          next: (resp) => {
            // A minimum being typed is not written over by a quiet reload.
            const typing = !loud && this.blockMinUnits() !== (this.blockMinimum()?.minUnits ?? 15);
            this.blockMinimum.set(resp.data ?? null);
            if (!typing) this.blockMinUnits.set(resp.data?.minUnits ?? 15);
          },
        }),
    );
    this.loading.set(loud);
    this.request.add(
      this.api
        .curriculum(
          this.selectedSchoolId(),
          this.selectedDepartmentId(),
          this.selectedLevel(),
          this.selectedSemester(),
        )
        .pipe(finalize(() => this.loading.set(false)))
        .subscribe({
          next: (resp) => this.rows.set(resp.data ?? []),
          error: () => {
            if (loud) this.toast.error('Could not load the curriculum.');
          },
        }),
    );
  }

  totalUnits(): number {
    return this.rows().reduce((sum, row) => sum + row.units, 0);
  }

  onBlockMinInput(event: Event): void {
    this.blockMinUnits.set(Number((event.target as HTMLInputElement).value));
  }

  saveBlockMin(): void {
    if (!this.selectedSchoolId() || !this.selectedDepartmentId()) return;
    this.savingBlockMin.set(true);
    this.api
      .setBlockMinUnits(this.selectedSchoolId(), {
        departmentId: this.selectedDepartmentId(),
        level: this.selectedLevel(),
        semester: this.selectedSemester(),
        minUnits: this.blockMinUnits(),
      })
      .pipe(finalize(() => this.savingBlockMin.set(false)))
      .subscribe({
        next: () => {
          this.toast.success(
            `Minimum load for this block set to ${this.blockMinUnits()} units.`,
          );
        },
        error: (err) =>
          this.toast.error(err?.error?.message ?? 'Could not save the minimum.'),
      });
  }

  onImportFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.selectedSchoolId()) return;
    this.importFile(file, false);
  }

  /**
   * A semester whose compulsory courses and required electives come to more
   * than its minimum is left out of the import (2026-12-13). The admin is
   * then asked to raise those minimums, and the same file goes again.
   */
  private importFile(file: File, raiseMinimums: boolean): void {
    this.importing.set(true);
    this.api
      .importCurriculum(this.selectedSchoolId(), file, raiseMinimums)
      .pipe(finalize(() => this.importing.set(false)))
      .subscribe({
        next: (resp) => {
          this.report.set(resp.data);
          const refused = resp.data.minimumsBelowRequired ?? [];
          if (refused.length && !raiseMinimums) {
            this.dialog
              .open<ConfirmDialog, IConfirmData, boolean>(ConfirmDialog, {
                data: {
                  title: 'Raise these minimums?',
                  message:
                    `${refused.length} semester${refused.length === 1 ? ' was' : 's were'} not ` +
                    `imported because the compulsory courses and required electives come to ` +
                    `more than the minimum (${refusedSemesters(refused)}). A student could ` +
                    `otherwise register the minimum and leave compulsory courses out. ` +
                    `Raise each minimum to its courses and import them?`,
                  confirmLabel: 'Raise and import',
                },
              })
              .afterClosed()
              .subscribe((ok) => {
                if (ok) this.importFile(file, true);
              });
            return;
          }
          const issues =
            resp.data.rowErrors.length + resp.data.blockIssues.length;
          if (issues) {
            this.toast.error(
              `Imported with ${issues} issue(s) — see the report below.`,
            );
          } else {
            this.toast.success(
              `Curriculum imported: ${resp.data.entriesCreated} created, ${resp.data.entriesUpdated} updated.`,
            );
          }
        },
        error: (err) =>
          this.toast.error(err?.error?.message ?? 'Import failed.'),
      });
  }

  /**
   * Set which option a row is for. The upsert replaces the whole row, so
   * everything else is sent as it stands.
   */
  editOptions(row: ICurriculumRow): void {
    this.dialog
      .open(CurriculumOptionDialog, {
        data: { row, departmentOptions: this.departmentOptions() },
      })
      .afterClosed()
      .subscribe((options: string[] | undefined) => {
        if (!options) return;
        const body = {
          departmentId: this.selectedDepartmentId(),
          courseId: row.course._id,
          level: row.level,
          semester: row.semester,
          units: row.units,
          type: row.courseType,
          electiveGroup: row.electiveGroup ?? undefined,
          groupMinRequired: row.electiveGroup ? (row.groupMinRequired ?? 1) : undefined,
          options,
        };
        // Taking a course off an option can make that option's courses
        // heavier than the minimum: ask before saving.
        this.api
          .checkCurriculumEntry(this.selectedSchoolId(), body)
          .pipe(
            switchMap((check) =>
              askToRaiseMinimum(this.dialog, check.data, (message) => this.toast.error(message)),
            ),
          )
          .subscribe((decision) => {
            if (!decision.proceed) return;
            this.api
              .upsertCurriculumEntry(this.selectedSchoolId(), {
                ...body,
                raiseMinimumTo: decision.raiseMinimumTo,
              })
              .subscribe({
                next: (resp) => {
                  const issues = resp.data?.blockIssues?.length ?? 0;
                  this.toast.success(
                    `${row.course.courseCode} saved.` +
                      (decision.raiseMinimumTo
                        ? ` The minimum is now ${decision.raiseMinimumTo} units.`
                        : '') +
                      (issues ? ` ${issues} block issue(s) — check the block.` : ''),
                  );
                },
                error: (err) =>
                  this.toast.error(err?.error?.message ?? 'Could not save the option.'),
              });
          });
      });
  }

  /**
   * Edit the row's course. The change applies from now on: results already
   * created keep the course as it was (the user, 2026-12-24).
   */
  editCourse(row: ICurriculumRow): void {
    this.dialog.open<CourseEditDialog, ICourseDialogData>(CourseEditDialog, {
      ...WIDE_DIALOG,
      autoFocus: false,
      data: { courseId: row.course._id, courseCode: row.course.courseCode },
    });
  }

  /** Delete the row's course, if nothing names it; the API says why not. */
  deleteCourse(row: ICurriculumRow): void {
    this.dialog
      .open<CourseDeleteDialog, ICourseDialogData, CourseDeleteOutcome>(CourseDeleteDialog, {
        autoFocus: false,
        data: { courseId: row.course._id, courseCode: row.course.courseCode },
      })
      .afterClosed()
      .subscribe((outcome) => {
        if (outcome === 'edit') this.editCourse(row);
      });
  }

  downloadTemplate(): void {
    this.api.curriculumTemplate().subscribe({
      next: (sheet) => {
        const url = URL.createObjectURL(sheet);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'curriculum-import-template.xlsx';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: () => this.toast.error('The template could not be downloaded. Please try again.'),
    });
  }

  createCourse(): void {
    this.dialog
      .open(CourseDialog, { data: { schools: this.schools() } })
      .afterClosed()
      .subscribe((payload) => {
        if (!payload) return;
        const { classification, electiveGroup, groupMinRequired, options, ...course } =
          payload;
        const entry = {
          departmentId: course.department,
          level: course.level,
          semester: course.semester,
          units: course.courseLoad,
          type: classification,
          electiveGroup: electiveGroup || undefined,
          groupMinRequired: electiveGroup ? groupMinRequired : undefined,
          options,
        };
        // Ask about the semester's minimum BEFORE creating the course, so a
        // "no" leaves nothing half made.
        this.api
          .checkCurriculumEntry(course.school, entry)
          .pipe(
            switchMap((check) =>
              askToRaiseMinimum(this.dialog, check.data, (message) => this.toast.error(message)),
            ),
          )
          .subscribe({
            next: (decision) => {
              if (!decision.proceed) return;
              this.api.createCourse(course).subscribe({
                next: (resp) => {
                  const created = resp.data as { _id?: string } | undefined;
                  if (!created?._id) {
                    this.toast.success('Course created.');
                    return;
                  }
                  // Classify it in the department's curriculum right away.
                  this.api
                    .upsertCurriculumEntry(course.school, {
                      ...entry,
                      courseId: created._id,
                      raiseMinimumTo: decision.raiseMinimumTo,
                    })
                    .subscribe({
                      next: (entryResp) => {
                        const issues = entryResp.data?.blockIssues?.length ?? 0;
                        this.toast.success(
                          `Course created and classified as ${classification}.` +
                            (decision.raiseMinimumTo
                              ? ` The semester's minimum is now ${decision.raiseMinimumTo} units.`
                              : '') +
                            (issues ? ` ${issues} block issue(s) — check the block.` : ''),
                        );
                      },
                      error: (err) =>
                        this.toast.error(
                          err?.error?.message ??
                            'Course created, but classification failed — add it via curriculum import.',
                        ),
                    });
                },
                error: (err) =>
                  this.toast.error(err?.error?.message ?? 'Could not create course.'),
              });
            },
            error: (err) =>
              this.toast.error(err?.error?.message ?? 'Could not check the semester.'),
          });
      });
  }
}
