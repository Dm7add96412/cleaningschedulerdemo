import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { SwapDto } from '@shared/dto';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { assignments } from '../src/db/schema';
import { tryThenUndo } from '../src/services/swaps';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

const app = createApp({ today: () => '2026-12-09' });
// About 11 km apart: a 63-minute ride.
const NEAR = { latitude: 65, longitude: 25.5 };
const FAR = { latitude: 65.1, longitude: 25.5 };

let manager: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Tiina Lehtonen', { email: 'manager@test.demo', role: 'manager', maxWeeklyHours: null, passwordHash });
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

/**
 * Ann goes Far 15–17 → Near 17–19: a tight trip. Ben works Near 15–17 and Far 17–19, so he is busy
 * for both of Ann's shifts and nobody is free. Two swaps fix it: Ann's Far 15–17 for Ben's Near
 * 15–17, or Ann's Near 17–19 for Ben's Far 17–19.
 */
async function seed(date = '2026-12-09', { annFarStart = '15:00', benLimit = 37.5 } = {}) {
  const near = await makeLocation('Near', NEAR);
  const far = await makeLocation('Far', FAR);
  const ann = await makeEmployee('Ann');
  const ben = await makeEmployee('Ben', { maxWeeklyHours: benLimit });
  const annFar = await makeShift(far.id, date, annFarStart, '17:00');
  const annNear = await makeShift(near.id, date, '17:00', '19:00');
  const benNear = await makeShift(near.id, date, '15:00', '17:00');
  const benFar = await makeShift(far.id, date, '17:00', '19:00');
  await assign(annFar.id, ann.id);
  await assign(annNear.id, ann.id);
  await assign(benNear.id, ben.id);
  const benOnFar = await assign(benFar.id, ben.id);
  return { near, far, ann, ben, annFar, annNear, benNear, benFar, benOnFar };
}

const suggestions = async (employeeId: number, shiftId: number): Promise<SwapDto[]> => {
  const res = await manager.get(`/api/swaps?employeeId=${employeeId}&shiftId=${shiftId}`);
  expect(res.status).toBe(200);
  return res.body as SwapDto[];
};

/** Each swap as "who gives which shift id for which". */
const brief = (swaps: SwapDto[]) =>
  swaps.map((s) =>
    s.take
      ? `${s.employeeName} gives ${s.give.shiftId}, takes ${s.take.shiftId}`
      : `${s.employeeName} gives ${s.give.shiftId} to ${s.otherEmployeeName}`,
  );

const assignedPairs = async () =>
  (await db.select().from(assignments)).map((a) => `${a.shiftId}:${a.employeeId}`).sort();

describe('GET /api/swaps', () => {
  it('suggests swapping with a colleague when nobody is free, earliest swap first', async () => {
    const { ann, ben, annFar, annNear, benNear, benFar } = await seed();

    const swaps = await suggestions(ann.id, annNear.id);

    expect(brief(swaps)).toEqual([
      `Ann gives ${annFar.id}, takes ${benNear.id}`,
      `Ann gives ${annNear.id}, takes ${benFar.id}`,
    ]);
    expect(swaps[0]).toEqual({
      employeeId: ann.id,
      employeeName: 'Ann',
      otherEmployeeId: ben.id,
      otherEmployeeName: 'Ben',
      give: { shiftId: annFar.id, date: '2026-12-09', startTime: '15:00', endTime: '17:00', locationName: 'Far' },
      take: { shiftId: benNear.id, date: '2026-12-09', startTime: '15:00', endTime: '17:00', locationName: 'Near' },
    });
    // Asking from the other end of the trip gives the same answer.
    expect(brief(await suggestions(ann.id, annFar.id))).toEqual(brief(swaps));
  });

  it('first suggests handing a shift to someone free, then swaps, three at most', async () => {
    const { ann, annFar, annNear, benNear } = await seed();
    const cid = await makeEmployee('Cid');

    const fixes = await suggestions(ann.id, annNear.id);

    expect(brief(fixes)).toEqual([
      `Ann gives ${annFar.id} to Cid`,
      `Ann gives ${annNear.id} to Cid`,
      `Ann gives ${annFar.id}, takes ${benNear.id}`,
    ]);
    expect(fixes[0]).toMatchObject({ otherEmployeeId: cid.id, otherEmployeeName: 'Cid', take: null });
  });

  it('hands over to whoever has the fewest hours first', async () => {
    const { near, ann, annFar, annNear } = await seed();
    const cid = await makeEmployee('Cid');
    await makeEmployee('Dee');
    await assign((await makeShift(near.id, '2026-12-10', '06:00', '09:00')).id, cid.id); // Cid: 3 h

    expect(brief(await suggestions(ann.id, annNear.id))).toEqual([
      `Ann gives ${annFar.id} to Dee`,
      `Ann gives ${annNear.id} to Dee`,
      `Ann gives ${annFar.id} to Cid`,
    ]);
  });

  it('leaves out a swap that would give the colleague a tight trip', async () => {
    const { ann, ben, far, annFar, annNear, benNear } = await seed();
    // Ben also works Far 13–15. Trading his Far 17–19 for Ann's Near 17–19 keeps him on Near 15–17,
    // right after Far 13–15: tight. Trading his Near 15–17 for Ann's Far 15–17 keeps him at Far all day.
    await assign((await makeShift(far.id, '2026-12-09', '13:00', '15:00')).id, ben.id);

    expect(brief(await suggestions(ann.id, annNear.id))).toEqual([`Ann gives ${annFar.id}, takes ${benNear.id}`]);
  });

  it("leaves out a swap over the colleague's weekly hours", async () => {
    // Ann's Far shift is 3 h; Ben, at his 4 h limit, cannot trade a 2 h shift for it.
    const { ann, annNear, benFar } = await seed('2026-12-09', { annFarStart: '14:00', benLimit: 4 });
    expect(brief(await suggestions(ann.id, annNear.id))).toEqual([`Ann gives ${annNear.id}, takes ${benFar.id}`]);
  });

  it('suggests nothing for a day that has passed', async () => {
    const { ann, annNear } = await seed('2026-12-08');
    expect(await suggestions(ann.id, annNear.id)).toEqual([]);
  });

  it('suggests nothing for a shift without a tight trip', async () => {
    const { near } = await seed();
    const dee = await makeEmployee('Dee');
    const morning = await makeShift(near.id, '2026-12-09', '08:00', '09:00');
    await assign(morning.id, dee.id);
    expect(await suggestions(dee.id, morning.id)).toEqual([]);
  });

  it('changes nothing', async () => {
    const { ann, annNear } = await seed();
    const before = await assignedPairs();
    await suggestions(ann.id, annNear.id);
    expect(await assignedPairs()).toEqual(before);
  });
});

describe('POST /api/swaps', () => {
  const swap = (body: object) => manager.post('/api/swaps').send(body);

  it('hands a shift over to someone free', async () => {
    const { ann, ben, annFar, annNear, benNear, benFar } = await seed();
    const cid = await makeEmployee('Cid');

    const res = await swap({ employeeId: ann.id, giveShiftId: annFar.id, otherEmployeeId: cid.id });

    expect(res.status).toBe(201);
    expect(res.body).toEqual([{ id: expect.any(Number), shiftId: annFar.id, employeeId: cid.id }]);
    expect(await assignedPairs()).toEqual(
      [`${annFar.id}:${cid.id}`, `${annNear.id}:${ann.id}`, `${benNear.id}:${ben.id}`, `${benFar.id}:${ben.id}`].sort(),
    );
  });

  it('makes both changes', async () => {
    const { ann, ben, annFar, annNear, benNear, benFar } = await seed();

    const res = await swap({ employeeId: ann.id, giveShiftId: annFar.id, otherEmployeeId: ben.id, takeShiftId: benNear.id });

    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(2);
    expect(await assignedPairs()).toEqual(
      [`${benNear.id}:${ann.id}`, `${annNear.id}:${ann.id}`, `${annFar.id}:${ben.id}`, `${benFar.id}:${ben.id}`].sort(),
    );
  });

  it('refuses, changing nothing, when the schedule has changed since', async () => {
    const { ann, ben, annFar, benFar, benOnFar } = await seed();
    await db.delete(assignments).where(eq(assignments.id, benOnFar.id));
    const before = await assignedPairs();

    const res = await swap({ employeeId: ann.id, giveShiftId: annFar.id, otherEmployeeId: ben.id, takeShiftId: benFar.id });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SWAP_CONFLICT');
    expect(res.body.error.details[0].reasons).toEqual(['Ben is no longer on that shift']);
    expect(await assignedPairs()).toEqual(before);
  });

  it('refuses a swap that breaks a rule', async () => {
    const { ann, ben, annNear, benNear } = await seed();
    // Ann would take Near 15–17 while keeping Far 15–17, and Ben Near 17–19 while keeping Far 17–19.
    const before = await assignedPairs();
    const res = await swap({ employeeId: ann.id, giveShiftId: annNear.id, otherEmployeeId: ben.id, takeShiftId: benNear.id });

    expect(res.status).toBe(409);
    expect(res.body.error.details).toEqual([
      { reasons: ['Ann: Busy: Far 15:00–17:00', 'Ben: Busy: Far 17:00–19:00'] },
    ]);
    expect(await assignedPairs()).toEqual(before);
  });
});

describe('access', () => {
  const endpoints = [
    ['get', '/api/swaps?employeeId=1&shiftId=1'],
    ['post', '/api/swaps'],
  ] as const;

  it.each(endpoints)('forbids an employee to %s %s', async (method, url) => {
    await makeEmployee('Ann', { email: 'ann@test.demo', passwordHash });
    const ann = await loginAs(app, 'ann@test.demo', PASSWORD);
    expect((await ann[method](url)).status).toBe(403);
  });

  it.each(endpoints)('requires a login to %s %s', async (method, url) => {
    expect((await request(app)[method](url)).status).toBe(401);
  });
});

describe('tryThenUndo', () => {
  it('undoes the work and closes its savepoint, so tries do not pile up', async () => {
    const hall = await makeLocation('Hall');
    const ann = await makeEmployee('Ann');
    const shift = await makeShift(hall.id, '2026-12-09', '06:00', '07:00');

    await db.transaction(async (tx) => {
      for (let i = 0; i < 3; i++) {
        const seen = await tryThenUndo(tx, async () => {
          await tx.insert(assignments).values({ shiftId: shift.id, employeeId: ann.id });
          return (await tx.select().from(assignments)).length;
        });
        expect(seen).toBe(1);
      }
      expect(await tx.select().from(assignments)).toEqual([]);
      // Closed: there is no savepoint left to release.
      await expect(tx.execute(sql`release savepoint swap_try`)).rejects.toThrow();
    }).catch((err: unknown) => {
      // The failed release aborts the transaction; only that failure is expected here.
      if (!String(err).includes('swap_try')) throw err;
    });
  });
});
