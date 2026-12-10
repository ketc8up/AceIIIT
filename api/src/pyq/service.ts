import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import {
  DEFAULT_MEMORY_NOTE,
  DEFAULT_SECTIONS,
  QuestionInput,
  SECTION_KEYS,
  slugify,
} from './schema';

/** Database access and shaping for PYQ papers. Routes stay thin; rules live here. */

export type Section = { key: 'SUPR' | 'REAP'; name: string; minutes: number; order: number };

const withQuestions = {
  questions: { orderBy: { position: 'asc' as const } },
  changes: { orderBy: { createdAt: 'desc' as const }, take: 50 },
};
type PaperRow = Prisma.PyqPaperGetPayload<{ include: typeof withQuestions }>;
type QuestionRow = PaperRow['questions'][number];

export const MOCK_SIGNUP =
  'https://mock.aceiiit.in/?utm_source=aceiiit.in&utm_medium=pyq';

export function sectionsOf(row: { sections: Prisma.JsonValue }): Section[] {
  const raw = Array.isArray(row.sections) ? (row.sections as any[]) : [];
  const list = raw
    .filter((s) => s && SECTION_KEYS.includes(s.key))
    .map((s) => ({ key: s.key, name: String(s.name || s.key), minutes: Number(s.minutes) || 60, order: Number(s.order) || 0 }));
  return (list.length ? list : DEFAULT_SECTIONS).sort((a, b) => a.order - b.order);
}

const strings = (v: Prisma.JsonValue): string[] => (Array.isArray(v) ? v.map((x) => String(x)) : []);

export function questionOut(q: QuestionRow) {
  return {
    id: q.id,
    section: q.section as 'SUPR' | 'REAP',
    topic: q.topic,
    difficulty: q.difficulty as 'easy' | 'medium' | 'hard',
    recall: q.recall as 'full' | 'partial',
    prompt: q.prompt,
    passage: q.passage,
    imageUrls: strings(q.imageUrls),
    options: strings(q.options),
    answer: q.answer,
    marks: q.marks,
    negativeMarks: q.negativeMarks,
    hint: q.hint,
    approach: q.approach,
    explanation: q.explanation,
    trap: q.trap,
    fasterMethod: q.fasterMethod,
  };
}

/** Questions in the order the student sees them: by section order, then position. */
export function orderedQuestions(paper: PaperRow) {
  const rank = new Map(sectionsOf(paper).map((s, i) => [s.key, i]));
  return [...paper.questions]
    .filter((q) => rank.has(q.section as any))
    .sort((a, b) => (rank.get(a.section as any)! - rank.get(b.section as any)!) || a.position - b.position)
    .map((q, i) => ({ ...questionOut(q), number: i + 1 }));
}

export function summaryOut(p: PaperRow | (Omit<PaperRow, 'questions' | 'changes'> & { _count?: { questions: number } })) {
  const count = 'questions' in p ? p.questions.length : (p as any)._count?.questions ?? 0;
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    year: p.year,
    status: p.status,
    listed: p.listed,
    featured: p.featured,
    sortOrder: p.sortOrder,
    questionCount: count,
    updatedAt: p.updatedAt.toISOString(),
    publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
  };
}

export function fullOut(p: PaperRow) {
  return {
    ...summaryOut(p),
    intro: p.intro,
    memoryNote: p.memoryNote,
    seoTitle: p.seoTitle,
    seoDescription: p.seoDescription,
    sections: sectionsOf(p),
    pdfQuestionsUrl: p.pdfQuestionsUrl,
    pdfSolutionsUrl: p.pdfSolutionsUrl,
    questions: [...p.questions].sort((a, b) => a.position - b.position).map(questionOut),
    changes: p.changes.map((c) => ({ at: c.createdAt.toISOString(), note: c.note })),
  };
}

/** The public data embedded in the paper page (docs/pyq/CONTRACT.md section 1). */
export function paperData(p: PaperRow, preview: boolean) {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    year: p.year,
    version: p.updatedAt.toISOString(),
    preview,
    memoryNote: p.memoryNote || DEFAULT_MEMORY_NOTE,
    sections: sectionsOf(p),
    questions: orderedQuestions(p),
    links: {
      signup: MOCK_SIGNUP + '&utm_campaign=' + encodeURIComponent(p.slug),
      print: '/pyq/' + p.slug + '/print',
      pdfQuestions: p.pdfQuestionsUrl,
      pdfSolutions: p.pdfSolutionsUrl,
      hub: '/pyq',
    },
  };
}

// ------------------------------------------------------------------ reads

export const findPaperById = (id: string) =>
  prisma.pyqPaper.findFirst({ where: { id, deletedAt: null }, include: withQuestions });

/** A paper by slug, including deleted ones (so the page can answer 410). */
export const findPaperBySlug = (slug: string) =>
  prisma.pyqPaper.findUnique({ where: { slug }, include: withQuestions });

export const listPapers = () =>
  prisma.pyqPaper.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: { _count: { select: { questions: true } } },
  });

export const listPublished = () =>
  prisma.pyqPaper.findMany({
    where: { deletedAt: null, status: 'published' },
    orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    // Section, topic and difficulty feed the hub's per-paper breakdown.
    include: { _count: { select: { questions: true } }, questions: { select: { section: true, topic: true, difficulty: true, marks: true, negativeMarks: true } } },
  });

// ------------------------------------------------------------------ writes

async function uniqueSlug(base: string, exceptId?: string): Promise<string> {
  let slug = base;
  for (let i = 2; i < 100; i++) {
    const clash = await prisma.pyqPaper.findUnique({ where: { slug }, select: { id: true } });
    if (!clash || clash.id === exceptId) return slug;
    slug = (base.slice(0, 76) + '-' + i);
  }
  throw new Error('Could not find a free slug');
}

export class PyqError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Meta = {
  title?: string; slug?: string; year?: number | null; intro?: string; memoryNote?: string;
  seoTitle?: string; seoDescription?: string; sections?: Section[];
  listed?: boolean; featured?: boolean; pdfQuestionsUrl?: string | null; pdfSolutionsUrl?: string | null;
};

export async function createPaper(meta: Meta & { title: string }) {
  const slug = await uniqueSlug(meta.slug || slugify(meta.title));
  const last = await prisma.pyqPaper.aggregate({ _max: { sortOrder: true } });
  return prisma.pyqPaper.create({
    data: {
      slug,
      title: meta.title,
      year: meta.year ?? null,
      intro: meta.intro ?? '',
      memoryNote: meta.memoryNote ?? DEFAULT_MEMORY_NOTE,
      seoTitle: meta.seoTitle ?? '',
      seoDescription: meta.seoDescription ?? '',
      sections: (meta.sections ?? DEFAULT_SECTIONS) as unknown as Prisma.InputJsonValue,
      listed: meta.listed ?? true,
      featured: meta.featured ?? false,
      pdfQuestionsUrl: meta.pdfQuestionsUrl ?? null,
      pdfSolutionsUrl: meta.pdfSolutionsUrl ?? null,
      sortOrder: (last._max.sortOrder ?? -1) + 1,
    },
    include: withQuestions,
  });
}

export async function updatePaper(id: string, meta: Meta, changeNote?: string) {
  const current = await findPaperById(id);
  if (!current) throw new PyqError(404, 'Paper not found');
  if (meta.slug && meta.slug !== current.slug) {
    // A published URL must not silently break: changing the slug of a live paper is refused.
    if (current.status === 'published') throw new PyqError(409, 'Unpublish the paper before changing its URL (slug)');
    const free = await uniqueSlug(meta.slug, id);
    if (free !== meta.slug) throw new PyqError(409, 'That slug is already used by another paper');
  }
  if (meta.sections) {
    const keys = new Set(meta.sections.map((s) => s.key));
    const orphan = current.questions.find((q) => !keys.has(q.section as any));
    if (orphan) throw new PyqError(409, 'Questions still use section ' + orphan.section + '; move or delete them first');
  }
  const data: Prisma.PyqPaperUpdateInput = {};
  for (const k of ['title', 'slug', 'year', 'intro', 'memoryNote', 'seoTitle', 'seoDescription', 'listed', 'featured',
    'pdfQuestionsUrl', 'pdfSolutionsUrl'] as const) {
    if (meta[k] !== undefined) (data as any)[k] = meta[k];
  }
  if (meta.sections) data.sections = meta.sections as unknown as Prisma.InputJsonValue;
  return prisma.$transaction(async (tx) => {
    await tx.pyqPaper.update({ where: { id }, data });
    if (changeNote) await tx.pyqChange.create({ data: { paperId: id, note: changeNote } });
    return tx.pyqPaper.findUniqueOrThrow({ where: { id }, include: withQuestions });
  });
}

export async function replaceQuestions(id: string, questions: QuestionInput[], changeNote?: string) {
  const current = await findPaperById(id);
  if (!current) throw new PyqError(404, 'Paper not found');
  const keys = new Set(sectionsOf(current).map((s) => s.key));
  const bad = questions.findIndex((q) => !keys.has(q.section));
  if (bad >= 0) throw new PyqError(400, 'Question ' + (bad + 1) + ' uses a section this paper does not have');
  // Keep the id of every question that already belongs to this paper: student attempts in
  // the browser are keyed by question id. Unknown or repeated ids get a fresh one.
  const own = new Set(current.questions.map((q) => q.id));
  const seen = new Set<string>();
  const keepId = (qid?: string) => (qid && own.has(qid) && !seen.has(qid) ? (seen.add(qid), qid) : undefined);
  return prisma.$transaction(async (tx) => {
    await tx.pyqQuestion.deleteMany({ where: { paperId: id } });
    if (questions.length) {
      await tx.pyqQuestion.createMany({
        data: questions.map((q, i) => ({
          id: keepId(q.id),
          paperId: id,
          position: i,
          section: q.section,
          topic: q.topic,
          difficulty: q.difficulty,
          recall: q.recall,
          prompt: q.prompt,
          passage: q.passage,
          imageUrls: q.imageUrls,
          options: q.options,
          answer: q.answer,
          marks: q.marks,
          negativeMarks: q.negativeMarks,
          hint: q.hint,
          approach: q.approach,
          explanation: q.explanation,
          trap: q.trap,
          fasterMethod: q.fasterMethod,
        })),
      });
    }
    // Touch updatedAt so the page version changes and caches refresh.
    await tx.pyqPaper.update({ where: { id }, data: { updatedAt: new Date() } });
    if (changeNote) await tx.pyqChange.create({ data: { paperId: id, note: changeNote } });
    return tx.pyqPaper.findUniqueOrThrow({ where: { id }, include: withQuestions });
  });
}

export async function setStatus(id: string, status: 'draft' | 'published') {
  const current = await findPaperById(id);
  if (!current) throw new PyqError(404, 'Paper not found');
  if (status === 'published' && current.questions.length === 0) throw new PyqError(409, 'Add questions before publishing');
  return prisma.pyqPaper.update({
    where: { id },
    data: { status, publishedAt: status === 'published' ? current.publishedAt ?? new Date() : current.publishedAt },
    include: withQuestions,
  });
}

export async function reorder(ids: string[]) {
  await prisma.$transaction(ids.map((id, i) => prisma.pyqPaper.updateMany({ where: { id, deletedAt: null }, data: { sortOrder: i } })));
}

export async function softDelete(id: string) {
  const current = await findPaperById(id);
  if (!current) throw new PyqError(404, 'Paper not found');
  await prisma.pyqPaper.update({ where: { id }, data: { deletedAt: new Date(), status: 'draft', listed: false } });
  return current;
}
