import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { Subscription, switchMap } from 'rxjs';
import { askToRaiseMinimum } from '../../core/curriculum-minimum';
import { IOverview, ISchool, ISchoolPayload } from '../../core/models/admin.model';
import { AdminApiService } from '../../core/services/admin-api.service';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { CourseDialog } from '../courses/courses';
import { DepartmentDialog, IDepartmentDialogResult } from '../departments/departments';
import { FacultyDialog, IFacultyDialogResult } from '../faculties/faculties';
import { SchoolDialog } from '../schools/school-dialog';
import { WIDE_DIALOG } from '../../core/dialog';
import { apiMessage } from '../../core/api-message';

interface IStatCard {
  label: string;
  value: number | string;
  caption: string;
  icon: string;
}

/** Dashboard Overview per the Figma: live platform stats + quick actions. */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  overview = signal<IOverview | null>(null);
  private schools: ISchool[] = [];

  readonly cards = signal<IStatCard[]>([]);

  private request?: Subscription;

  constructor() {
    keepFresh(() => this.load(true));
  }

  ngOnInit(): void {
    this.load();
  }

  private load(quiet = false): void {
    const loud = !quiet || !this.overview();
    this.request?.unsubscribe();
    this.request = new Subscription();
    this.request.add(
      this.api.overview().subscribe({
        next: (resp) => {
          this.overview.set(resp.data);
          this.cards.set([
            {
              label: 'Total Schools',
              value: resp.data.schools,
              caption: 'connected institutions',
              icon: 'account_balance',
            },
            {
              label: 'Total Faculties',
              value: resp.data.faculties,
              caption: `${resp.data.departments} departments`,
              icon: 'domain',
            },
            {
              label: 'Total Lecturers',
              value: resp.data.lecturers,
              caption: 'staff accounts',
              icon: 'badge',
            },
            {
              label: 'Total Students',
              value: resp.data.students,
              caption: `${resp.data.curriculumRows} curriculum entries`,
              icon: 'school',
            },
          ]);
        },
        error: () => {
          if (loud) this.toast.error('Could not load platform stats.');
        },
      }),
    );
    this.request.add(
      this.api.schools().subscribe({ next: (resp) => (this.schools = resp.data ?? []) }),
    );
  }

  createSchool(): void {
    this.dialog
      .open(SchoolDialog, { ...WIDE_DIALOG, data: null })
      .afterClosed()
      .subscribe((result: ISchoolPayload | undefined) => {
        if (!result) return;
        this.api.createSchool(result).subscribe({
          next: () => {
            this.toast.success('School created.');
          },
          error: (err) => this.toast.error(apiMessage(err, 'Could not create school.')),
        });
      });
  }

  createCourse(): void {
    this.dialog
      .open(CourseDialog, { data: { schools: this.schools } })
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
        // The semester's minimum may need raising (2026-12-13): asked before
        // the course exists, so "no" leaves nothing half made.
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
                  this.api
                    .upsertCurriculumEntry(course.school, {
                      ...entry,
                      courseId: created._id,
                      raiseMinimumTo: decision.raiseMinimumTo,
                    })
                    .subscribe({
                      next: () =>
                        this.toast.success(
                          `Course created and classified as ${classification}.` +
                            (decision.raiseMinimumTo
                              ? ` The semester's minimum is now ${decision.raiseMinimumTo} units.`
                              : ''),
                        ),
                      error: (err) =>
                        this.toast.error(
                          apiMessage(
                            err,
                            'Course created, but classification failed — add it via curriculum import.',
                          ),
                        ),
                    });
                },
                error: (err) =>
                  this.toast.error(err?.error?.message ?? 'Could not create course.'),
              });
            },
            error: (err) => this.toast.error(apiMessage(err, 'Could not check the semester.')),
          });
      });
  }

  createFaculty(): void {
    // The school is chosen in the dialog. This used to default to schools[0],
    // which silently filed the faculty under whichever institution happened
    // to be first in the list.
    this.dialog
      .open(FacultyDialog, { data: { faculty: null, schools: this.schools } })
      .afterClosed()
      .subscribe((result: IFacultyDialogResult | undefined) => {
        if (!result) return;
        const school = this.schools.find((s) => s._id === result.schoolId);
        this.api.createFaculty(result.schoolId, result).subscribe({
          next: () => {
            this.toast.success(
              `Faculty created${school ? ` in ${school.name}` : ''}.`,
            );
          },
          error: (err) =>
            this.toast.error(err?.error?.message ?? 'Could not create faculty.'),
        });
      });
  }

  createDepartment(): void {
    // Department needs a faculty context — route to the full page.
    void this.router.navigate(['/department']);
  }
}
