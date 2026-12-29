import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { LiveData, keepFresh, sameValues } from './live-data';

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

  it('tells a form that moved on from what was sent', () => {
    expect(sameValues({ fee: '500' }, { fee: '500' })).toBeTrue();
    expect(sameValues({ fee: '5000' }, { fee: '500' })).toBeFalse();
  });
});
