import { ChangeDetectionStrategy, Component, Signal, inject } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { Router } from '@angular/router';
import { AuthService } from '../core/services/auth.service';

export interface IMoreSheetItem {
  readonly label: string;
  readonly route: string;
  readonly inactiveIcon: string;
  readonly badge?: number;
}

export interface IMoreSheetData {
  readonly name: string;
  /**
   * A signal, so a count that arrives while the sheet is open shows at
   * once: a snapshot taken on opening missed one landing a moment later.
   */
  readonly items: Signal<readonly IMoreSheetItem[]>;
}

/**
 * The console's "More" sheet on a phone (2026-11-30): who is signed in,
 * every page the tab bar has no room for, and signing out.
 */
@Component({
  selector: 'app-more-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="more">
      <span class="more__handle" aria-hidden="true"></span>
      <header class="more__who">
        <span class="more__avatar" aria-hidden="true">{{ data.name.charAt(0) || 'A' }}</span>
        <div>
          <p class="more__name">{{ data.name }}</p>
          <p class="more__muted">Super Admin</p>
        </div>
      </header>
      <ul class="more__list">
        @for (item of data.items(); track item.route) {
          <li>
            <button type="button" class="more__item" (click)="go(item.route)">
              <span class="more__icon" [style.--icon]="'url(' + item.inactiveIcon + ')'" aria-hidden="true"></span>
              <span class="more__text">{{ item.label }}</span>
              @if (item.badge) {
                <span class="more__badge" [attr.aria-label]="item.badge + ' waiting'">{{ item.badge > 99 ? '99+' : item.badge }}</span>
              }
              <svg class="more__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          </li>
        }
      </ul>
      <button type="button" class="more__signout" (click)="signOut()">Sign out</button>
    </div>
  `,
  styles: `
    .more { padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); }
    .more__badge {
      min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px;
      background: #2793ff; color: #fff; font-size: 0.75rem; font-weight: 500;
      line-height: 20px; text-align: center;
    }
    .more__handle { display: block; width: 36px; height: 4px; margin: 0 auto 12px; border-radius: 999px; background: #d1d5db; }
    .more__who { display: flex; align-items: center; gap: 12px; padding: 4px 0 12px; border-bottom: 1px solid #f3f4f6; }
    .more__who p { margin: 0; }
    .more__avatar {
      display: grid; flex: 0 0 auto; place-items: center; width: 44px; height: 44px;
      border-radius: 50%; background: #e8f3ff; color: #12508f; font-weight: 500;
    }
    .more__name { font-size: 1rem; font-weight: 500; color: #1f2937; }
    .more__muted { font-size: 0.8125rem; color: #6b7280; }
    .more__list { margin: 4px 0 12px; padding: 0; list-style: none; }
    .more__item {
      display: flex; align-items: center; gap: 14px; width: 100%; min-height: 52px; padding: 0 4px;
      border: none; background: none; color: #1f2937; font: inherit; text-align: left; cursor: pointer;
    }
    .more__icon { width: 22px; height: 22px; background: #4b5563; mask: var(--icon) center / contain no-repeat; }
    .more__text { flex: 1 1 auto; }
    .more__chevron { width: 18px; height: 18px; fill: none; stroke: #9ca3af; stroke-width: 2; }
    .more__signout {
      width: 100%; min-height: 48px; border: 1px solid #e5e7eb; border-radius: 12px;
      background: #fff; color: #d8315b; font: inherit; font-weight: 500; cursor: pointer;
    }
  `,
})
export class MoreSheet {
  private readonly ref = inject(MatBottomSheetRef<MoreSheet>);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly data = inject<IMoreSheetData>(MAT_BOTTOM_SHEET_DATA);

  go(route: string): void {
    this.ref.dismiss();
    void this.router.navigateByUrl(route);
  }

  signOut(): void {
    this.ref.dismiss();
    this.auth.signOut();
  }
}
