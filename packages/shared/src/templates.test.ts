import { describe, expect, it } from 'vitest';
import { fillTemplate, renderTemplate, templateDraftSchema, templateProblems, templateVariables } from './templates';

describe('C14 · template rules', () => {
  it('finds the variables a body uses', () => {
    expect(templateVariables('Hi {{1}}, your {{2}} is ready. Thanks {{1}}!')).toEqual([1, 2]);
    expect(templateVariables('No variables')).toEqual([]);
  });
  it("applies Meta's rules before submit", () => {
    const v = (...ns: number[]) => ns.map((index) => ({ index }));
    expect(templateProblems('Hi {{1}}, see {{2}} today.', v(1, 2))).toEqual([]);
    expect(templateProblems('Hi {{1}}, see {{3}} today.', v(1, 3)).join()).toMatch(/no gaps/);
    expect(templateProblems('{{1}} welcome back.', v(1)).join()).toMatch(/start or end/);
    expect(templateProblems('Hi {{1}} and {{2}} too.', v(1)).join()).toMatch(/\{\{2\}\} needs a field/);
    expect(templateProblems('Hi there.', v(1)).join()).toMatch(/mapped but not used/);
  });
  it('validates names and categories', () => {
    expect(templateDraftSchema.safeParse({ name: 'diwali_offer', body: 'Hi' }).success).toBe(true);
    expect(templateDraftSchema.safeParse({ name: 'Diwali Offer', body: 'Hi' }).success).toBe(false);
    expect(templateDraftSchema.safeParse({ name: 'x', body: 'Hi', category: 'SPAM' }).success).toBe(false);
  });
  it('fills variables from the lead, falling back to the example', () => {
    const vars = [{ index: 2, field: 'company' as const, example: 'your shop' }, { index: 1, field: 'firstName' as const, example: 'there' }];
    expect(fillTemplate(vars, { name: 'Asha Patil', company: null })).toEqual(['Asha', 'your shop']);
    expect(fillTemplate([{ index: 1, field: 'custom', example: 'soon' }], {}, { 1: 'Friday' })).toEqual(['Friday']);
    expect(renderTemplate('Hi {{1}}, from {{2}}', ['Asha', 'Acme'])).toBe('Hi Asha, from Acme');
  });
});
