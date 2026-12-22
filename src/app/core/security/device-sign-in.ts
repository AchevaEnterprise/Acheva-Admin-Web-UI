import { HttpErrorResponse } from '@angular/common/http';

/**
 * A code on new devices (the user, 2026-12-20).
 *
 * Each browser makes one random key the first time it is needed and keeps it
 * in local storage; sign-in sends it, so Acheva can tell a browser it has
 * seen from a new one. It is NOT a fingerprint: nothing is read from the
 * device, and clearing the site's data simply makes the browser new again
 * (one code). It survives signing out on purpose — "remember this device"
 * would mean nothing otherwise — so never `localStorage.clear()` without
 * `clearStorageKeepingDevice()`.
 *
 * Hand-kept copy in all five apps (staff `@core/security`, student,
 * management, admin and partner `core/security`): change one, change all
 * five.
 */

const STORAGE_KEY = 'acheva-device-key';
/** The server's `DEVICE_KEY_PATTERN`. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{32,128}$/;

/** Used only when storage refuses (an old Safari in private mode). */
let tabKey: string | null = null;

function freshKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** This browser's key, made on first use. */
export function deviceKey(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && KEY_SHAPE.test(stored)) return stored;
    const key = freshKey();
    localStorage.setItem(STORAGE_KEY, key);
    return key;
  } catch {
    tabKey ??= freshKey();
    return tabKey;
  }
}

/** Sign-out's `localStorage.clear()`, keeping the browser's key. */
export function clearStorageKeepingDevice(): void {
  let key: string | null = null;
  try {
    key = localStorage.getItem(STORAGE_KEY);
  } catch {
    /* nothing stored */
  }
  localStorage.clear();
  if (!key) return;
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch {
    /* storage refused: the next sign-in asks for a code */
  }
}

/** The right password on a browser the account has not remembered: no session yet. */
export interface IDeviceCodeRequired {
  readonly deviceCodeRequired: true;
  /** Names the held sign-in; the code is finished against it. */
  readonly challengeId: string;
  /** The address the code went to, masked ("da•••@gmail.com"). */
  readonly sentTo: string;
  /** "Chrome on Windows". */
  readonly device: string;
  readonly expiresInSeconds: number;
  readonly resendInSeconds: number;
}

export function isDeviceCodeRequired(data: unknown): data is IDeviceCodeRequired {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { deviceCodeRequired?: unknown }).deviceCodeRequired === true
  );
}

/** What a resend answers. */
export interface IDeviceCodeResent {
  readonly sentTo: string;
  readonly expiresInSeconds: number;
  readonly resendInSeconds: number;
}

/** A browser on the account, as Settings lists it. */
export interface IAccountDevice {
  readonly id: string;
  readonly label: string;
  /** Remembered: signs in with no code. */
  readonly trusted: boolean;
  /** The browser this list is being read on. */
  readonly current: boolean;
  /** Holds a session now. */
  readonly signedIn: boolean;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
}

/** Refusals after which the code cannot work: the person signs in again. */
const START_AGAIN = new Set([
  'DEVICE_CODE_EXPIRED',
  'DEVICE_CODE_SPENT',
  'DEVICE_CODE_SENDS_SPENT',
  'DEVICE_KEY_REQUIRED',
  'DEVICE_MISMATCH',
]);

/**
 * What to say when a code or a resend is refused, and whether the person
 * must go back to the sign-in form. The server's sentences are written for
 * people ("That code isn't right. You have 3 tries left."), so they are
 * shown as they are.
 */
export function deviceCodeProblem(err: unknown): {
  readonly message: string;
  readonly startAgain: boolean;
  readonly resendInSeconds: number | null;
} {
  const body =
    err instanceof HttpErrorResponse
      ? (err.error as { code?: unknown; message?: unknown; resendInSeconds?: unknown } | null)
      : null;
  const code = typeof body?.code === 'string' ? body.code : '';
  const raw = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
  const status = err instanceof HttpErrorResponse ? err.status : 0;
  const message =
    typeof raw === 'string' && raw.trim() && status < 500
      ? raw
      : status === 429
        ? 'Too many tries. Wait a minute, then try again.'
        : status === 0
          ? "You're offline. Check your connection and try again."
          : 'Something went wrong on our side. Please try again.';
  return {
    message,
    startAgain: START_AGAIN.has(code),
    resendInSeconds: typeof body?.resendInSeconds === 'number' ? body.resendInSeconds : null,
  };
}
