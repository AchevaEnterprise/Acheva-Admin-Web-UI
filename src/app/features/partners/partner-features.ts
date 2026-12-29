import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { finalize } from 'rxjs';

import { ToastService } from '../../core/services/toast.service';
import { ceilingProblem, messageOf, withoutFeature } from './partner-rules';
import { ICatalogueFeature, IPartnerDetail } from './partners.model';
import { PartnersApiService } from './partners-api.service';

interface ITicks {
  readonly allowed: ReadonlySet<string>;
  readonly required: ReadonlySet<string>;
}

function saved(partner: IPartnerDetail): ITicks {
  const keys = (on: 'allowed' | 'required') => new Set(partner.catalogue.filter((f) => f[on]).map((f) => f.key));
  return { allowed: keys('allowed'), required: keys('required') };
}

/** Whether the ticks say anything other than what is saved. */
function differs(partner: IPartnerDetail, ticks: ITicks): boolean {
  return partner.catalogue.some((f) => f.allowed !== ticks.allowed.has(f.key) || f.required !== ticks.required.has(f.key));
}

/**
 * Acheva's ceiling for one partner: what it may switch on for its
 * universities ("May offer") and what it may not switch off ("Required").
 * Ticking a feature ticks what it cannot work without; unticking one takes
 * away what needs it. Each is said in a line, never done silently.
 */
@Component({
  selector: 'app-partner-features',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="adm-card" data-testid="partner-features">
      <h3 class="adm-section-title">What they may offer</h3>
      @if (partner().isDefault) {
        <p class="pf__muted">Acheva's own universities have every feature Acheva runs.</p>
      } @else {
        <p class="pf__muted">
          {{ partner().brandName }} switches these on for each of its universities, within what you
          tick. A required feature stays on everywhere. Taking one away switches it off in every
          university that had it, and it stays off if you give it back until they switch it on.
        </p>
      }
      <p class="pf__note">
        The apps follow it: a feature switched off at a university leaves its menus, its pages close,
        and the API refuses it.
      </p>

      <div class="pf__wrap">
        <table class="adm-table pf__table">
          <thead>
            <tr>
              <th>Feature</th>
              <th class="pf__col">May offer</th>
              <th class="pf__col">Required</th>
            </tr>
          </thead>
          <tbody>
            @for (feature of partner().catalogue; track feature.key) {
              <tr [attr.data-testid]="'feature-' + feature.key">
                <td>
                  {{ feature.label }}
                  <span class="adm-cell-sub">
                    {{ feature.covers }}
                    @if (needsLine(feature); as needs) {
                      Needs {{ needs }}.
                    }
                  </span>
                </td>
                <td class="pf__col" data-label="May offer">
                  <label class="adm-check">
                    <input
                      type="checkbox"
                      [checked]="allowed().has(feature.key)"
                      [disabled]="locked()"
                      [attr.aria-label]="'Allow ' + feature.label"
                      [attr.data-testid]="'allow-' + feature.key"
                      (change)="setAllowed(feature, $any($event.target).checked)"
                    />
                  </label>
                </td>
                <td class="pf__col" data-label="Required">
                  <label class="adm-check">
                    <input
                      type="checkbox"
                      [checked]="required().has(feature.key)"
                      [disabled]="locked() || !allowed().has(feature.key)"
                      [attr.aria-label]="'Require ' + feature.label"
                      [attr.data-testid]="'require-' + feature.key"
                      (change)="setRequired(feature, $any($event.target).checked)"
                    />
                  </label>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (followed(); as line) {
        <p class="pf__followed" role="status" data-testid="features-followed">{{ line }}</p>
      }
      @if (problem(); as line) {
        <p class="pf__problem" role="alert" data-testid="features-problem">{{ line }}</p>
      }
      @if (!partner().isDefault && dirty()) {
        <div class="pf__actions">
          <button type="button" class="adm-btn adm-btn--outline" [disabled]="busy()" (click)="reset()">Undo changes</button>
          <button type="button" class="adm-btn" [disabled]="busy() || !!problem()" (click)="save()" data-testid="features-save">
            {{ busy() ? 'Saving…' : 'Save features' }}
          </button>
        </div>
      }
    </section>
  `,
  styles: `
    .pf__muted { margin: 0 0 8px; color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .pf__note { margin: 0 0 16px; color: #2793ff; font-size: 0.75rem; }
    .pf__wrap { overflow-x: auto; }
    .pf__col { width: 110px; text-align: center; }
    .pf__followed { margin: 12px 0 0; color: #374151; font-size: 0.8125rem; }
    .pf__problem { margin: 12px 0 0; color: #b91c1c; font-size: 0.8125rem; }
    .pf__actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 16px; }
    @media (width <= 999px) { .pf__col { width: auto; text-align: left; } }
  `,
})
export class PartnerFeatures {
  private readonly api = inject(PartnersApiService);
  private readonly toast = inject(ToastService);

  readonly partner = input.required<IPartnerDetail>();
  readonly changed = output<IPartnerDetail>();

  /**
   * The ticks as saved. A new copy of the partner replaces them, except while
   * the admin has ticks here that are not saved yet.
   */
  private readonly ticks = linkedSignal<IPartnerDetail, ITicks>({
    source: this.partner,
    computation: (partner, before) =>
      before?.source.id === partner.id && differs(before.source, before.value) ? before.value : saved(partner),
  });
  readonly allowed = computed(() => this.ticks().allowed);
  readonly required = computed(() => this.ticks().required);
  readonly followed = linkedSignal<IPartnerDetail, string | null>({ source: this.partner, computation: () => null });
  readonly busy = signal(false);

  readonly locked = computed(() => this.partner().isDefault || this.busy());
  readonly problem = computed(() => ceilingProblem(this.partner().catalogue, this.allowed(), this.required()));
  readonly dirty = computed(() => differs(this.partner(), this.ticks()));

  needsLine(feature: ICatalogueFeature): string {
    return feature.needs.map((group) => group.map((need) => need.label).join(' or ')).join(' and ');
  }

  setAllowed(feature: ICatalogueFeature, on: boolean): void {
    const allowed = new Set(this.allowed());
    const required = new Set(this.required());
    if (on) {
      allowed.add(feature.key);
      const added = this.withNeeds(allowed, feature.key);
      this.followed.set(added.length ? `Also allowed, because ${feature.label} needs it: ${this.labels(added)}.` : null);
    } else {
      const gone = withoutFeature(this.partner().catalogue, allowed, feature.key);
      for (const key of [feature.key, ...gone]) {
        allowed.delete(key);
        required.delete(key);
      }
      this.followed.set(gone.length ? `Also taken away, because they need ${feature.label}: ${this.labels(gone)}.` : null);
    }
    this.ticks.set({ allowed, required });
  }

  setRequired(feature: ICatalogueFeature, on: boolean): void {
    const required = new Set(this.required());
    if (on) {
      // What a required feature needs must be required too. It is already
      // allowed: the allowed set meets its own needs, or the problem line says not.
      required.add(feature.key);
      const added = this.withNeeds(required, feature.key);
      this.followed.set(added.length ? `Also required, because ${feature.label} needs it: ${this.labels(added)}.` : null);
    } else {
      const gone = withoutFeature(this.partner().catalogue, required, feature.key);
      required.delete(feature.key);
      for (const key of gone) required.delete(key);
      this.followed.set(gone.length ? `No longer required either, because they need ${feature.label}: ${this.labels(gone)}.` : null);
    }
    this.ticks.set({ allowed: this.allowed(), required });
  }

  reset(): void {
    this.ticks.set(saved(this.partner()));
    this.followed.set(null);
  }

  save(): void {
    if (this.problem() || this.busy()) return;
    const order = this.partner().catalogue.map((feature) => feature.key);
    this.busy.set(true);
    this.api
      .setFeatures(this.partner().id, {
        allowed: order.filter((key) => this.allowed().has(key)),
        required: order.filter((key) => this.required().has(key)),
      })
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (resp) => {
          this.toast.success('Features saved. The partner sees them at once.');
          this.ticks.set(saved(resp.data));
          this.changed.emit(resp.data);
        },
        error: (err) => this.toast.error(messageOf(err, 'The features could not be saved.')),
      });
  }

  /**
   * Ticks what `key` cannot work without, where there is only one way to
   * meet the need ("Old results needs the Management portal"). A need with a
   * choice ("dues or school fees") is left for the admin, and the problem
   * line says so.
   */
  private withNeeds(on: Set<string>, key: string): string[] {
    const byKey = new Map(this.partner().catalogue.map((feature) => [feature.key, feature]));
    const added: string[] = [];
    const queue = [key];
    while (queue.length) {
      const feature = byKey.get(queue.shift()!);
      for (const group of feature?.needs ?? []) {
        if (group.length !== 1 || group.some((need) => on.has(need.key))) continue;
        on.add(group[0].key);
        added.push(group[0].key);
        queue.push(group[0].key);
      }
    }
    return added;
  }

  private labels(keys: readonly string[]): string {
    const byKey = new Map(this.partner().catalogue.map((feature) => [feature.key, feature.label]));
    return keys.map((key) => byKey.get(key) ?? key).join(', ');
  }
}
