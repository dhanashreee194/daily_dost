import parsePhoneNumberFromString, { type CountryCode } from 'libphonenumber-js';

/**
 * A14 · One way to spell a phone number.
 *
 * Before this, "+91 98765 43210", "098765 43210" and "9876543210" were three different leads, and
 * WhatsApp matched inbound messages on the last ten digits — which collides across countries and is
 * simply wrong for landlines. Everything is stored E.164 and matched whole.
 */
export const DEFAULT_REGION: CountryCode = 'IN';

export interface NormalizedPhone {
  /** E.164 (`+919876543210`) when the number could be parsed, else null. */
  e164: string | null;
  /** What to store: the E.164 form, or the trimmed input when it could not be parsed. */
  value: string | null;
  valid: boolean;
}

export function normalizePhone(raw: string | null | undefined, region: CountryCode = DEFAULT_REGION): NormalizedPhone {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { e164: null, value: null, valid: false };
  const parsed = parsePhoneNumberFromString(trimmed, trimmed.startsWith('+') ? undefined : region);
  if (!parsed?.isValid()) return { e164: null, value: trimmed, valid: false };
  return { e164: parsed.number, value: parsed.number, valid: true };
}

/** A WhatsApp `from` is digits without the plus; make it comparable to a stored lead phone. */
export const e164FromWhatsapp = (from: string) => {
  const digits = (from ?? '').replace(/\D/g, '');
  return digits ? `+${digits}` : null;
};

/** Region code a tenant's settings ask for, falling back to the default. */
export const regionOf = (settings: unknown): CountryCode => {
  const r = (settings as { defaultRegion?: string } | null)?.defaultRegion;
  return (typeof r === 'string' && /^[A-Z]{2}$/.test(r) ? (r as CountryCode) : DEFAULT_REGION);
};
