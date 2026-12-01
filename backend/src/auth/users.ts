import type { UserDto } from '@shared/dto';
import type { users } from '../db/schema';

/** Picks the public fields one by one, so the password hash can never leak into a response. */
export function toUserDto(row: typeof users.$inferSelect): UserDto {
  const { id, name, email, role, color, maxWeeklyHours } = row;
  return { id, name, email, role, color, maxWeeklyHours };
}
