import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { finalize } from 'rxjs';

import { ToastService } from '../../core/services/toast.service';
import { APPS, APP_LABELS, hostnameProblem, messageOf } from './partner-rules';
import { IDomainInput, IPartnerDetail, PartnerApp } from './partners.model';
import { PartnersApiService } from './partners-api.service';

interface IDomainRow {
  readonly key: number;
  readonly app: PartnerApp;
  readonly host: string;
  readonly verified: boolean;
}

const MAX_ADDRESSES = 10;
const PER_APP = 2;

/** Whether the rows say anything other than what is saved. */
function differs(partner: IPartnerDetail, rows: readonly IDomainRow[]): boolean {
  const saved = partner.domains.map((domain) => `${domain.app}|${domain.host}|${domain.verified}`).join();
  const now = rows.map((row) => `${row.app}|${row.host.trim().toLowerCase()}|${row.verified}`).join();
  return saved !== now;
}

/**
 * The addresses a partner's apps are served on. One counts only once Acheva
 * has checked it points at Acheva and ticks it; until then it serves nothing.
 */
@Component({
  selector: 'app-partner-domains',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatFormFieldModule, MatSelectModule],
  template: `
    <section class="adm-card" data-testid="partner-domains">
      <h3 class="adm-section-title">Addresses</h3>
      <p class="pd__muted">
        Where {{ partner().brandName }}'s apps open, like portal.brightedu.com. Tick one only once its
        DNS points at Acheva: until then it serves nothing. Two per app at most.
      </p>
      <p class="pd__note">The apps do not read these yet: serving them on a partner's address comes later.</p>

      @if (!rows().length) {
        <p class="pd__muted m-0">No addresses yet.</p>
      }
      @for (row of rows(); track row.key; let i = $index) {
        <div class="pd__row" [attr.data-testid]="'domain-row-' + i">
          <div class="adm-field pd__app">
            <span class="adm-field__label" [id]="'pd-app-' + row.key">App</span>
            <mat-form-field appearance="outline" class="adm-mat">
              <mat-select
                [attr.aria-labelledby]="'pd-app-' + row.key"
                [value]="row.app"
                [disabled]="busy()"
                (selectionChange)="update(row.key, { app: $event.value })"
              >
                @for (app of apps; track app) {
                  <mat-option [value]="app">{{ appLabels[app] }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>
          <label class="adm-field pd__host">
            <span class="adm-field__label">Address</span>
            <input
              class="adm-input"
              name="host"
              maxlength="253"
              autocapitalize="off"
              spellcheck="false"
              placeholder="portal.example.com"
              [value]="row.host"
              [disabled]="busy()"
              (input)="update(row.key, { host: $any($event.target).value })"
              [attr.data-testid]="'domain-host-' + i"
            />
          </label>
          <label class="adm-check pd__verified">
            <input
              type="checkbox"
              [checked]="row.verified"
              [disabled]="busy()"
              (change)="update(row.key, { verified: $any($event.target).checked })"
              [attr.data-testid]="'domain-verified-' + i"
            />
            Checked: it points at Acheva
          </label>
          <button type="button" class="adm-link-btn pd__remove" [disabled]="busy()" (click)="remove(row.key)">Remove</button>
          @if (rowProblem(row); as problem) {
            <p class="pd__problem">{{ problem }}</p>
          }
        </div>
      }

      @if (problem(); as line) {
        <p class="pd__problem" role="alert" data-testid="domains-problem">{{ line }}</p>
      }
      <div class="pd__actions">
        <button
          type="button"
          class="adm-btn adm-btn--outline"
          [disabled]="busy() || rows().length >= max"
          (click)="add()"
          data-testid="domain-add"
        >
          Add an address
        </button>
        @if (dirty()) {
          <span class="pd__spacer"></span>
          <button type="button" class="adm-btn adm-btn--outline" [disabled]="busy()" (click)="reset()">Undo changes</button>
          <button type="button" class="adm-btn" [disabled]="busy() || !!problem()" (click)="save()" data-testid="domains-save">
            {{ busy() ? 'Saving…' : 'Save addresses' }}
          </button>
        }
      </div>
    </section>
  `,
  styles: `
    .pd__muted { margin: 0 0 8px; color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .pd__note { margin: 0 0 16px; color: #2793ff; font-size: 0.75rem; }
    .pd__row {
      display: grid;
      grid-template-columns: 200px minmax(0, 1fr) auto auto;
      align-items: end;
      gap: 8px 12px;
      padding: 12px 0;
      border-top: 1px solid #f3f4f6;
    }
    .pd__row .adm-field { margin-bottom: 0; }
    .pd__verified, .pd__remove { min-height: 44px; }
    .pd__row .pd__problem { grid-column: 1 / -1; margin: 0; }
    .pd__problem { margin: 12px 0 0; color: #b91c1c; font-size: 0.8125rem; }
    .pd__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; }
    .pd__spacer { flex: 1; }
    @media (width <= 999px) {
      .pd__row { grid-template-columns: minmax(0, 1fr); align-items: stretch; }
    }
  `,
})
export class PartnerDomains {
  private readonly api = inject(PartnersApiService);
  private readonly toast = inject(ToastService);

  readonly partner = input.required<IPartnerDetail>();
  readonly changed = output<IPartnerDetail>();

  readonly apps = APPS;
  readonly appLabels = APP_LABELS;
  readonly max = MAX_ADDRESSES;
  readonly busy = signal(false);
  private nextKey = 0;

  /**
   * The addresses as saved. A new copy of the partner replaces them, except
   * while the admin has changes here that are not saved yet.
   */
  readonly rows = linkedSignal<IPartnerDetail, IDomainRow[]>({
    source: this.partner,
    computation: (partner, before) =>
      before?.source.id === partner.id && differs(before.source, before.value) ? before.value : this.saved(partner),
  });

  readonly dirty = computed(() => differs(this.partner(), this.rows()));

  readonly problem = computed(() => {
    const rows = this.rows();
    if (rows.some((row) => this.rowProblem(row))) return 'Put right the addresses marked above.';
    const hosts = rows.map((row) => row.host.trim().toLowerCase());
    if (new Set(hosts).size !== hosts.length) return 'Each address can be listed once.';
    const perApp = new Map<PartnerApp, number>();
    for (const row of rows) perApp.set(row.app, (perApp.get(row.app) ?? 0) + 1);
    const crowded = [...perApp.entries()].find(([, n]) => n > PER_APP);
    if (crowded) return `Two addresses at most for the ${APP_LABELS[crowded[0]].toLowerCase()}.`;
    return null;
  });

  rowProblem(row: IDomainRow): string | null {
    return hostnameProblem(row.host);
  }

  update(key: number, patch: Partial<Omit<IDomainRow, 'key'>>): void {
    this.rows.update((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  add(): void {
    if (this.rows().length >= MAX_ADDRESSES) return;
    const used = new Set(this.rows().map((row) => row.app));
    const app = APPS.find((each) => !used.has(each)) ?? 'STUDENT';
    this.rows.update((rows) => [...rows, { key: this.nextKey++, app, host: '', verified: false }]);
  }

  remove(key: number): void {
    this.rows.update((rows) => rows.filter((row) => row.key !== key));
  }

  reset(): void {
    this.rows.set(this.saved(this.partner()));
  }

  private saved(partner: IPartnerDetail): IDomainRow[] {
    return partner.domains.map((domain) => ({ key: this.nextKey++, app: domain.app, host: domain.host, verified: domain.verified }));
  }

  save(): void {
    if (this.problem() || this.busy()) return;
    const domains: IDomainInput[] = this.rows().map((row) => ({
      app: row.app,
      host: row.host.trim().toLowerCase(),
      verified: row.verified,
    }));
    this.busy.set(true);
    this.api
      .setDomains(this.partner().id, domains)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (resp) => {
          this.toast.success('Addresses saved.');
          this.rows.set(this.saved(resp.data));
          this.changed.emit(resp.data);
        },
        error: (err) => this.toast.error(messageOf(err, 'The addresses could not be saved.')),
      });
  }
}
