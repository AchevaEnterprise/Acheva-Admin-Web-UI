import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../core/services/auth.service';
import { ViewportService } from '../core/services/viewport';
import { IdentityWaitingService } from '../features/identity-checks/identity-waiting.service';
import { InvoicesWaitingService } from '../features/invoices/invoices-waiting.service';
import { MessagingService } from '../features/support/messaging.service';
import { IMoreSheetData, MoreSheet } from './more-sheet';
import { NotificationBell } from './notification-bell';

interface INavItem {
  label: string;
  route: string;
  activeIcon: string;
  inactiveIcon: string;
}

/** The phone's tabs: the console's daily work. Everything else is under More. */
const TAB_ROUTES: readonly string[] = ['/dashboard', '/support', '/logs', '/students'];
const SHORT_LABELS: Readonly<Record<string, string>> = { '/dashboard': 'Home' };

/**
 * Admin shell per the Figma: light sidebar with the full nav, topbar with
 * platform name + profile. Items without a built page land on the stub route.
 *
 * On a phone (2026-11-30) it is an app: a 56 px top bar with the page's name,
 * tabs for the daily work (Home, Support, Logs, Students) and More for the
 * rest — setup pages, settings, signing out.
 */
@Component({
  selector: 'app-layout',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NotificationBell],
  templateUrl: './layout.html',
  styleUrl: './layout.scss',
})
export class Layout {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sheet = inject(MatBottomSheet);
  private readonly viewport = inject(ViewportService);
  readonly isMobile = this.viewport.isMobile;
  readonly hideChrome = this.viewport.hideChrome;
  private readonly path = signal(this.router.url.split('?')[0]);

  /**
   * The support desk's unread count, read straight off the messaging service.
   *
   * The service owns the live stream for the whole session — started here
   * rather than by the Support page, so a ticket arriving while an admin is on
   * Students or Logs lights the badge immediately instead of waiting for them
   * to wander onto the right page.
   */
  readonly messaging = inject(MessagingService);

  /** How many IDs wait on an Acheva admin (2026-12-21): the ID checks badge. */
  readonly identityWaiting = inject(IdentityWaitingService);

  /** Partners' "we paid" messages and overdue invoices (white-label §8): the Invoices badge. */
  readonly invoicesWaiting = inject(InvoicesWaitingService);

  readonly account = this.auth.account;

  /**
   * Whether the routed page owns the viewport.
   *
   * Every other admin page is a document that scrolls inside the shell's
   * padding. The support desk is an application: two panes that scroll
   * internally, which need a definite height and no padding around them.
   * Declared by the route so adding a second such page changes nothing here.
   */
  readonly fullBleed = signal<boolean>(false);

  constructor() {
    this.messaging.start();
    this.destroyRef.onDestroy(() => this.messaging.stop());
    this.identityWaiting.start(this.destroyRef);
    this.invoicesWaiting.start(this.destroyRef);

    this.readFullBleed();
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        this.readFullBleed();
        this.path.set(this.router.url.split('?')[0]);
      });
  }

  private readFullBleed(): void {
    let node: ActivatedRoute | null = this.route;
    let wants = false;
    while (node) {
      // `snapshot` is not populated on a child route until the navigation that
      // activates it has finished, and this runs once before that.
      if (node.snapshot?.data?.['fullBleed'] === true) wants = true;
      node = node.firstChild;
    }
    this.fullBleed.set(wants);
  }

  readonly nav: INavItem[] = [
    {
      label: 'Dashboard',
      route: '/dashboard',
      activeIcon: 'icons/menu/dashboard-active.svg',
      inactiveIcon: 'icons/menu/dashboard-inactive.svg',
    },
    {
      label: 'Schools',
      route: '/schools',
      activeIcon: 'icons/menu/result-management-active.svg',
      inactiveIcon: 'icons/menu/result-management-inactive.svg',
    },
    {
      label: 'Faculty',
      route: '/faculty',
      activeIcon: 'icons/menu/history-active.svg',
      inactiveIcon: 'icons/menu/history-inactive.svg',
    },
    // School → Faculty → Department → Courses: the order they are set up in.
    {
      label: 'Department',
      route: '/department',
      activeIcon: 'icons/menu/payment-history-active.svg',
      inactiveIcon: 'icons/menu/payment-history-inactive.svg',
    },
    {
      label: 'Courses',
      route: '/courses',
      activeIcon: 'icons/menu/courses-active.svg',
      inactiveIcon: 'icons/menu/courses-inactive.svg',
    },
    {
      label: 'Lecturers',
      route: '/lecturers',
      activeIcon: 'icons/menu/my-result-active.svg',
      inactiveIcon: 'icons/menu/my-result-inactive.svg',
    },
    {
      label: 'Students',
      route: '/students',
      activeIcon: 'icons/menu/students-active.svg',
      inactiveIcon: 'icons/menu/students-inactive.svg',
    },
    {
      // IDs the photo check could not confirm at sign-up (2026-12-21).
      label: 'ID checks',
      route: '/identity-checks',
      activeIcon: 'icons/menu/id-check-active.svg',
      inactiveIcon: 'icons/menu/id-check-inactive.svg',
    },
    {
      // A university's DVC and head of Exams & Records (2026-11-13).
      label: 'Management',
      route: '/management',
      activeIcon: 'icons/menu/result-chart-active.svg',
      inactiveIcon: 'icons/menu/result-chart-inactive.svg',
    },
    {
      // White-label partners: resellers of Acheva (2026-12-21).
      label: 'Partners',
      route: '/partners',
      activeIcon: 'icons/menu/partners-active.svg',
      inactiveIcon: 'icons/menu/partners-inactive.svg',
    },
    {
      // Acheva's monthly invoices to partners (white-label §8, 2026-12-23).
      label: 'Invoices',
      route: '/invoices',
      activeIcon: 'icons/menu/invoices-active.svg',
      inactiveIcon: 'icons/menu/invoices-inactive.svg',
    },
    {
      label: 'Admins',
      route: '/admins',
      activeIcon: 'icons/menu/dues-management-active.svg',
      inactiveIcon: 'icons/menu/dues-management-inactive.svg',
    },
    {
      label: 'Logs',
      route: '/logs',
      activeIcon: 'icons/menu/result-chart-active.svg',
      inactiveIcon: 'icons/menu/result-chart-inactive.svg',
    },
    {
      label: 'Registration',
      route: '/registration',
      activeIcon: 'icons/menu/result-management-active.svg',
      inactiveIcon: 'icons/menu/result-management-inactive.svg',
    },
    {
      label: 'School Fees',
      route: '/school-fees',
      activeIcon: 'icons/menu/payment-history-active.svg',
      inactiveIcon: 'icons/menu/payment-history-inactive.svg',
    },
    {
      label: 'Fees',
      route: '/fees',
      activeIcon: 'icons/menu/dues-management-active.svg',
      inactiveIcon: 'icons/menu/dues-management-inactive.svg',
    },
    {
      label: 'Support',
      route: '/support',
      activeIcon: 'icons/menu/messages-active.svg',
      inactiveIcon: 'icons/menu/messages-inactive.svg',
    },
    {
      label: 'Settings',
      route: '/settings',
      activeIcon: 'icons/menu/settings-active.svg',
      inactiveIcon: 'icons/menu/settings-inactive.svg',
    },
  ];

  readonly tabs = computed(() =>
    TAB_ROUTES.map((route) => {
      const item = this.nav.find((entry) => entry.route === route)!;
      return { ...item, label: SHORT_LABELS[route] ?? item.label };
    }),
  );

  /**
   * A page below a list (a ticket) gets a back arrow to it, and a partner's
   * billing a back arrow to the partner.
   */
  readonly parent = computed(() => {
    const billing = /^(\/partners\/[^/]+)\/billing$/.exec(this.path());
    if (billing) return billing[1];
    const match = /^(\/[^/]+)\/[^/]+$/.exec(this.path());
    return match ? match[1] : null;
  });

  readonly title = computed(() => {
    if (/^\/partners\/[^/]+\/billing$/.test(this.path())) return 'Billing';
    if (this.parent() === '/logs') return 'Ticket';
    if (this.parent() === '/identity-checks') return 'ID check';
    if (this.parent() === '/partners') return 'Partner';
    if (this.parent() === '/invoices') return 'Invoice';
    return this.nav.find((item) => this.path().startsWith(item.route))?.label ?? 'Acheva';
  });

  /** More lights up on any page that is not a tab. */
  readonly moreOn = computed(() => !TAB_ROUTES.some((route) => this.path().startsWith(route)));

  back(): void {
    const parent = this.parent();
    if (parent) void this.router.navigateByUrl(parent);
  }

  /** A menu item's count, or 0: Support's unread tickets, the IDs waiting. */
  badge(route: string): number {
    if (route === '/support') return this.messaging.unreadTotal();
    if (route === '/identity-checks') return this.identityWaiting.count();
    if (route === '/invoices') return this.invoicesWaiting.count();
    return 0;
  }

  badgeLabel(route: string): string {
    if (route === '/support') return this.messaging.unreadLabel();
    if (route === '/identity-checks') return this.identityWaiting.label();
    if (route === '/invoices') return this.invoicesWaiting.label();
    return '';
  }

  badgeAria(item: INavItem): string | null {
    const count = this.badge(item.route);
    if (!count) return null;
    if (item.route === '/support') return `${item.label}, ${count} waiting on a reply`;
    if (item.route === '/invoices') return `${item.label}, ${this.invoicesWaiting.aria()}`;
    return `${item.label}, ${count} waiting on you`;
  }

  openMore(): void {
    const data: IMoreSheetData = {
      name: this.fullName(),
      // Live: the badges' counts are signals, read again as they move.
      items: computed(() =>
        this.nav
          .filter((item) => !TAB_ROUTES.includes(item.route))
          .map((item) => ({ ...item, badge: this.badge(item.route) })),
      ),
    };
    this.sheet.open(MoreSheet, { data, panelClass: 'more-sheet-panel', ariaLabel: 'More' });
  }

  fullName(): string {
    const acc = this.account();
    return acc ? `${acc.firstname} ${acc.lastname}` : '';
  }

  logout(): void {
    this.auth.signOut();
  }
}
