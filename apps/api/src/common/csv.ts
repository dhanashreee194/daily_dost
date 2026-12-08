/**
 * A15 · A small RFC 4180 reader/writer.
 *
 * A dependency would be one more thing to audit for a format this size, and the two details that
 * actually break imports — quoted fields containing commas or newlines, and Excel's leading BOM —
 * are handled here and covered by tests.
 */

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');          // Excel writes a BOM
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  let started = false;

  const endField = () => { row.push(field); field = ''; started = false; };
  const endRow = () => { endField(); rows.push(row); row = []; };

  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && !started) { quoted = true; started = true; i++; continue; }
    if (ch === ',') { endField(); i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { endRow(); i++; continue; }
    field += ch; started = true; i++;
  }
  if (field.length || row.length) endRow();
  return rows.filter((r) => r.length > 1 || r[0] !== '');   // drop trailing blank line
}

const needsQuotes = (v: string) => /[",\r\n]/.test(v);
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return needsQuotes(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(headers: string[], rows: Record<string, unknown>[]): string {
  const lines = [headers.map(cell).join(',')];
  for (const r of rows) lines.push(headers.map((h) => cell(r[h])).join(','));
  return lines.join('\r\n') + '\r\n';
}
