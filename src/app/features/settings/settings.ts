import {
  ChangeDetectionStrategy,
  Component,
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
import { finalize, Subscription } from 'rxjs';
import { SEMESTERS, SESSIONS } from '../../core/constants';
import { ISchool, ISchoolSettings } from '../../core/models/admin.model';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { AdminApiService } from '../../core/services/admin-api.service';
import { keepFresh, sameValues } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { DevicesCard } from './devices-card';

/**
 * Academic-session control: the school's ACTIVE session/semester + the
 * student self-edit grace window. Staff apps inherit these values, so
 * Course Advisors stop typing sessions freehand.
 */
@Component({
  selector: 'app-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatSelectModule, DevicesCard],
  templateUrl: './settings.html',
})
export class Settings implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  readonly semesters = SEMESTERS;
  readonly sessions = SESSIONS;

  schools = signal<ISchool[]>([]);
  selectedSchoolId = signal('');
  current = signal<ISchoolSettings | null>(null);
  saving = signal(false);

  form = new FormGroup({
    activeSession: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\d{4}\/\d{4}$/)],
    }),
    activeSemester: new FormControl<string>(SEMESTERS[0], {
      nonNullable: true,
      validators: [Validators.required],
    }),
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
          this.load();
        }
      },
    });
  }

  onSchoolChange(schoolId: string): void {
    this.selectedSchoolId.set(schoolId);
    this.load();
  }

  load(quiet = false): void {
    if (!this.selectedSchoolId()) return;
    this.request?.unsubscribe();
    this.request = this.api.settings(this.selectedSchoolId()).subscribe({
      next: (resp) => {
        this.current.set(resp.data);
        // A form being filled in is not written over by a quiet reload.
        if (quiet && this.form.dirty) return;
        this.form.markAsPristine();
        if (resp.data) {
          this.form.patchValue({
            activeSession: resp.data.activeSession,
            activeSemester: resp.data.activeSemester,
          });
        }
      },
    });
  }

  setSemester(semester: string): void {
    this.form.controls.activeSemester.setValue(semester);
    this.form.markAsDirty();
  }

  /** Suggested next session, e.g. 2026/2027 → 2027/2028. */
  nextSession(): string {
    const current = this.current()?.activeSession;
    if (!current) return '';
    const [start] = current.split('/').map(Number);
    return `${start + 1}/${start + 2}`;
  }

  rollingOver = signal(false);

  rollover(): void {
    const settings = this.current();
    if (!settings) return;
    const toSession = this.nextSession();
    const data: IConfirmData = {
      title: `Advance to ${toSession}?`,
      message:
        `Every student below their department's final level is promoted one ` +
        `level (100→200→…), Course Advisor cohort mappings are recomputed, ` +
        `every department transfer approved for ${settings.activeSession} ` +
        `takes effect, and ${toSession} · 1ST SEMESTER becomes the active ` +
        `session. Final-level students are left untouched. This cannot be ` +
        `undone from the UI.`,
      confirmLabel: 'Advance session',
      destructive: true,
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed: boolean) => {
        if (!confirmed) return;
        this.rollingOver.set(true);
        this.api
          .rolloverSession(this.selectedSchoolId(), {
            fromSession: settings.activeSession,
            toSession,
          })
          .pipe(finalize(() => this.rollingOver.set(false)))
          .subscribe({
            next: (resp) => {
              const s = resp.data;
              const moves = Object.entries(s.promotedByLevel)
                .map(([step, count]) => `${step}: ${count}`)
                .join(' · ');
              this.toast.success(
                `Now in ${s.toSession}. Promoted — ${moves || 'none'} · ` +
                  `${s.finalLevelUntouched} final-level untouched · ` +
                  `${s.advisorsRemapped} advisors remapped · ` +
                  `${s.transfersApplied ?? 0} approved transfer(s) carried out.`,
              );
            },
            error: (err) =>
              this.toast.error(err?.error?.message ?? 'Rollover failed.'),
          });
      });
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.error('Enter a session like 2026/2027.');
      return;
    }
    this.saving.set(true);
    const sent = this.form.getRawValue();
    this.api
      .updateSettings(this.selectedSchoolId(), sent)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (resp) => {
          this.current.set(resp.data);
          if (sameValues(this.form.getRawValue(), sent)) this.form.markAsPristine();
          this.toast.success(
            `Active session set: ${resp.data.activeSession} · ${resp.data.activeSemester}`,
          );
        },
        error: (err) =>
          this.toast.error(err?.error?.message ?? 'Could not save settings.'),
      });
  }
}
