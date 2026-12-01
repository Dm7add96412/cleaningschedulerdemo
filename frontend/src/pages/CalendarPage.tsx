import { useCallback, useState } from 'react';
import type { UserDto } from '@shared/dto';
import { useEmployees, useLocations, useSchedule } from '../api/hooks';
import { MonthGrid } from '../components/MonthGrid';
import { ShiftPanel } from '../components/ShiftPanel';
import { Toolbar } from '../components/Toolbar';
import { WeekGrid } from '../components/WeekGrid';
import { monthLabel, rangeFor, shiftStatus, weekDays, weekLabel } from '../lib/calendar';
import { useCalendarParams } from '../state/useCalendarParams';

export function CalendarPage({ me }: { me: UserDto }) {
  const params = useCalendarParams(me.role);
  const { from, to } = rangeFor(params.range, params.date);
  const schedule = useSchedule(from, to);
  const locations = useLocations();
  const employees = useEmployees();
  const [onlyUnfilled, setOnlyUnfilled] = useState(false);
  const isManager = me.role === 'manager';
  const [selectedShiftId, setSelectedShiftId] = useState<number | null>(null);
  // Looked up in the latest schedule, so the open panel follows every change.
  const selectedShift = schedule.data?.shifts.find((s) => s.id === selectedShiftId);
  const selectedLocation = locations.data?.find((l) => l.id === selectedShift?.locationId);
  const closeShift = useCallback(() => setSelectedShiftId(null), []);

  const error = schedule.error ?? locations.error ?? employees.error;
  const unfilledCount = schedule.data?.shifts.filter((s) => shiftStatus(s) !== 'filled').length ?? 0;

  return (
    <>
      <Toolbar
        params={params}
        label={params.range === 'week' ? weekLabel(params.date) : monthLabel(params.date)}
        locations={locations.data ?? []}
        employees={employees.data ?? []}
        unfilled={
          isManager
            ? { count: unfilledCount, active: onlyUnfilled, toggle: () => setOnlyUnfilled(!onlyUnfilled) }
            : undefined
        }
      />
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      {!(schedule.data && locations.data && employees.data) ? (
        !error && <p>Loading…</p>
      ) : params.range === 'week' ? (
        <WeekGrid
          view={params.view}
          days={weekDays(params.date)}
          schedule={schedule.data}
          locations={locations.data}
          employees={employees.data}
          me={me}
          onlyUnfilled={isManager && onlyUnfilled}
          onShiftClick={setSelectedShiftId}
          onAbsenceClick={() => {}}
        />
      ) : (
        <MonthGrid
          view={params.view}
          date={params.date}
          focus={params.focus}
          schedule={schedule.data}
          locations={locations.data}
          employees={employees.data}
          me={me}
          onlyUnfilled={isManager && onlyUnfilled}
          onShiftClick={setSelectedShiftId}
          onAbsenceClick={() => {}}
          onDayClick={(date) => params.set({ range: 'week', date })}
        />
      )}
      {selectedShift && selectedLocation && employees.data && (
        <ShiftPanel
          shift={selectedShift}
          location={selectedLocation}
          employees={employees.data}
          me={me}
          onClose={closeShift}
        />
      )}
    </>
  );
}
