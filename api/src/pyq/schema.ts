import { z } from 'zod';

/** Validation for the PYQ Builder admin API. See docs/pyq/CONTRACT.md section 4. */

export const SECTION_KEYS = ['SUPR', 'REAP'] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

export const SECTION_DEFAULTS: Record<SectionKey, { marks: number; negativeMarks: number; minutes: number }> = {
  SUPR: { marks: 1, negativeMarks: -0.25, minutes: 60 },
  REAP: { marks: 2, negativeMarks: -0.5, minutes: 120 },
};

export const DEFAULT_SECTIONS = [
  { key: 'SUPR' as const, name: 'SUPR', minutes: 60, order: 0 },
  { key: 'REAP' as const, name: 'REAP', minutes: 120, order: 1 },
];

export const DEFAULT_MEMORY_NOTE =
  'Memory-based paper, reconstructed from candidates\' recollections. Not an official IIIT Hyderabad paper. ' +
  'Questions are rewritten in our own words and solutions are by the AceIIIT team.';

const text = (max: number) => z.string().max(max).transform((s) => s.replace(/\r\n?/g, '\n').trim());

/** Figures and PDFs must come from our own storage or our own site. */
export const assetUrl = z
  .string()
  .max(300)
  .refine((u) => /^\/pyq\/assets\/[A-Za-z0-9._-]+$/.test(u) || /^\/assets\/[A-Za-z0-9/._-]+$/.test(u), {
    message: 'must be an uploaded file (/pyq/assets/...) or a site asset (/assets/...)',
  });

export const slugSchema = z
  .string()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'use lowercase letters, digits and single hyphens' });

export const sectionSchema = z.object({
  key: z.enum(SECTION_KEYS),
  name: text(40).pipe(z.string().min(1)),
  minutes: z.number().int().min(1).max(600),
  order: z.number().int().min(0).max(9),
});

export const sectionsSchema = z
  .array(sectionSchema)
  .min(1)
  .max(2)
  .refine((list) => new Set(list.map((s) => s.key)).size === list.length, { message: 'each section once' });

export const paperMetaSchema = z.object({
  title: text(140).pipe(z.string().min(3)),
  slug: slugSchema.optional(),
  year: z.number().int().min(2000).max(2100).nullable().optional(),
  intro: text(2000).optional(),
  memoryNote: text(600).optional(),
  seoTitle: text(90).optional(),
  seoDescription: text(200).optional(),
  sections: sectionsSchema.optional(),
  listed: z.boolean().optional(),
  featured: z.boolean().optional(),
  pdfQuestionsUrl: assetUrl.nullable().optional(),
  pdfSolutionsUrl: assetUrl.nullable().optional(),
});

export const paperUpdateSchema = paperMetaSchema.partial().extend({ changeNote: text(300).optional() });

export const questionSchema = z
  .object({
    // Existing question id, sent back by the builder so saved student attempts keep matching.
    id: z.string().uuid().optional(),
    section: z.enum(SECTION_KEYS),
    topic: text(80).pipe(z.string().min(1)),
    difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
    recall: z.enum(['full', 'partial']).default('full'),
    prompt: text(6000).pipe(z.string().min(1)),
    passage: text(12000).default(''),
    imageUrls: z.array(assetUrl).max(6).default([]),
    options: z.array(text(2000).pipe(z.string().min(1))).min(2).max(6),
    answer: z.number().int().min(0).max(5),
    marks: z.number().min(0).max(20),
    negativeMarks: z.number().min(-20).max(0),
    hint: text(2000).default(''),
    approach: text(4000).default(''),
    explanation: text(12000).default(''),
    trap: text(4000).default(''),
    fasterMethod: text(4000).default(''),
  })
  .refine((q) => q.answer < q.options.length, { message: 'answer must be one of the options', path: ['answer'] });

export type QuestionInput = z.infer<typeof questionSchema>;

export const questionsPutSchema = z.object({
  questions: z.array(questionSchema).max(200),
  changeNote: text(300).optional(),
});

export const statusSchema = z.object({ status: z.enum(['draft', 'published']) });
export const reorderSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });

export function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'paper';
}
