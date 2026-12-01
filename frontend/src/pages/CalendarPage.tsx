import type { UserDto } from '@shared/dto';

export function CalendarPage({ me }: { me: UserDto }) {
  return <p>Calendar for {me.name}</p>;
}
