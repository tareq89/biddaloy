import { TeacherDesignation } from '@biddaloy/shared';
import * as utils from '@biddaloy/ui/utils';
import { describe, expect, it, vi } from 'vitest';

import { downloadStaffTemplate, IMPORTABLE_ROLES } from './template';

vi.mock('@biddaloy/ui/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof utils>()),
  downloadCsv: vi.fn(),
}));

describe('downloadStaffTemplate', () => {
  it('has an example of every importable role and teacher designation', async () => {
    await downloadStaffTemplate();
    const [, sheet] = vi.mocked(utils.downloadCsv).mock.calls[0]!;
    const rows = sheet.slice(1) as string[][];
    expect(new Set(rows.map((row) => row[3])).size).toBe(IMPORTABLE_ROLES.length);
    expect(new Set(rows.map((row) => row[4]).filter(Boolean)).size).toBe(
      Object.values(TeacherDesignation).length,
    );
    // No untranslated key slipped through, and every contact is unique.
    expect(rows.flat().filter((cell) => cell.includes('.designations.'))).toEqual([]);
    expect(new Set(rows.map((row) => row[2])).size).toBe(rows.length);
  });
});
