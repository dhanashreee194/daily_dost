import { describe, expect, it } from 'vitest';
import { e164FromWhatsapp, normalizePhone, regionOf } from './phone';

describe('A14 · E.164 normalisation', () => {
  it('resolves the three ways an Indian mobile gets typed to one number', () => {
    const forms = ['+91 98765 43210', '098765 43210', '919 8765 43210', '9876543210'];
    const normalized = forms.map((f) => normalizePhone(f).e164);
    expect(new Set(normalized)).toEqual(new Set(['+919876543210']));
  });

  it('honours the tenant default region', () => {
    expect(normalizePhone('07911 123456', 'GB').e164).toBe('+447911123456');
    expect(normalizePhone('(415) 555-2671', 'US').e164).toBe('+14155552671');
  });

  it('keeps an explicit country code whatever the region is', () => {
    expect(normalizePhone('+14155552671', 'IN').e164).toBe('+14155552671');
  });

  it('keeps unparseable input instead of dropping it, and flags it', () => {
    const r = normalizePhone('ask reception');
    expect(r.valid).toBe(false);
    expect(r.e164).toBeNull();
    expect(r.value).toBe('ask reception');
  });

  it('treats an empty number as absent', () => {
    expect(normalizePhone('   ')).toEqual({ e164: null, value: null, valid: false });
  });

  it('turns a WhatsApp sender id into something comparable to a stored number', () => {
    expect(e164FromWhatsapp('919876543210')).toBe('+919876543210');
    expect(e164FromWhatsapp('')).toBeNull();
  });

  it('reads the region from tenant settings, with a sane default', () => {
    expect(regionOf({ defaultRegion: 'GB' })).toBe('GB');
    expect(regionOf({ defaultRegion: 'nonsense' })).toBe('IN');
    expect(regionOf(null)).toBe('IN');
  });
});
