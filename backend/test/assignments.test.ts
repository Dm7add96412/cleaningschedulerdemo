import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { absences, assignments } from '../src/db/schema';
import { assignEmployee } from '../src/services/assignments';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, resetDb } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

// 2026-11-30 is a Monday, so these dates are one ISO week.
const MON = '2026-11-30';
const TUE = '2026-12-01';
const WED = '2026-12-02';
const SAT = '2026-12-05';
const SUN = '2026-12-06';

const app = createApp();
let manager: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  await resetDb();
  await makeEmployee('Tiina Lehtonen', {
    email: 'manager@test.demo',
    role: 'manager',
    maxWeeklyHours: null,
    passwordHash,
  });
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

const postAssignment = (shiftId: number, employeeId: number) =>
  manager.post(`/api/shifts/${shiftId}/assignments`).send({ employeeId });

const allAssignments = () => db.select().from(assignments);

/**
 * Opens database connections ahead of a race test. Opening one takes longer than a whole
 * assignment, so without this the "simultaneous" requests would run one after another.
 */
const warmPool = () => Promise.all(Array.from({ length: 5 }, () => pool.query('select pg_sleep(0.02)')));

describe('POST /api/shifts/:id/assignments', () => {
  it('assigns an available employee', async () => {
    const hall = await makeLocation('City Hall');
    const shift = await makeShift(hall.id, TUE, '06:00', '08:30');
    const anna = await makeEmployee('Anna Korhonen');

    const res = await postAssignment(shift.id, anna.id);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(Number), shiftId: shift.id, employeeId: anna.id });
    expect(await allAssignments()).toHaveLength(1);
  });

  it('rejects an overlapping shift, naming the one that clashes', async () => {
    const valkea = await makeLocation('Kauppakeskus Valkea');
    const hall = await makeLocation('City Hall');
    const busy = await makeShift(valkea.id, TUE, '06:00', '09:00');
    const wanted = await makeShift(hall.id, TUE, '06:00', '08:30');
    const anna = await makeEmployee('Anna Korhonen');
    await assign(busy.id, anna.id);

    const res = await postAssignment(wanted.id, anna.id);

    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({
      code: 'RULE_VIOLATION',
      message: 'Busy: Kauppakeskus Valkea 06:00–09:00',
    });
    expect(await allAssignments()).toHaveLength(1);
  });

  it('allows the same hours on another day', async () => {
    const hall = await makeLocation('City Hall');
    const tuesday = await makeShift(hall.id, TUE, '06:00', '08:30');
    const wednesday = await makeShift(hall.id, WED, '06:00', '08:30');
    const anna = await makeEmployee('Anna Korhonen');
    await assign(tuesday.id, anna.id);

    expect((await postAssignment(wednesday.id, anna.id)).status).toBe(201);
  });

  // Review Focus 1.
  it('allows a shift that starts exactly when another one ends', async () => {
    const hall = await makeLocation('City Hall');
    const early = await makeShift(hall.id, TUE, '06:00', '08:30');
    const next = await makeShift(hall.id, TUE, '08:30', '10:00');
    const anna = await makeEmployee('Anna Korhonen');
    await assign(early.id, anna.id);

    expect((await postAssignment(next.id, anna.id)).status).toBe(201);
  });

  it('rejects an employee on sick leave that day', async () => {
    const hall = await makeLocation('City Hall');
    const shift = await makeShift(hall.id, WED, '06:00', '08:30');
    const anna = await makeEmployee('Anna Korhonen');
    await db.insert(absences).values({ employeeId: anna.id, type: 'sick', startDate: TUE, endDate: '2026-12-03' });

    const res = await postAssignment(shift.id, anna.id);

    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Sick leave 1.12–3.12');
  });

  it('treats the first and last day of an absence as absent, but not the days around it', async () => {
    const hall = await makeLocation('City Hall');
    const anna = await makeEmployee('Anna Korhonen');
    await db.insert(absences).values({ employeeId: anna.id, type: 'holiday', startDate: TUE, endDate: WED });
    const statusOn = async (date: string) =>
      (await postAssignment((await makeShift(hall.id, date, '06:00', '08:30')).id, anna.id)).status;

    expect(await statusOn(TUE)).toBe(409);
    expect(await statusOn(WED)).toBe(409);
    expect(await statusOn(MON)).toBe(201);
    expect(await statusOn('2026-12-03')).toBe(201);
  });

  // Review Focus 2.
  it('allows exactly 37.5 hours in a week and nothing more', async () => {
    const hall = await makeLocation('City Hall');
    const anna = await makeEmployee('Anna Korhonen');
    // 35 hours, Monday to Friday.
    for (const date of [MON, TUE, WED, '2026-12-03', '2026-12-04']) {
      await assign((await makeShift(hall.id, date, '06:00', '13:00')).id, anna.id);
    }
    // Hours in the neighbouring weeks must not count.
    for (const date of ['2026-11-29', '2026-12-07']) {
      await assign((await makeShift(hall.id, date, '06:00', '13:00')).id, anna.id);
    }
    const saturday = await makeShift(hall.id, SAT, '08:00', '10:30');
    const sunday = await makeShift(hall.id, SUN, '08:00', '10:00');

    expect((await postAssignment(saturday.id, anna.id)).status).toBe(201);
    const res = await postAssignment(sunday.id, anna.id);

    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Would exceed weekly hours (39.5 / 37.5 h)');
  });

  it('lists every broken rule', async () => {
    const hall = await makeLocation('City Hall');
    const busy = await makeShift(hall.id, TUE, '06:00', '09:00');
    const wanted = await makeShift(hall.id, TUE, '08:00', '10:00');
    const anna = await makeEmployee('Anna Korhonen');
    await assign(busy.id, anna.id);
    await db.insert(absences).values({ employeeId: anna.id, type: 'sick', startDate: TUE, endDate: TUE });

    const res = await postAssignment(wanted.id, anna.id);

    expect(res.body.error.message).toBe('Sick leave 1.12–1.12; Busy: City Hall 06:00–09:00');
  });

  it('rejects assigning someone who is already on the shift', async () => {
    const hall = await makeLocation('City Hall');
    const shift = await makeShift(hall.id, TUE, '06:00', '08:30', 2);
    const anna = await makeEmployee('Anna Korhonen');
    await assign(shift.id, anna.id);

    const res = await postAssignment(shift.id, anna.id);

    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Already on this shift');
  });

  it('rejects a third person on a two-person shift', async () => {
    const hall = await makeLocation('City Hall');
    const shift = await makeShift(hall.id, TUE, '06:00', '08:30', 2);
    await assign(shift.id, (await makeEmployee('Anna Korhonen')).id);
    await assign(shift.id, (await makeEmployee('Mikko Virtanen')).id);
    const laura = await makeEmployee('Laura Mäkinen');

    const res = await postAssignment(shift.id, laura.id);

    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: 'SHIFT_FULL', message: 'This shift is already fully staffed' });
  });

  // Review Focus 3.
  it('gives the last place to only one of two simultaneous requests', async () => {
    const hall = await makeLocation('City Hall');
    const shift = await makeShift(hall.id, TUE, '06:00', '08:30', 1);
    const anna = await makeEmployee('Anna Korhonen');
    const mikko = await makeEmployee('Mikko Virtanen');

    await warmPool();

    const results = await Promise.all([postAssignment(shift.id, anna.id), postAssignment(shift.id, mikko.id)]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await allAssignments()).toHaveLength(1);
  });

  // Two HTTP requests rarely collide, so this version races more of them, straight at the service.
  it('never overfills a shift when many assignments arrive at once', async () => {
    const hall = await makeLocation('City Hall');
    const shift = await makeShift(hall.id, TUE, '06:00', '08:30', 1);
    const employees = [];
    for (let i = 1; i <= 5; i++) employees.push(await makeEmployee(`Employee ${i}`));

    await warmPool();

    const results = await Promise.allSettled(employees.map((e) => assignEmployee(shift.id, e.id)));

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await allAssignments()).toHaveLength(1);
  });

  it('gives one employee only one of several overlapping shifts requested at once', async () => {
    const hall = await makeLocation('City Hall');
    const anna = await makeEmployee('Anna Korhonen');
    const overlapping = [];
    for (let i = 0; i < 5; i++) overlapping.push(await makeShift(hall.id, TUE, '06:00', '08:30'));

    await warmPool();

    const results = await Promise.allSettled(overlapping.map((s) => assignEmployee(s.id, anna.id)));

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await allAssignments()).toHaveLength(1);
  });

  it.each([
    ['an unknown shift', () => [9999, 'anna'] as const],
    ['an unknown employee', () => ['shift', 9999] as const],
    ['the manager, who is not an employee', () => ['shift', 'manager'] as const],
  ])('returns 404 for %s', async (_label, pick) => {
    const hall = await makeLocation('City Hall');
    const shift = await makeShift(hall.id, TUE, '06:00', '08:30');
    const anna = await makeEmployee('Anna Korhonen');
    const managerId = (await manager.get('/api/auth/me')).body.id as number;
    const [shiftRef, employeeRef] = pick();
    const employeeIds = { anna: anna.id, manager: managerId };

    const res = await postAssignment(
      shiftRef === 'shift' ? shift.id : shiftRef,
      typeof employeeRef === 'number' ? employeeRef : employeeIds[employeeRef],
    );

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(await allAssignments()).toEqual([]);
  });

  it.each([
    ['a shift id that is not a number', '/api/shifts/abc/assignments', { employeeId: 1 }],
    ['a shift id too large for the database', '/api/shifts/99999999999/assignments', { employeeId: 1 }],
    ['a missing employee id', '/api/shifts/1/assignments', {}],
    ['an employee id sent as text', '/api/shifts/1/assignments', { employeeId: '1' }],
  ])('rejects %s', async (_label, url, body) => {
    const res = await manager.post(url).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('DELETE /api/assignments/:id', () => {
  it('removes the assignment', async () => {
    const hall = await makeLocation('City Hall');
    const shift = await makeShift(hall.id, TUE, '06:00', '08:30');
    const { id } = await assign(shift.id, (await makeEmployee('Anna Korhonen')).id);

    const res = await manager.delete(`/api/assignments/${id}`);

    expect(res.status).toBe(204);
    expect(await allAssignments()).toEqual([]);
  });

  it('returns 404 for an unknown assignment', async () => {
    const res = await manager.delete('/api/assignments/9999');
    expect(res.status).toBe(404);
  });
});

describe('access', () => {
  const endpoints = [
    ['post', '/api/shifts/1/assignments'],
    ['get', '/api/shifts/1/suggestions'],
    ['delete', '/api/assignments/1'],
  ] as const;

  it.each(endpoints)('forbids an employee to %s %s', async (method, url) => {
    await makeEmployee('Anna Korhonen', { email: 'anna@test.demo', passwordHash });
    const employee = await loginAs(app, 'anna@test.demo', PASSWORD);
    const res = await employee[method](url);
    expect(res.status).toBe(403);
  });

  it.each(endpoints)('requires a login to %s %s', async (method, url) => {
    const res = await request(app)[method](url);
    expect(res.status).toBe(401);
  });
});
