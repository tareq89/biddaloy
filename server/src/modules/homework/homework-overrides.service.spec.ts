import { describe, it, expect } from 'vitest';
import { HomeworkOverridesService } from './homework-overrides.service';

/** [103.6] Effective values: section, else school, else the shared default. */
describe('HomeworkOverridesService effective values', () => {
  const effective = async (overrides: unknown, homework: unknown) => {
    const service = new HomeworkOverridesService(
      { findOne: async () => ({ homework_overrides: overrides }) } as never,
      { canManageTenantWide: () => true } as never,
      {} as never,
      { getResolvedSettings: async () => ({ homework }) } as never,
      {} as never,
    );
    const ctx = { role: 'ADMIN', userId: 'u', tenantId: 't' };
    return (await service.get('s', ctx)).effective;
  };

  it('takes the section value over the school value', async () => {
    expect(
      await effective(
        { defaultDueDays: 2, defaultGradingMode: 'MARKS' },
        { defaultDueDays: 5, defaultGradingMode: 'TICK' },
      ),
    ).toMatchObject({ defaultDueDays: 2, defaultGradingMode: 'MARKS' });
  });

  it('takes the school value when the section is silent', async () => {
    expect(await effective(null, { defaultDueDays: 5, defaultGradingMode: 'MARKS' })).toMatchObject(
      { defaultDueDays: 5, defaultGradingMode: 'MARKS' },
    );
  });

  it('falls back to 7 days and TICK, with both notices off', async () => {
    expect(await effective(null, undefined)).toEqual({
      notifyOnAssign: false,
      notifyDefaulters: false,
      defaultDueDays: 7,
      defaultGradingMode: 'TICK',
    });
  });
});
