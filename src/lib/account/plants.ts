/** Rules for saved plants, shared by the save button and the server. */
import { z } from 'zod';

export const MAX_SAVED_PLANTS = 50;

export const PlantNameSchema = z
  .string()
  .transform((s) => s.normalize('NFKC').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(60));
