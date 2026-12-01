import { DestroyRef, Directive, ElementRef, Renderer2, inject } from '@angular/core';

/**
 * On a phone, a filter bar's pickers fold away under its search box until
 * the person taps "Filters" (2026-11-30) — five selects stacked one per row
 * would fill the first screen before a single result shows. Put it on an
 * `.adm-filters` bar; on a desktop the button is hidden and nothing folds.
 */
@Directive({
  selector: '[appPhoneFilters]',
  standalone: true,
  host: { class: 'adm-filters--folding' },
})
export class PhoneFilters {
  constructor() {
    const host: HTMLElement = inject(ElementRef<HTMLElement>).nativeElement;
    const renderer = inject(Renderer2);

    const button: HTMLButtonElement = renderer.createElement('button');
    renderer.setAttribute(button, 'type', 'button');
    renderer.setAttribute(button, 'aria-expanded', 'false');
    renderer.addClass(button, 'adm-btn');
    renderer.addClass(button, 'adm-btn--outline');
    renderer.addClass(button, 'adm-filters__toggle');
    button.textContent = 'Filters';
    renderer.appendChild(host, button);

    const stop = renderer.listen(button, 'click', () => {
      const open = !host.classList.contains('adm-filters--open');
      host.classList.toggle('adm-filters--open', open);
      renderer.setAttribute(button, 'aria-expanded', String(open));
      button.textContent = open ? 'Hide filters' : 'Filters';
    });
    inject(DestroyRef).onDestroy(stop);
  }
}
