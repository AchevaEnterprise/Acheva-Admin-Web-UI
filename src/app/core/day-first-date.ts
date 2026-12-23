import { Injectable, Provider } from '@angular/core';
import { DateAdapter, MAT_DATE_FORMATS, MAT_DATE_LOCALE, MatDateFormats, NativeDateAdapter } from '@angular/material/core';

/**
 * Material's date pickers, day first (white-label §8's date range picker,
 * 2026-12-22). The native adapter prints and parses in the runtime's
 * locale, so a US-configured laptop would show 09/17/2026 and read
 * "05/06/2026" as the sixth of May. Dates in Acheva are DD/MM/YYYY whoever
 * is looking, so the box is written and read here.
 *
 * A hand-kept copy of the partner console's `core/day-first-date.ts`:
 * change one, change both.
 */
const DAY_INPUT = { day: '2-digit', month: '2-digit', year: 'numeric' } as const;
const pad = (n: number) => String(n).padStart(2, '0');

@Injectable()
export class DayFirstDateAdapter extends NativeDateAdapter {
  override format(date: Date, displayFormat: object): string {
    if (displayFormat === DAY_INPUT) {
      return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
    }
    return super.format(date, displayFormat);
  }

  /** "22/12/2026" (or with `-` or `.`), day first; anything else is not a date. */
  override parse(value: unknown, parseFormat?: unknown): Date | null {
    if (typeof value !== 'string') return super.parse(value, parseFormat);
    const text = value.trim();
    if (!text) return null;
    const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
    if (!match) return this.invalid();
    const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(year, month - 1, day);
    // 31/02/2027 would roll into March: refuse it rather than move it.
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return this.invalid();
    return date;
  }
}

export const DAY_FIRST_FORMATS: MatDateFormats = {
  parse: { dateInput: DAY_INPUT },
  display: {
    dateInput: DAY_INPUT,
    monthLabel: { month: 'short' },
    monthYearLabel: { year: 'numeric', month: 'short' },
    dateA11yLabel: { year: 'numeric', month: 'long', day: 'numeric' },
    monthYearA11yLabel: { year: 'numeric', month: 'long' },
  },
};

/** Put on a component that holds a date picker. */
export const DAY_FIRST_DATES: Provider[] = [
  { provide: MAT_DATE_LOCALE, useValue: 'en-GB' },
  { provide: DateAdapter, useClass: DayFirstDateAdapter },
  { provide: MAT_DATE_FORMATS, useValue: DAY_FIRST_FORMATS },
];

/** The calendar day picked, as the API's `YYYY-MM-DD`. */
export function dayOf(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `YYYY-MM-DD` as a local date at midnight, for a picker's value or its minimum. */
export function dateOfDay(day: string | null | undefined): Date | null {
  const match = typeof day === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/** `YYYY-MM-DD` → "22/12/2026". */
export function formatDay(day: string | null | undefined): string {
  const match = typeof day === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}
