import { DEFAULT_ATTENDANCE_SETTINGS } from '../schools/settings/tenant-settings-defaults';
import { SchoolsService } from '../schools/schools.service';

export async function weeklyOffDays(schools: SchoolsService, tenantId: string): Promise<number[]> {
  const settings = await schools.getResolvedSettings(tenantId);
  return settings.attendance?.weeklyOffDays ?? DEFAULT_ATTENDANCE_SETTINGS.weeklyOffDays;
}
