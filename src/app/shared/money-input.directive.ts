import { DestroyRef, Directive, ElementRef, inject } from '@angular/core';

import { caretAfterFormat, formatNairaInput } from '../core/money-input';

/**
 * Commas as a naira amount is typed — "1,250,000", never "1250000" (the
 * user, 2026-12-04: "any place where we input money"). Put it on the money
 * box's `<input>` and nothing else changes: the form or the page reads the
 * formatted text, and `toKobo` ignores commas. The box must be
 * `type="text"` — a number input refuses commas — and phones still get the
 * number pad from `inputmode="decimal"`, set here.
 *
 * It reformats in the CAPTURE phase on the document, which every browser
 * runs before any listener on the input itself — so Angular's forms and
 * `(input)` handlers all read "1,250,000", and the caret stays where it was.
 * Fill a box from a saved amount with `nairaInputValue(kobo)`.
 */
@Directive({ selector: 'input[appMoneyInput]', standalone: true })
export class MoneyInputDirective {
  constructor() {
    const input = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
    input.inputMode = 'decimal';
    input.autocomplete = 'off';

    const reformat = (event: Event): void => {
      if (event.target !== input) return;
      const before = input.value;
      const after = formatNairaInput(before);
      if (after === before) return;
      const caret = input.selectionStart ?? before.length;
      input.value = after;
      const at = caretAfterFormat(before, caret, after);
      input.setSelectionRange(at, at);
    };

    document.addEventListener('input', reformat, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('input', reformat, true));
  }
}
