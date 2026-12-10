import { questionSchema, QuestionInput, SECTION_DEFAULTS } from './schema';

/**
 * CSV import for the PYQ Builder. Same columns as the mock portal's Studio import
 * (section, topic, difficulty, question, passage, option_a..option_f, answer, marks,
 * negative_marks, explanation) plus PYQ-only columns (hint, approach, trap,
 * faster_method, recall, image_url). Nothing is saved here: the admin reviews the
 * parsed questions in the builder first.
 */

export const MAX_ROWS = 500;

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, optional BOM. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new Error('A quoted cell is never closed');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const norm = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, '_');

export function importCsv(input: string): { questions: QuestionInput[]; errors: Array<{ row: number; message: string }> } {
  const all = parseCsv(input);
  const firstIdx = all.findIndex((r) => r.some((c) => c.trim()));
  if (firstIdx < 0) return { questions: [], errors: [{ row: 1, message: 'The file is empty' }] };
  const header = all[firstIdx].map(norm);
  const col = (name: string) => header.indexOf(name);
  const missing = ['section', 'topic', 'question', 'option_a', 'option_b', 'answer'].filter((h) => col(h) < 0);
  if (missing.length) return { questions: [], errors: [{ row: firstIdx + 1, message: 'Missing columns: ' + missing.join(', ') }] };

  const questions: QuestionInput[] = [];
  const errors: Array<{ row: number; message: string }> = [];
  const body = all.slice(firstIdx + 1);
  if (body.filter((r) => r.some((c) => c.trim())).length > MAX_ROWS) {
    return { questions: [], errors: [{ row: firstIdx + 1, message: 'At most ' + MAX_ROWS + ' rows per file' }] };
  }
  body.forEach((cells, i) => {
    const rowNo = firstIdx + 2 + i;
    if (!cells.some((c) => c.trim())) return;
    const get = (name: string) => (col(name) >= 0 ? (cells[col(name)] ?? '').trim() : '');
    const section = get('section').toUpperCase();
    const options: string[] = [];
    let gap = false;
    for (const l of 'abcdef') {
      const v = get('option_' + l);
      if (v) {
        if (gap) {
          errors.push({ row: rowNo, message: 'Options must be filled in order without gaps (option_' + l + ')' });
          return;
        }
        options.push(v);
      } else gap = true;
    }
    const ans = get('answer').toUpperCase();
    const answer = /^[A-F]$/.test(ans) ? ans.charCodeAt(0) - 65 : /^[1-6]$/.test(ans) ? Number(ans) - 1 : -1;
    const defaults = SECTION_DEFAULTS[section as 'SUPR' | 'REAP'];
    const num = (v: string, d: number | undefined) => (v === '' ? d : Number(v));
    const candidate = {
      section,
      topic: get('topic'),
      difficulty: (get('difficulty') || 'medium').toLowerCase(),
      recall: (get('recall') || 'full').toLowerCase(),
      prompt: get('question'),
      passage: get('passage'),
      imageUrls: get('image_url') ? get('image_url').split(/\s*[;\n]\s*/).filter(Boolean) : [],
      options,
      answer,
      marks: num(get('marks'), defaults?.marks),
      negativeMarks: num(get('negative_marks'), defaults?.negativeMarks),
      hint: get('hint'),
      approach: get('approach'),
      explanation: get('explanation'),
      trap: get('trap'),
      fasterMethod: get('faster_method'),
    };
    const parsed = questionSchema.safeParse(candidate);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue.path.join('.') || 'row';
      errors.push({ row: rowNo, message: (field === 'prompt' ? 'question' : field) + ': ' + issue.message });
      return;
    }
    questions.push(parsed.data);
  });
  return { questions, errors };
}
