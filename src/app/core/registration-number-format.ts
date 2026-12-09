/**
 * How a university writes its students' registration numbers.
 *
 * HAND-KEPT COPY of `acheva-nestjs/src/schools/utils/registration-number-format.ts`
 * (specced there), so every screen says exactly what the API will say. The
 * same file lives in all three apps — change one, change all four:
 * `acheva-admin-WEB-UI/src/app/core/`, `Acheva-WEB-UI/src/app/@core/utility/`
 * and `acheva-student-WEB-UI/src/app/core/`.
 */

export enum RegistrationNumberCharacters {
  /** 0–9 and nothing else — FUTO. */
  DIGITS = 'DIGITS',
  /** Letters, numbers and the separators below — IMSU's IMS/201/1156. */
  MIXED = 'MIXED',
}

/** The separators a MIXED number may use, as a person reads them. */
export const REGISTRATION_NUMBER_SYMBOLS = ['/', '-', '.'] as const;

/** Bounds on the rule itself, not on any one number. */
export const REGISTRATION_NUMBER_LENGTH = { min: 3, max: 30 } as const;

export interface RegistrationNumberFormat {
  readonly characters: RegistrationNumberCharacters;
  /** Counted over every character, separators included: IMS/201/1156 is 12. */
  readonly minLength: number;
  readonly maxLength: number;
  /** A real-looking number, shown to students and staff as the pattern to follow. */
  readonly example: string;
}

/**
 * The form a number is stored and compared in: no spaces anywhere (people
 * type "2017 104 8835" off a printed card) and letters in capitals.
 */
export function normaliseRegistrationNumber(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

/** "11 digits" · "10 to 11 digits" · "12 characters" · "10 to 12 characters". */
export function describeRegistrationNumberLength(format: RegistrationNumberFormat): string {
  const unit = format.characters === RegistrationNumberCharacters.DIGITS ? 'digits' : 'characters';
  return format.minLength === format.maxLength
    ? `${format.minLength} ${unit}`
    : `${format.minLength} to ${format.maxLength} ${unit}`;
}

/**
 * The rule in one line, for hints and table cells:
 * "11 digits" · "12 characters — letters, numbers and / - .".
 */
export function describeRegistrationNumberFormat(format: RegistrationNumberFormat): string {
  const length = describeRegistrationNumberLength(format);
  return format.characters === RegistrationNumberCharacters.DIGITS
    ? length
    : `${length} — letters, numbers and ${REGISTRATION_NUMBER_SYMBOLS.join(' ')}`;
}

/**
 * What is wrong with `value` under `format`, in words a student or an advisor
 * can act on — or `null` when it fits. `school` names the university
 * ("FUTO registration numbers are…"); leave it out for "Registration numbers
 * here are…".
 */
export function registrationNumberProblem(
  format: RegistrationNumberFormat,
  value: unknown,
  school?: string,
): string | null {
  const reason = registrationNumberMismatch(format, value);
  if (!reason) return null;
  const whose = school ? `${school} registration numbers are` : 'Registration numbers here are';
  return `${reason} ${whose} ${describeRegistrationNumberLength(format)}, e.g. ${format.example}.`;
}

/**
 * Just the reason `value` does not fit — one sentence, no rule after it — or
 * `null`. The admin dialog shows it under the example box, where the rule is
 * already on screen.
 */
export function registrationNumberMismatch(
  format: RegistrationNumberFormat,
  value: unknown,
): string | null {
  const number = normaliseRegistrationNumber(value);
  if (!number) return 'Enter a registration number.';

  if (format.characters === RegistrationNumberCharacters.DIGITS && !/^[0-9]+$/.test(number)) {
    return `${number} has something other than numbers in it.`;
  }
  if (format.characters === RegistrationNumberCharacters.MIXED && !MIXED_PATTERN.test(number)) {
    return (
      `${number} has a character a registration number cannot have — only letters, numbers ` +
      `and ${REGISTRATION_NUMBER_SYMBOLS.join(' ')} are allowed.`
    );
  }

  const length = number.length;
  if (length < format.minLength || length > format.maxLength) {
    const unit = format.characters === RegistrationNumberCharacters.DIGITS ? 'digit' : 'character';
    return `${number} is ${length} ${unit}${length === 1 ? '' : 's'} long.`;
  }
  return null;
}

/** What is wrong with the lengths alone, or `null` — the dialog shows it beside them. */
export function registrationNumberLengthProblem(minLength: number, maxLength: number): string | null {
  const { min, max } = REGISTRATION_NUMBER_LENGTH;
  if (!Number.isInteger(minLength) || !Number.isInteger(maxLength)) {
    return 'The length must be a whole number of characters.';
  }
  if (minLength < min || maxLength > max) {
    return `A registration number must be between ${min} and ${max} characters long.`;
  }
  if (minLength > maxLength) {
    return `The shortest length (${minLength}) cannot be more than the longest (${maxLength}).`;
  }
  return null;
}

/**
 * What is wrong with the rule itself, or `null`. Checked by the API on create
 * and edit, and by the admin dialog as the admin types — the same words both
 * places.
 */
export function registrationNumberFormatProblem(format: RegistrationNumberFormat): string | null {
  if (!Object.values(RegistrationNumberCharacters).includes(format.characters)) {
    return 'Choose what a registration number is made of.';
  }
  const lengthProblem = registrationNumberLengthProblem(format.minLength, format.maxLength);
  if (lengthProblem) return lengthProblem;
  if (!normaliseRegistrationNumber(format.example)) {
    return 'Give an example registration number, so students and staff can see the pattern.';
  }
  const mismatch = registrationNumberMismatch(format, format.example);
  if (mismatch) {
    return `The example does not fit this rule: ${mismatch}`;
  }
  return null;
}

/** Capitals only: it runs on a NORMALISED number. */
const MIXED_PATTERN = /^[A-Z0-9/.-]+$/; // "-" last is literal
