import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { Subject, Subscription, debounceTime, distinctUntilChanged, finalize } from 'rxjs';
import {
  IAdminProfile,
  ISchool,
  ITicket,
  ITicketQuery,
  ITicketRow,
  ITicketSummary,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../core/models/admin.model';
import { WIDE_DIALOG } from '../../core/dialog';
import { AdminApiService } from '../../core/services/admin-api.service';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { personName } from '../../core/people';
import { Pager } from '../../shared/pager';
import { PhoneFilters } from '../../shared/phone-filters';
import { SkeletonTable } from '../../shared/skeleton';
import { TicketFormDialog } from './ticket-form-dialog';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  PRIORITY_LABELS,
  PRIORITY_ORDER,
  STATUS_LABELS,
  STATUS_ORDER,
  priorityChip,
  statusChip,
} from './ticket-labels';

const PAGE_SIZE = 20;

/**
 * The Logs page: every ticket the Acheva team has raised, from report to
 * resolution. Opens on what is still open — the work — not on everything.
 */
@Component({
  selector: 'app-logs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, Pager, PhoneFilters, SkeletonTable, MatFormFieldModule, MatSelectModule],
  templateUrl: './logs.html',
})
export class Logs implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = STATUS_ORDER;
  readonly statusLabels = STATUS_LABELS;
  readonly priorities = PRIORITY_ORDER;
  readonly priorityLabels = PRIORITY_LABELS;
  readonly categories = CATEGORY_ORDER;
  readonly categoryLabels = CATEGORY_LABELS;
  readonly statusChip = statusChip;
  readonly priorityChip = priorityChip;
  readonly personName = personName;

  readonly rows = signal<ITicketRow[]>([]);
  readonly total = signal(0);
  readonly loading = signal(true);
  readonly summary = signal<ITicketSummary | null>(null);
  readonly schools = signal<ISchool[]>([]);
  readonly admins = signal<IAdminProfile[]>([]);
  readonly query = signal<ITicketQuery>({ page: 1, limit: PAGE_SIZE, status: 'OPEN' });

  private readonly search$ = new Subject<string>();
  private request?: Subscription;

  constructor() {
    keepFresh(() => this.load(true));
  }

  ngOnInit(): void {
    this.search$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((search) => this.patch({ search: search.trim() || undefined }));
    this.api.schools().subscribe({ next: (resp) => this.schools.set(resp.data ?? []) });
    this.api.admins().subscribe({ next: (resp) => this.admins.set(resp.data ?? []) });
    this.load();
  }

  allCount(): number {
    const counts = this.summary()?.byStatus;
    return counts ? STATUS_ORDER.reduce((sum, status) => sum + (counts[status] ?? 0), 0) : 0;
  }

  setStatus(status: TicketStatus | undefined): void {
    this.patch({ status });
  }

  onPriority(value: TicketPriority | ''): void {
    this.patch({ priority: value || undefined });
  }

  onCategory(value: TicketCategory | ''): void {
    this.patch({ category: value || undefined });
  }

  onSchool(value: string): void {
    this.patch({ school: value || undefined });
  }

  onAssignee(value: string): void {
    this.patch({ assignee: value || undefined });
  }

  onSearch(event: Event): void {
    this.search$.next((event.target as HTMLInputElement).value);
  }

  goTo(page: number): void {
    this.query.update((query) => ({ ...query, page }));
    this.load();
  }

  open(ticket: ITicketRow): void {
    void this.router.navigate(['/logs', ticket._id]);
  }

  create(): void {
    this.dialog
      .open(TicketFormDialog, {
        ...WIDE_DIALOG,
        data: { schools: this.schools(), admins: this.admins() },
      })
      .afterClosed()
      .subscribe((created: ITicket | undefined) => {
        if (created) void this.router.navigate(['/logs', created._id]);
      });
  }

  private patch(change: Partial<ITicketQuery>): void {
    this.query.update((query) => ({ ...query, ...change, page: 1 }));
    this.load();
  }

  private load(quiet = false): void {
    // A quiet reload that overtakes the first load still shows as loading.
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.loading.set(loud);
    this.request = new Subscription();
    this.request.add(
      this.api
        .tickets(this.query())
        .pipe(finalize(() => this.loading.set(false)))
        .subscribe({
          next: (resp) => {
            this.rows.set(resp.data?.data ?? []);
            this.total.set(resp.data?.total ?? 0);
          },
          error: (err) => {
            if (loud) this.toast.error(err?.error?.message ?? 'Could not load tickets.');
          },
        }),
    );
    this.request.add(
      this.api.ticketSummary().subscribe({ next: (resp) => this.summary.set(resp.data) }),
    );
  }
}
