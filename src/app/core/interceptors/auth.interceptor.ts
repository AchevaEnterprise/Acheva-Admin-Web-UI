import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  // Sign-in and its new-device code (2026-12-20) go out before any session.
  if (req.url.includes('/auth/admins/login') || req.url.includes('/auth/device-code/')) return next(req);
  const token = auth.token;
  return next(
    token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req,
  );
};
