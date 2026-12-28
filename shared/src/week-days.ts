/**
 * The school week as the routine screens and auto-fill walk it: Saturday
 * first, weekly off-days left out. 0 = Sunday .. 6 = Saturday.
 */
export function workingWeekdays(weeklyOffDays: readonly number[]): number[] {
  return [6, 0, 1, 2, 3, 4, 5].filter((day) => !weeklyOffDays.includes(day));
}
