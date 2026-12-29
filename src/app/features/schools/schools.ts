import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { finalize, Subscription } from 'rxjs';
import { keepFresh } from '../../core/live-data';
import { AdminApiService } from '../../core/services/admin-api.service';
import { ToastService } from '../../core/services/toast.service';
import { ISchool, ISchoolPayload } from '../../core/models/admin.model';
import { SchoolDialog } from './school-dialog';
import { SkeletonTable } from '../../shared/skeleton';
import { WIDE_DIALOG } from '../../core/dialog';
import { apiMessage } from '../../core/api-message';
import { describeRegistrationNumberFormat } from '../../core/registration-number-format';
import { confirmFirst, switchConfirm } from '../../shared/confirm-dialog';

/** School Management — table with counts, create/edit/toggle/delete. */
@Component({
  selector: 'app-schools',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SkeletonTable],
  templateUrl: './schools.html',
  styles: `
    // Brand tint, never amber: it asks for a setting, nothing is broken.
    .schools__rule-note {
      margin: 0 0 16px;
      padding: 12px 16px;
      border-radius: 8px;
      background: rgb(119 187 255 / 12%);
      border: 1px solid rgb(119 187 255 / 45%);
      font-size: 0.8125rem;
      line-height: 1.5;
      color: #374151;

      em { font-style: normal; color: #2793ff; font-weight: 500; }
    }

    .schools__rule { font-weight: 500; color: #111827; }
    .schools__rule-example { font-variant-numeric: tabular-nums; }
    .schools__set-rule { padding-left: 0; }
  `,
})
export class Schools implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  loading = signal(false);
  schools = signal<ISchool[]>([]);
  searchTerm = signal('');

  /** Schools whose numbers are not checked yet — set up before the rule existed. */
  readonly withoutRule = computed(
    () => this.schools().filter((s) => !s.registrationNumberFormat).length,
  );

  readonly describeRule = describeRegistrationNumberFormat;

  readonly filtered = computed(() => {
    const term = this.searchTerm().toLowerCase().trim();
    if (!term) return this.schools();
    return this.schools().filter(
      (s) =>
        s.name.toLowerCase().includes(term) ||
        (s.acronym ?? '').toLowerCase().includes(term),
    );
  });

  private request?: Subscription;

  constructor() {
    keepFresh(() => this.load(true));
  }

  ngOnInit(): void {
    this.load();
  }

  load(quiet = false): void {
    // A quiet reload that overtakes the first load still shows as loading.
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.loading.set(loud);
    this.request = this.api
      .schoolsWithCounts()
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (resp) => this.schools.set(resp.data ?? []),
        error: () => {
          if (loud) this.toast.error('Could not load schools.');
        },
      });
  }

  onSearch(event: Event): void {
    this.searchTerm.set((event.target as HTMLInputElement).value);
  }

  create(): void {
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

  edit(school: ISchool): void {
    this.dialog
      .open(SchoolDialog, { ...WIDE_DIALOG, data: school })
      .afterClosed()
      .subscribe((result: ISchoolPayload | undefined) => {
        if (!result) return;
        this.api.updateSchool(school._id, result).subscribe({
          next: () => {
            this.toast.success('School updated.');
          },
          error: (err) => this.toast.error(apiMessage(err, 'Could not update school.')),
        });
      });
  }

  toggle(school: ISchool): void {
    const next = !(school.isActive ?? true);
    confirmFirst(this.dialog, switchConfirm('school', school.name, next)).subscribe(() => {
      this.api.updateSchool(school._id, { isActive: next }).subscribe({
        next: () => {
          this.toast.success(next ? 'School enabled.' : 'School disabled.');
        },
        error: () => this.toast.error('Could not update school status.'),
      });
    });
  }

}
