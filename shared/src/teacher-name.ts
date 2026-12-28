/** How the routine names a teacher (Routine settings → Routine rules). */
export type TeacherNameDisplay = 'FULL' | 'SHORT';

/**
 * "Muhammed Tareq Aziz" → "MTA". Only for names written in English letters:
 * anything else has no abbreviation.
 */
export function initialsOf(fullName: string): string | null {
  const letters = fullName.match(/\p{L}/gu) ?? [];
  if (letters.length === 0 || letters.some((l) => !/\p{Script=Latin}/u.test(l))) return null;
  const words = fullName.split(/[\s.\-_()]+/).filter((word) => /^\p{L}/u.test(word));
  return words
    .map((word) => [...word][0]!.toUpperCase())
    .join('')
    .slice(0, 20);
}

/** The admin's abbreviation wins, then the initials, then the full name. */
export function teacherLabel(
  fullName: string,
  shortName: string | null | undefined,
  display: TeacherNameDisplay | undefined,
): string {
  if (display !== 'SHORT') return fullName;
  return shortName || initialsOf(fullName) || fullName;
}
