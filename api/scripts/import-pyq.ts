/**
 * Load a PYQ paper from a CSV (PYQ Builder import format) into the database.
 *
 *   npx tsx scripts/import-pyq.ts <file.csv> --title "UGEE 2025 (memory-based)" --slug ugee-2025-memory-based \
 *     [--year 2025] [--intro "..."] [--publish] [--note "Initial version"]
 *
 * Creates the paper if the slug is new, otherwise replaces its questions (an edit, with an
 * optional public change note). Same validation as the admin builder. Uses DATABASE_URL.
 */
import fs from 'fs';
import { prisma } from '../src/db';
import { importCsv } from '../src/pyq/import';
import { createPaper, replaceQuestions, setStatus, updatePaper } from '../src/pyq/service';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const file = process.argv[2];
  const title = arg('title');
  const slug = arg('slug');
  if (!file || !title || !slug) {
    console.error('Usage: tsx scripts/import-pyq.ts <file.csv> --title "..." --slug some-slug [--year N] [--intro "..."] [--publish] [--note "..."]');
    process.exit(2);
  }
  const { questions, errors } = importCsv(fs.readFileSync(file, 'utf8'));
  if (errors.length) {
    for (const e of errors) console.error('Row ' + e.row + ': ' + e.message);
    process.exit(1);
  }
  const year = arg('year') ? Number(arg('year')) : null;
  const intro = arg('intro');
  let paper = await prisma.pyqPaper.findUnique({ where: { slug } });
  if (paper?.deletedAt) throw new Error('A deleted paper already uses this slug');
  if (!paper) {
    paper = await createPaper({ title, slug, year, intro });
    console.log('Created paper', paper.slug);
  } else {
    await updatePaper(paper.id, { title, year, ...(intro !== undefined ? { intro } : {}) });
    console.log('Updating paper', paper.slug);
  }
  await replaceQuestions(paper.id, questions, arg('note'));
  console.log('Saved', questions.length, 'questions');
  if (process.argv.includes('--publish')) {
    await setStatus(paper.id, 'published');
    console.log('Published at /pyq/' + slug);
  }
}

main()
  .catch((e) => {
    console.error(e?.message || e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
