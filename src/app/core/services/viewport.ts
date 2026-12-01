import { Injectable, signal } from '@angular/core';

/**
 * Below this width the console is a phone app: a compact top bar and tabs at
 * the foot instead of the sidebar (2026-11-30).
 */
export const MOBILE_QUERY = '(max-width: 999px)';

/** Whether the screen is a phone — one answer for the shell and the pages. */
@Injectable({ providedIn: 'root' })
export class ViewportService {
  private readonly query = window.matchMedia(MOBILE_QUERY);
  readonly isMobile = signal(this.query.matches);

  /**
   * A page that needs the whole screen on a phone — an open support thread,
   * with its own header and composer — hides the top bar and the tabs.
   */
  readonly hideChrome = signal(false);

  constructor() {
    this.query.addEventListener('change', (event) => this.isMobile.set(event.matches));
  }
}
