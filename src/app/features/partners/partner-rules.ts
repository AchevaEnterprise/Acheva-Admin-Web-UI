/**
 * Quick answers for the Partners pages: hand-kept copies of the API's rules
 * in `acheva-nestjs/src/partners/utils/` (partner-rules.ts, hostnames.ts,
 * feature-catalogue.ts). The API checks everything again; these only let a
 * form say what is wrong before anything is sent. Change one, change both.
 */
import { ICatalogueFeature, PartnerApp, PartnerStatus } from './partners.model';

// ── Slug and serial prefix ──────────────────────────────────────────────────

const SLUG = /^[a-z][a-z0-9-]{1,28}[a-z0-9]$/;

/** Slugs that would read as Acheva's own, or as one of an app's paths. */
const RESERVED_SLUGS = new Set([
  'acheva',
  'admin',
  'api',
  'app',
  'apps',
  'assets',
  'auth',
  'cdn',
  'help',
  'login',
  'mail',
  'management',
  'partner',
  'partners',
  'staff',
  'static',
  'student',
  'students',
  'support',
  'verify',
  'www',
]);

export function slugProblem(slug: string): string | null {
  if (!SLUG.test(slug)) return 'Use 3 to 30 lower-case letters, digits and hyphens, starting with a letter.';
  if (slug.includes('--')) return 'Use one hyphen at a time.';
  if (RESERVED_SLUGS.has(slug)) return `"${slug}" is kept for Acheva. Choose another.`;
  return null;
}

export function serialPrefixProblem(prefix: string): string | null {
  if (!/^[A-Z]{3}$/.test(prefix)) return 'Use exactly three capital letters, like EDN.';
  if (prefix === 'ACV') return "ACV is Acheva's own prefix.";
  return null;
}

/** A slug from a business name: "Bright Edu Ltd" → "bright-edu-ltd". */
export function slugFrom(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, 30)
    .replace(/-+$/, '');
}

/**
 * Three capitals from a business name, as a starting point: the initials of
 * three or more words ("Bright Edu Ltd" → "BEL"), else its first letters
 * ("Edunet" → "EDU").
 */
export function prefixFrom(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z]+/g, ' ').split(' ').filter(Boolean);
  const initials = words.map((word) => word[0]).join('');
  return (initials.length >= 3 ? initials : words.join('')).slice(0, 3);
}

// ── Addresses ───────────────────────────────────────────────────────────────

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TOP_LEVEL = /^[a-z]{2,63}$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const RESERVED_SUFFIXES = ['acheva.app', 'vercel.app', 'railway.app', 'localhost'];

const onDomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

/** Why a hostname cannot be given to a partner, or null. */
export function hostnameProblem(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (!value) return 'Enter an address like portal.example.com.';
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(value)) return 'Enter the address without http:// or https://.';
  if (/[/?#:@*\s]/.test(value)) return 'Enter the address only, like portal.example.com: no port, path or wildcard.';
  if (value.length > 253) return 'That address is too long.';
  if (IPV4.test(value)) return 'Use a domain name, not an IP address.';
  const labels = value.split('.');
  if (labels.length < 2) return 'Enter a full address, like portal.example.com.';
  if (!labels.every((label) => LABEL.test(label))) return 'That is not a valid address.';
  if (!TOP_LEVEL.test(labels[labels.length - 1])) return 'That is not a valid address.';
  if (RESERVED_SUFFIXES.some((domain) => onDomain(value, domain))) {
    return 'That address belongs to Acheva or its hosting, so no partner can use it.';
  }
  return null;
}

/** "a.com, b.org" or one per line → ["a.com", "b.org"], cleaned, without repeats. */
export function parseDomains(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[\s,;]+/)
        .map((domain) => domain.trim().toLowerCase().replace(/^@/, ''))
        .filter(Boolean),
    ),
  ];
}

export function emailDomainsProblem(domains: readonly string[]): string | null {
  if (domains.length > 10) return 'Ten email domains at most.';
  for (const domain of domains) {
    const problem = hostnameProblem(domain);
    if (problem) return `${domain.slice(0, 60)}: ${problem}`;
  }
  return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isEmail = (value: string): boolean => EMAIL.test(value.trim());

/** A partner with no domains takes any address. */
export function emailAllowedFor(email: string, domains: readonly string[]): boolean {
  if (!domains.length) return true;
  const host = email.trim().toLowerCase().split('@').pop() ?? '';
  return domains.some((domain) => onDomain(host, domain.toLowerCase()));
}

export const domainList = (domains: readonly string[]): string => domains.map((domain) => `@${domain}`).join(' or ');

// ── Features ────────────────────────────────────────────────────────────────

/**
 * The first dependency a set of features breaks, from the catalogue the API
 * sent (so its labels and needs are the server's), or null.
 */
function dependencyProblem(catalogue: readonly ICatalogueFeature[], on: ReadonlySet<string>, where: string): string | null {
  for (const feature of catalogue) {
    if (!on.has(feature.key)) continue;
    const unmet = feature.needs.filter((group) => !group.some((need) => on.has(need.key)));
    if (unmet.length) {
      const groups = unmet.map((group) => group.map((need) => need.label).join(' or ')).join(' and ');
      return `${feature.label} needs ${groups} switched on ${where}.`;
    }
  }
  return null;
}

/** Why a ceiling cannot be saved, or null: the API's `ceilingProblem`. */
export function ceilingProblem(
  catalogue: readonly ICatalogueFeature[],
  allowed: ReadonlySet<string>,
  required: ReadonlySet<string>,
): string | null {
  const outside = catalogue.find((feature) => required.has(feature.key) && !allowed.has(feature.key));
  if (outside) return `${outside.label} cannot be required without being allowed.`;
  return dependencyProblem(catalogue, allowed, 'for this partner') ?? dependencyProblem(catalogue, required, 'as required too');
}

/** Everything that cannot stay allowed once `key` goes: what needs it, followed through. */
export function withoutFeature(catalogue: readonly ICatalogueFeature[], on: ReadonlySet<string>, key: string): string[] {
  const remaining = new Set(on);
  remaining.delete(key);
  const gone: string[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const feature of catalogue) {
      if (!remaining.has(feature.key)) continue;
      if (feature.needs.some((group) => !group.some((need) => remaining.has(need.key)))) {
        remaining.delete(feature.key);
        gone.push(feature.key);
        changed = true;
      }
    }
  }
  return gone;
}

// ── Words ───────────────────────────────────────────────────────────────────

export const STATUS_LABELS: Readonly<Record<PartnerStatus, string>> = {
  SETUP: 'Setting up',
  LIVE: 'Live',
  SUSPENDED: 'Suspended',
};

export const APP_LABELS: Readonly<Record<PartnerApp, string>> = {
  STUDENT: 'Student portal',
  STAFF: 'Staff portal',
  MANAGEMENT: 'Management portal',
  PARTNER: 'Partner console',
  VERIFY: 'Verify page',
};

export const APPS: readonly PartnerApp[] = ['STUDENT', 'STAFF', 'MANAGEMENT', 'PARTNER', 'VERIFY'];

const pad = (n: number) => String(n).padStart(2, '0');

/** "21/12/2026": day first, as everywhere in Acheva. */
export function day(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** "21/12/2026, 14:05". */
export function dayTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${day(value)}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Nest validation errors arrive as an array of messages. */
export function messageOf(err: unknown, fallback: string): string {
  const message = (err as { error?: { message?: unknown } })?.error?.message;
  if (Array.isArray(message)) return message.join(' ');
  return typeof message === 'string' && message ? message : fallback;
}
