import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { LiveData } from '../live-data';
import { liveInterceptor } from './live.interceptor';

describe('live interceptor', () => {
  let http: HttpClient;
  let server: HttpTestingController;
  let changed: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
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
});
