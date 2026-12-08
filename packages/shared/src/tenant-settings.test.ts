import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TENANT_SETTINGS, openStages, resolveTenantSettings, validateSettingsPatch,
} from './tenant-settings';

describe('A16 · tenant settings', () => {
  it('an empty tenant row resolves to the defaults', () => {
    expect(resolveTenantSettings({})).toEqual(DEFAULT_TENANT_SETTINGS);
    expect(resolveTenantSettings(null).stages).toEqual(DEFAULT_TENANT_SETTINGS.stages);
  });

  it('keeps the rest of a workspace when one field is corrupt', () => {
    const s = resolveTenantSettings({ stages: ['Lead', 'Quoted', 'Won', 'Dropped'], wonStage: 'Won', lostStage: 'Dropped', currency: 'not-a-currency' });
    expect(s.stages).toEqual(['Lead', 'Quoted', 'Won', 'Dropped']);
    expect(s.currency).toBe('INR'); // fell back, rather than discarding the stage list
  });

  it('never lets wonStage or lostStage point outside the stage list', () => {
    const s = resolveTenantSettings({ stages: ['Lead', 'Quoted', 'Closed'], wonStage: 'Won', lostStage: 'Lost' });
    expect(s.stages).toContain(s.wonStage);
    expect(s.stages).toContain(s.lostStage);
    expect(s.wonStage).not.toBe(s.lostStage);
  });

  it('open stages are everything that is neither won nor lost', () => {
    const s = resolveTenantSettings({ stages: ['Lead', 'Quoted', 'Won', 'Dropped'], wonStage: 'Won', lostStage: 'Dropped' });
    expect(openStages(s)).toEqual(['Lead', 'Quoted']);
  });

  it('refuses a patch that would strand leads in a stage that no longer exists', () => {
    const current = resolveTenantSettings({});
    const problems = validateSettingsPatch(current, { stages: ['New', 'Won', 'Lost'] }, ['New', 'Proposal']);
    expect(problems.map((p) => p.message).join(' ')).toMatch(/"Proposal" still has leads/);
  });

  it('refuses duplicates, a won stage outside the list, and won === lost', () => {
    const current = resolveTenantSettings({});
    expect(validateSettingsPatch(current, { stages: ['A', 'A', 'B'] })).toContainEqual({ path: 'stages', message: 'stage names must be unique' });
    expect(validateSettingsPatch(current, { wonStage: 'Nope' }).some((p) => p.path === 'wonStage')).toBe(true);
    expect(validateSettingsPatch(current, { wonStage: 'Won', lostStage: 'Won' }).some((p) => p.path === 'lostStage')).toBe(true);
  });

  it('accepts a renamed pipeline when nothing is stranded', () => {
    const current = resolveTenantSettings({});
    expect(validateSettingsPatch(current, { stages: ['Enquiry', 'Site visit', 'Booked', 'Dropped'], wonStage: 'Booked', lostStage: 'Dropped' }, [])).toEqual([]);
  });

  it('rejects malformed values with a field path a UI can show', () => {
    const problems = validateSettingsPatch(resolveTenantSettings({}), { workingHours: { days: [1], start: '9am', end: '18:30' } } as never);
    expect(problems[0].path).toContain('workingHours');
  });
});
