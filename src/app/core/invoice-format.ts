import { IInvoiceListItem } from './models/invoice.model';
import { formatNaira } from './naira';

/**
 * How an invoice reads on the page. A hand-kept copy of the partner
 * console's `core/invoice-format.ts`. Change one, change both.
 */

/** `-50000` → "−₦500.00": a credit, with a real minus sign, never "₦-500.00". */
export function signedNaira(kobo: number): string {
  return kobo < 0 ? `−${formatNaira(-kobo)}` : formatNaira(kobo);
}

/** Basis points read back without floating point: 750 → "7.5%", 0 → "0%" (the API's `percentText`). */
export function percentText(basisPoints: number): string {
  const bp = Number.isInteger(basisPoints) && basisPoints > 0 ? basisPoints : 0;
  const whole = Math.floor(bp / 100);
  const fraction = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}%` : `${whole}%`;
}

export type InvoiceChip = 'brand' | 'tint' | 'outline' | 'muted';

/** The chip an invoice wears: overdue stands out, paid is quiet, void is grey. */
export function invoiceChip(invoice: Pick<IInvoiceListItem, 'status' | 'overdue'>): InvoiceChip {
  if (invoice.status === 'VOID') return 'muted';
  if (invoice.status === 'PAID') return 'tint';
  return invoice.overdue ? 'brand' : 'outline';
}

/** "Overdue", or the API's status label. */
export function invoiceStatusText(invoice: Pick<IInvoiceListItem, 'status' | 'statusLabel' | 'overdue'>): string {
  if (invoice.overdue && (invoice.status === 'ISSUED' || invoice.status === 'PART_PAID')) return 'Overdue';
  return invoice.statusLabel;
}

/**
 * Saves a file the API sent inside its answer (so it was sealed like any
 * other): a PDF as base64, a CSV as text. The name is the API's when it is
 * a plain file name, else `fallback`.
 */
export function saveFile(filename: string, content: string | Uint8Array<ArrayBuffer>, type: string, fallback: string): void {
  const name = /^[\w.-]{1,120}\.(pdf|csv)$/.test(filename) ? filename : fallback;
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Base64 → bytes, for `saveFile`. */
export function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
