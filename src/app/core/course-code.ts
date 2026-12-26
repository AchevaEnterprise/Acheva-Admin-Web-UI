/**
 * What a course code says about its course, worked out the way the API
 * does (`acheva-nestjs/src/courses/utils/course-edit.ts`; a hand-kept copy
 * of the staff portal's `@features/courses/utils/course-code.ts`): letters
 * then numbers, the first digit is
 * the level (MTH 101 is 100 Level) and an odd last digit is the first
 * semester, an even one the second.
 *
 * The API decides; this only lets the edit dialog say what a code means
 * while it is being typed.
 */

export interface ICodePlacement {
  readonly level: string;
  readonly semester: '1ST SEMESTER' | '2ND SEMESTER';
}

const LEVELS = ['100', '200', '300', '400', '500', '600'];

/** "MTH 101" from "mth101" or " MTH  101 ", or null when it is no code. */
export function formattedCourseCode(code: string): string | null {
  const clean = String(code ?? '')
    .replace(/\s/g, '')
    .toUpperCase();
  const match = clean.match(/^([A-Z]+)(\d+)(.*)$/);
  return match ? `${match[1]} ${match[2]}` : null;
}

/** The level and semester a code stands for, or null. */
export function placementOfCode(code: string): ICodePlacement | null {
  const formatted = formattedCourseCode(code);
  if (!formatted) return null;
  const digits = formatted.split(' ')[1];
  const level = `${digits[0]}00`;
  if (!LEVELS.includes(level)) return null;
  const last = Number(digits[digits.length - 1]);
  return {
    level,
    semester: last % 2 !== 0 ? '1ST SEMESTER' : '2ND SEMESTER',
  };
}

/** Why a code cannot be a course's, or null (the API's sentences). */
export function courseCodeProblem(code: string): string | null {
  const formatted = formattedCourseCode(code);
  if (!formatted) {
    const typed = String(code ?? '').trim();
    return `${typed || 'That'} is not a course code: use letters then numbers, e.g. MTH 101.`;
  }
  if (!placementOfCode(formatted)) {
    return `${formatted} does not name a level: its number should start with 1 to 6, e.g. MTH 101.`;
  }
  return null;
}

/** "100 Level, first semester". */
export function placementLabel(level: string, semester: string): string {
  const word = /^2/.test(String(semester))
    ? 'second'
    : /^3/.test(String(semester))
      ? 'third'
      : 'first';
  return `${level} Level, ${word} semester`;
}

/** Why the units cannot stand, or null (the API's rule: 0 to 12, whole). */
export function courseUnitsProblem(units: unknown): string | null {
  const value = Number(units);
  if (!Number.isInteger(value) || value < 0 || value > 12) {
    return 'Units must be a whole number from 0 to 12.';
  }
  return null;
}
