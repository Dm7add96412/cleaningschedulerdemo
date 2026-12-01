import { z } from 'zod';

/** A database id. The upper bound is the largest value a Postgres integer column holds. */
export const id = z.number().int().positive().max(2_147_483_647);

/** For `/:id` routes, where the id arrives as text. */
export const idParams = z.object({ id: z.coerce.number().pipe(id) });

/** A real calendar date. `abort` stops later range checks from running on something that is not one. */
export const calendarDate = z.iso.date({ abort: true });
