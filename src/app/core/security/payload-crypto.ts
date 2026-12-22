import { PAYLOAD_KEY } from '../../../environments/payload-key';

/**
 * The browser half of payload encryption (2026-12-13). The API's half, and
 * why it exists, is acheva-nestjs/src/common/security/payload-crypto.ts:
 * AES-256-GCM with a fresh 12-byte IV per message, key = SHA-256 of
 * ACHEVA_PAYLOAD_KEY, envelope `{ iv, encryptedData }` in base64.
 * HAND-KEPT COPY in the staff, student, management, admin and partner apps.
 */
export const PAYLOAD_HEADER = 'X-Acheva-Payload';
export const PAYLOAD_VERSION = 'v1';

export interface IEncryptedEnvelope {
  readonly iv: string;
  readonly encryptedData: string;
}

let cryptoKey: Promise<CryptoKey> | null = null;

/** On when the build was given a key and the page is a secure context. */
export function payloadEnabled(): boolean {
  return PAYLOAD_KEY.length >= 32 && typeof globalThis.crypto?.subtle !== 'undefined';
}

function key(): Promise<CryptoKey> {
  cryptoKey ??= crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(PAYLOAD_KEY))
    .then((raw) => crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']));
  return cryptoKey;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function isEnvelope(value: unknown): value is IEncryptedEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 2 && typeof v['iv'] === 'string' && typeof v['encryptedData'] === 'string';
}

export async function encryptBody(body: unknown): Promise<IEncryptedEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await key(),
    new TextEncoder().encode(JSON.stringify(body ?? null))
  );
  return { iv: toBase64(iv), encryptedData: toBase64(new Uint8Array(data)) };
}

export async function decryptBody(envelope: IEncryptedEnvelope): Promise<unknown> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(envelope.iv) },
    await key(),
    fromBase64(envelope.encryptedData)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

/** The header that asks the API to answer encrypted (the stream's fetch). */
export function payloadHeaders(): Record<string, string> {
  return payloadEnabled() ? { [PAYLOAD_HEADER]: PAYLOAD_VERSION } : {};
}

/**
 * One SSE frame with its `data:` body decrypted, so the existing parser reads
 * it unchanged. A frame that is not encrypted (a ping) comes back as it was.
 */
export async function openSseFrame(frame: string): Promise<string> {
  const lines = frame.split('\n');
  const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim());
  if (!data.length || !payloadEnabled()) return frame;
  let body: unknown;
  try {
    body = JSON.parse(data.join('\n'));
  } catch {
    return frame;
  }
  if (!isEnvelope(body)) return frame;
  try {
    const plain = await decryptBody(body);
    return [...lines.filter((line) => !line.startsWith('data:')), `data: ${JSON.stringify(plain)}`].join('\n');
  } catch {
    return '';
  }
}
