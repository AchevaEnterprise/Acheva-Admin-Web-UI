import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login/login').then((m) => m.Login),
  },
  {
    path: 'register',
    loadComponent: () =>
      import('./features/auth/register/register').then((m) => m.Register),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/layout').then((m) => m.Layout),
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'schools',
        loadComponent: () =>
          import('./features/schools/schools').then((m) => m.Schools),
      },
      {
        path: 'faculty',
        loadComponent: () =>
          import('./features/faculties/faculties').then((m) => m.Faculties),
      },
      {
        path: 'department',
        loadComponent: () =>
          import('./features/departments/departments').then((m) => m.Departments),
      },
      {
        path: 'courses',
        loadComponent: () =>
          import('./features/courses/courses').then((m) => m.Courses),
      },
      {
        // The DVC and Exams & Records — management.acheva.app (2026-11-13).
        path: 'management',
        loadComponent: () =>
          import('./features/management/management').then((m) => m.Management),
      },
      {
        path: 'admins',
        loadComponent: () =>
          import('./features/admins/admins').then((m) => m.Admins),
      },
      {
        path: 'registration',
        loadComponent: () =>
          import('./features/registration/registration').then(
            (m) => m.RegistrationSettings,
          ),
      },
      {
        path: 'school-fees',
        loadComponent: () =>
          import('./features/school-fees/school-fees').then((m) => m.SchoolFees),
      },
      {
        path: 'fees',
        loadComponent: () => import('./features/fees/fees').then((m) => m.Fees),
      },
      {
        path: 'support',
        // Two panes that scroll internally — see `Layout.fullBleed`.
        data: { fullBleed: true },
        loadComponent: () =>
          import('./features/support/support').then((m) => m.Support),
      },
      {
        path: 'lecturers',
        loadComponent: () =>
          import('./features/lecturers/lecturers').then((m) => m.Lecturers),
      },
      {
        path: 'students',
        loadComponent: () =>
          import('./features/students/students').then((m) => m.Students),
      },
      {
        path: 'logs',
        loadComponent: () => import('./features/logs/logs').then((m) => m.Logs),
      },
      {
        path: 'logs/:id',
        loadComponent: () =>
          import('./features/logs/ticket-detail').then((m) => m.TicketDetail),
      },
      {
        // ID checks at sign-up that the photo check could not confirm (2026-12-21).
        path: 'identity-checks',
        loadComponent: () =>
          import('./features/identity-checks/identity-checks').then((m) => m.IdentityChecks),
      },
      {
        path: 'identity-checks/:id',
        loadComponent: () =>
          import('./features/identity-checks/identity-check-detail').then(
            (m) => m.IdentityCheckDetail,
          ),
      },
      {
        // White-label partners: resellers of Acheva (2026-12-21).
        path: 'partners',
        loadComponent: () => import('./features/partners/partners').then((m) => m.Partners),
      },
      {
        path: 'partners/:id',
        loadComponent: () =>
          import('./features/partners/partner-detail').then((m) => m.PartnerDetail),
      },
      {
        // A partner's billing: the charges per student, their Paystack,
        // the counts and the payments (white-label §8, 2026-12-22).
        path: 'partners/:id/billing',
        loadComponent: () =>
          import('./features/partners/billing/partner-billing').then((m) => m.PartnerBilling),
      },
      {
        // Acheva's monthly invoices to partners (white-label §8, 2026-12-23).
        path: 'invoices',
        loadComponent: () => import('./features/invoices/invoices').then((m) => m.Invoices),
      },
      {
        path: 'invoices/:id',
        loadComponent: () =>
          import('./features/invoices/invoice-detail').then((m) => m.InvoiceDetail),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings').then((m) => m.Settings),
      },
      {
        path: ':stub',
        loadComponent: () => import('./features/stub/stub').then((m) => m.Stub),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
