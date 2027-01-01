import { ImportFileErrorCode } from '@biddaloy/shared';
import { ImportFileError } from '../../common/errors/import-file.error';
import { loadWorksheet } from '../../common/utils/spreadsheet-loader.util';
import { cellToString } from './homework-bulk-upload.parser';

export const REQUIRED_HEADERS = ['class', 'subject', 'name'] as const;
export const ALL_HEADERS = [...REQUIRED_HEADERS, 'description'] as const;
export type SyllabusUploadHeader = (typeof ALL_HEADERS)[number];

export class SyllabusUploadParseError extends ImportFileError {}

const MAX_DATA_ROWS = 2000;

export interface ParsedRow {
  rowNumber: number;
  values: Record<SyllabusUploadHeader, string>;
}

/** [103.8] .xlsx/.csv with columns class, subject, name, description (optional). */
export async function parseSpreadsheet(buffer: Buffer, filename: string): Promise<ParsedRow[]> {
  const worksheet = await loadWorksheet(
    buffer,
    filename,
    SyllabusUploadParseError,
    MAX_DATA_ROWS + 1 + 10,
    MAX_DATA_ROWS,
  );

  const columnIndex = new Map<string, number>();
  worksheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    columnIndex.set(cellToString(cell.value), colNumber);
  });

  const missing = REQUIRED_HEADERS.filter((h) => !columnIndex.has(h));
  if (missing.length > 0) {
    throw new SyllabusUploadParseError(
      ImportFileErrorCode.MISSING_COLUMNS,
      `Missing required columns: ${missing.join(', ')}`,
    );
  }

  const rows: ParsedRow[] = [];
  // `eachRow` visits only rows that exist: indexing up to `rowCount` would build a Row per gap,
  // and one cell at row 1,048,576 exhausts the heap.
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const values = {} as Record<SyllabusUploadHeader, string>;
    for (const header of ALL_HEADERS) {
      const colNumber = columnIndex.get(header);
      values[header] = colNumber === undefined ? '' : cellToString(row.getCell(colNumber).value);
    }
    if (Object.values(values).every((v) => v === '')) return;
    rows.push({ rowNumber, values });
  });

  if (rows.length === 0) {
    throw new SyllabusUploadParseError(ImportFileErrorCode.NO_ROWS, 'File contains no data rows');
  }
  if (rows.length > MAX_DATA_ROWS) {
    throw new SyllabusUploadParseError(
      ImportFileErrorCode.TOO_MANY_ROWS,
      `File has too many rows (max ${MAX_DATA_ROWS})`,
    );
  }
  return rows;
}
