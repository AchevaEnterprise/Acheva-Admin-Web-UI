import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import { finalize } from 'rxjs';

import {
  courseCodeProblem,
  courseUnitsProblem,
  formattedCourseCode,
  placementLabel,
  placementOfCode,
} from '../../core/course-code';
import {
  ICourseEdit,
  ICourseEditAnswer,
  ICourseEditInfo,
  ICourseEditRefusal,
} from '../../core/models/admin.model';
import { AdminApiService } from '../../core/services/admin-api.service';
import { ToastService } from '../../core/services/toast.service';

export interface ICourseDialogData {
  readonly courseId: string;
  readonly courseCode: string;
}

type Shape = 'THEORY' | 'PRACTICAL_ONLY';

function messageOf(err: HttpErrorResponse): string | null {
  const message = (err.error as { message?: unknown } | null)?.message;
  if (Array.isArray(message)) return message.join(' ');
  return typeof message === 'string' && message.trim() ? message : null;
}

function typeOf(courseType: string): string {
  if (courseType === 'ELECTIVE') return 'Elective';
  if (courseType === 'SIWES') return 'SIWES';
  return 'Compulsory';
}

/**
 * Edit a course (the user, 2026-12-24): the change applies from now on and
 * every result already created keeps the course as it was. Acheva may edit
 * any course; the level and semester follow the code. A hand-kept relative
 * of the staff portal's `course-edit-dialog`.
 */
@Component({
  selector: 'app-course-edit-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, MatRadioModule],
  styles: [
    `
      .ce-lead { background: rgba(119, 187, 255, 0.18); color: #1f2937; padding: 8px 12px; border-radius: 8px; margin: 0 0 8px; }
      .ce-hint { color: #6b7280; margin: 2px 0 0; }
      .ce-problem { color: #b91c1c; margin: 2px 0 0; }
      .ce-units { display: flex; align-items: center; gap: 10px; }
      .ce-units output { min-width: 2.5rem; text-align: center; }
      .ce-section { border-top: 1px solid #e5e7eb; padding-top: 12px; margin-top: 8px; }
      .ce-section ul { margin: 4px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
      .ce-refusal { border: 1px solid #fecaca; padding: 8px 12px; border-radius: 8px; margin: 8px 0 0; scroll-margin-bottom: 112px; }
      .ce-refusal--question { border-color: #2793ff; background: rgba(119, 187, 255, 0.12); }
      .ce-refusal p { margin: 0; }
      .ce-refusal__actions { display: flex; justify-content: flex-end; margin-top: 8px; }
    `,
  ],
  template: `
    <form class="adm-dialog" (submit)="$event.preventDefault(); save()">
      <h2>Edit {{ info()?.course?.courseCode ?? data.courseCode }}</h2>

      @if (loadError()) {
        <p class="ce-refusal" role="alert">{{ loadError() }}</p>
      } @else if (!info()) {
        <p class="acva-caption text-neutral-500">Loading the course…</p>
      } @else {
        @let course = info()!.course;
        <p class="acva-para-1 ce-lead" data-testid="forward-only">
          A change applies from now on.
          @if (info()!.resultCount > 0) {
            {{ info()!.resultCount }}
            {{ info()!.resultCount === 1 ? 'result keeps' : 'results keep' }}
            {{ course.courseCode }} as it was: its code, title and units.
          } @else {
            {{ course.courseCode }} has no results yet.
          }
          @if (course.department.name) {
            It belongs to {{ course.department.name }}.
          }
        </p>

        <label>
          Course Code
          <input
            class="adm-input"
            name="courseCode"
            autocomplete="off"
            [value]="code()"
            (input)="setCode($any($event.target).value)"
          />
          @if (codeProblem()) {
            <span class="acva-caption ce-problem" data-testid="code-problem">{{ codeProblem() }}</span>
          } @else if (placement()) {
            <span class="acva-caption ce-hint" data-testid="code-place">
              {{ placement() }}
              @if (moves()) {
                · moves from {{ placeOf(course.level, course.semester) }}
              }
            </span>
          }
        </label>

        <label>
          Course Title
          <input
            class="adm-input"
            name="courseTitle"
            autocomplete="off"
            [value]="title()"
            (input)="setTitle($any($event.target).value)"
          />
          @if (titleProblem()) {
            <span class="acva-caption ce-problem">{{ titleProblem() }}</span>
          }
        </label>

        <div class="adm-field">
          <span class="adm-field__label" id="ce-units-label">Units</span>
          <span class="ce-units">
            <button
              type="button"
              class="adm-btn adm-btn--outline"
              style="padding: 8px 12px"
              aria-label="One unit fewer"
              [disabled]="units() <= 0"
              (click)="bump(-1)"
            >−</button>
            <output aria-labelledby="ce-units-label" data-testid="units">{{ units() }}</output>
            <button
              type="button"
              class="adm-btn adm-btn--outline"
              style="padding: 8px 12px"
              aria-label="One unit more"
              [disabled]="units() >= 12"
              (click)="bump(1)"
            >＋</button>
          </span>
        </div>

        <fieldset class="adm-choice">
          <legend>Course Type</legend>
          <mat-radio-group
            aria-label="Course type"
            [value]="shape()"
            [disabled]="!!info()!.assessmentLocked"
            (change)="setShape($event.value)"
          >
            <label class="adm-choice__opt">
              <mat-radio-button value="THEORY"></mat-radio-button>
              <span>
                <span class="adm-choice__title">Test and exam</span>
                <span class="adm-choice__hint">The usual shape, with an optional practical score.</span>
              </span>
            </label>
            <label class="adm-choice__opt">
              <mat-radio-button value="PRACTICAL_ONLY"></mat-radio-button>
              <span>
                <span class="adm-choice__title">Practical only</span>
                <span class="adm-choice__hint">A practical score alone, no test or exam column.</span>
              </span>
            </label>
          </mat-radio-group>
          @if (info()!.assessmentLocked) {
            <span class="acva-caption ce-hint" data-testid="shape-locked">{{ info()!.assessmentLocked }}</span>
          }
        </fieldset>

        @if (info()!.curricula.length) {
          <section class="ce-section" aria-label="On the curriculum">
            <span class="acva-para-1 fw-500">On the curriculum</span>
            <ul class="acva-para-1">
              @for (place of info()!.curricula; track $index) {
                <li>
                  {{ place.departmentName }} · {{ placeOf(place.level, place.semester) }} ·
                  {{ typeName(place.courseType) }}
                </li>
              }
            </ul>
            @if (rowsFollow()) {
              <span class="acva-caption ce-hint" data-testid="rows-follow">
                The units and the place follow onto these rows, for registrations from now on.
              </span>
            }
          </section>
        }

        @if (refusal(); as refused) {
          <div #refusalBox class="ce-refusal" [class.ce-refusal--question]="offersRaise()" role="alert" data-testid="refusal">
            <p class="acva-para-1">{{ refused.message }}</p>
            @if (offersRaise()) {
              <div class="ce-refusal__actions">
                <button type="button" class="adm-btn" [disabled]="saving()" (click)="save(true)">
                  {{
                    refused.requiredMinimum
                      ? 'Raise to ' + refused.requiredMinimum + ' units and save'
                      : 'Raise the minimum and save'
                  }}
                </button>
              </div>
            }
          </div>
        }

        @if (info()!.history.length) {
          <section class="ce-section" aria-label="Last changes">
            <span class="acva-para-1 fw-500">Last changes</span>
            <ul class="acva-caption text-neutral-500">
              @for (line of info()!.history.slice(0, 5); track $index) {
                <li>
                  {{ line.at | date: 'd MMM y' }} · {{ line.byName }}: {{ line.changes.join('; ') }}
                </li>
              }
            </ul>
          </section>
        }
      }

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn" [disabled]="!canSave() || offersRaise()">
          {{ saving() && !offersRaise() ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </form>
  `,
})
export class CourseEditDialog {
  readonly ref = inject(MatDialogRef<CourseEditDialog, ICourseEditAnswer | undefined>);
  readonly data = inject<ICourseDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly refusalBox = viewChild<ElementRef<HTMLElement>>('refusalBox');

  readonly info = signal<ICourseEditInfo | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly refusal = signal<ICourseEditRefusal | null>(null);

  readonly code = signal('');
  readonly title = signal('');
  readonly units = signal(0);
  readonly shape = signal<Shape>('THEORY');

  readonly codeProblem = computed(() => courseCodeProblem(this.code()));
  readonly titleProblem = computed(() => {
    const title = this.title().trim();
    if (!title) return 'Give the course a title.';
    return title.length > 200 ? 'A title can be 200 characters at most.' : null;
  });
  readonly unitsProblem = computed(() => courseUnitsProblem(this.units()));
  readonly placement = computed(() => {
    const place = placementOfCode(this.code());
    return place ? placementLabel(place.level, place.semester) : null;
  });
  readonly moves = computed(() => {
    const info = this.info();
    const place = placementOfCode(this.code());
    return (
      !!info &&
      !!place &&
      (place.level !== info.course.level || place.semester !== info.course.semester)
    );
  });
  readonly edit = computed<ICourseEdit>(() => {
    const info = this.info();
    if (!info) return {};
    const course = info.course;
    const edit: { -readonly [K in keyof ICourseEdit]?: ICourseEdit[K] } = {};
    const code = formattedCourseCode(this.code());
    if (code && code !== formattedCourseCode(course.courseCode)) edit.courseCode = code;
    const title = this.title().trim();
    if (title && title !== course.courseTitle.trim()) edit.courseTitle = title;
    if (this.units() !== course.courseLoad) edit.courseLoad = this.units();
    if (this.shape() !== course.assessmentShape) edit.assessmentShape = this.shape();
    return edit;
  });
  readonly canSave = computed(
    () =>
      Object.keys(this.edit()).length > 0 &&
      !this.codeProblem() &&
      !this.titleProblem() &&
      !this.unitsProblem() &&
      !this.saving(),
  );
  readonly offersRaise = computed(() => this.refusal()?.code === 'MINIMUM_BELOW_REQUIRED');
  readonly rowsFollow = computed(
    () =>
      (this.edit().courseLoad !== undefined || this.moves()) &&
      (this.info()?.curricula.length ?? 0) > 0,
  );

  constructor() {
    this.api
      .courseEditInfo(this.data.courseId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resp) => {
          const info = resp.data;
          this.info.set(info);
          this.code.set(info.course.courseCode);
          this.title.set(info.course.courseTitle);
          this.units.set(info.course.courseLoad);
          this.shape.set(info.course.assessmentShape ?? 'THEORY');
        },
        error: (err: HttpErrorResponse) =>
          this.loadError.set(messageOf(err) ?? 'This course could not be opened.'),
      });
  }

  placeOf(level: string, semester: string): string {
    return placementLabel(level, semester);
  }

  typeName(courseType: string): string {
    return typeOf(courseType);
  }

  setCode(value: string): void {
    this.code.set(String(value ?? '').toUpperCase());
    this.refusal.set(null);
  }

  setTitle(value: string): void {
    this.title.set(String(value ?? ''));
    this.refusal.set(null);
  }

  setShape(value: Shape): void {
    this.shape.set(value);
    this.refusal.set(null);
  }

  bump(delta: number): void {
    this.units.set(Math.min(12, Math.max(0, this.units() + delta)));
    this.refusal.set(null);
  }

  save(raiseMinimums = false): void {
    if (!this.canSave()) return;
    const edit: ICourseEdit = raiseMinimums ? { ...this.edit(), raiseMinimums: true } : this.edit();
    this.saving.set(true);
    this.refusal.set(null);
    this.api
      .editCourse(this.data.courseId, edit)
      .pipe(
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (resp) => {
          const answer = resp.data;
          const kept = answer.resultsKept;
          const raised = answer.minimumsRaised ?? [];
          this.toast.success(
            [
              `${answer.course.courseCode} saved.`,
              kept
                ? `${kept} ${kept === 1 ? 'result keeps' : 'results keep'} the course as it was.`
                : '',
              raised.length ? `Minimum raised: ${raised.join('; ')}.` : '',
            ]
              .filter(Boolean)
              .join(' '),
          );
          this.ref.close(answer);
        },
        error: (err: HttpErrorResponse) => {
          this.refusal.set({
            ...((err.error ?? {}) as ICourseEditRefusal),
            message: messageOf(err) ?? 'The course could not be saved.',
          });
          // It sits under the form, below the fold of the dialog; its scroll
          // margin keeps it clear of the sticky Save bar.
          afterNextRender(
            () => this.refusalBox()?.nativeElement.scrollIntoView({ block: 'nearest' }),
            { injector: this.injector },
          );
        },
      });
  }
}

export type CourseDeleteOutcome = 'deleted' | 'edit';

/**
 * Delete a course with no results (the user, 2026-12-24). Acheva's delete
 * also takes it off every department's curriculum; the API says why when
 * it cannot (results, old result sheets, registrations).
 */
@Component({
  selector: 'app-course-delete-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .cd-refusal { background: rgba(119, 187, 255, 0.18); color: #1f2937; padding: 8px 12px; border-radius: 8px; margin: 0; }
      ul { margin: 4px 0 0; padding-left: 18px; }
    `,
  ],
  template: `
    <div class="adm-dialog">
      @if (blocked()) {
        <h2>{{ data.courseCode }} can't be deleted</h2>
      } @else {
        <h2>Delete {{ data.courseCode }}?</h2>
      }

      @if (loadError()) {
        <p class="cd-refusal" role="alert">{{ loadError() }}</p>
      } @else if (!info()) {
        <p class="acva-caption text-neutral-500">Checking the course…</p>
      } @else if (blocked()) {
        <p class="cd-refusal acva-para-1" role="alert" data-testid="delete-refusal">{{ blocked() }}</p>
      } @else {
        @let course = info()!.course;
        <p class="acva-para-1" data-testid="delete-confirm">
          {{ course.courseCode }} ({{ course.courseTitle }}) has no results, so it can be
          deleted. It goes from the catalogue
          @if (info()!.curricula.length) {
            and from every curriculum that holds it:
          } @else {
            for good.
          }
        </p>
        @if (info()!.curricula.length) {
          <ul class="acva-para-1">
            @for (place of info()!.curricula; track $index) {
              <li>{{ place.departmentName }} · {{ placeOf(place.level, place.semester) }}</li>
            }
          </ul>
        }
        <p class="acva-caption text-neutral-500">This cannot be undone.</p>
      }

      <div class="adm-dialog__actions">
        @if (blocked()) {
          <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Close</button>
          @if (info()) {
            <button type="button" class="adm-btn" (click)="ref.close('edit')">Edit instead</button>
          }
        } @else {
          <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
          <button
            type="button"
            class="adm-btn adm-btn--danger"
            [disabled]="!info() || deleting()"
            (click)="remove()"
          >
            {{ deleting() ? 'Deleting…' : 'Delete' }}
          </button>
        }
      </div>
    </div>
  `,
})
export class CourseDeleteDialog {
  readonly ref = inject(MatDialogRef<CourseDeleteDialog, CourseDeleteOutcome | undefined>);
  readonly data = inject<ICourseDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly info = signal<ICourseEditInfo | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly refusal = signal<string | null>(null);
  readonly deleting = signal(false);
  readonly blocked = computed(() => this.refusal() ?? this.info()?.deleteRefusal ?? null);

  constructor() {
    this.api
      .courseEditInfo(this.data.courseId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resp) => this.info.set(resp.data),
        error: (err: HttpErrorResponse) =>
          this.loadError.set(messageOf(err) ?? 'This course could not be opened.'),
      });
  }

  placeOf(level: string, semester: string): string {
    return placementLabel(level, semester);
  }

  remove(): void {
    if (this.blocked() || this.deleting()) return;
    this.deleting.set(true);
    this.api
      .deleteCourse(this.data.courseId)
      .pipe(
        finalize(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (resp) => {
          this.toast.success(
            `${resp.data?.courseCode ?? this.data.courseCode} deleted from the catalogue.`,
          );
          this.ref.close('deleted');
        },
        error: (err: HttpErrorResponse) =>
          this.refusal.set(messageOf(err) ?? 'The course could not be deleted.'),
      });
  }
}
