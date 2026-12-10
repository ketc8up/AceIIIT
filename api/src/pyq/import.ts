import ExcelJS from 'exceljs';
import katex from 'katex';
import { assetUrl, questionSchema, QuestionInput, SECTION_DEFAULTS, SectionKey } from './schema';

/**
 * Excel/CSV import for the PYQ Builder. Same format as the mock portal's Studio import
 * (aceiiit-mock-portal-secure/QUESTION_IMPORT_FORMAT.md): same columns, header aliases,
 * defaults, errors and warnings, and every formula is checked with KaTeX. PYQ-only extra
 * columns: recall, hint, approach, trap, faster_method. Nothing is saved here: the admin
 * reviews the rows in the builder first.
 *
 * Differences from the portal: images must live on our own site (/pyq/assets/... or
 * /assets/...). An external https:// link is a row warning and the question comes in
 * without it (upload the image in the builder). External links are never fetched.
 */

export const MAX_ROWS = 500;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const SECTION_LIMITS: Record<SectionKey, number> = { SUPR: 40, REAP: 50 };
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const SAVE_AS = 'In Excel or Google Sheets use Save As > CSV UTF-8 or .xlsx (or start from the template).';

/** A problem with the whole file (HTTP 400). */
export class ImportError extends Error {}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------
type Column = { key: string; width: number; help: string };

export const COLUMNS: Column[] = [
  { key: 'section', width: 10, help: 'SUPR or REAP.' },
  { key: 'topic', width: 22, help: 'Topic name, e.g. Kinematics. Topics group questions for practice and analysis.' },
  { key: 'difficulty', width: 12, help: 'easy, medium or hard (blank = medium).' },
  { key: 'question', width: 60, help: 'The question. Maths in $...$ (inline) or $$...$$ / \\[...\\] (display), e.g. $\\frac{1}{2}mv^2$.' },
  ...OPTION_LETTERS.map((l, i) => ({
    key: 'option_' + l.toLowerCase(),
    width: 24,
    help: i < 2 ? 'Option ' + l + ' (required).' : 'Option ' + l + ' (optional).',
  })),
  { key: 'answer', width: 9, help: 'The correct option letter: A, B, C, D, E or F.' },
  { key: 'marks', width: 8, help: 'Marks for a correct answer (blank = section default: SUPR 1, REAP 2).' },
  { key: 'negative_marks', width: 15, help: 'Marks for a wrong answer, e.g. -0.25 (blank = section default: SUPR -0.25, REAP -0.5).' },
  { key: 'explanation', width: 40, help: 'The full solution (optional). Maths allowed.' },
  { key: 'passage', width: 40, help: 'A shared passage for REAP comprehension questions (optional). Repeat it on every question of the group.' },
  { key: 'image_urls', width: 30, help: 'Optional. Uploaded image links (/pyq/assets/...), separated by |. Easiest: leave blank and add images in the builder.' },
  // PYQ-only
  { key: 'recall', width: 10, help: 'PYQ only. full or partial: how completely candidates remembered the question (blank = full).' },
  { key: 'hint', width: 30, help: 'PYQ only. A nudge shown before the solution (optional). Maths allowed.' },
  { key: 'approach', width: 30, help: 'PYQ only. How to start the question (optional). Maths allowed.' },
  { key: 'trap', width: 30, help: 'PYQ only. The mistake most people make (optional). Maths allowed.' },
  { key: 'faster_method', width: 30, help: 'PYQ only. A shortcut for the exam hall (optional). Maths allowed.' },
];

const EXAMPLES: Array<Record<string, string>> = [
  {
    section: 'SUPR', topic: 'Kinematics', difficulty: 'medium',
    question: 'A ball of mass $m$ moves with speed $v$. Its kinetic energy is',
    option_a: '$mv$', option_b: '$\\frac{1}{2}mv^2$', option_c: '$mv^2$', option_d: '$2mv^2$',
    answer: 'B', marks: '', negative_marks: '', explanation: 'Kinetic energy is $\\frac{1}{2}mv^2$.',
    recall: 'full', hint: 'Kinetic energy grows with the square of the speed.',
  },
  {
    section: 'REAP', topic: 'Logical reasoning', difficulty: 'easy',
    question: 'Which number comes next: 2, 6, 12, 20, ?',
    option_a: '28', option_b: '30', option_c: '32', option_d: '36',
    answer: 'B', explanation: 'The differences grow by 2: +4, +6, +8, +10.',
    recall: 'partial', trap: 'Adding 8 again gives 28.', faster_method: 'The terms are $n(n+1)$, so the 5th is $5 \\times 6 = 30$.',
  },
];

const HEADER_ALIASES: Record<string, string> = {
  // Same as the portal
  subject: 'section', sec: 'section',
  question_text: 'question', prompt: 'question', q: 'question',
  correct: 'answer', correct_answer: 'answer', correct_option: 'answer', key: 'answer', ans: 'answer',
  level: 'difficulty',
  negative: 'negative_marks', negative_mark: 'negative_marks', neg_marks: 'negative_marks', minus: 'negative_marks',
  mark: 'marks', positive_marks: 'marks',
  solution: 'explanation',
  images: 'image_urls', image: 'image_urls', image_url: 'image_urls',
  // PYQ extras
  faster: 'faster_method', shortcut: 'faster_method', pitfall: 'trap',
};

/** Case-insensitive; spaces, dashes and other separators become "_" (portal rule). */
export function normalizeHeader(value: unknown): string {
  const key = String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const option = /^(?:option|opt|choice)_?([a-f])$/.exec(key) || /^([a-f])$/.exec(key);
  if (option) return 'option_' + option[1];
  return HEADER_ALIASES[key] || key;
}

const KNOWN = new Set(COLUMNS.map((c) => c.key));

// ---------------------------------------------------------------------------
// Template
// ---------------------------------------------------------------------------
function csvCell(value: unknown): string {
  const t = String(value ?? '');
  return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}

export async function buildTemplate(format: 'xlsx' | 'csv'): Promise<{ buffer: Buffer; type: string; name: string }> {
  if (format === 'csv') {
    const lines = [COLUMNS.map((c) => c.key).join(',')].concat(EXAMPLES.map((ex) => COLUMNS.map((c) => csvCell(ex[c.key] || '')).join(',')));
    return { buffer: Buffer.from('﻿' + lines.join('\r\n') + '\r\n', 'utf8'), type: 'text/csv; charset=utf-8', name: 'pyq-import-template.csv' };
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AceIIIT PYQ Builder';
  const ws = wb.addWorksheet('Questions', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ header: c.key, key: c.key, width: c.width, style: { numFmt: '@' } }));
  ws.getRow(1).font = { bold: true };
  EXAMPLES.forEach((ex) => ws.addRow(ex));
  // Plain text everywhere (Excel never turns "=..." into a formula or "1/2" into a date)
  // and dropdowns where only a few values are allowed.
  const lists: Record<string, string> = { section: '"SUPR,REAP"', difficulty: '"easy,medium,hard"', answer: '"A,B,C,D,E,F"', recall: '"full,partial"' };
  COLUMNS.forEach((c, i) => {
    ws.getColumn(i + 1).numFmt = '@';
    if (lists[c.key]) {
      for (let r = 2; r <= MAX_ROWS + 1; r++) {
        ws.getCell(r, i + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [lists[c.key]] };
      }
    }
  });
  const help = wb.addWorksheet('How to fill');
  help.columns = [{ header: 'column', key: 'column', width: 18 }, { header: 'what to put', key: 'help', width: 110 }];
  help.getRow(1).font = { bold: true };
  COLUMNS.forEach((c) => help.addRow({ column: c.key, help: c.help }));
  help.addRow({});
  help.addRow({ column: 'Maths', help: 'Use $...$ inside text, $$...$$ or \\[...\\] for a display line. Everything KaTeX supports works (\\frac, \\sqrt, \\int, matrices...). A real dollar sign is \\$.' });
  help.addRow({ column: 'Limits', help: 'Up to ' + MAX_ROWS + ' questions per file. A full UGEE paper has ' + SECTION_LIMITS.SUPR + ' SUPR and ' + SECTION_LIMITS.REAP + ' REAP questions.' });
  help.addRow({ column: 'Save as', help: 'Upload this .xlsx as it is, or save as "CSV UTF-8". From Google Sheets: File > Download > .xlsx or .csv.' });
  return {
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    name: 'pyq-import-template.xlsx',
  };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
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
  if (quoted) throw new ImportError('A quoted cell is never closed');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const v = value as any;
    if (Array.isArray(v.richText)) return v.richText.map((p: any) => p.text || '').join('');
    if (v.text !== undefined) return cellText(v.text);
    if (v.result !== undefined) return cellText(v.result);
    return '';
  }
  return String(value);
}

function decodeCsv(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new ImportError('The CSV is not UTF-8 text. ' + SAVE_AS);
  }
}

async function readTable(buffer: Buffer, filename: string): Promise<string[][]> {
  const name = String(filename || '').toLowerCase();
  if (buffer.length > MAX_FILE_BYTES) throw new ImportError('The file is larger than 5 MB. Split it into smaller files.');
  if (name.endsWith('.csv')) {
    try {
      return parseCsv(decodeCsv(buffer));
    } catch (e: any) {
      if (e instanceof ImportError && /quoted cell/.test(e.message)) throw new ImportError('Could not read the CSV: a quoted cell is never closed. ' + SAVE_AS);
      throw e;
    }
  }
  if (!name.endsWith('.xlsx')) throw new ImportError('Upload an .xlsx or .csv file. ' + SAVE_AS);
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as any);
  } catch {
    throw new ImportError("That file couldn't be read as an Excel workbook. " + SAVE_AS);
  }
  const ws = wb.getWorksheet('Questions') || wb.worksheets[0];
  if (!ws) throw new ImportError('The workbook has no sheets.');
  const rows: string[][] = [];
  const width = ws.columnCount;
  ws.eachRow({ includeEmpty: true }, (row, number) => {
    const cells: string[] = [];
    for (let c = 1; c <= width; c++) cells.push(cellText(row.getCell(c).value));
    rows[number - 1] = cells;
  });
  return Array.from(rows, (r) => r || []);
}

// ---------------------------------------------------------------------------
// Maths (portal rules)
// ---------------------------------------------------------------------------
/** $$...$$, \[...\], \(...\), equation/align/alignat/gather/CD environments, then $...$ ("\$" is a literal dollar). */
export const MATH_RE =
  /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(\\begin\{(equation|align|alignat|gather|CD)\*?\}[\s\S]+?\\end\{\5\*?\})|(?<!\\)\$([^$]+?)(?<!\\)\$/g;

/** Splits a match of MATH_RE into the TeX source and whether it is display maths. */
export function mathParts(m: RegExpExecArray): { tex: string; display: boolean } {
  return { tex: m[1] || m[2] || m[3] || m[4] || m[6] || '', display: m[1] !== undefined || m[2] !== undefined || m[4] !== undefined };
}

const trim = (text: unknown, max: number) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
};

/** KaTeX-checks every formula in a text; returns error messages (empty when all render). */
export function mathErrors(text: string): string[] {
  const errors: string[] = [];
  const src = String(text || '');
  let rest = src;
  const re = new RegExp(MATH_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const { tex, display } = mathParts(m);
    try {
      katex.renderToString(tex, { throwOnError: true, displayMode: display, strict: 'ignore' });
    } catch (err: any) {
      errors.push('formula "' + trim(m[0], 40) + '": ' + String(err?.message || err).replace(/^KaTeX parse error:\s*/, ''));
    }
    rest = rest.replace(m[0], '');
  }
  if ((rest.replace(/\\\$/g, '').match(/\$/g) || []).length) errors.push('a $ without its closing $ (maths must be wrapped in a pair, e.g. $x^2$)');
  return errors;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------
export type RowQuestion = {
  section: string; topic: string; difficulty: string; recall: string; prompt: string; passage: string;
  imageUrls: string[]; options: string[]; answer: number; marks: number | null; negativeMarks: number | null;
  hint: string; approach: string; explanation: string; trap: string; fasterMethod: string;
};
export type ImportRow = { row: number; question: RowQuestion; errors: string[]; warnings: string[] };
export type ImportResult = {
  rows: ImportRow[];
  summary: { total: number; ready: number; withErrors: number; withWarnings: number; bySection: Record<SectionKey, number> };
  notes: string[];
  questions: QuestionInput[];
  errors: Array<{ row: number; message: string }>;
};

function numberOrBlank(text: string, label: string, errors: string[]): number | undefined {
  if (!text) return undefined;
  const n = Number(text);
  if (!Number.isFinite(n) || Math.abs(n) > 100) {
    errors.push(label + ' must be a number (got "' + trim(text, 12) + '")');
    return undefined;
  }
  return n;
}

const FIELD_LABEL: Record<string, string> = {
  prompt: 'question', negativeMarks: 'negative_marks', fasterMethod: 'faster_method', imageUrls: 'image_urls',
};

/** One sheet row (cells keyed by column) into a question with its errors and warnings. */
export function validateCells(cells: Record<string, unknown>): { question: RowQuestion; ready: QuestionInput | null; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const get = (k: string) => String(cells[k] ?? '').replace(/\r\n?/g, '\n').trim();

  const section = get('section').toUpperCase();
  if (section !== 'SUPR' && section !== 'REAP') errors.push(section ? 'section must be SUPR or REAP (got "' + trim(section, 12) + '")' : 'section is empty');
  const topic = get('topic');
  if (!topic) errors.push('topic is empty');
  else if (topic.length > 80) errors.push('topic is longer than 80 characters');
  const difficultyRaw = get('difficulty').toLowerCase();
  const difficulty = difficultyRaw || 'medium';
  if (!['easy', 'medium', 'hard'].includes(difficulty)) errors.push('difficulty must be easy, medium or hard (got "' + trim(difficultyRaw, 12) + '")');
  const recallRaw = get('recall').toLowerCase();
  const recall = recallRaw || 'full';
  if (!['full', 'partial'].includes(recall)) errors.push('recall must be full or partial (got "' + trim(recallRaw, 12) + '")');
  const prompt = get('question');
  if (!prompt) errors.push('question is empty');

  const letters: string[] = [];
  const options: string[] = [];
  OPTION_LETTERS.forEach((letter, i) => {
    const value = get('option_' + letter.toLowerCase());
    if (!value) return;
    if (letters.length !== i) errors.push('option ' + letter + ' is filled but an earlier option is empty');
    letters.push(letter);
    options.push(value);
  });
  if (options.length < 2) errors.push('needs at least 2 options (option_a and option_b)');

  const answerRaw = get('answer').toUpperCase().replace(/^OPTION\s*/, '');
  let answer = -1;
  if (/^[A-F]$/.test(answerRaw)) answer = OPTION_LETTERS.indexOf(answerRaw);
  else if (/^[1-6]$/.test(answerRaw)) answer = Number(answerRaw) - 1;
  if (!answerRaw) errors.push('answer is empty');
  else if (answer < 0 || answer >= options.length) {
    errors.push('answer "' + trim(answerRaw, 8) + '" isn\'t one of the filled options (' + (letters.join(', ') || 'none') + ')');
    answer = -1;
  }

  const marks = numberOrBlank(get('marks'), 'marks', errors);
  const negativeMarks = numberOrBlank(get('negative_marks'), 'negative_marks', errors);
  if (negativeMarks !== undefined && negativeMarks > 0) errors.push('negative_marks must be 0 or negative, e.g. -0.25');
  const defaults = SECTION_DEFAULTS[section as SectionKey];

  // Images: our own uploads are kept; an external https:// link is a warning and is dropped
  // (never fetched here); anything else is an error. "|" as in the portal; ";" and line
  // breaks as in the old PYQ CSV.
  const imageUrls: string[] = [];
  get('image_urls')
    .split(/\s*[|;\n]\s*/)
    .filter(Boolean)
    .forEach((url, i) => {
      if (assetUrl.safeParse(url).success) imageUrls.push(url);
      else if (/^https:\/\/[^\s]+$/i.test(url)) warnings.push('Image ' + (i + 1) + ' is an external link (' + trim(url, 60) + '): upload this image in the builder');
      else errors.push('image link "' + trim(url, 30) + '" must be an uploaded image (/pyq/assets/...) or an https:// link');
    });

  const extra = { hint: get('hint'), approach: get('approach'), explanation: get('explanation'), trap: get('trap'), fasterMethod: get('faster_method') };
  const passage = get('passage');
  ([
    ['question', prompt], ['passage', passage], ...options.map((o, i) => ['option ' + letters[i], o]),
    ['explanation', extra.explanation], ['hint', extra.hint], ['approach', extra.approach], ['trap', extra.trap], ['faster_method', extra.fasterMethod],
  ] as Array<[string, string]>).forEach(([label, t]) => mathErrors(t).forEach((e) => errors.push(label + ': ' + e)));

  const question: RowQuestion = {
    section, topic, difficulty, recall, prompt, passage, imageUrls, options, answer,
    marks: marks ?? defaults?.marks ?? null,
    negativeMarks: negativeMarks ?? defaults?.negativeMarks ?? null,
    hint: extra.hint, approach: extra.approach, explanation: extra.explanation, trap: extra.trap, fasterMethod: extra.fasterMethod,
  };

  let ready: QuestionInput | null = null;
  if (!errors.length) {
    // The builder's own rules (length limits, marks range, at most 6 images).
    const parsed = questionSchema.safeParse(question);
    if (parsed.success) ready = parsed.data;
    else {
      parsed.error.issues.forEach((issue) => {
        const [field, index] = issue.path;
        const label = field === 'options' && typeof index === 'number' ? 'option ' + OPTION_LETTERS[index] : FIELD_LABEL[String(field)] || String(field ?? 'row');
        errors.push(label + ': ' + issue.message);
      });
    }
  }
  return { question, ready, errors, warnings };
}

export function dedupeKey(q: { section: string; prompt: string; options: unknown[] }): string {
  return [
    q.section,
    String(q.prompt || '').replace(/\s+/g, ' ').trim().toLowerCase(),
    (q.options || []).map((o) => String(o).trim().toLowerCase()).join('|'),
  ].join('::');
}

/** Checks a table (header row first) and returns the full preview. Saves nothing. */
export function importTable(table: string[][]): ImportResult {
  const headerIndex = table.findIndex((r) => r.some((c) => String(c ?? '').trim()));
  if (headerIndex === -1) throw new ImportError('The file is empty.');
  const headers = table[headerIndex].map(normalizeHeader);
  const missing = ['section', 'topic', 'question', 'option_a', 'option_b', 'answer'].filter((h) => !headers.includes(h));
  if (missing.length) {
    throw new ImportError('Missing column' + (missing.length > 1 ? 's' : '') + ': ' + missing.join(', ') + '. Download the template to see the expected columns.');
  }
  const ignored = Array.from(new Set(headers.filter((h) => h && !KNOWN.has(h))));

  const rows: ImportRow[] = [];
  const ready = new Map<number, QuestionInput>();
  for (let i = headerIndex + 1; i < table.length; i++) {
    const raw = table[i] || [];
    if (!raw.some((c) => String(c ?? '').trim())) continue;
    if (rows.length >= MAX_ROWS) throw new ImportError('Up to ' + MAX_ROWS + ' questions per file. Split the sheet and import it in parts.');
    const cells: Record<string, unknown> = {};
    headers.forEach((h, c) => {
      if (h) cells[h] = raw[c];
    });
    const checked = validateCells(cells);
    rows.push({ row: i + 1, question: checked.question, errors: checked.errors, warnings: checked.warnings });
    if (checked.ready) ready.set(i + 1, checked.ready);
  }
  if (!rows.length) throw new ImportError('No questions found below the header row.');

  const seen = new Map<string, number>();
  rows.forEach((r) => {
    if (r.errors.length) return;
    const key = dedupeKey(r.question);
    if (seen.has(key)) r.warnings.push('same question as row ' + seen.get(key));
    else seen.set(key, r.row);
  });

  const notes: string[] = [];
  if (ignored.length) notes.push('Ignored column' + (ignored.length > 1 ? 's' : '') + ': ' + ignored.join(', ') + '.');
  return finish(rows, ready, notes);
}

function finish(rows: ImportRow[], ready: Map<number, QuestionInput>, notes: string[]): ImportResult {
  const ok = rows.filter((r) => !r.errors.length);
  const bySection: Record<SectionKey, number> = { SUPR: 0, REAP: 0 };
  ok.forEach((r) => (bySection[r.question.section as SectionKey] += 1));
  return {
    rows,
    summary: {
      total: rows.length,
      ready: ok.length,
      withErrors: rows.length - ok.length,
      withWarnings: ok.filter((r) => r.warnings.length).length,
      bySection,
    },
    notes,
    questions: ok.map((r) => ready.get(r.row)!),
    errors: rows.filter((r) => r.errors.length).map((r) => ({ row: r.row, message: r.errors.join('; ') })),
  };
}

/** Reads an uploaded .xlsx or .csv. Throws ImportError for a file-level problem. */
export async function importFile(buffer: Buffer, filename: string): Promise<ImportResult> {
  return importTable(await readTable(buffer, filename));
}

/** CSV text (used by scripts/import-pyq.ts). Throws ImportError for a file-level problem. */
export function importCsv(input: string): ImportResult {
  try {
    return importTable(parseCsv(input));
  } catch (e) {
    if (e instanceof ImportError && /quoted cell/.test(e.message)) throw new ImportError('Could not read the CSV: a quoted cell is never closed.');
    throw e;
  }
}

/**
 * Checks against an existing paper (portal: target test): questions already in the paper
 * are a row warning, a section that would go over a full UGEE paper is a note.
 */
export function checkAgainstPaper(
  result: ImportResult,
  paper: { title: string; questions: Array<{ section: string; prompt: string; options: unknown }> },
): ImportResult {
  const keys = new Set(paper.questions.map((q) => dedupeKey({ section: q.section, prompt: q.prompt, options: Array.isArray(q.options) ? q.options : [] })));
  const ok = result.rows.filter((r) => !r.errors.length);
  ok.forEach((r) => {
    if (keys.has(dedupeKey(r.question))) r.warnings.push('the same question is already in this paper');
  });
  (['SUPR', 'REAP'] as const).forEach((s) => {
    const adding = result.summary.bySection[s];
    const after = paper.questions.filter((q) => q.section === s).length + adding;
    if (adding && after > SECTION_LIMITS[s]) {
      result.notes.push(paper.title + ' would have ' + after + ' ' + s + ' questions (a full UGEE paper has ' + SECTION_LIMITS[s] + ').');
    }
  });
  result.summary.withWarnings = ok.filter((r) => r.warnings.length).length;
  return result;
}
