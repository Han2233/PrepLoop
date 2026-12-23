import { z } from 'zod';

export const publicBankFamilies = [
  'software',
  'ai',
  'frontend',
  'data',
  'product',
  'operations',
  'sre',
  'support',
  'design',
  'mobile',
  'test',
  'platform',
  'analytics',
  'growth',
  'content',
  'ecommerce',
  'ads',
  'payments',
  'cloudsales',
  'gamedev',
] as const;

const text = (max: number) => z.string().trim().min(1).max(max);
export const publicCardId = z.string().regex(/^[a-z]+\.[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const publicBankUrl = z.url({ protocol: /^https$/, hostname: z.regexes.domain });

export const publicCardSchema = z
  .strictObject({
    id: publicCardId,
    version: z.number().int().positive(),
    family: z.enum(publicBankFamilies),
    title: text(64),
    terms: z.array(text(50)).min(3).max(10),
    foundation: text(110),
    experience: text(110),
    extension: text(110),
    scenario: text(110),
    task: text(110).optional(),
    knowledge: text(150),
    criteria: z.array(text(95)).min(2).max(4),
    branches: z.tuple([
      z.strictObject({ when: text(110), ask: text(110) }),
      z.strictObject({ when: text(110), ask: text(110) }),
    ]),
    pitfall: text(150),
    sourceTitle: text(200),
    sourceUrl: publicBankUrl,
    sourceVersion: text(80),
    license: z.enum(['project-original', 'authorized']),
  })
  .refine((card) => card.id.startsWith(card.family + '.'), {
    path: ['id'],
    message: 'Card ID must begin with its role family.',
  });

export const publicBankSchema = z.array(publicCardSchema).superRefine((cards, ctx) => {
  const ids = new Set<string>();
  for (const [index, card] of cards.entries()) {
    if (ids.has(card.id)) {
      ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'Duplicate public card ID.' });
    }
    ids.add(card.id);
  }
});

export type PublicCard = z.infer<typeof publicCardSchema>;

export const cardFlag = z.strictObject({
  id: publicCardId,
  version: z.int().positive(),
  category: z.enum(['off-topic', 'duplicate', 'answer']),
});
