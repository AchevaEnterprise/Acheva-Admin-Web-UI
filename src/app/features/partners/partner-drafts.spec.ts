import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ToastService } from '../../core/services/toast.service';
import { PartnerDomains } from './partner-domains';
import { PartnerFeatures } from './partner-features';
import { PartnersApiService } from './partners-api.service';
import { ICatalogueFeature, IPartnerDetail } from './partners.model';

const feature = (key: string, allowed: boolean) =>
  ({ key, label: key, allowed, required: false, needs: [] }) as unknown as ICatalogueFeature;

const partnerWith = (hosts: readonly string[], allowed: readonly string[], id = 'partner-1') =>
  ({
    id,
    brandName: 'Bright',
    isDefault: false,
    domains: hosts.map((host) => ({ app: 'STUDENT', host, verified: false })),
    catalogue: ['dues', 'messaging'].map((key) => feature(key, allowed.includes(key))),
  }) as unknown as IPartnerDetail;

/** A partner's page reads the partner again whenever anything is saved. */
describe('unsaved changes on a partner', () => {
  let answer: IPartnerDetail;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
        {
          provide: PartnersApiService,
          useValue: {
            setDomains: () => of({ data: answer }),
            setFeatures: () => of({ data: answer }),
          },
        },
      ],
    });
  });

  const arrives = (fixture: ComponentFixture<unknown>, partner: IPartnerDetail) => {
    fixture.componentRef.setInput('partner', partner);
    TestBed.tick();
  };

  it('keeps an address being added when the partner is read again', () => {
    const fixture = TestBed.createComponent(PartnerDomains);
    const page = fixture.componentInstance;
    const hosts = () => page.rows().map((row) => row.host);
    arrives(fixture, partnerWith(['a.bright.com'], []));
    page.add();
    page.update(page.rows()[1].key, { host: 'b.bright.com' });

    arrives(fixture, partnerWith(['a.bright.com'], ['dues']));
    expect(hosts()).toEqual(['a.bright.com', 'b.bright.com']);
    expect(page.dirty()).toBeTrue();

    answer = partnerWith(['a.bright.com', 'b.bright.com'], ['dues']);
    page.save();
    arrives(fixture, answer);
    expect(page.dirty()).toBeFalse();
  });

  it("shows someone else's addresses when nothing is being changed", () => {
    const fixture = TestBed.createComponent(PartnerDomains);
    const page = fixture.componentInstance;
    arrives(fixture, partnerWith(['a.bright.com'], []));
    expect(page.rows().length).toBe(1);
    arrives(fixture, partnerWith(['c.bright.com', 'd.bright.com'], []));
    expect(page.rows().map((row) => row.host)).toEqual(['c.bright.com', 'd.bright.com']);
  });

  it('keeps a feature tick when the partner is read again, but not for another partner', () => {
    const fixture = TestBed.createComponent(PartnerFeatures);
    const page = fixture.componentInstance;
    arrives(fixture, partnerWith([], ['dues']));
    page.setAllowed(page.partner().catalogue[1], true);

    arrives(fixture, partnerWith(['a.bright.com'], ['dues']));
    expect([...page.allowed()]).toEqual(['dues', 'messaging']);
    expect(page.dirty()).toBeTrue();

    arrives(fixture, partnerWith([], ['dues'], 'partner-2'));
    expect([...page.allowed()]).toEqual(['dues']);
    expect(page.dirty()).toBeFalse();
  });
});
