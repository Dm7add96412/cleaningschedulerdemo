import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { CreateAbsenceResult, ShiftDto } from '@shared/dto';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { absences, assignments } from '../src/db/schema';
import { createAbsence } from '../src/services/absences';
import { assignEmployee } from '../src/services/assignments';
import { assign, loginAs, makeEmployee, makeLocation, makeShift, resetDb, warmPool } from './helpers';

const PASSWORD = 'Test123!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

const app = createApp();
let manager: Awaited<ReturnType<typeof loginAs>>;
let managerId: number;

beforeEach(async () => {
  await resetDb();
  const row = await makeEmployee('Tiina Lehtonen', {
    email: 'manager@test.demo',
    role: 'manager',
    maxWeeklyHours: null,
    passwordHash,
  });
  managerId = row.id;
  manager = await loginAs(app, 'manager@test.demo', PASSWORD);
});
afterAll(() => pool.end());

/** Anna works 1.12, 2.12 and 5.12; Mikko shares the 1.12 shift. */
async function seed() {
  const hall = await makeLocation('City Hall');
  const anna = await makeEmployee('Anna Korhonen', { email: 'anna@test.demo', passwordHash });
  const mikko = await makeEmployee('Mikko Virtanen');
  const first = await makeShift(hall.id, '2026-12-01', '06:00', '08:30', 2);
  const second = await makeShift(hall.id, '2026-12-02', '06:00', '08:30');
  const later = await makeShift(hall.id, '2026-12-05', '06:00', '08:30');
  // Inserted out of date order on purpose.
  for (const shift of [later, second, first]) await assign(shift.id, anna.id);
  const mikkoOnFirst = await assign(first.id, mikko.id);
  return { anna, mikko, first, second, later, mikkoOnFirst };
}

const preview = (employeeId: number | string, startDate: string, endDate: string) =>
  manager.get('/api/absences/preview').query({ employeeId, startDate, endDate });

const record = (body: object) => manager.post('/api/absences').send(body);

const assignedPairs = async () =>
  (await db.select().from(assignments)).map((a) => `${a.shiftId}:${a.employeeId}`).sort();

describe('GET /api/absences/preview', () => {
  it('lists the shifts that would be freed, without changing anything', async () => {
    const { anna, mikko, first, second } = await seed();
    const before = await assignedPairs();

    const res = await preview(anna.id, '2026-12-01', '2026-12-02');

    expect(res.status).toBe(200);
    const shifts = res.body as ShiftDto[];
    expect(shifts.map((s) => s.id)).toEqual([first.id, second.id]);
    // Still assigned: this is only a preview.
    expect(shifts[0]!.assignments.map((a) => a.employeeId).sort()).toEqual([anna.id, mikko.id].sort());
    expect(await assignedPairs()).toEqual(before);
    expect(await db.select().from(absences)).toEqual([]);
  });

  it('returns an empty list when the employee has no shifts in the range', async () => {
    const { anna } = await seed();
    const res = await preview(anna.id, '2026-12-03', '2026-12-04');
    expect(res.body).toEqual([]);
  });
});

describe('POST /api/absences', () => {
  it("records sick leave, frees that employee's shifts and keeps everything else", async () => {
    const { anna, mikko, first, second, later, mikkoOnFirst } = await seed();

    const res = await record({
      employeeId: anna.id,
      type: 'sick',
      startDate: '2026-12-01',
      endDate: '2026-12-02',
      note: 'Flu',
    });

    expect(res.status).toBe(201);
    const result = res.body as CreateAbsenceResult;
    expect(result.absence).toEqual({
      id: expect.any(Number),
      employeeId: anna.id,
      type: 'sick',
      startDate: '2026-12-01',
      endDate: '2026-12-02',
      note: 'Flu',
    });
    expect(result.freedShifts.map((s) => s.id)).toEqual([first.id, second.id]);
    // Colleagues stay on a freed shift; only the absent employee is removed.
    expect(result.freedShifts[0]!.assignments).toEqual([
      { id: mikkoOnFirst.id, shiftId: first.id, employeeId: mikko.id },
    ]);
    expect(result.freedShifts[1]!.assignments).toEqual([]);
    expect(await assignedPairs()).toEqual([`${first.id}:${mikko.id}`, `${later.id}:${anna.id}`].sort());
  });

  it('treats a holiday the same way', async () => {
    const { anna, first, second } = await seed();

    const res = await record({ employeeId: anna.id, type: 'holiday', startDate: '2026-12-01', endDate: '2026-12-02' });

    expect(res.status).toBe(201);
    expect(res.body.absence).toMatchObject({ type: 'holiday', note: null });
    expect(res.body.freedShifts.map((s: ShiftDto) => s.id)).toEqual([first.id, second.id]);
  });

  it('accepts a single day', async () => {
    const { anna, second } = await seed();

    const res = await record({ employeeId: anna.id, type: 'sick', startDate: '2026-12-02', endDate: '2026-12-02' });

    expect(res.status).toBe(201);
    expect(res.body.freedShifts.map((s: ShiftDto) => s.id)).toEqual([second.id]);
  });

  it('allows an absence that overlaps an existing one', async () => {
    const { anna } = await seed();
    await record({ employeeId: anna.id, type: 'sick', startDate: '2026-12-01', endDate: '2026-12-02' });

    const res = await record({ employeeId: anna.id, type: 'holiday', startDate: '2026-12-02', endDate: '2026-12-05' });

    expect(res.status).toBe(201);
    // Only the 5.12 shift was still assigned.
    expect(res.body.freedShifts).toHaveLength(1);
    expect(await db.select().from(absences)).toHaveLength(2);
  });

  it.each([
    ['surrounding spaces', '  Flu  ', 'Flu'],
    ['only spaces', '   ', null],
  ])('tidies a note with %s', async (_label, note, stored) => {
    const { anna } = await seed();
    const res = await record({
      employeeId: anna.id,
      type: 'sick',
      startDate: '2026-12-01',
      endDate: '2026-12-01',
      note,
    });
    expect(res.body.absence.note).toBe(stored);
  });

  const valid = { type: 'sick', startDate: '2026-12-01', endDate: '2026-12-02' };

  it.each([
    ['an end before the start', { ...valid, endDate: '2026-11-30' }],
    ['an unknown type', { ...valid, type: 'vacation' }],
    ['the masked type "absent"', { ...valid, type: 'absent' }],
    ['a date that does not exist', { ...valid, startDate: '2026-02-30' }],
    ['a badly formatted date', { ...valid, endDate: '2.12.2026' }],
    ['a missing end date', { type: 'sick', startDate: '2026-12-01' }],
    ['a note over 500 characters', { ...valid, note: 'x'.repeat(501) }],
  ])('rejects %s and changes nothing', async (_label, body) => {
    const { anna } = await seed();
    const before = await assignedPairs();

    const res = await record({ employeeId: anna.id, ...body });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await db.select().from(absences)).toEqual([]);
    expect(await assignedPairs()).toEqual(before);
  });

  it.each([
    ['an unknown employee', () => 9999],
    ['the manager', () => managerId],
  ])('rejects %s, for both recording and preview', async (_label, employeeId) => {
    const created = await record({ employeeId: employeeId(), ...valid });
    const previewed = await preview(employeeId(), valid.startDate, valid.endDate);

    for (const res of [created, previewed]) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await db.select().from(absences)).toEqual([]);
  });

  it('never leaves a shift inside the absence when assignments arrive at the same time', async () => {
    const hall = await makeLocation('City Hall');
    const anna = await makeEmployee('Anna Korhonen');
    const week = [];
    for (const date of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) {
      week.push(await makeShift(hall.id, date, '06:00', '08:30'));
    }
    await warmPool();

    // Each assignment must either happen first and be freed, or come second and be refused.
    await Promise.allSettled([
      ...week.slice(0, 2).map((s) => assignEmployee(s.id, anna.id)),
      createAbsence({ employeeId: anna.id, type: 'sick', startDate: '2026-12-01', endDate: '2026-12-04' }),
      ...week.slice(2).map((s) => assignEmployee(s.id, anna.id)),
    ]);

    expect(await db.select().from(absences)).toHaveLength(1);
    expect(await assignedPairs()).toEqual([]);
  });
});

describe('DELETE /api/absences/:id', () => {
  it('removes the absence without restoring the freed shifts', async () => {
    const { anna } = await seed();
    const created = await record({ employeeId: anna.id, type: 'sick', startDate: '2026-12-01', endDate: '2026-12-02' });
    const afterRecording = await assignedPairs();

    const res = await manager.delete(`/api/absences/${created.body.absence.id}`);

    expect(res.status).toBe(204);
    expect(await db.select().from(absences)).toEqual([]);
    expect(await assignedPairs()).toEqual(afterRecording);
  });

  it('returns 404 for an unknown absence', async () => {
    const res = await manager.delete('/api/absences/9999');
    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/absences/:id', () => {
  const change = (id: number, body: object) => manager.patch(`/api/absences/${id}`).send(body);

  it('extends an absence and frees the shifts in the added days', async () => {
    const { anna, mikko, first, later } = await seed();
    const created = await record({ employeeId: anna.id, type: 'sick', startDate: '2026-12-01', endDate: '2026-12-02' });

    const res = await change(created.body.absence.id, { startDate: '2026-12-01', endDate: '2026-12-05' });

    expect(res.status).toBe(200);
    const result = res.body as CreateAbsenceResult;
    expect(result.absence).toMatchObject({ id: created.body.absence.id, type: 'sick', startDate: '2026-12-01', endDate: '2026-12-05' });
    expect(result.freedShifts.map((s: ShiftDto) => s.id)).toEqual([later.id]);
    expect(await assignedPairs()).toEqual([`${first.id}:${mikko.id}`]);
  });

  it('shortens an absence without giving back the freed shifts', async () => {
    const { anna } = await seed();
    const created = await record({ employeeId: anna.id, type: 'holiday', startDate: '2026-12-01', endDate: '2026-12-05' });
    const afterRecording = await assignedPairs();

    const res = await change(created.body.absence.id, { startDate: '2026-12-01', endDate: '2026-12-01' });

    expect(res.status).toBe(200);
    expect(res.body.freedShifts).toEqual([]);
    expect(res.body.absence).toMatchObject({ type: 'holiday', startDate: '2026-12-01', endDate: '2026-12-01' });
    const [row] = await db.select().from(absences);
    expect(row).toMatchObject({ startDate: '2026-12-01', endDate: '2026-12-01' });
    expect(await assignedPairs()).toEqual(afterRecording);
  });

  it('refuses an end before the start', async () => {
    const { anna } = await seed();
    const created = await record({ employeeId: anna.id, type: 'sick', startDate: '2026-12-01', endDate: '2026-12-02' });
    const res = await change(created.body.absence.id, { startDate: '2026-12-03', endDate: '2026-12-02' });
    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown absence', async () => {
    const res = await change(9999, { startDate: '2026-12-01', endDate: '2026-12-02' });
    expect(res.status).toBe(404);
  });
});

describe('access', () => {
  const endpoints = [
    ['post', '/api/absences'],
    ['get', '/api/absences/preview?employeeId=1&startDate=2026-12-01&endDate=2026-12-02'],
    ['delete', '/api/absences/1'],
    ['patch', '/api/absences/1'],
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
