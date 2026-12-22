/**
 * HAND-KEPT COPY of acheva-nestjs/src/common/security/input-policy.ts —
 * change one, change all six (the API, staff, student, management, admin,
 * partner).
 * The API enforces it on every request; this copy stops the characters as
 * they are typed (see input-guard.ts).
 */
/**
 * What a person may type into Acheva (the user, 2026-12-13).
 *
 * "All our inputs should not allow any characters that is over 500, except
 * the inputs that are for writing letters, those can allow 1000 …" and, the
 * same day: "you can allow special characters, as far as they will not be
 * used to attack us."
 *
 * Pure and dependency-free: the API checks every request with it, and each
 * portal keeps a HAND-KEPT COPY (`input-policy.ts` in the staff, student,
 * management, admin and partner apps) that stops the characters as they are
 * typed. Change one, change all six.
 *
 * Text takes every visible character except these ten:
 *   < >          build markup (a script tag, an injected link)
 *   { } [ ] $    build templates and MongoDB operators ({"$where": …})
 *   ` \ |        build shell commands and escape sequences
 * nor their look-alikes (＜ ＄ …, which Unicode folds into them), and no
 * invisible character: controls, zero-width and direction-changing
 * characters are what spoofing is built from. A pasted space that is not the
 * plain one (a non-breaking space) becomes a plain space as it is typed.
 * Short text is one line; letters and messages also take new lines, tabs and
 * the invisible joiners that build one emoji from several (👩🏽‍💻).
 *
 * Everything else a sentence uses (? ! : ; " % # * = ^ ~ and the rest) is
 * safe, because nothing in Acheva runs typed text: queries take it as a
 * value, searches escape it, pages and emails escape it, and spreadsheets
 * store it as text.
 *
 * Passwords are the deliberate exception: any visible character, up to 128.
 * They are hashed, never shown and never queried on, and limiting their
 * characters only makes them easier to guess.
 */

export const SHORT_TEXT_MAX = 500;
export const LONG_TEXT_MAX = 1000;
export const PASSWORD_MAX = 128;
export const EMAIL_MAX = 254;
export const TOKEN_MAX = 2048;
export const URL_MAX = 2048;
/** A rich-text letter's markup, around its 1,000 visible characters. */
export const RICH_TEXT_RAW_MAX = 20000;

export type FieldKind = 'SHORT' | 'LONG' | 'RICH' | 'PASSWORD' | 'EMAIL' | 'TOKEN' | 'URL';

/** Shown under a field, and in every refusal. */
export const SHORT_TEXT_HINT =
  'Any character except < > { } [ ] $ ` \\ | can go here, on one line.';
export const LONG_TEXT_HINT = 'Any character except < > { } [ ] $ ` \\ | can go here.';

// Refused in every text field: < > build markup; { } [ ] $ build templates
// and database operators; ` \ | build commands and escape sequences.
const BLOCKED = /[<>{}[\]$`\\|]/u;
// Controls, format characters (direction overrides, zero-width spaces),
// surrogates, private-use characters and every separator but the plain
// space. Unassigned code points are left alone: a newer emoji is unassigned
// to an older engine, and the two ends would disagree.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Z}]/u;
// A space that is not the plain one: pasted text carries them.
const OTHER_SPACE = /^\p{Zs}$/u;
// What a letter or message may hold beyond one line.
const LINE_BREAKS = new Set(['\n', '\r', '\t']);
// The invisible pieces that join emoji into one: the zero-width joiner
// (👩🏽‍💻) and the tag characters of a regional flag.
const EMOJI_JOINER = /^[‍\u{E0020}-\u{E007F}]$/u;
// An address may carry a ! (the user, 2026-12-14: a real address has one).
const EMAIL_CHAR = /^[A-Za-z0-9@._+!-]$/;
const TOKEN_SHAPE = /^[A-Za-z0-9._\-=+/]+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const PRINTABLE = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]*$/u;

const LONG_KEYS = new Set([
  'body',
  'note',
  'notes',
  'description',
  'reason',
  'comment',
  'comments',
  'issue',
  'resolution',
  'explanation',
  'justification',
  'remark',
  'remarks',
  'content',
  'text',
]);
const RICH_KEYS = new Set(['letterBody']);
const TOKEN_KEYS = new Set([
  'token',
  'refreshToken',
  'refreshTokens',
  'completionToken',
  'accessToken',
  'inviteToken',
  // Signing in to a linked staff account sends the other account's token
  // (often ~900 characters), and the new-device sign-in sends the browser's
  // key and the held sign-in's id (2026-12-20).
  'previousToken',
  'deviceKey',
  'challengeId',
]);
const URL_KEYS = new Set(['returnBase']);

/** Which rule a field follows, from its name. */
export function fieldKind(key: string): FieldKind {
  if (RICH_KEYS.has(key)) return 'RICH';
  if (/password$/i.test(key)) return 'PASSWORD';
  if (/email$/i.test(key)) return 'EMAIL';
  if (TOKEN_KEYS.has(key)) return 'TOKEN';
  if (/url$/i.test(key) || URL_KEYS.has(key)) return 'URL';
  if (LONG_KEYS.has(key) || /(Reason|Note|Notes|Description|Comment)$/.test(key)) return 'LONG';
  return 'SHORT';
}

export function maxLengthFor(kind: FieldKind): number {
  switch (kind) {
    case 'LONG':
      return LONG_TEXT_MAX;
    case 'RICH':
      return LONG_TEXT_MAX;
    case 'PASSWORD':
      return PASSWORD_MAX;
    case 'EMAIL':
      return EMAIL_MAX;
    case 'TOKEN':
      return TOKEN_MAX;
    case 'URL':
      return URL_MAX;
    default:
      return SHORT_TEXT_MAX;
  }
}

/** Is this one character allowed in a field of this kind? */
export function allowedChar(ch: string, kind: 'SHORT' | 'LONG' | 'EMAIL'): boolean {
  if (kind === 'EMAIL') return EMAIL_CHAR.test(ch);
  if (ch === ' ') return true;
  if (LINE_BREAKS.has(ch) || EMOJI_JOINER.test(ch)) return kind === 'LONG';
  if (INVISIBLE.test(ch)) return false;
  // A look-alike such as ＜ or ＄ is refused with the character it folds into.
  return !BLOCKED.test(ch.normalize('NFKC'));
}

/** The value with every character the field refuses taken out; a wide or
 *  non-breaking space becomes a plain one. */
export function stripDisallowed(value: string, kind: 'SHORT' | 'LONG' | 'EMAIL'): string {
  let out = '';
  for (const ch of value) {
    if (allowedChar(ch, kind)) out += ch;
    else if (kind !== 'EMAIL' && OTHER_SPACE.test(ch)) out += ' ';
  }
  return out;
}

/** The characters a field drops, once each, in order. A space it turns into
 *  a plain one is not among them. */
export function refusedChars(value: string, kind: 'SHORT' | 'LONG' | 'EMAIL'): string[] {
  const out: string[] = [];
  for (const ch of value) {
    if (allowedChar(ch, kind)) continue;
    if (kind !== 'EMAIL' && OTHER_SPACE.test(ch)) continue;
    if (!out.includes(ch)) out.push(ch);
  }
  return out;
}

/** How a refusal names a character a person cannot see. */
function describeChar(ch: string): string {
  if (ch === '\n' || ch === '\r') return 'a new line';
  if (ch === '\t') return 'a tab';
  if (OTHER_SPACE.test(ch)) return 'an unusual space';
  if (/\s|\p{C}/u.test(ch)) return 'an invisible character';
  return `"${ch}"`;
}

/** Characters counted the way a person counts them (an emoji is one). */
export function visibleLength(value: string): number {
  return [...value].length;
}

export interface IInputProblem {
  readonly field: string;
  readonly reason: 'TOO_LONG' | 'CHARACTER' | 'FORMAT' | 'KEY' | 'SHAPE';
  readonly message: string;
}

/** "courseTitle" → "Course title", for the sentence a person reads. */
export function fieldLabel(key: string): string {
  const words = key
    .replace(/\[\d+\]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : 'This field';
}

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'ol',
  'ul',
  'li',
  'h1',
  'h2',
  'h3',
  'blockquote',
  'span',
  'a',
  'sub',
  'sup',
]);
const ALLOWED_ATTRS = new Set(['class', 'data-list', 'href', 'rel', 'target', 'spellcheck']);

/** The words of a rich-text letter, as the reader sees them. */
export function richTextVisible(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-3]|blockquote)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n+$/, '');
}

/**
 * A letter written in the rich-text editor: only the editor's own tags and
 * attributes, no script, no event handlers, no `javascript:` links, and its
 * words held to the letter rules.
 */
export function richTextProblem(field: string, html: string): IInputProblem | null {
  const label = fieldLabel(field);
  if (html.length > RICH_TEXT_RAW_MAX) {
    return { field, reason: 'TOO_LONG', message: `${label} is too long.` };
  }
  if (/<!--|<!\[CDATA|<\?/i.test(html)) {
    return { field, reason: 'FORMAT', message: `${label} contains markup that is not allowed.` };
  }
  const tag = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(html))) {
    const name = match[1].toLowerCase();
    if (!ALLOWED_TAGS.has(name)) {
      return {
        field,
        reason: 'FORMAT',
        message: `${label} contains markup that is not allowed (<${name}>).`,
      };
    }
    const attrs = match[2];
    const attr = /([^\s=/]+)\s*(?:=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g;
    let a: RegExpExecArray | null;
    while ((a = attr.exec(attrs))) {
      const attrName = a[1].toLowerCase();
      const value = (a[2] ?? '').replace(/^["']|["']$/g, '');
      if (!ALLOWED_ATTRS.has(attrName)) {
        return {
          field,
          reason: 'FORMAT',
          message: `${label} contains markup that is not allowed (${attrName}).`,
        };
      }
      if (attrName === 'href' && !/^(https?:\/\/|mailto:)/i.test(value.trim())) {
        return { field, reason: 'FORMAT', message: `${label} has a link that is not allowed.` };
      }
      if (/javascript:|data:|vbscript:/i.test(value)) {
        return { field, reason: 'FORMAT', message: `${label} has a link that is not allowed.` };
      }
    }
  }
  // Anything left that looks like a tag was not a well-formed allowed one.
  if (/[<>]/.test(html.replace(tag, ''))) {
    return { field, reason: 'FORMAT', message: `${label} contains markup that is not allowed.` };
  }
  return textProblem(field, richTextVisible(html), 'LONG');
}

function textProblem(
  field: string,
  value: string,
  kind: 'SHORT' | 'LONG' | 'EMAIL',
): IInputProblem | null {
  const label = fieldLabel(field);
  const max = kind === 'LONG' ? LONG_TEXT_MAX : kind === 'EMAIL' ? EMAIL_MAX : SHORT_TEXT_MAX;
  const length = visibleLength(value);
  if (length > max) {
    return {
      field,
      reason: 'TOO_LONG',
      message: `${label} is too long: ${length} characters, at most ${max}.`,
    };
  }
  for (const ch of value) {
    if (!allowedChar(ch, kind)) {
      const shown = describeChar(ch);
      const hint =
        kind === 'LONG'
          ? LONG_TEXT_HINT
          : kind === 'EMAIL'
            ? 'Check the email address.'
            : SHORT_TEXT_HINT;
      return { field, reason: 'CHARACTER', message: `${label} can't contain ${shown}. ${hint}` };
    }
  }
  return null;
}

/** One string, under the rule its field name gives it. */
export function stringProblem(field: string, key: string, value: string): IInputProblem | null {
  const kind = fieldKind(key);
  const label = fieldLabel(key);
  switch (kind) {
    case 'RICH':
      return richTextProblem(key, value);
    case 'PASSWORD':
      if (value.length > PASSWORD_MAX) {
        return {
          field,
          reason: 'TOO_LONG',
          message: `${label} is too long: at most ${PASSWORD_MAX} characters.`,
        };
      }
      return PRINTABLE.test(value)
        ? null
        : { field, reason: 'CHARACTER', message: `${label} can't contain invisible characters.` };
    case 'TOKEN':
      return value.length <= TOKEN_MAX && (value === '' || TOKEN_SHAPE.test(value))
        ? null
        : { field, reason: 'FORMAT', message: 'That link or session is not valid. Sign in again.' };
    case 'URL':
      return value === '' ||
        (value.length <= URL_MAX && /^https?:\/\/[^\s<>"'`{}|\\^]+$/i.test(value))
        ? null
        : { field, reason: 'FORMAT', message: `${label} must be a web address.` };
    case 'EMAIL':
      return textProblem(field, value, 'EMAIL');
    case 'LONG':
      return textProblem(field, value, 'LONG');
    default:
      // Dates travel as ISO strings ("2026-12-13T10:00:00.000Z"): the colon is
      // the format's, not the person's.
      if (ISO_DATE.test(value)) return null;
      return textProblem(field, value, 'SHORT');
  }
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const MAX_DEPTH = 12;
export const MAX_ARRAY = 10000;

/**
 * Walks a parsed body, query or route parameters and answers with the FIRST
 * problem, or null. Besides the text rules it refuses the shapes injection
 * needs:
 *  - a key starting with `$` (a MongoDB operator: `{"password": {"$ne": ""}}`)
 *    or holding a `.` (a dotted path into another field);
 *  - `__proto__`, `constructor`, `prototype` (prototype pollution);
 *  - absurd nesting or arrays (a cheap way to burn the server's time).
 */
export function inspectInput(value: unknown, path = '', key = '', depth = 0): IInputProblem | null {
  if (depth > MAX_DEPTH) {
    return { field: path, reason: 'SHAPE', message: 'The request is nested too deeply.' };
  }
  if (typeof value === 'string') return stringProblem(path || key, key, value);
  if (value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY) {
      return { field: path, reason: 'SHAPE', message: 'The request has too many items.' };
    }
    for (let i = 0; i < value.length; i++) {
      const problem = inspectInput(value[i], `${path}[${i}]`, key, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k.startsWith('$') || k.includes('.') || FORBIDDEN_KEYS.has(k) || k.includes('\u0000')) {
      return {
        field: path ? `${path}.${k}` : k,
        reason: 'KEY',
        message: 'The request contains a field name that is not allowed.',
      };
    }
    const problem = inspectInput(v, path ? `${path}.${k}` : k, k, depth + 1);
    if (problem) return problem;
  }
  // Prototype pollution through an own "__proto__" property set by JSON.parse
  // does not show in Object.entries on every engine; check it directly.
  if (Object.prototype.hasOwnProperty.call(value, '__proto__')) {
    return {
      field: `${path}.__proto__`,
      reason: 'KEY',
      message: 'The request contains a field name that is not allowed.',
    };
  }
  return null;
}
