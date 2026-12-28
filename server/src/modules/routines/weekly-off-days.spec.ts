import { describe, expect, it, vi } from 'vitest';
import { weeklyOffDays } from './weekly-off-days';

const schools = (settings: unknown) => ({
  getResolvedSettings: vi.fn(async () => settings),
});

describe('weeklyOffDays', () => {
  it('reads the off-days of the tenant asked for', async () => {
    const service = schools({ attendance: { weeklyOffDays: [5, 6] } });
    expect(await weeklyOffDays(service as never, 'tenant-1')).toEqual([5, 6]);
    expect(service.getResolvedSettings).toHaveBeenCalledWith('tenant-1');
  });

  it('keeps an empty list: the school has no off-day', async () => {
    const service = schools({ attendance: { weeklyOffDays: [] } });
    expect(await weeklyOffDays(service as never, 'tenant-1')).toEqual([]);
  });

  it('falls back to Friday when the setting is missing', async () => {
    expect(await weeklyOffDays(schools({}) as never, 'tenant-1')).toEqual([5]);
  });

  it('passes a lookup failure on', async () => {
    const service = { getResolvedSettings: vi.fn(async () => Promise.reject(new Error('down'))) };
    await expect(weeklyOffDays(service as never, 'tenant-1')).rejects.toThrow('down');
  });
});
