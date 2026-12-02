import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type {
  AutofillConflictDto,
  PeriodDto,
  ScheduleDto,
  ShiftDto,
  UserDto,
} from "@shared/dto";
import { ApiError } from "../api/client";
import {
  useAutofillApply,
  useEmployees,
  useLocations,
  usePlannerPeriods,
  usePlanPreview,
  useSchedule,
} from "../api/hooks";
import { PlanPlacePanel, type Choice } from "../components/PlanPlacePanel";
import { WeekGrid } from "../components/WeekGrid";
import {
  formatHours,
  monthLabel,
  shiftHours,
  step,
  weekDays,
  weekLabel,
  weekNumberLabel,
} from "../lib/calendar";
import styles from "./PlannerPage.module.css";

type Kind = "week" | "month";

const labelOf = (kind: Kind, period: PeriodDto) =>
  kind === "week" ? weekLabel(period.from) : monthLabel(period.from);

/** The period's days, week by week, Monday to Sunday; a month's first and last weeks are cut to it. */
function weeksOf({ from, to }: PeriodDto): string[][] {
  const weeks: string[][] = [];
  for (
    let monday = weekDays(from)[0]!;
    monday <= to;
    monday = step("week", monday, 1)
  ) {
    weeks.push(weekDays(monday).filter((d) => d >= from && d <= to));
  }
  return weeks;
}

/** `Week 1 · 4 – 10 Jan`: a month's week, by the days of it in the month. */
function monthWeekHeading(days: string[]): string {
  const [first, last] = [parseISO(days[0]!), parseISO(days.at(-1)!)];
  return `${weekNumberLabel(days[0]!)} · ${format(first, "d")} – ${format(last, "d MMM")}`;
}

function daysUntil(date: string): string {
  const days = differenceInCalendarDays(parseISO(date), new Date());
  return days === 1 ? "1 day" : `${days} days`;
}

/**
 * The shift planner: plans an empty week or month in one go. The proposal is a draft in this page
 * only; the manager changes any place, then approves it all at once, or discards it.
 */
export function PlannerPage({ me }: { me: UserDto }) {
  const periods = usePlannerPeriods(true);
  const locations = useLocations();
  const employees = useEmployees();
  const [kind, setKind] = useState<Kind>("week");
  const [selected, setSelected] = useState<PeriodDto | null>(null);
  // The period being planned, fixed while its draft is open.
  const [planning, setPlanning] = useState<{
    kind: Kind;
    period: PeriodDto;
  } | null>(null);
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [openShiftId, setOpenShiftId] = useState<number | null>(null);
  const [planned, setPlanned] = useState<{
    kind: Kind;
    period: PeriodDto;
  } | null>(null);

  const preview = usePlanPreview(planning?.period ?? null);
  const schedule = useSchedule(
    planning?.period.from ?? "",
    planning?.period.to ?? "",
    planning !== null,
  );
  const apply = useAutofillApply();
  const client = useQueryClient();

  // A period that could not be planned may no longer be empty: ask for the list again.
  const previewFailed = preview.error !== null;
  useEffect(() => {
    if (!previewFailed) return;
    setSelected(null);
    void client.invalidateQueries({ queryKey: ["planner-periods"] });
  }, [previewFailed, client]);

  const places = preview.data?.places ?? [];
  const choiceAt = (i: number): Choice =>
    choices[i] ?? places[i]?.proposed?.employeeId ?? "";
  const rows = places
    .map((place, i) => ({ shiftId: place.shiftId, employeeId: choiceAt(i) }))
    .filter(
      (row): row is { shiftId: number; employeeId: number } =>
        row.employeeId !== "",
    );

  // The period's shifts with the draft's people on them.
  const draftShifts: ShiftDto[] = (schedule.data?.shifts ?? []).map(
    (shift) => ({
      ...shift,
      assignments: rows
        .filter((r) => r.shiftId === shift.id)
        .map((r, n) => ({
          id: -(shift.id * 100 + n),
          shiftId: shift.id,
          employeeId: r.employeeId,
        })),
    }),
  );
  const draft: ScheduleDto | null = schedule.data
    ? { ...schedule.data, shifts: draftShifts, travelWarnings: [] }
    : null;
  const plannedHours = (employeeId: number) =>
    draftShifts
      .filter((s) => s.assignments.some((a) => a.employeeId === employeeId))
      .reduce((sum, s) => sum + shiftHours(s), 0);
  const previousHours = (employeeId: number) =>
    preview.data?.previousHours.find((p) => p.employeeId === employeeId)
      ?.hours ?? 0;

  const nameOf = (id: number) =>
    employees.data?.find((e) => e.id === id)?.name ?? "";
  const conflicts =
    apply.error instanceof ApiError
      ? ((apply.error.details ?? []) as AutofillConflictDto[])
      : [];

  const choose = (i: number, choice: Choice) => {
    apply.reset();
    setChoices({ ...choices, [i]: choice });
  };
  const discard = () => {
    apply.reset();
    setPlanning(null);
    setChoices({});
    setOpenShiftId(null);
  };
  const approve = () =>
    apply.mutate(rows, {
      onSuccess: () => {
        setPlanned(planning);
        setSelected(null);
        discard();
      },
    });

  const nextWeek = periods.data?.nextWeekEmpty;
  const offered =
    (kind === "week" ? periods.data?.weeks : periods.data?.months) ?? [];
  const openShift = draftShifts.find((s) => s.id === openShiftId);
  const ready = Boolean(
    preview.data && draft && locations.data && employees.data,
  );
  const previousName = planning?.kind === "month" ? "Last month" : "Last week";

  return (
    <div className={styles.page}>
      {!planning && <h1>Shift planner</h1>}
      {nextWeek && (
        <p role="alert" className={styles.warning}>
          {weekLabel(nextWeek.from)} starts in {daysUntil(nextWeek.from)} and
          has nobody planned.
        </p>
      )}
      {planned && (
        <p role="status" className={styles.done}>
          Planned: {labelOf(planned.kind, planned.period)}.{" "}
          <Link
            to={`/?view=location&range=${planned.kind}&date=${planned.period.from}`}
          >
            Open in the calendar
          </Link>
        </p>
      )}

      {!planning && (
        <section className={styles.picker} aria-label="Period to plan">
          <div role="radiogroup" aria-label="Length" className={styles.kinds}>
            {(["week", "month"] as const).map((k) => (
              <label key={k}>
                <input
                  type="radio"
                  name="kind"
                  checked={kind === k}
                  onChange={() => {
                    setKind(k);
                    setSelected(null);
                  }}
                />
                {k === "week" ? "Week" : "Month"}
              </label>
            ))}
          </div>
          {periods.isPending && <p>Loading…</p>}
          {periods.data && offered.length === 0 && (
            <p>
              No empty {kind === "week" ? "weeks" : "months"} ahead: everything
              is planned.
            </p>
          )}
          {offered.length > 0 && (
            <div
              role="radiogroup"
              aria-label={kind === "week" ? "Empty weeks" : "Empty months"}
              className={styles.periods}
            >
              {offered.map((period) => (
                <label key={period.from}>
                  <input
                    type="radio"
                    name="period"
                    checked={selected?.from === period.from}
                    onChange={() => setSelected(period)}
                  />
                  {labelOf(kind, period)}
                </label>
              ))}
            </div>
          )}
          <button
            type="button"
            className="primary"
            disabled={!selected}
            onClick={() => {
              setPlanned(null);
              setPlanning(selected && { kind, period: selected });
            }}
          >
            Plan automatically
          </button>
        </section>
      )}

      {planning && (
        <section aria-label="Draft plan">
          <div className={styles.bar}>
            <h2>{labelOf(planning.kind, planning.period)}</h2>
            {ready && (
              <div className={styles.barActions}>
                <span className={styles.count}>
                  Planning {rows.length}{" "}
                  {rows.length === 1 ? "shift" : "shifts"}
                </span>
                <button type="button" onClick={discard}>
                  Discard
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={rows.length === 0 || apply.isPending}
                  onClick={approve}
                >
                  Approve shifts
                </button>
              </div>
            )}
          </div>
          {!ready && (
            <div className={styles.waiting}>
              {(preview.error ?? schedule.error) ? (
                <p role="alert" className="error">
                  {(preview.error ?? schedule.error)!.message}
                </p>
              ) : (
                <span
                  role="status"
                  aria-label="Planning"
                  className={styles.spinner}
                />
              )}
              <button type="button" onClick={discard}>
                Back
              </button>
            </div>
          )}
          {apply.error && (
            <p role="alert" className="error">
              {apply.error.message}
              {conflicts.flatMap((c) =>
                c.reasons.map((r) => (
                  <span
                    key={`${c.shiftId}-${c.employeeId}-${r}`}
                    className={styles.reason}
                  >
                    {nameOf(c.employeeId)}: {r}
                  </span>
                )),
              )}
            </p>
          )}
          {preview.data && draft && locations.data && employees.data && (
            <>
              <p className={styles.meta}>
                Draft · nothing is saved until you approve. Click a shift to
                change who works it.
              </p>
              <div className={styles.layout}>
                <div className={styles.weeks}>
                  {weeksOf(planning.period).map((days) => (
                    <div key={days[0]} className={styles.week}>
                      {planning.kind === "month" && (
                        <h3>{monthWeekHeading(days)}</h3>
                      )}
                      <WeekGrid
                        view="location"
                        days={days}
                        schedule={draft}
                        locations={locations.data}
                        employees={employees.data}
                        me={me}
                        onlyUnfilled={false}
                        onlyAbsent={false}
                        onShiftClick={setOpenShiftId}
                        onAbsenceClick={() => {}}
                        draft
                      />
                    </div>
                  ))}
                </div>
                <table aria-label="Hours" className={styles.hours}>
                  <thead>
                    <tr>
                      <th scope="col">Person</th>
                      <th scope="col" className={styles.number}>
                        {previousName}
                      </th>
                      <th scope="col" />
                      <th scope="col">This plan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employees.data.map((e) => (
                      <tr key={e.id}>
                        <th scope="row">{e.name}</th>
                        <td className={styles.number}>
                          {formatHours(previousHours(e.id))} h
                        </td>
                        <td className={styles.arrow}>
                          →
                        </td>
                        <td>{formatHours(plannedHours(e.id))} h</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {openShift && locations.data && employees.data && (
        <PlanPlacePanel
          shift={openShift}
          locations={locations.data}
          employees={employees.data}
          places={places
            .map((place, index) => ({ index, place }))
            .filter((p) => p.place.shiftId === openShift.id)}
          choiceAt={choiceAt}
          plannedHours={plannedHours}
          onChoose={choose}
          onClose={() => setOpenShiftId(null)}
        />
      )}
    </div>
  );
}
