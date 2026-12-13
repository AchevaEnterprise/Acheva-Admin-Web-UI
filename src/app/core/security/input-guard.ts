import {
  refusedChars,
  fieldKind,
  LONG_TEXT_HINT,
  LONG_TEXT_MAX,
  PASSWORD_MAX,
  EMAIL_MAX,
  SHORT_TEXT_HINT,
  SHORT_TEXT_MAX,
  stripDisallowed,
} from './input-policy';

/**
 * Holds every text box in the portal to the input rules as it is typed in
 * (the user, 2026-12-13): at most 500 characters, 1,000 in a letter, and no
 * character outside the allowed set. One listener on the document covers
 * every input, textarea and the rich-text letter editor, so no template has
 * to remember it. The API refuses the same things regardless.
 *
 * Which rule a field follows: its name first (a `password` or `email` field),
 * then what it is — a textarea or the letter editor is a letter, anything
 * else is short text. `data-input-policy="off"` opts a field out.
 * HAND-KEPT COPY in the staff, student, management and admin apps.
 */
type GuardKind = 'SHORT' | 'LONG' | 'EMAIL' | 'PASSWORD' | 'SKIP';

const SKIPPED_TYPES = new Set([
  'number',
  'date',
  'datetime-local',
  'time',
  'month',
  'week',
  'file',
  'checkbox',
  'radio',
  'range',
  'color',
  'hidden',
  'submit',
  'button',
  'reset',
  'image',
  'url',
]);

function kindOf(el: EventTarget | null): GuardKind {
  if (!(el instanceof HTMLElement)) return 'SKIP';
  if (el.dataset['inputPolicy'] === 'off') return 'SKIP';
  if (el.dataset['inputPolicy'] === 'long') return 'LONG';
  const name = el.getAttribute('formcontrolname') ?? el.getAttribute('name') ?? '';
  const byName = name ? fieldKind(name) : 'SHORT';
  if (el instanceof HTMLInputElement) {
    if (el.type === 'password' || byName === 'PASSWORD') return 'PASSWORD';
    if (el.type === 'email' || byName === 'EMAIL') return 'EMAIL';
    if (SKIPPED_TYPES.has(el.type) || byName === 'TOKEN' || byName === 'URL') return 'SKIP';
    return byName === 'LONG' ? 'LONG' : 'SHORT';
  }
  if (el instanceof HTMLTextAreaElement) return 'LONG';
  if (el.isContentEditable) return 'LONG';
  return 'SKIP';
}

function limitOf(kind: GuardKind): number {
  return kind === 'LONG'
    ? LONG_TEXT_MAX
    : kind === 'PASSWORD'
      ? PASSWORD_MAX
      : kind === 'EMAIL'
        ? EMAIL_MAX
        : SHORT_TEXT_MAX;
}

let hint: HTMLDivElement | null = null;
let hintTimer: ReturnType<typeof setTimeout> | undefined;

function showHint(el: HTMLElement, message: string): void {
  if (!message) return;
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'acv-input-hint';
    hint.setAttribute('role', 'status');
    hint.setAttribute('aria-live', 'polite');
    Object.assign(hint.style, {
      position: 'fixed',
      zIndex: '10000',
      maxWidth: '320px',
      padding: '8px 12px',
      background: '#ffffff',
      color: '#1f2937',
      border: '1px solid #77bbff',
      borderRadius: '8px',
      boxShadow: '0 2px 8px rgba(0,0,0,.08)',
      font: '400 0.75rem/1.4 inherit',
      pointerEvents: 'none',
    });
    document.body.appendChild(hint);
  }
  const box = el.getBoundingClientRect();
  hint.textContent = message;
  hint.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - 328))}px`;
  hint.style.top = `${Math.min(box.bottom + 6, window.innerHeight - 64)}px`;
  hint.style.display = 'block';
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint && (hint.style.display = 'none'), 2800);
}

function refusedMessage(text: string, kind: GuardKind): string {
  const refused = refusedChars(
    text,
    kind === 'EMAIL' ? 'EMAIL' : kind === 'LONG' ? 'LONG' : 'SHORT',
  )
    .map((ch) =>
      ch === '\n' || ch === '\r' ? 'a new line' : /\s/.test(ch) ? 'that space' : `“${ch}”`,
    )
    .slice(0, 3)
    .join(' ');
  if (!refused) return '';
  if (kind === 'EMAIL') return `${refused} can't go in an email address.`;
  return `${refused} isn't allowed here. ${kind === 'LONG' ? LONG_TEXT_HINT : SHORT_TEXT_HINT}`;
}

function ensureLimit(el: HTMLElement, kind: GuardKind): void {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  const limit = limitOf(kind);
  if (el.maxLength < 0 || el.maxLength > limit) el.maxLength = limit;
}

function insertInto(el: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const room = (el.maxLength > 0 ? el.maxLength : Infinity) - (el.value.length - (end - start));
  const fitted = [...text].slice(0, Math.max(0, room)).join('');
  if (!fitted) return;
  el.setRangeText(fitted, start, end, 'end');
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function onBeforeInput(event: InputEvent): void {
  const el = event.target as HTMLElement;
  const kind = kindOf(el);
  if (kind === 'SKIP' || kind === 'PASSWORD') return;
  if (event.inputType === 'insertCompositionText') return; // checked on 'input'
  const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? null;
  if (!text) return;

  if (el.isContentEditable) {
    const current = (el.innerText ?? '').replace(/\n$/, '');
    const clean = stripDisallowed(text, 'LONG');
    const room = LONG_TEXT_MAX - [...current].length;
    if (clean !== text || [...clean].length > room) {
      event.preventDefault();
      const fitted = [...clean].slice(0, Math.max(0, room)).join('');
      if (fitted) document.execCommand('insertText', false, fitted);
      showHint(
        el,
        clean !== text
          ? refusedMessage(text, 'LONG')
          : `A letter holds at most ${LONG_TEXT_MAX.toLocaleString('en-GB')} characters.`,
      );
    }
    return;
  }

  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  ensureLimit(el, kind);
  const clean = stripDisallowed(
    text,
    kind === 'EMAIL' ? 'EMAIL' : kind === 'LONG' ? 'LONG' : 'SHORT',
  );
  if (clean === text) return;
  event.preventDefault();
  insertInto(el, clean);
  showHint(el, refusedMessage(text, kind));
}

/** IME input and autofill skip `beforeinput`; tidy what they left. */
function onInput(event: Event): void {
  const el = event.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  const kind = kindOf(el);
  if (kind === 'SKIP' || kind === 'PASSWORD') return;
  const rule = kind === 'EMAIL' ? 'EMAIL' : kind === 'LONG' ? 'LONG' : 'SHORT';
  const clean = stripDisallowed(el.value, rule);
  if (clean === el.value) return;
  const caret = Math.max(0, (el.selectionStart ?? clean.length) - (el.value.length - clean.length));
  const refused = el.value;
  el.value = clean;
  el.setSelectionRange(caret, caret);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  showHint(el, refusedMessage(refused, kind));
}

function onFocusIn(event: FocusEvent): void {
  const el = event.target as HTMLElement;
  const kind = kindOf(el);
  if (kind !== 'SKIP') ensureLimit(el, kind);
}

let installed = false;

/** Call once, before the app boots. */
export function installInputGuard(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('beforeinput', onBeforeInput as EventListener, true);
  document.addEventListener('input', onInput, true);
}
