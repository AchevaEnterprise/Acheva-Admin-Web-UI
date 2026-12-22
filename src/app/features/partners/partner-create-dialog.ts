import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatDialogRef } from '@angular/material/dialog';
import { finalize } from 'rxjs';

import {
  domainList,
  emailAllowedFor,
  emailDomainsProblem,
  isEmail,
  messageOf,
  parseDomains,
  prefixFrom,
  serialPrefixProblem,
  slugFrom,
  slugProblem,
} from './partner-rules';
import { IPartnerDetail } from './partners.model';
import { PartnersApiService } from './partners-api.service';

/**
 * A new partner and its first owner's invite. The partner starts "Setting
 * up": its team can sign in and set its brand, and nothing of it is served
 * until Acheva sets it live and checks its addresses.
 */
@Component({
  selector: 'app-partner-create-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <!-- [formGroup] is what makes (ngSubmit) fire; without it the page reloads. -->
    <form class="adm-dialog adm-dialog--wide" [formGroup]="form" (ngSubmit)="save()" data-testid="partner-create-form">
      <h2>New partner</h2>
      <p>
        It starts as Setting up: its team signs in to the partner console and sets its brand.
        Every feature is allowed until you change that on its page.
      </p>

      <label>
        Business name
        <input class="adm-input" formControlName="name" maxlength="120" placeholder="e.g. BrightEdu Ltd" data-testid="pc-name" />
      </label>

      <label>
        Product name <small class="pcd__opt">optional</small>
        <input
          class="adm-input"
          formControlName="brandName"
          maxlength="60"
          placeholder="What their universities read, e.g. BrightEdu"
          data-testid="pc-brand"
        />
        <span class="pcd__hint">Their business name if blank. Their team can change it later.</span>
      </label>

      <div class="pcd__grid">
        <label>
          Slug
          <input
            class="adm-input"
            formControlName="slug"
            maxlength="30"
            placeholder="brightedu"
            autocapitalize="off"
            spellcheck="false"
            (input)="slugByHand.set(true)"
            data-testid="pc-slug"
          />
          @if (slugError(); as problem) {
            <span class="pcd__problem" data-testid="pc-slug-problem">{{ problem }}</span>
          } @else {
            <span class="pcd__hint">Names their brand images and test addresses. It cannot change later.</span>
          }
        </label>

        <label>
          Serial prefix
          <input
            class="adm-input pcd__prefix"
            formControlName="serialPrefix"
            maxlength="3"
            placeholder="EDN"
            autocapitalize="characters"
            spellcheck="false"
            (input)="prefixByHand.set(true)"
            data-testid="pc-prefix"
          />
          @if (prefixError(); as problem) {
            <span class="pcd__problem" data-testid="pc-prefix-problem">{{ problem }}</span>
          } @else {
            <span class="pcd__hint">
              Starts every serial their universities issue: {{ prefixShown() }}-4F2K-9QX7-L3MD.
            </span>
          }
        </label>
      </div>

      <label>
        Team email domains <small class="pcd__opt">optional</small>
        <input
          class="adm-input"
          formControlName="teamEmailDomains"
          maxlength="500"
          placeholder="brightedu.com, brightedu.ng"
          autocapitalize="off"
          spellcheck="false"
          data-testid="pc-domains"
        />
        @if (domainsError(); as problem) {
          <span class="pcd__problem" data-testid="pc-domains-problem">{{ problem }}</span>
        } @else {
          <span class="pcd__hint">Their team can only use these addresses. Blank: any address.</span>
        }
      </label>

      <label>
        First owner's email
        <input
          class="adm-input"
          type="email"
          formControlName="ownerEmail"
          maxlength="254"
          placeholder="ada@brightedu.com"
          autocapitalize="off"
          spellcheck="false"
          data-testid="pc-owner"
        />
        @if (ownerError(); as problem) {
          <span class="pcd__problem" data-testid="pc-owner-problem">{{ problem }}</span>
        } @else {
          <span class="pcd__hint">
            They are emailed an invite that works for 7 days. The link is never shown here: opening
            it from their inbox is how they prove the address is theirs.
          </span>
        }
      </label>

      <label>
        Acheva's note <small class="pcd__opt">optional · only Acheva sees it</small>
        <textarea
          class="adm-input adm-textarea"
          formControlName="achevaNote"
          maxlength="1000"
          rows="3"
          placeholder="e.g. Agreed at the 18 December meeting; reviewed in March."
          data-testid="pc-note"
        ></textarea>
      </label>

      @if (error(); as problem) {
        <p class="pcd__error" role="alert" data-testid="pc-error">{{ problem }}</p>
      }

      <div class="adm-dialog__actions">
        <button type="button" class="adm-btn adm-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="adm-btn" [disabled]="busy() || !ready()" data-testid="pc-create">
          {{ busy() ? 'Setting up…' : 'Set up and invite' }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .pcd__grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 16px; }
    @media (width <= 640px) { .pcd__grid { grid-template-columns: 1fr; } }
    .pcd__opt { font-weight: 400; color: #6b7280; }
    .pcd__hint { font-size: 0.75rem; font-weight: 400; line-height: 1.45; color: #6b7280; }
    .pcd__problem { font-size: 0.75rem; font-weight: 400; line-height: 1.45; color: #b91c1c; }
    .pcd__prefix { text-transform: uppercase; letter-spacing: 0.08em; }
    .pcd__error {
      margin: 16px 0 0;
      padding: 10px 14px;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: #fff6f6;
      color: #8a1f1f;
      font-size: 0.8125rem;
    }
  `,
})
export class PartnerCreateDialog {
  readonly ref = inject(MatDialogRef<PartnerCreateDialog, IPartnerDetail>);
  private readonly api = inject(PartnersApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2)] }),
    brandName: new FormControl('', { nonNullable: true }),
    slug: new FormControl('', { nonNullable: true }),
    serialPrefix: new FormControl('', { nonNullable: true }),
    teamEmailDomains: new FormControl('', { nonNullable: true }),
    ownerEmail: new FormControl('', { nonNullable: true }),
    achevaNote: new FormControl('', { nonNullable: true }),
  });

  /** Typed into by hand: the name no longer fills it in. */
  readonly slugByHand = signal(false);
  readonly prefixByHand = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly domains = computed(() => parseDomains(this.value().teamEmailDomains ?? ''));
  readonly slugError = computed(() => {
    const slug = this.value().slug ?? '';
    return slug ? slugProblem(slug) : null;
  });
  readonly prefixError = computed(() => {
    const prefix = this.value().serialPrefix ?? '';
    return prefix ? serialPrefixProblem(prefix) : null;
  });
  readonly prefixShown = computed(() => this.value().serialPrefix || 'EDN');
  readonly domainsError = computed(() => emailDomainsProblem(this.domains()));
  readonly ownerError = computed(() => {
    const email = (this.value().ownerEmail ?? '').trim();
    if (!email) return null;
    if (!isEmail(email)) return 'Enter a full email address.';
    if (!emailAllowedFor(email, this.domains())) return `Use an address on ${domainList(this.domains())}.`;
    return null;
  });
  readonly ready = computed(() => {
    const value = this.value();
    return (
      (value.name ?? '').trim().length >= 2 &&
      !!value.slug &&
      !slugProblem(value.slug) &&
      !!value.serialPrefix &&
      !serialPrefixProblem(value.serialPrefix) &&
      !this.domainsError() &&
      isEmail(value.ownerEmail ?? '') &&
      !this.ownerError()
    );
  });

  constructor() {
    const { name, slug, serialPrefix } = this.form.controls;
    name.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((typed) => {
      if (!this.slugByHand()) slug.setValue(slugFrom(typed));
      if (!this.prefixByHand()) serialPrefix.setValue(prefixFrom(typed));
    });
    // Capitals as they are typed, so what shows is what is saved. The second
    // pass finds nothing to change, so this settles at once; it must emit, or
    // the form's value (and every check read from it) keeps the typed case.
    serialPrefix.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((typed) => {
      const upper = typed.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
      if (upper !== typed) serialPrefix.setValue(upper);
    });
    slug.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((typed) => {
      const lower = typed.toLowerCase();
      if (lower !== typed) slug.setValue(lower);
    });
  }

  save(): void {
    if (!this.ready() || this.busy()) return;
    const value = this.form.getRawValue();
    const brandName = value.brandName.trim();
    const note = value.achevaNote.trim();
    this.busy.set(true);
    this.error.set(null);
    this.api
      .create({
        name: value.name.trim(),
        ...(brandName ? { brandName } : {}),
        slug: value.slug.trim(),
        serialPrefix: value.serialPrefix.trim(),
        teamEmailDomains: this.domains(),
        ownerEmail: value.ownerEmail.trim().toLowerCase(),
        ...(note ? { achevaNote: note } : {}),
      })
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (resp) => this.ref.close(resp.data),
        error: (err) => this.error.set(messageOf(err, 'The partner could not be set up. Try again.')),
      });
  }
}
