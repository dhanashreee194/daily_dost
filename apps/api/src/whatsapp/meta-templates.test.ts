import { describe, expect, it } from 'vitest';
import { mapMetaStatus, metaPayload, rejectionText } from './meta-templates';

describe('C14 · Meta template mapping', () => {
  it("folds Meta's review states into the app's", () => {
    expect(mapMetaStatus('APPROVED')).toBe('APPROVED');
    expect(mapMetaStatus('REINSTATED')).toBe('APPROVED');
    expect(mapMetaStatus('REJECTED')).toBe('REJECTED');
    expect(mapMetaStatus('PAUSED')).toBe('PAUSED');
    expect(mapMetaStatus('PENDING_DELETION')).toBe('DISABLED');
    expect(mapMetaStatus('IN_APPEAL')).toBe('PENDING');
    expect(mapMetaStatus(undefined)).toBe('PENDING');
  });

  it('builds the create payload with one example per variable, in order', () => {
    const p = metaPayload({ name: 'diwali', language: 'en', category: 'MARKETING', body: 'Hi {{1}}, {{2}} is ready.', footer: 'Reply STOP to opt out',
      variables: [{ index: 2, field: 'company', example: 'Acme' }, { index: 1, field: 'firstName', example: 'Asha' }] });
    expect(p.components).toEqual([
      { type: 'BODY', text: 'Hi {{1}}, {{2}} is ready.', example: { body_text: [['Asha', 'Acme']] } },
      { type: 'FOOTER', text: 'Reply STOP to opt out' },
    ]);
    expect(metaPayload({ name: 'x', language: 'en', category: 'UTILITY', body: 'Hi', variables: [] }).components).toEqual([{ type: 'BODY', text: 'Hi' }]);
  });

  it("shows Meta's reason in words", () => {
    expect(rejectionText('INVALID_FORMAT')).toMatch(/format is invalid/);
    expect(rejectionText('SOMETHING_NEW')).toBe('Meta rejected it: SOMETHING_NEW');
    expect(rejectionText('NONE')).toBeNull();
  });
});
