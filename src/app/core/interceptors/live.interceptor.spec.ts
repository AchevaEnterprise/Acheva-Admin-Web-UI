import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subscription } from 'rxjs';

import { LiveData } from '../live-data';
import { ToastService } from '../services/toast.service';
import { liveInterceptor } from './live.interceptor';

describe('live interceptor', () => {
  let http: HttpClient;
  let server: HttpTestingController;
  let changed: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([liveInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    server = TestBed.inject(HttpTestingController);
    changed = spyOn(TestBed.inject(LiveData), 'changed');
  });

  afterEach(() => server.verify());

  it('reports each kind of save, and only once it has gone through', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      changed.calls.reset();
      http.request(method, '/api/schools/1').subscribe();
      expect(changed).not.toHaveBeenCalled();
      server.expectOne('/api/schools/1').flush({});
      expect(changed).toHaveBeenCalledTimes(1);
    }
  });

  it('stays quiet for a read and for a save that was refused', () => {
    http.get('/api/schools').subscribe();
    server.expectOne('/api/schools').flush({});

    http.post('/api/schools', {}).subscribe({ error: () => undefined });
    server.expectOne('/api/schools').flush({}, { status: 409, statusText: 'Conflict' });
    expect(changed).not.toHaveBeenCalled();
  });

  it('stays quiet for a dry run and for what changes nothing on a page', () => {
    http.post('/api/partners/1/charges', { dryRun: true }).subscribe();
    server.expectOne('/api/partners/1/charges').flush({});

    for (const url of [
      '/api/auth/admins/login',
      '/api/messaging/conversations/1/read',
      '/api/notifications/read-all',
      '/api/schools/1/registration-number-format/check',
      '/api/curriculum/entry/check?schoolId=1',
      '/api/billing/accounts/resolve',
    ]) {
      http.post(url, {}).subscribe();
      server.expectOne(url).flush({});
    }
    expect(changed).not.toHaveBeenCalled();
  });

  describe('reading a page again', () => {
    let live: LiveData;
    let told: jasmine.Spy;
    /** What the open page shows. */
    let shown: unknown[];

    beforeEach(() => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date());
      spyOnProperty(document, 'visibilityState').and.returnValue('visible');
      live = TestBed.inject(LiveData);
      changed.and.callThrough();
      told = spyOn(TestBed.inject(ToastService), 'error');
      shown = [];
      let request: Subscription | undefined;
      live.refresh$.subscribe(() => {
        request?.unsubscribe();
        request = http
          .get('/api/page')
          .subscribe({ next: (page) => shown.push(page), error: () => undefined });
      });
    });

    afterEach(() => jasmine.clock().uninstall());

    const fail = (status = 500) =>
      server.expectOne('/api/page').flush({}, { status, statusText: 'Failed' });

    it('tries again when it fails', () => {
      live.changed();
      jasmine.clock().tick(50);
      fail();
      jasmine.clock().tick(5_000);
      server.expectOne('/api/page').flush('new');
      expect(shown).toEqual(['new']);
      expect(told).not.toHaveBeenCalled();
    });

    it('says once that a save went through when the page still cannot be read', () => {
      live.changed();
      jasmine.clock().tick(50);
      for (let tries = 0; tries < 3; tries++) {
        fail();
        jasmine.clock().tick(5_000);
      }
      expect(told).toHaveBeenCalledTimes(1);
    });

    it('still says so when another refresh took over from the one that was failing', () => {
      live.changed();
      jasmine.clock().tick(50);
      fail();
      live.heard();
      jasmine.clock().tick(60_000);
      for (const request of server.match('/api/page')) {
        if (!request.cancelled) request.flush({}, { status: 500, statusText: 'Failed' });
      }
      for (let tries = 1; tries < 3; tries++) {
        jasmine.clock().tick(5_000);
        fail();
      }
      expect(told).toHaveBeenCalledTimes(1);
    });

    it('says nothing when nobody here saved anything', () => {
      live.heard();
      jasmine.clock().tick(60_000);
      for (let tries = 0; tries < 3; tries++) {
        fail();
        jasmine.clock().tick(5_000);
      }
      expect(told).not.toHaveBeenCalled();
    });

    it('takes a refusal as the answer', () => {
      live.changed();
      jasmine.clock().tick(50);
      fail(404);
      jasmine.clock().tick(5_000);
      server.expectNone('/api/page');
      expect(told).not.toHaveBeenCalled();
    });
  });
});
