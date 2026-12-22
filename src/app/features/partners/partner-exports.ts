import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { finalize, Subscription } from 'rxjs';

import { decryptBody, isEnvelope } from '../../core/security/payload-crypto';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { day, messageOf } from './partner-rules';
import { IClosedUniversity, IPartnerDetail, IUniversityExport } from './partners.model';
import { PartnersApiService } from './partners-api.service';

/** How often the page asks again while an export is being prepared. */
const POLL_MS = 3_000;
/** Give up asking after this long; Reload shows where it stands. */
const POLL_FOR_MS = 15 * 60_000;

/**
 * The universities Acheva closed when they left this partner, and the ZIP of
 * each one's data (white-label §9). Acheva downloads the ZIP to hand the
 * records over; every download is on the partner's Activity page. A failed
 * export can be prepared again; a closed university can be reopened, served
 * by Acheva.
 */
@Component({
  selector: 'app-partner-exports',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="adm-card" data-testid="partner-exports">
      <h3 class="adm-section-title">Closed universities and their data</h3>
      <p class="px__muted">
        Each university closed when it left {{ partner().brandName }} was exported first: every record as a
        spreadsheet (CSV), with its uploaded documents. Download the ZIP to hand the records over. It
        never holds a password, and every download is on the Activity page.
      </p>
      <div class="px__wrap">
        <table class="adm-table">
          <thead>
            <tr>
              <th>University</th>
              <th>Data</th>
              <th>Downloads</th>
              <th><span class="px__sr">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            @for (row of partner().exports; track row.id) {
              <tr [attr.data-testid]="'export-' + row.id">
                <td>
                  {{ row.schoolName }}
                  <span class="adm-cell-sub">{{ standing(row) }}</span>
                </td>
                <td data-label="Data" [attr.data-testid]="'export-status-' + row.id">
                  @switch (row.status) {
                    @case ('PREPARING') {
                      <span class="adm-chip adm-chip--outline">Being prepared…</span>
                    }
                    @case ('READY') {
                      <span class="adm-chip adm-chip--brand">Ready</span>
                      <span class="adm-cell-sub">
                        {{ size(row.size) }} · {{ rows(row) }}{{ row.storedFiles ? ' · ' + documents(row.storedFiles) : '' }}
                      </span>
                      @if (row.missingFiles) {
                        <span class="adm-cell-sub">{{ missing(row.missingFiles) }}</span>
                      }
                    }
                    @case ('FAILED') {
                      <span class="adm-chip adm-chip--muted">Failed</span>
                      <span class="adm-cell-sub">{{ row.error || 'The export stopped.' }}</span>
                    }
                  }
                </td>
                <td data-label="Downloads">{{ row.downloads }}</td>
                <td class="adm-row-actions">
                  @if (row.status === 'READY') {
                    <button
                      type="button"
                      class="adm-link-btn"
                      [disabled]="busy() === row.id"
                      [attr.data-testid]="'export-download-' + row.id"
                      (click)="download(row)"
                    >
                      {{ busy() === row.id ? 'Downloading…' : 'Download ZIP' }}
                    </button>
                  }
                  @if (row.status === 'FAILED') {
                    <button
                      type="button"
                      class="adm-link-btn"
                      [disabled]="busy() === row.id"
                      [attr.data-testid]="'export-retry-' + row.id"
                      (click)="retry(row)"
                    >
                      Prepare again
                    </button>
                  }
                  @if (closedOf(row); as closed) {
                    <button
                      type="button"
                      class="adm-link-btn"
                      [disabled]="!!busy()"
                      [attr.data-testid]="'export-reopen-' + row.school"
                      (click)="reopen(closed)"
                    >
                      Reopen…
                    </button>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
  styles: `
    .px__muted { margin: 0 0 12px; color: #6b7280; font-size: 0.8125rem; line-height: 1.5; }
    .px__wrap { overflow-x: auto; }
    .px__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .adm-row-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  `,
})
export class PartnerExports {
  private readonly api = inject(PartnersApiService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  readonly partner = input.required<IPartnerDetail>();
  /** A change the trail records (a download, a retry, a reopening). */
  readonly changed = output<IPartnerDetail>();
  /** The same partner, read again while an export is prepared. */
  readonly refreshed = output<IPartnerDetail>();

  /** The export being downloaded or prepared again. */
  readonly busy = signal<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pollingSince: number | null = null;
  private request?: Subscription;

  constructor() {
    // While any export is being prepared, ask again every few seconds. This
    // reads the partner itself, not a computed "preparing": each answer is a
    // new partner, so the effect runs after every poll. A computed that
    // stays true notifies nobody, and the page asked once and then waited
    // forever on "Being prepared…" (found by the admin harness, 2026-12-22).
    effect(() => {
      const preparing = this.partner().exports.some((row) => row.status === 'PREPARING');
      if (preparing) this.schedule();
      else this.stop();
    });
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.request?.unsubscribe();
    });
  }

  closedOf(row: IUniversityExport): IClosedUniversity | null {
    return this.partner().closed.find((closed) => closed.id === row.school) ?? null;
  }

  standing(row: IUniversityExport): string {
    const closed = this.closedOf(row);
    if (closed) return `Closed on ${day(closed.closedAt)}`;
    return 'Reopened since, served by Acheva';
  }

  size(bytes: number): string {
    if (bytes < 1024) return `${bytes} bytes`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  rows(row: IUniversityExport): string {
    const total = row.files.reduce((sum, file) => sum + file.rows, 0);
    return `${total.toLocaleString('en-GB')} ${total === 1 ? 'record' : 'records'} in ${row.files.length} files`;
  }

  documents(count: number): string {
    return `${count.toLocaleString('en-GB')} ${count === 1 ? 'document' : 'documents'}`;
  }

  missing(count: number): string {
    return `${count} ${count === 1 ? 'document' : 'documents'} could not be read from storage; the README lists them.`;
  }

  /**
   * Fetched with the admin's token (a link would work for anyone holding
   * it), then handed to the browser as a file. The name is made here: the
   * API's Content-Disposition is not readable across origins.
   */
  download(row: IUniversityExport): void {
    if (this.busy()) return;
    this.busy.set(row.id);
    this.api
      .downloadExport(row.id)
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: (resp) => {
          const blob = resp.body;
          if (!blob || !blob.size) {
            this.toast.error('The export came back empty. Try again.');
            return;
          }
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName(row);
          link.rel = 'noopener';
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
          this.toast.success(`${row.schoolName}'s data is downloading.`);
          this.reloadPartner(true);
        },
        error: (err: unknown) => {
          void readBlobError(err, 'The export could not be downloaded.').then((message) => this.toast.error(message));
          this.reloadPartner(false);
        },
      });
  }

  retry(row: IUniversityExport): void {
    if (this.busy()) return;
    this.busy.set(row.id);
    this.api
      .retryExport(row.id)
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: () => {
          this.toast.success(`${row.schoolName}'s data is being prepared again.`);
          this.reloadPartner(true);
        },
        error: (err: unknown) => {
          this.toast.error(messageOf(err, 'The export could not be prepared again.'));
          this.reloadPartner(false);
        },
      });
  }

  reopen(closed: IClosedUniversity): void {
    const data: IConfirmData = {
      title: `Reopen ${closed.name}?`,
      message: 'It opens again at once, served by Acheva: its students and staff can sign in again. Its export is kept here.',
      confirmLabel: 'Reopen',
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((yes?: boolean) => {
        if (!yes) return;
        this.busy.set(closed.id);
        this.api
          .reopenUniversity(closed.id)
          .pipe(finalize(() => this.busy.set(null)))
          .subscribe({
            next: () => {
              this.toast.success(`${closed.name} is open again.`);
              this.reloadPartner(true);
            },
            error: (err: unknown) => this.toast.error(messageOf(err, 'The university could not be reopened.')),
          });
      });
  }

  // ── Inside ─────────────────────────────────────────────────────────────────

  private reloadPartner(recorded: boolean): void {
    this.request?.unsubscribe();
    this.request = this.api.detail(this.partner().id).subscribe({
      next: (resp) => (recorded ? this.changed.emit(resp.data) : this.refreshed.emit(resp.data)),
      error: () => undefined,
    });
  }

  private schedule(): void {
    if (this.timer) return;
    this.pollingSince ??= Date.now();
    if (Date.now() - this.pollingSince > POLL_FOR_MS) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.reloadPartner(false);
    }, POLL_MS);
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pollingSince = null;
  }
}

/**
 * "e2e-closing-university-data-2026-12-22.zip", from the row alone. The day
 * is the reader's own, like every date on the page (a UTC day is the
 * previous one in Lagos for the first hour after midnight).
 */
function fileName(row: IUniversityExport): string {
  const slug =
    row.schoolName
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'university';
  const at = row.finishedAt ? new Date(row.finishedAt) : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = Number.isNaN(at.getTime()) ? '' : `-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return `${slug}-data${date}.zip`;
}

/**
 * A refusal to a file request arrives as a Blob (sealed, when bodies are
 * encrypted): read it back into the API's sentence.
 */
async function readBlobError(err: unknown, fallback: string): Promise<string> {
  if (!(err instanceof HttpErrorResponse) || !(err.error instanceof Blob)) return messageOf(err, fallback);
  try {
    let body: unknown = JSON.parse(await err.error.text());
    if (isEnvelope(body)) body = await decryptBody(body);
    return messageOf({ error: body }, fallback);
  } catch {
    return fallback;
  }
}

