import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { filter, finalize, Observable, Subscription, switchMap } from 'rxjs';
import { IAccountDevice } from '../../core/security/device-sign-in';
import { DevicesService } from '../../core/services/devices.service';
import { keepFresh } from '../../core/live-data';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { Skeleton } from '../../shared/skeleton';

/** "13/11/2026" or "13/11/2026, 14:05": day first, never the runtime's locale. */
function dayFirst(value: string, withTime: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  return withTime ? `${day}, ${pad(date.getHours())}:${pad(date.getMinutes())}` : day;
}

/**
 * Devices (2026-12-20): the browsers on this account, the one in use first.
 * Remove signs a browser out at once and forgets it (its next sign-in asks
 * for a code); "Sign out everywhere else" does that to all but this one.
 * The staff, student and management portals carry the same card.
 */
@Component({
  selector: 'app-devices-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Skeleton],
  template: `
    <section class="adm-card dv" aria-labelledby="dv-title">
      <header class="dv__head">
        <div class="dv__intro">
          <h2 id="dv-title" class="dv__title">Devices</h2>
          <p class="dv__muted">
            Browsers signed in to your account. A browser you haven't used before needs a code from your email.
          </p>
        </div>
        @if (others() > 0) {
          <button type="button" class="adm-link-btn" [disabled]="busy() !== null" (click)="signOutOthers()">
            {{ busy() === 'others' ? 'Signing out…' : 'Sign out everywhere else' }}
          </button>
        }
      </header>

      @if (devices(); as rows) {
        @if (failed()) {
          <p class="dv__muted dv__empty">
            Your devices could not be loaded.
            <button type="button" class="adm-link-btn" (click)="load()">Retry</button>
          </p>
        } @else {
          <ul class="dv__list">
            @for (device of rows; track device.id) {
              <li class="dv-row" [class.dv-row--current]="device.current">
                <div class="dv-row__main">
                  <span class="dv-row__name">
                    <span class="dv-row__label">{{ device.label }}</span>
                    @if (device.current) {
                      <span class="dv-row__chip">This device</span>
                    }
                  </span>
                  <span class="dv__muted">
                    {{ standing(device) }} ·
                    {{ device.current ? 'in use now' : 'last used ' + when(device.lastSeenAt) }}
                  </span>
                  <span class="dv__muted">First signed in {{ day(device.firstSeenAt) }}</span>
                </div>
                @if (!device.current) {
                  <button
                    type="button"
                    class="adm-link-btn"
                    [attr.aria-label]="'Remove ' + device.label"
                    [disabled]="busy() !== null"
                    (click)="remove(device)"
                  >
                    {{ busy() === device.id ? 'Removing…' : 'Remove' }}
                  </button>
                }
              </li>
            }
          </ul>
        }
      } @else {
        <div class="dv__list" aria-busy="true">
          <app-skeleton height="3rem" />
          <app-skeleton height="3rem" />
        </div>
      }
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .dv { display: flex; flex-direction: column; gap: 16px; }
    .dv__head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; }
    .dv__intro { display: flex; flex-direction: column; gap: 4px; max-width: 40rem; }
    .dv__title { margin: 0; font-size: 1rem; font-weight: 500; color: #1f2937; }
    .dv__muted { margin: 0; font-size: 0.8125rem; color: #6b7280; }
    .dv__empty { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .dv__list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
    .dv .adm-link-btn { min-height: 44px; }
    .dv-row {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px;
      padding: 12px 16px; border: 1px solid #e5e7eb; border-radius: 8px;
    }
    .dv-row--current { border-color: #77bbff; background: rgb(119 187 255 / 8%); }
    .dv-row__main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .dv-row__name { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .dv-row__label { font-size: 0.875rem; font-weight: 500; color: #1f2937; overflow-wrap: anywhere; }
    .dv-row__chip { padding: 2px 10px; border-radius: 999px; background: #2793ff; color: #fff; font-size: 0.75rem; }
  `,
})
export class DevicesCard {
  private readonly devicesApi = inject(DevicesService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  /** null while loading. */
  readonly devices = signal<readonly IAccountDevice[] | null>(null);
  readonly failed = signal(false);
  /** The device being removed, or 'others'. */
  readonly busy = signal<string | null>(null);
  readonly others = computed(() => (this.devices() ?? []).filter((d) => !d.current).length);

  readonly day = (value: string) => dayFirst(value, false);
  readonly when = (value: string) => dayFirst(value, true);

  private request?: Subscription;

  constructor() {
    keepFresh(() => this.load(true));
    this.load();
  }

  load(quiet = false): void {
    const loud = !quiet || this.devices() === null;
    this.request?.unsubscribe();
    if (loud) {
      this.failed.set(false);
      this.devices.set(null);
    }
    this.request = this.devicesApi
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.failed.set(false);
          this.devices.set(rows);
        },
        error: () => {
          if (!loud) return;
          this.devices.set([]);
          this.failed.set(true);
        },
      });
  }

  standing(device: IAccountDevice): string {
    if (!device.trusted) return 'Asks for a code every time';
    return device.signedIn ? 'Remembered' : 'Signed out · still remembered';
  }

  remove(device: IAccountDevice): void {
    this.confirm({
      title: `Remove ${device.label}?`,
      message: 'It is signed out now, and needs a code from your email to sign in again.',
      confirmLabel: 'Remove',
    })
      .pipe(
        switchMap(() => {
          this.busy.set(device.id);
          return this.devicesApi.remove(device.id).pipe(finalize(() => this.busy.set(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.devices.update((rows) => (rows ?? []).filter((row) => row.id !== device.id));
          this.toast.success(`${device.label} is signed out.`);
        },
        error: (err: unknown) => this.refused(err),
      });
  }

  signOutOthers(): void {
    const count = this.others();
    this.confirm({
      title: 'Sign out everywhere else?',
      message: `${count === 1 ? 'The other browser is' : `The other ${count} browsers are`} signed out now, and each needs a code from your email to sign in again. This one stays signed in.`,
      confirmLabel: 'Sign out',
    })
      .pipe(
        switchMap(() => {
          this.busy.set('others');
          return this.devicesApi.signOutOthers().pipe(finalize(() => this.busy.set(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.devices.update((rows) => (rows ?? []).filter((row) => row.current));
          this.toast.success('Only this browser is signed in now.');
        },
        error: (err: unknown) => this.refused(err),
      });
  }

  private confirm(data: IConfirmData): Observable<true> {
    return this.dialog
      .open(ConfirmDialog, { data, autoFocus: false })
      .afterClosed()
      .pipe(filter((yes): yes is true => yes === true));
  }

  private refused(err: unknown): void {
    const raw = err instanceof HttpErrorResponse ? (err.error as { message?: unknown } | null)?.message : null;
    this.toast.error(typeof raw === 'string' && raw ? raw : 'That device could not be signed out. Please try again.');
    this.load();
  }
}
