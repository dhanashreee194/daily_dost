import { describe, it, expect, beforeAll } from 'vitest';
import { encrypt, decrypt } from './crypto';
import { redact } from './redact';

beforeAll(() => { process.env.ENCRYPTION_KEY = 'a'.repeat(64); });

describe('crypto/redact', () => {
  it('round-trips and is non-deterministic', () => {
    const a = encrypt('EAAG-token'), b = encrypt('EAAG-token');
    expect(a).not.toBe(b);
    expect(decrypt(a)).toBe('EAAG-token');
  });
  it('masks email and phone', () => {
    expect(redact('mail a@b.com or call +91 98765 43210')).toBe('mail [email] or call [phone]');
  });
});
