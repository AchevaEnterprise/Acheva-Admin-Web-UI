import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { finalize, Observable, Subscription } from 'rxjs';

import { environment } from '../../../environments/environment';
import { IAPIResponse } from '../../core/models/api-response.model';
import { WIDE_DIALOG } from '../../core/dialog';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { confirmFirst, ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { Skeleton } from '../../shared/skeleton';
import { PartnerBillingSummary } from './billing/billing-summary';
import { PartnerActivity } from './partner-activity';
import { EditPartnerDialog, ISuspendResult, SuspendPartnerDialog } from './partner-dialogs';
import { PartnerDomains } from './partner-domains';
import { PartnerExports } from './partner-exports';
import { PartnerFeatures } from './partner-features';
import { day, domainList, messageOf, STATUS_LABELS } from './partner-rules';
import { PartnerTeam } from './partner-team';
import { PartnerUniversities } from './partner-universities';
import { IBrandImage, IPartnerDetail, IUpdatePartner, PartnerStatus } from './partners.model';
import { isObjectId, PartnersApiService } from './partners-api.service';

const HEX = /^#[0-9a-f]{6}$/i;
const ASSET_PATH = /^\/branding\/assets\/[a-z0-9-]+\/[a-z-]+(\?v=\d+)?$/;

/**
 * One partner, as Acheva runs it: its standing, details and brand on the
 * side; its universities, feature ceiling, team, addresses and trail in the
 * main column. Each section saves on its own and hands the page the fresh
 * partner, so everything on screen is the API's latest answer.
 */
@Component({
  selector: 'app-partner-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    Skeleton,
    PartnerUniversities,
    PartnerFeatures,
    PartnerTeam,
    PartnerDomains,
    PartnerExports,
    PartnerActivity,
    PartnerBillingSummary,
  ],
  template: `
    <p class="adm-back m-0 mb-3 acva-para-1">
      <a routerLink="/partners" class="text-neutral-500">← All partners</a>
    </p>

    @if (loading() && !partner()) {
      <section class="adm-card">
        <app-skeleton width="30%" height="1.25rem" />
        <app-skeleton width="70%" height="1rem" class="mt-3" />
        <app-skeleton width="100%" height="12rem" class="mt-4" />
      </section>
    } @else if (partner(); as p) {
      <div class="adm-page-head adm-page-head--record">
        <div>
          <p class="acva-para-1 text-neutral-500 m-0">
            {{ p.isDefault ? "Acheva's own partner" : 'Partner' }} · since {{ when(p.createdAt) }}
          </p>
          <h2 class="acva-heading-5 fw-500 m-0" data-testid="partner-detail-name">{{ p.name }}</h2>
        </div>
        @if (p.isDefault) {
          <span class="adm-chip adm-chip--muted" data-testid="partner-detail-status">Always live</span>
        } @else {
          <span
            class="adm-chip"
            data-testid="partner-detail-status"
            [class.adm-chip--brand]="p.status === 'LIVE'"
            [class.adm-chip--outline]="p.status === 'SETUP'"
            [class.adm-chip--muted]="p.status === 'SUSPENDED'"
          >
            {{ statusLabels[p.status] }}
          </span>
        }
      </div>

      <div class="pdp">
        <aside class="pdp__side">
          <section class="adm-card" data-testid="partner-status-card">
            <h3 class="adm-section-title">Standing</h3>
            @if (p.isDefault) {
              <p class="pdp__muted m-0">
                Acheva itself: always live. Every university not given to a partner is here.
              </p>
            } @else {
              @switch (p.status) {
                @case ('SETUP') {
                  <p class="pdp__muted">
                    Setting up: their team can sign in, set their brand and switch features for their
                    universities. Their addresses show Acheva's brand until they are live.
                  </p>
                }
                @case ('LIVE') {
                  <p class="pdp__muted">
                    Live: their checked addresses serve their brand. The apps show it once they carry
                    partners' brands.
                  </p>
                }
                @case ('SUSPENDED') {
                  <p class="pdp__muted">
                    Suspended on {{ when(p.suspendedAt) }}. Their team is signed out and cannot sign in, and
                    their addresses show Acheva's brand. Each of their universities was moved to Acheva or
                    closed when they were suspended.
                  </p>
                  <dl class="adm-dl">
                    <dt>Reason given</dt>
                    <dd data-testid="partner-suspended-reason">{{ p.suspendedReason || '—' }}</dd>
                  </dl>
                  <p class="pdp__muted mt-2">Their team reads this reason when the console refuses them.</p>
                }
              }
              <div class="pdp__actions">
                @if (p.status === 'SETUP') {
                  <button type="button" class="adm-btn" [disabled]="busy()" (click)="setStatus(p, 'LIVE')" data-testid="partner-set-live">
                    Set live
                  </button>
                }
                @if (p.status === 'SUSPENDED') {
                  <button
                    type="button"
                    class="adm-btn"
                    [disabled]="busy()"
                    (click)="setStatus(p, 'LIVE')"
                    data-testid="partner-resume-live"
                  >
                    Resume as live
                  </button>
                  <button
                    type="button"
                    class="adm-btn adm-btn--outline"
                    [disabled]="busy()"
                    (click)="setStatus(p, 'SETUP')"
                    data-testid="partner-resume-setup"
                  >
                    Resume while setting up
                  </button>
                } @else {
                  @if (p.status === 'LIVE') {
                    <button
                      type="button"
                      class="adm-btn adm-btn--outline"
                      [disabled]="busy()"
                      (click)="setStatus(p, 'SETUP')"
                      data-testid="partner-back-to-setup"
                    >
                      Back to setting up
                    </button>
                  }
                  <button
                    type="button"
                    class="adm-btn adm-btn--danger"
                    [disabled]="busy()"
                    (click)="suspend(p)"
                    data-testid="partner-suspend"
                  >
                    Suspend…
                  </button>
                }
              </div>
            }
          </section>

          @if (!p.isDefault) {
            <app-partner-billing-summary [partnerId]="p.id" [version]="version()" />
          }

          <section class="adm-card" data-testid="partner-details-card">
            <h3 class="adm-section-title">Details</h3>
            <dl class="adm-dl">
              <dt>Brand</dt>
              <dd>{{ p.brandName }}</dd>
              <dt>Slug</dt>
              <dd data-testid="partner-detail-slug">{{ p.slug }}</dd>
              <dt>Serials</dt>
              <dd data-testid="partner-detail-prefix">{{ p.serialPrefix }}-…</dd>
              @if (!p.isDefault) {
                <dt>Team emails</dt>
                <dd data-testid="partner-detail-domains">
                  {{ p.teamEmailDomains.length ? domains(p.teamEmailDomains) : 'Any address' }}
                </dd>
              }
              <dt>Acheva's note</dt>
              <dd class="pdp__note" data-testid="partner-detail-note">{{ p.achevaNote || 'None' }}</dd>
            </dl>
            @if (!p.isDefault) {
              <div class="pdp__switch">
                <span id="pdp-powered-label">"Powered by Acheva"</span>
                <button
                  type="button"
                  role="switch"
                  class="adm-toggle"
                  aria-labelledby="pdp-powered-label"
                  [class.adm-toggle--on]="p.showPoweredBy"
                  [attr.aria-checked]="p.showPoweredBy"
                  [disabled]="busy()"
                  (click)="togglePoweredBy(p)"
                  data-testid="partner-powered-by"
                ></button>
              </div>
              <p class="pdp__hint">
                Off: their clients never read Acheva's name. Saved now; the apps show it once they carry
                partners' brands.
              </p>
            }
            <div class="pdp__actions">
              <button type="button" class="adm-btn adm-btn--outline" [disabled]="busy()" (click)="edit(p)" data-testid="partner-edit">
                Edit details
              </button>
            </div>
          </section>

          <section class="adm-card" data-testid="partner-brand-card">
            <h3 class="adm-section-title">Their brand</h3>
            @if (p.branding.updatedAt) {
              <p class="pdp__muted">Set by their team, last on {{ when(p.branding.updatedAt) }}. Only they change it.</p>
            } @else {
              <p class="pdp__muted">Their team has not set it yet. Only they change it.</p>
            }
            <dl class="adm-dl">
              <dt>Name</dt>
              <dd>{{ p.branding.name }}</dd>
              <dt>Short name</dt>
              <dd>{{ p.branding.shortName || '—' }}</dd>
              <dt>Main colour</dt>
              <dd class="pdp__colour">
                @if (hex(p.branding.primary); as colour) {
                  <span class="pdp__swatch" [style.background-color]="colour" aria-hidden="true"></span>
                }
                {{ p.branding.primary || '—' }}
              </dd>
              <dt>Second colour</dt>
              <dd class="pdp__colour">
                @if (hex(p.branding.secondary); as colour) {
                  <span class="pdp__swatch" [style.background-color]="colour" aria-hidden="true"></span>
                }
                {{ p.branding.secondary || '—' }}
              </dd>
              <dt>Support email</dt>
              <dd>{{ p.branding.supportEmail || '—' }}</dd>
              <dt>Website</dt>
              <dd>{{ p.branding.websiteUrl || '—' }}</dd>
              <dt>Terms</dt>
              <dd>{{ p.branding.termsUrl || '—' }}</dd>
              <dt>Privacy</dt>
              <dd>{{ p.branding.privacyUrl || '—' }}</dd>
            </dl>
            <div class="pdp__images">
              @for (image of images(p); track image.label) {
                <figure class="pdp__figure" [class.pdp__figure--dark]="image.dark">
                  @if (image.src; as src) {
                    <img [src]="src" [alt]="p.branding.name + ' ' + image.label.toLowerCase()" loading="lazy" />
                  } @else {
                    <span class="pdp__none">None</span>
                  }
                  <figcaption>{{ image.label }}</figcaption>
                </figure>
              }
            </div>
          </section>
        </aside>

        <div class="pdp__main">
          <app-partner-universities [partner]="p" (changed)="changed($event)" (reload)="reload()" />
          @if (p.exports.length || p.closed.length) {
            <app-partner-exports [partner]="p" (changed)="changed($event)" (refreshed)="partner.set($event)" />
          }
          <app-partner-features [partner]="p" (changed)="changed($event)" />
          @if (!p.isDefault && p.team) {
            <app-partner-team [partner]="p" (changed)="reload()" />
            <app-partner-domains [partner]="p" (changed)="changed($event)" />
          }
          <app-partner-activity [partnerId]="p.id" [name]="p.brandName" [version]="version()" />
        </div>
      </div>
    } @else {
      <p class="adm-empty" data-testid="partner-missing">This partner could not be found.</p>
    }
  `,
  styles: `
    .pdp {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 300px;
      gap: 24px;
      align-items: start;
    }
    .pdp__side { grid-column: 2; grid-row: 1; display: flex; flex-direction: column; gap: 24px; min-width: 0; }
    .pdp__main { grid-column: 1; grid-row: 1; display: flex; flex-direction: column; gap: 24px; min-width: 0; }
    @media (width <= 1100px) {
      .pdp { grid-template-columns: minmax(0, 1fr); }
      .pdp__side, .pdp__main { grid-column: 1; grid-row: auto; }
    }
    /* The side cards are narrow: a label takes what it needs, its value the rest. */
    .pdp__side .adm-dl { grid-template-columns: max-content minmax(0, 1fr); column-gap: 12px; }
    .pdp__muted { margin: 0 0 12px; color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .pdp__hint { margin: 8px 0 0; color: #6b7280; font-size: 0.75rem; line-height: 1.45; }
    .pdp__note { white-space: pre-line; }
    .pdp__actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .pdp__actions .adm-btn { min-height: 44px; }
    .pdp__switch {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 16px;
      font-size: 0.8125rem;
      color: #374151;
    }
    .pdp__colour { display: flex; align-items: center; gap: 8px; }
    .pdp__swatch { width: 16px; height: 16px; flex: none; border: 1px solid #e5e7eb; border-radius: 4px; }
    .pdp__images { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 16px; }
    .pdp__figure {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      margin: 0;
      font-size: 0.75rem;
      color: #6b7280;
    }
    .pdp__figure img,
    .pdp__none {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 80px;
      height: 56px;
      padding: 6px;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      background: #fff;
      object-fit: contain;
      box-sizing: border-box;
    }
    .pdp__figure--dark img { background: #374151; }
  `,
})
export class PartnerDetail {
  private readonly api = inject(PartnersApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly partner = signal<IPartnerDetail | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  /** Bumped after every change, so the activity shows it. */
  readonly version = signal(0);
  private id: string | null = null;
  private request?: Subscription;

  readonly statusLabels = STATUS_LABELS;
  readonly when = day;
  readonly domains = domainList;

  constructor() {
    keepFresh(() => this.reload());
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id');
      this.partner.set(null);
      // A crafted address never reaches the API as a path segment.
      if (!isObjectId(id)) {
        this.id = null;
        this.loading.set(false);
        return;
      }
      this.id = id;
      this.load(id);
    });
    this.destroyRef.onDestroy(() => this.request?.unsubscribe());
  }

  /** A section saved and sent back the partner as it now stands. */
  changed(detail: IPartnerDetail): void {
    this.partner.set(detail);
    this.version.update((n) => n + 1);
  }

  reload(): void {
    if (this.id) this.load(this.id, true);
  }

  hex(value: string | null | undefined): string | null {
    return value && HEX.test(value) ? value : null;
  }

  /** Only the API's own asset paths are ever loaded as images. */
  images(p: IPartnerDetail): { label: string; src: string | null; dark: boolean }[] {
    const src = (image: IBrandImage | null) =>
      image && ASSET_PATH.test(image.path) ? `${environment.BASE_URL}${image.path}` : null;
    return [
      { label: 'Logo', src: src(p.branding.logo), dark: false },
      { label: 'Logo on dark', src: src(p.branding.logoOnDark), dark: true },
      { label: 'Icon', src: src(p.branding.icon), dark: false },
    ];
  }

  setStatus(p: IPartnerDetail, status: PartnerStatus): void {
    const data: IConfirmData =
      p.status === 'SUSPENDED'
        ? {
            title: `Lift ${p.name}'s suspension?`,
            message:
              status === 'LIVE'
                ? 'Their team can sign in again at once, and they show as live.'
                : 'Their team can sign in again at once, and they are back to setting up.',
            confirmLabel: status === 'LIVE' ? 'Resume as live' : 'Resume while setting up',
          }
        : status === 'LIVE'
          ? {
              title: `Set ${p.name} live?`,
              message: 'Their console shows them as live, and their checked addresses serve their brand from now on.',
              confirmLabel: 'Set live',
            }
          : {
              title: `Put ${p.name} back to setting up?`,
              message: "Their console shows them as setting up again, and their addresses show Acheva's brand until they are live.",
              confirmLabel: 'Back to setting up',
            };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((yes) => {
        if (!yes) return;
        this.save(
          this.api.setStatus(p.id, status),
          p.status === 'SUSPENDED' ? `${p.name} can sign in again.` : `${p.name} is ${STATUS_LABELS[status].toLowerCase()}.`,
          'The standing could not be changed.',
        );
      });
  }

  /** A reason, and a decision for every university it holds (white-label §9). */
  suspend(p: IPartnerDetail): void {
    this.dialog
      .open(SuspendPartnerDialog, { ...WIDE_DIALOG, data: p, autoFocus: 'first-tabbable' })
      .afterClosed()
      .subscribe((result?: ISuspendResult) => {
        if (!result) return;
        const closing = result.universities.filter((decision) => decision.outcome === 'EXPORT_AND_CLOSE').length;
        this.save(
          this.api.setStatus(p.id, 'SUSPENDED', result.reason, result.universities),
          closing ? `${p.name} is suspended. What you closed is being exported.` : `${p.name} is suspended.`,
          'The partner could not be suspended.',
        );
      });
  }

  togglePoweredBy(p: IPartnerDetail): void {
    const on = !p.showPoweredBy;
    confirmFirst(this.dialog, on
        ? { title: 'Show "Powered by Acheva"?', message: `${p.name}'s clients will see Acheva's name in their apps.`, confirmLabel: 'Show it' }
        : { title: 'Hide "Powered by Acheva"?', message: `${p.name}'s clients will no longer see Acheva's name in their apps.`, confirmLabel: 'Hide it' }).subscribe(() => {
      this.save(
        this.api.update(p.id, { showPoweredBy: on }),
        on ? '"Powered by Acheva" will show.' : '"Powered by Acheva" is hidden.',
        'The setting could not be saved.',
      );
    });
  }

  edit(p: IPartnerDetail): void {
    this.dialog
      .open(EditPartnerDialog, { ...WIDE_DIALOG, data: p, autoFocus: 'first-tabbable' })
      .afterClosed()
      .subscribe((changes?: IUpdatePartner) => {
        if (!changes) return;
        if (!Object.keys(changes).length) return;
        this.save(this.api.update(p.id, changes), 'Details saved.', 'The details could not be saved.');
      });
  }

  private save(request: Observable<IAPIResponse<IPartnerDetail>>, done: string, failed: string): void {
    this.busy.set(true);
    request.pipe(finalize(() => this.busy.set(false))).subscribe({
      next: (resp) => {
        this.toast.success(done);
        this.changed(resp.data);
      },
      error: (err: unknown) => {
        this.toast.error(messageOf(err, failed));
        this.reload();
      },
    });
  }

  private load(id: string, quiet = false): void {
    const loud = !quiet || this.loading();
    this.request?.unsubscribe();
    this.loading.set(loud);
    this.request = this.api
      .detail(id)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (resp) => {
          this.partner.set(resp.data);
          if (quiet) this.version.update((n) => n + 1);
        },
        error: () => {
          // A failed reload leaves the partner on screen.
          if (loud) this.partner.set(null);
        },
      });
  }
}
