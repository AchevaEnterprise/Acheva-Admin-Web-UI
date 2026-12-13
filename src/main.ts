import { installInputGuard } from './app/core/security/input-guard';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

// Every text box is held to the input rules as it is typed in (2026-12-13).
installInputGuard();

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
