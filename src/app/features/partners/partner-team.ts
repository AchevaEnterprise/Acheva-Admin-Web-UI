import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Observable, finalize } from 'rxjs';

import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { day, dayTime, domainList, emailAllowedFor, isEmail, messageOf } from './partner-rules';
import { IPartnerDetail, IPartnerInvite, IPartnerMember, IPartnerTeam, TeamChange } from './partners.model';
import { PartnersApiService } from './partners-api.service';

const nameOf = (member: IPartnerMember): string =>
  [member.firstname, member.lastname].filter(Boolean).join(' ').trim() || member.email;

/**
 * The partner's team, for when Acheva steps in (the user: "at any time"):
 * invite someone, withdraw an invite, switch a member off or on, or change
 * who owns the organisation. Everything here is on the partner's Activity
 * page as done by Acheva. Acheva may even switch off the last owner (a
 * stolen account) and invite a new one.
 */
@Component({
  selector: 'app-partner-team',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (team(); as t) {
      <section class="adm-card" data-testid="partner-team">
        <h3 class="adm-section-title">Team · {{ used() }} of {{ t.limit }} places</h3>
        <p class="pt__muted">
          What you do here shows on {{ partner().brandName }}'s Activity page as done by Acheva.
          @if (t.emailDomains.length) {
            Their team uses {{ domains() }} addresses.
          } @else {
            Their team may use any address.
          }
        </p>

        @if (!t.members.length) {
          <p class="pt__muted m-0">Nobody has joined yet.</p>
        } @else {
          <div class="pt__wrap">
            <table class="adm-table">
              <thead>
                <tr><th>Person</th><th>Role</th><th>Last signed in</th><th><span class="pt__sr">Actions</span></th></tr>
              </thead>
              <tbody>
                @for (member of t.members; track member.id) {
                  <tr [attr.data-testid]="'member-' + member.email">
                    <td>
                      {{ name(member) }}
                      <span class="adm-cell-sub">{{ member.email }}</span>
                    </td>
                    <td class="adm-aside">
                      <span class="adm-chip-row">
                        <span class="adm-chip" [class.adm-chip--brand]="member.isOwner" [class.adm-chip--tint]="!member.isOwner">
                          {{ member.isOwner ? 'Owner' : 'Member' }}
                        </span>
                        @if (!member.isActive) {
                          <span class="adm-chip adm-chip--muted">Switched off</span>
                        }
                      </span>
                    </td>
                    <td data-label="Last signed in">{{ member.lastSignInAt ? when(member.lastSignInAt) : 'Never' }}</td>
                    <td class="adm-row-actions">
                      @if (member.isActive) {
                        <button type="button" class="adm-link-btn" [disabled]="busy()" (click)="change(member, member.isOwner ? 'REVOKE_OWNER' : 'GRANT_OWNER')">
                          {{ member.isOwner ? 'Remove as owner' : 'Make owner' }}
                        </button>
                        <button type="button" class="adm-link-btn" [disabled]="busy()" [attr.data-testid]="'switch-off-' + member.email" (click)="change(member, 'DEACTIVATE')">
                          Switch off
                        </button>
                      } @else {
                        <button type="button" class="adm-link-btn" [disabled]="busy()" [attr.data-testid]="'switch-on-' + member.email" (click)="change(member, 'REACTIVATE')">
                          Switch on
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }

        @if (t.invites.length) {
          <h4 class="pt__sub">Invited, not yet joined</h4>
          <div class="pt__wrap">
            <table class="adm-table">
              <thead>
                <tr><th>Email</th><th>As</th><th>Expires</th><th><span class="pt__sr">Actions</span></th></tr>
              </thead>
              <tbody>
                @for (invite of t.invites; track invite.id) {
                  <tr [attr.data-testid]="'invite-' + invite.email">
                    <td>
                      {{ invite.email }}
                      <span class="adm-cell-sub">Sent {{ date(invite.sentAt) }}</span>
                    </td>
                    <td class="adm-aside">
                      <span class="adm-chip" [class.adm-chip--brand]="invite.isOwner" [class.adm-chip--outline]="!invite.isOwner">
                        {{ invite.isOwner ? 'Owner' : 'Member' }}
                      </span>
                    </td>
                    <td data-label="Expires">{{ date(invite.expiresAt) }}</td>
                    <td class="adm-row-actions">
                      <button type="button" class="adm-link-btn" [disabled]="busy()" [attr.data-testid]="'withdraw-' + invite.email" (click)="withdraw(invite)">
                        Withdraw
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }

        @if (partner().status === 'SUSPENDED') {
          <p class="pt__muted pt__foot">Nobody new can join while {{ partner().brandName }} is suspended.</p>
        } @else if (used() >= t.limit) {
          <p class="pt__muted pt__foot">The team is full. Withdraw an invite or switch someone off first.</p>
        } @else {
          <form class="pt__invite" (submit)="$event.preventDefault(); invite()" data-testid="team-invite-form">
            <label class="adm-field pt__email">
              <span class="adm-field__label">Invite someone</span>
              <input
                class="adm-input"
                type="email"
                name="inviteEmail"
                maxlength="254"
                autocapitalize="off"
                spellcheck="false"
                [placeholder]="t.emailDomains.length ? 'name@' + t.emailDomains[0] : 'name@example.com'"
                [value]="email()"
                (input)="email.set($any($event.target).value)"
                data-testid="team-invite-email"
              />
            </label>
            <label class="adm-check pt__owner">
              <input type="checkbox" [checked]="asOwner()" (change)="asOwner.set($any($event.target).checked)" data-testid="team-invite-owner" />
              As an owner
            </label>
            <button type="submit" class="adm-btn" [disabled]="busy() || !emailReady()" data-testid="team-invite-send">Send invite</button>
          </form>
          @if (emailProblem(); as problem) {
            <p class="pt__problem">{{ problem }}</p>
          } @else {
            <p class="pt__muted pt__foot">
              The link is emailed to them and works for 7 days. It is never shown here: opening it from
              their inbox is how they prove the address is theirs.
            </p>
          }
        }
      </section>
    }
  `,
  styles: `
    .pt__muted { margin: 0 0 12px; color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .pt__foot { margin: 12px 0 0; }
    .pt__problem { margin: 8px 0 0; color: #b91c1c; font-size: 0.8125rem; }
    .pt__sub { margin: 20px 0 8px; font-size: 0.8125rem; font-weight: 500; color: #374151; }
    .pt__wrap { overflow-x: auto; }
    .pt__invite { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; margin-top: 20px; }
    .pt__email { flex: 1 1 260px; margin-bottom: 0; }
    .pt__owner { min-height: 44px; }
    .pt__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `,
})
export class PartnerTeam {
  private readonly api = inject(PartnersApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  readonly partner = input.required<IPartnerDetail>();
  /** Something changed: the page reads the partner again. */
  readonly changed = output<void>();

  readonly email = signal('');
  readonly asOwner = signal(false);
  readonly busy = signal(false);
  readonly date = day;
  readonly when = dayTime;
  readonly name = nameOf;

  readonly team = computed<IPartnerTeam | null>(() => this.partner().team);
  readonly used = computed(() => {
    const team = this.team();
    return team ? team.members.filter((member) => member.isActive).length + team.invites.length : 0;
  });
  readonly domains = computed(() => domainList(this.team()?.emailDomains ?? []));
  readonly emailProblem = computed(() => {
    const email = this.email().trim();
    if (!email) return null;
    if (!isEmail(email)) return 'Enter a full email address.';
    const domains = this.team()?.emailDomains ?? [];
    if (!emailAllowedFor(email, domains)) return `Their team uses ${domainList(domains)} addresses.`;
    return null;
  });
  readonly emailReady = computed(() => !!this.email().trim() && !this.emailProblem());

  invite(): void {
    if (!this.emailReady() || this.busy()) return;
    const email = this.email().trim().toLowerCase();
    this.busy.set(true);
    this.api
      .invite(this.partner().id, email, this.asOwner())
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          this.email.set('');
          this.asOwner.set(false);
          this.toast.success(`Invite emailed to ${email}.`);
          this.changed.emit();
        },
        error: (err) => this.toast.error(messageOf(err, 'The invite could not be sent.')),
      });
  }

  withdraw(invite: IPartnerInvite): void {
    this.confirm({
      title: `Withdraw the invite to ${invite.email}?`,
      message: 'The link in their email stops working at once. You can invite them again later.',
      confirmLabel: 'Withdraw',
      destructive: true,
    }).subscribe((yes) => {
      if (!yes) return;
      this.run(this.api.withdrawInvite(this.partner().id, invite.id), 'Invite withdrawn.', 'The invite could not be withdrawn.');
    });
  }

  change(member: IPartnerMember, change: TeamChange): void {
    const who = nameOf(member);
    const brand = this.partner().brandName;
    const asks: Record<TeamChange, IConfirmData> = {
      DEACTIVATE: {
        title: `Switch off ${who}?`,
        message: `They are signed out of the ${brand} console on their next click and cannot sign in until switched on again.${
          member.isOwner ? ' They are an owner: make sure someone else can run the team, or invite a new owner.' : ''
        }`,
        confirmLabel: 'Switch off',
        destructive: true,
      },
      REACTIVATE: { title: `Switch ${who} back on?`, message: 'They can sign in again.', confirmLabel: 'Switch on' },
      GRANT_OWNER: {
        title: `Make ${who} an owner?`,
        message: 'Owners change the brand, the universities’ features and the team.',
        confirmLabel: 'Make owner',
      },
      REVOKE_OWNER: {
        title: `Remove ${who} as an owner?`,
        message: 'They stay on the team and can read everything, but change nothing. The team must keep one owner.',
        confirmLabel: 'Remove as owner',
      },
    };
    const done: Record<TeamChange, string> = {
      DEACTIVATE: `${who} is switched off.`,
      REACTIVATE: `${who} is switched back on.`,
      GRANT_OWNER: `${who} is an owner.`,
      REVOKE_OWNER: `${who} is no longer an owner.`,
    };
    this.confirm(asks[change]).subscribe((yes) => {
      if (!yes) return;
      this.run(this.api.changeMember(this.partner().id, member.id, change), done[change], 'That did not go through.');
    });
  }

  private confirm(data: IConfirmData) {
    return this.dialog.open(ConfirmDialog, { data, width: '480px', maxWidth: '92vw' }).afterClosed();
  }

  private run(request: Observable<unknown>, done: string, failed: string): void {
    this.busy.set(true);
    request.pipe(finalize(() => this.busy.set(false))).subscribe({
      next: () => {
        this.toast.success(done);
        this.changed.emit();
      },
      error: (err: unknown) => this.toast.error(messageOf(err, failed)),
    });
  }
}
