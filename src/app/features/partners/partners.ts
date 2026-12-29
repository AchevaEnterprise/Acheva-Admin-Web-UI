import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';

import { WIDE_DIALOG } from '../../core/dialog';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { PhoneFilters } from '../../shared/phone-filters';
import { SkeletonTable } from '../../shared/skeleton';
import { PartnerSettlementCard } from './billing/settlement-card';
import { PartnerCreateDialog } from './partner-create-dialog';
import { STATUS_LABELS, day } from './partner-rules';
import { IPartnerDetail, IPartnerRow, PartnerStatus } from './partners.model';
import { PartnersApiService } from './partners-api.service';

const STATUSES: readonly PartnerStatus[] = ['SETUP', 'LIVE', 'SUSPENDED'];

/**
 * Partners (white-label, the user 2026-12-21): resellers who sell Acheva to
 * universities as their own. Acheva sets each one up, decides what it may
 * offer, and can step in at any time; the partner's team runs the rest from
 * its own console.
 */
@Component({
  selector: 'app-partners',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatFormFieldModule, MatSelectModule, PhoneFilters, SkeletonTable, PartnerSettlementCard],
  template: `
    <div class="adm-page-head">
      <div>
        <h2 class="acva-heading-5 fw-500 m-0">Partners</h2>
        <p class="acva-para-1 text-neutral-500 m-0">
          Resellers who sell Acheva to universities under their own name. Set each one up, decide
          what it may offer, and step in when it needs you. Its team runs the rest from the
          partner console.
        </p>
      </div>
      <button type="button" class="adm-btn" data-testid="partner-new" (click)="create()">New partner</button>
    </div>

    <section class="adm-card">
      <div class="adm-filters" appPhoneFilters>
        <label class="adm-field adm-field--search">
          <span class="adm-field__label">Search</span>
          <input
            class="adm-input"
            type="search"
            name="search"
            placeholder="Name, brand or slug"
            [value]="search()"
            (input)="typed($any($event.target).value)"
            data-testid="partner-search"
          />
        </label>
        <div class="adm-field">
          <span class="adm-field__label" id="partner-status-label">Status</span>
          <mat-form-field appearance="outline" class="adm-mat">
            <mat-select
              aria-labelledby="partner-status-label"
              [value]="status()"
              (selectionChange)="pickStatus($event.value)"
              data-testid="partner-status-filter"
            >
              <mat-option value="">All</mat-option>
              @for (each of statuses; track each) {
                <mat-option [value]="each">{{ statusLabels[each] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
      </div>

      @if (loading() && !rows().length) {
        <app-skeleton-table [cols]="5" [rows]="3" />
      } @else if (!rows().length) {
        <p class="adm-empty" data-testid="partner-empty">
          @if (search() || status()) {
            No partner matches.
          } @else {
            No partners yet. New partner sets one up and emails its first owner an invite.
          }
        </p>
      } @else {
        <div class="pl__wrap">
          <table class="adm-table adm-table--rows" data-testid="partner-table">
            <thead>
              <tr>
                <th>Partner</th>
                <th>Status</th>
                <th>Universities</th>
                <th>Team</th>
                <th>Since</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.id) {
                <tr
                  tabindex="0"
                  [attr.data-testid]="'partner-row-' + row.slug"
                  (click)="open(row)"
                  (keydown.enter)="open(row)"
                >
                  <td>
                    {{ row.name }}
                    <span class="adm-cell-sub">
                      @if (row.isDefault) {
                        Every university not given to a partner
                      } @else {
                        {{ row.brandName }} · {{ row.slug }} · serials {{ row.serialPrefix }}-…
                      }
                    </span>
                  </td>
                  <td class="adm-aside">
                    @if (row.isDefault) {
                      <span class="adm-chip adm-chip--muted">Acheva's own</span>
                    } @else {
                      <span
                        class="adm-chip"
                        [class.adm-chip--brand]="row.status === 'LIVE'"
                        [class.adm-chip--outline]="row.status === 'SETUP'"
                        [class.adm-chip--muted]="row.status === 'SUSPENDED'"
                      >
                        {{ statusLabels[row.status] }}
                      </span>
                    }
                  </td>
                  <td data-label="Universities">{{ row.universities }}</td>
                  <td data-label="Team">
                    @if (row.isDefault) {
                      —
                    } @else {
                      {{ row.team }} {{ row.team === 1 ? 'member' : 'members' }}
                      @if (row.invites) {
                        <span class="adm-cell-sub">{{ row.invites }} invited</span>
                      }
                    }
                  </td>
                  <td data-label="Since">{{ date(row.createdAt) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <app-partner-settlement-card class="pl__settlement" />
  `,
  styles: `
    .pl__wrap { overflow-x: auto; }
    .pl__settlement { display: block; margin-top: 24px; }
  `,
})
export class Partners {
  private readonly api = inject(PartnersApiService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = STATUSES;
  readonly statusLabels = STATUS_LABELS;
  readonly search = signal('');
  readonly status = signal<PartnerStatus | ''>('');
  readonly rows = signal<IPartnerRow[]>([]);
  readonly loading = signal(true);
  readonly date = day;

  private readonly query$ = new Subject<{
    search: string;
    status: PartnerStatus | '';
    quiet: boolean;
  }>();
  private readonly search$ = new Subject<string>();

  constructor() {
    // The newest query wins: a slow answer to an older search never replaces it.
    this.query$
      .pipe(
        switchMap(({ search, status, quiet }) => {
          // A quiet reload that overtakes the first load still shows as loading.
          const loud = !quiet || this.loading();
          this.loading.set(loud);
          return this.api.list({ search, status }).pipe(
            map((resp) => resp.data ?? []),
            // Caught inside, so one failed read never ends the search.
            catchError(() => of(loud ? [] : this.rows())),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rows) => {
        this.rows.set(rows);
        this.loading.set(false);
      });
    keepFresh(() => this.load(this.search(), this.status(), true));
    this.search$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((search) => this.load(search, this.status()));

    const status = this.route.snapshot.queryParamMap.get('status');
    if (status && (STATUSES as readonly string[]).includes(status)) this.status.set(status as PartnerStatus);
    this.load('', this.status());
  }

  typed(value: string): void {
    this.search.set(value);
    this.search$.next(value);
  }

  pickStatus(status: PartnerStatus | ''): void {
    this.status.set(status);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { status: status || null }, replaceUrl: true });
    this.load(this.search(), status);
  }

  open(row: IPartnerRow): void {
    void this.router.navigate(['/partners', row.id]);
  }

  create(): void {
    this.dialog
      .open(PartnerCreateDialog, { ...WIDE_DIALOG, autoFocus: 'first-tabbable' })
      .afterClosed()
      .subscribe((created: IPartnerDetail | undefined) => {
        if (!created) return;
        const owner = created.team?.invites[0]?.email;
        this.toast.success(`${created.name} is set up.${owner ? ` An invite went to ${owner}.` : ''}`);
        void this.router.navigate(['/partners', created.id]);
      });
  }

  private load(search: string, status: PartnerStatus | '', quiet = false): void {
    this.query$.next({ search, status, quiet });
  }
}
