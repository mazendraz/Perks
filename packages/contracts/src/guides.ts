import { z } from 'zod';

/** A mascot tour, task or screen hint, e.g. "tour:cashier" or "hint:programs". */
export const guideId = z.string().regex(/^[a-z0-9][a-z0-9:-]{0,63}$/);
export const guideState = z.enum(['done', 'skipped']);
export const guideProgressInput = z.object({ state: guideState }).strict();
export const guideProgressOutput = z.object({ progress: z.record(z.string(), guideState) });
export type GuideState = z.infer<typeof guideState>;
