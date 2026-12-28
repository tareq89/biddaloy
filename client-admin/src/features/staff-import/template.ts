import { STAFF_ROLES, TeacherDesignation, UserRole } from '@biddaloy/shared';
import { i18n } from '@biddaloy/ui/i18n';
import { downloadCsv } from '@biddaloy/ui/utils';

/** Column keys, in sheet order — each maps to `staffImport:columns.<key>.label`. */
export const STAFF_COLUMNS = ['name', 'phone', 'email', 'role', 'designation'] as const;
export type StaffColumn = (typeof STAFF_COLUMNS)[number];

/** Roles an import may grant — mirrors the server's `IMPORTABLE_ROLES`
 * (staff roles, never SUPER_ADMIN). */
export const IMPORTABLE_ROLES: readonly UserRole[] = STAFF_ROLES.filter(
  (role) => role !== UserRole.SUPER_ADMIN,
);

/**
 * Downloads the staff sample sheet in the current language: one teacher row per
 * designation, then one row per other importable role, so the file itself lists
 * every accepted value. The server accepts English or Bangla headers and labels.
 * Async only because the two namespaces load lazily.
 */
export async function downloadStaffTemplate(): Promise<void> {
  await i18n.loadNamespaces(['staffImport', 'staff']);
  const t = i18n.getFixedT(null, 'staffImport');
  const tStaff = i18n.getFixedT(null, 'staff');
  const header = STAFF_COLUMNS.map((column) => t(`columns.${column}.label`));
  const examples = [
    ...Object.values(TeacherDesignation).map((designation) => ({
      role: UserRole.TEACHER,
      designation: tStaff(`teacherForm.designations.${designation}`),
    })),
    ...IMPORTABLE_ROLES.filter((role) => role !== UserRole.TEACHER).map((role) => ({
      role,
      designation: '',
    })),
  ];
  // Reserved `example.com` addresses: a row left in by mistake invites nobody real.
  const rows = examples.map(({ role, designation }, index) => [
    t('template.exampleName', { ns: 'staffImport', number: index + 1 }),
    index === 0 ? '+8801712345678' : '', // shows the mobile format
    `example${index + 1}@example.com`,
    tStaff(`roles.${role}`),
    designation,
  ]);
  downloadCsv('staff-import-template.csv', [header, ...rows]);
}
