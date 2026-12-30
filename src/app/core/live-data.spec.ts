import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { LiveData, keepFresh } from './live-data';

/** What the open page's quiet reload would do. */
let reloads = 0;

@Component({ selector: 'app-live-page', template: '' })
class LivePage {
  constructor() {
    keepFresh(() => reloads++);
  }
}

describe('live data', () => {
  let live: LiveData;

  beforeEach(() => {
    reloads = 0;
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date('2026-12-29T09:00:00Z'));
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    live = TestBed.inject(LiveData);
  });

  afterEach(() => jasmine.clock().uninstall());

  const backToTab = () => document.dispatchEvent(new Event('visibilitychange'));

  it('reloads the open page once for saves that finish together', () => {
    TestBed.createComponent(LivePage);
    live.changed();
    live.changed();
    expect(reloads).toBe(0);
    jasmine.clock().tick(50);
    expect(reloads).toBe(1);

    live.changed();
    jasmine.clock().tick(50);
    expect(reloads).toBe(2);
  });

  it('reloads on coming back to the tab, but not on a quick switch', () => {
    spyOnProperty(document, 'visibilityState').and.returnValue('visible');
    TestBed.createComponent(LivePage);
    jasmine.clock().tick(9_000);
    backToTab();
    jasmine.clock().tick(50);
    expect(reloads).toBe(0);

    jasmine.clock().tick(1_000);
    backToTab();
    jasmine.clock().tick(50);
    expect(reloads).toBe(1);

    backToTab();
    jasmine.clock().tick(50);
    expect(reloads).toBe(1);
  });

  it('does nothing when the tab is being left', () => {
    spyOnProperty(document, 'visibilityState').and.returnValue('hidden');
    TestBed.createComponent(LivePage);
    jasmine.clock().tick(60_000);
    backToTab();
    jasmine.clock().tick(50);
    expect(reloads).toBe(0);
  });

  it('stops when the page is closed', () => {
    const page = TestBed.createComponent(LivePage);
    page.destroy();
    live.changed();
    jasmine.clock().tick(50);
    expect(reloads).toBe(0);
  });

  it('says it is refreshing only while the pages ask again', () => {
    const seen: unknown[] = [];
    const sub = live.refresh$.subscribe(() => seen.push(live.refreshing));
    live.changed();
    expect(live.refreshing).toBeNull();
    jasmine.clock().tick(50);
    expect(seen).toEqual([{ saved: true, open: 0, told: false }]);
    expect(live.refreshing).toBeNull();
    sub.unsubscribe();
  });

  it('reads again on the next look at the tab after a refresh that failed', () => {
    spyOnProperty(document, 'visibilityState').and.returnValue('visible');
    TestBed.createComponent(LivePage);
    live.failed({ saved: false, open: 0, told: false });
    backToTab();
    jasmine.clock().tick(50);
    expect(reloads).toBe(1);
  });

  describe('when someone else changes something', () => {
    let seen: jasmine.Spy;

    beforeEach(() => {
      seen = spyOnProperty(document, 'visibilityState').and.returnValue('visible');
      TestBed.createComponent(LivePage);
      jasmine.clock().tick(1_000);
    });

    it('reloads once for all it hears of within the wait', () => {
      live.heard();
      live.heard();
      expect(reloads).toBe(0);
      jasmine.clock().tick(60_000);
      expect(reloads).toBe(1);
    });

    it('does not reload again when a save here already did', () => {
      live.heard();
      jasmine.clock().tick(10);
      live.changed();
      jasmine.clock().tick(60_000);
      expect(reloads).toBe(1);
    });

    it('waits for the person to come back to a tab they left', () => {
      seen.and.returnValue('hidden');
      live.heard();
      jasmine.clock().tick(60_000);
      expect(reloads).toBe(0);

      seen.and.returnValue('visible');
      backToTab();
      jasmine.clock().tick(50);
      expect(reloads).toBe(1);
    });
  });
});
