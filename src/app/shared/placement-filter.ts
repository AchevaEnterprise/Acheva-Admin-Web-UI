import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  output,
  signal,
} from '@angular/core';
import { IDepartment, IFaculty, ISchool } from '../core/models/admin.model';
import { AdminApiService } from '../core/services/admin-api.service';

export interface IPlacement {
  readonly school?: string;
  readonly faculty?: string;
  readonly department?: string;
}

/**
 * School → Faculty → Department, each optional and each narrowing the next.
 * "All" at any level means no filter from there down, so the page opens on
 * everyone rather than on whichever school happens to sort first.
 */
@Component({
  selector: 'app-placement-filter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  imports: [MatFormFieldModule, MatSelectModule],
  template: `
    <div class="adm-field">
      <label class="adm-field__label" for="pf-school">School</label>
      <mat-form-field appearance="outline" class="adm-mat">
        <mat-select id="pf-school" [value]="school()" (selectionChange)="onSchool($event.value)">
          <mat-option value="">All schools</mat-option>
          @for (item of schools(); track item._id) {
            <mat-option [value]="item._id">{{ item.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>
    <div class="adm-field">
      <label class="adm-field__label" for="pf-faculty">Faculty</label>
      <mat-form-field appearance="outline" class="adm-mat">
        <mat-select
          id="pf-faculty"
          [value]="faculty()"
          [disabled]="!school()"
          (selectionChange)="onFaculty($event.value)"
        >
          <mat-option value="">{{ school() ? 'All faculties' : 'Choose a school first' }}</mat-option>
          @for (item of faculties(); track item._id) {
            <mat-option [value]="item._id">{{ item.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>
    <div class="adm-field">
      <label class="adm-field__label" for="pf-department">Department</label>
      <mat-form-field appearance="outline" class="adm-mat">
        <mat-select
          id="pf-department"
          [value]="department()"
          [disabled]="!faculty()"
          (selectionChange)="onDepartment($event.value)"
        >
          <mat-option value="">{{ faculty() ? 'All departments' : 'Choose a faculty first' }}</mat-option>
          @for (item of departments(); track item._id) {
            <mat-option [value]="item._id">{{ item.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>
  `,
})
export class PlacementFilter implements OnInit {
  private readonly api = inject(AdminApiService);

  readonly changed = output<IPlacement>();

  readonly schools = signal<ISchool[]>([]);
  readonly faculties = signal<IFaculty[]>([]);
  readonly departments = signal<IDepartment[]>([]);
  readonly school = signal('');
  readonly faculty = signal('');
  readonly department = signal('');

  ngOnInit(): void {
    this.api.schools().subscribe({ next: (resp) => this.schools.set(resp.data ?? []) });
  }

  onSchool(id: string): void {
    this.school.set(id);
    this.faculty.set('');
    this.department.set('');
    this.faculties.set([]);
    this.departments.set([]);
    if (id) {
      this.api.faculties(id).subscribe({ next: (resp) => this.faculties.set(resp.data ?? []) });
    }
    this.emit();
  }

  onFaculty(id: string): void {
    this.faculty.set(id);
    this.department.set('');
    this.departments.set([]);
    if (id) {
      this.api.departments(id).subscribe({ next: (resp) => this.departments.set(resp.data ?? []) });
    }
    this.emit();
  }

  onDepartment(id: string): void {
    this.department.set(id);
    this.emit();
  }

  private emit(): void {
    this.changed.emit({
      school: this.school() || undefined,
      faculty: this.faculty() || undefined,
      department: this.department() || undefined,
    });
  }
}
