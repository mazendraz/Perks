import { z } from 'zod';

const localizedName = z
  .object({
    ar: z.string().trim().max(100),
    en: z.string().trim().max(100),
  })
  .strict()
  .refine((value) => Boolean(value.ar || value.en));

const localizedDescription = z
  .object({
    ar: z.string().trim().max(300),
    en: z.string().trim().max(300),
  })
  .strict();

export const merchantMenuSchema = z
  .object({
    layout: z.enum(['list', 'grid', 'editorial']),
    hero: z.enum(['compact', 'centered']),
    font: z.enum(['modern', 'classic']),
    title: localizedName,
    description: localizedDescription,
    categories: z
      .array(
        z
          .object({
            id: z.uuid(),
            name: localizedName,
            items: z
              .array(
                z
                  .object({
                    id: z.uuid(),
                    name: localizedName,
                    description: localizedDescription,
                    price: z.number().int().min(0).max(100_000_000),
                    available: z.boolean(),
                  })
                  .strict(),
              )
              .max(40),
          })
          .strict(),
      )
      .max(20),
  })
  .strict()
  .superRefine(({ categories }, ctx) => {
    const ids = categories.flatMap((category) => [
      category.id,
      ...category.items.map((item) => item.id),
    ]);
    if (ids.length !== new Set(ids).size || ids.length - categories.length > 240) {
      ctx.addIssue({
        code: 'custom',
        path: ['categories'],
        message: 'Invalid catalog size or duplicate IDs',
      });
    }
  });

export type MerchantMenu = z.infer<typeof merchantMenuSchema>;
export type MerchantMenuState = {
  menu: MerchantMenu | null;
  revision: number;
  publicUrl: string | null;
  published: boolean;
  hasUnpublishedChanges: boolean;
};
export type PublicMerchantMenu = {
  merchant: { name: string };
  menu: MerchantMenu;
};
