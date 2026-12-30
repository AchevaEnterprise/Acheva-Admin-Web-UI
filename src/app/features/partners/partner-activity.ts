import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { finalize, Subscription } from 'rxjs';

import { dayTime, messageOf } from './partner-rules';
import { AuditActorKind, IAuditChange, IAuditEvent } from './partners.model';
import { PartnersApiService } from './partners-api.service';

type Who = 'ALL' | AuditActorKind;

/** The words a change's field is shown with; anything else is shown as stored. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  name: 'Name',
  shortName: 'Short name',
  serialPrefix: 'Serial prefix',
  teamEmailDomains: 'Team email domains',
  showPoweredBy: '“Powered by Acheva”',
  status: 'Status',
  allowed: 'May offer',
  required: 'Required',
  domains: 'Addresses',
  features: 'Features on',
  primary: 'Main colour',
  secondary: 'Second colour',
  supportEmail: 'Support email',
  termsUrl: 'Terms link',
  privacyUrl: 'Privacy link',
  websiteUrl: 'Website link',
};

const PAGE = 30;

/**
 * The partner's trail, newest first: what their team did, their sign-ins,
 * and what Acheva did for them. The partner reads the same list on their
 * Activity page, with Acheva's changes marked "Acheva".
 */
@Component({
  selector: 'app-partner-activity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="adm-card" data-testid="partner-activity">
      <h3 class="adm-section-title">Activity</h3>
      <p class="pa__muted">
        Everything done in {{ name() }}'s name, newest first. They see this list too, with what
        Acheva did marked Acheva.
      </p>
      <div class="adm-tabs" role="group" aria-label="Whose changes">
        @for (option of options; track option.value) {
          <button
            type="button"
            class="adm-tab"
            [class.adm-tab--on]="who() === option.value"
            [attr.aria-pressed]="who() === option.value"
            (click)="who.set(option.value)"
            [attr.data-testid]="'activity-' + option.value.toLowerCase()"
          >
            {{ option.label }}
          </button>
        }
      </div>

      @if (failed(); as problem) {
        <div class="adm-empty">
          <p class="m-0">The activity could not be loaded. {{ problem }}</p>
          <button type="button" class="adm-link-btn mt-2" (click)="reload()">Retry</button>
        </div>
      } @else if (events(); as rows) {
        <ul class="pa__list" data-testid="activity-list">
          @for (event of rows; track event.id) {
            <li class="pa__row" [attr.data-testid]="'activity-' + event.action">
              <span
                class="adm-chip"
                [class.adm-chip--brand]="event.actor.kind === 'ACHEVA'"
                [class.adm-chip--outline]="event.actor.kind === 'PARTNER'"
              >
                {{ event.actor.kind === 'ACHEVA' ? 'Acheva' : event.actor.name }}
              </span>
              <div class="pa__what">
                <p class="m-0">{{ event.summary }}</p>
                @if (event.target) {
                  <p class="pa__target m-0">{{ event.target.label }}</p>
                }
                @if (event.changes.length) {
                  <dl class="pa__changes">
                    @for (change of event.changes; track $index) {
                      @let diff = listDiff(change);
                      @if (diff) {
                        <!-- A list (features, addresses): what came and went, not both whole lists. -->
                        @if (diff.added.length || diff.removed.length) {
                          <dt>{{ field(change) }}</dt>
                          <dd>
                            @if (diff.added.length) {
                              <span class="pa__line">Added: {{ diff.added.join(', ') }}</span>
                            }
                            @if (diff.removed.length) {
                              <span class="pa__line">Removed: {{ diff.removed.join(', ') }}</span>
                            }
                          </dd>
                        }
                      } @else {
                        <dt>{{ field(change) }}</dt>
                        <dd>
                          <span class="pa__was">{{ value(change.from) }}</span>
                          <span aria-hidden="true">→</span>
                          <span class="pa__sr">changed to</span>
                          {{ value(change.to) }}
                        </dd>
                      }
                    }
                  </dl>
                }
              </div>
              <time class="pa__when" [attr.datetime]="event.at">{{ when(event.at) }}</time>
            </li>
          } @empty {
            <li class="pa__none">Nothing here yet.</li>
          }
        </ul>
        @if (next()) {
          <div class="pa__more">
            <button
              type="button"
              class="adm-link-btn"
              [disabled]="loadingMore()"
              (click)="more()"
              data-testid="activity-more"
            >
              {{ loadingMore() ? 'Loading…' : 'Show older' }}
            </button>
          </div>
        }
      } @else {
        <p class="pa__muted m-0" aria-busy="true">Loading the activity…</p>
      }
    </section>
  `,
  styles: `
    .pa__muted { margin: 0 0 12px; color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .pa__list { margin: 0; padding: 0; list-style: none; }
    .pa__row {
      display: grid;
      grid-template-columns: minmax(90px, 160px) minmax(0, 1fr) auto;
      gap: 4px 16px;
      align-items: baseline;
      padding: 12px 0;
      border-top: 1px solid #f3f4f6;
      font-size: 0.8125rem;
      color: #374151;
    }
    .pa__row .adm-chip { justify-self: start; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pa__what { min-width: 0; overflow-wrap: anywhere; line-height: 1.5; }
    .pa__target { color: #6b7280; font-size: 0.75rem; }
    .pa__changes {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 2px 12px;
      margin: 6px 0 0;
      font-size: 0.75rem;
    }
    .pa__changes dt { color: #6b7280; }
    .pa__changes dd { margin: 0; color: #1f2937; }
    .pa__was { color: #6b7280; text-decoration: line-through; margin-right: 4px; }
    .pa__line { display: block; }
    .pa__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .pa__when { color: #6b7280; font-size: 0.75rem; white-space: nowrap; }
    .pa__none { padding: 24px 0; color: #6b7280; text-align: center; }
    .pa__more { display: flex; justify-content: center; padding-top: 16px; }
    @media (width <= 999px) {
      .pa__row { grid-template-columns: minmax(0, 1fr) auto; }
      .pa__what { grid-column: 1 / -1; }
    }
  `,
})
export class PartnerActivity {
  private readonly api = inject(PartnersApiService);

  readonly partnerId = input.required<string>();
  readonly name = input.required<string>();
  /** Bumped by the page after every change, so the newest event shows. */
  readonly version = input(0);

  readonly options: readonly { value: Who; label: string }[] = [
    { value: 'ALL', label: 'Everything' },
    { value: 'PARTNER', label: 'By the partner' },
    { value: 'ACHEVA', label: 'By Acheva' },
  ];
  readonly who = signal<Who>('ALL');
  readonly events = signal<readonly IAuditEvent[] | null>(null);
  readonly next = signal<string | null>(null);
  readonly failed = signal<string | null>(null);
  readonly loadingMore = signal(false);

  private readonly query = computed(() => ({ id: this.partnerId(), who: this.who(), version: this.version() }));
  private request?: Subscription;
  private more$?: Subscription;
  private shown: { id: string; who: Who } | null = null;

  readonly when = dayTime;

  constructor() {
    // Each new query replaces the one before: an older answer never lands.
    effect(() => {
      const query = this.query();
      untracked(() => {
        // A refresh after a change keeps the list on screen; another tab or partner does not.
        const same = this.shown?.id === query.id && this.shown?.who === query.who;
        if (!same) this.events.set(null);
        this.shown = { id: query.id, who: query.who };
        this.load(query.id, query.who, same);
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.request?.unsubscribe();
      this.more$?.unsubscribe();
    });
  }

  field(change: IAuditChange): string {
    return FIELD_LABELS[change.field] ?? change.field;
  }

  /**
   * A list's change as what was added and what was removed (null for a
   * single value). Nothing listed when only the order changed.
   */
  listDiff(change: IAuditChange): { added: string[]; removed: string[] } | null {
    if (!Array.isArray(change.from) && !Array.isArray(change.to)) return null;
    const list = (value: unknown): string[] | null =>
      Array.isArray(value) ? value.map(String) : value === null || value === undefined || value === '' ? [] : null;
    const from = list(change.from);
    const to = list(change.to);
    if (!from || !to) return null;
    const was = new Set(from);
    const now = new Set(to);
    return { added: to.filter((item) => !was.has(item)), removed: from.filter((item) => !now.has(item)) };
  }

  value(raw: unknown): string {
    if (raw === null || raw === undefined || raw === '') return 'nothing';
    const text = String(raw);
    if (text === 'true') return 'on';
    if (text === 'false') return 'off';
    return text;
  }

  reload(): void {
    this.load(this.partnerId(), this.who());
  }

  more(): void {
    const before = this.next();
    if (!before || this.loadingMore()) return;
    const who = this.who();
    this.loadingMore.set(true);
    this.more$?.unsubscribe();
    this.more$ = this.api
      .activity(this.partnerId(), { before, actor: who === 'ALL' ? null : who, limit: PAGE })
      .pipe(finalize(() => this.loadingMore.set(false)))
      .subscribe({
        next: (resp) => {
          if (who !== this.who()) return;
          this.events.update((rows) => [...(rows ?? []), ...resp.data.events]);
          this.next.set(resp.data.next);
        },
        error: () => undefined,
      });
  }

  private load(id: string, who: Who, quiet = false): void {
    this.request?.unsubscribe();
    this.more$?.unsubscribe();
    this.loadingMore.set(false);
    if (!quiet) this.failed.set(null);
    this.request = this.api.activity(id, { actor: who === 'ALL' ? null : who, limit: PAGE }).subscribe({
      next: (resp) => {
        this.failed.set(null);
        // Nothing newer: the older events already opened stay on screen.
        const newest = this.events()?.[0]?.id;
        if (quiet && newest && newest === resp.data.events[0]?.id) return;
        this.events.set(resp.data.events);
        this.next.set(resp.data.next);
      },
      error: (err: unknown) => {
        if (quiet && this.events()) return;
        this.events.set(null);
        this.failed.set(messageOf(err, 'Please try again.'));
      },
    });
  }
}
