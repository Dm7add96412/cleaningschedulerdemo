import { format } from 'date-fns';
import { useCallback, useState } from 'react';
import type { ScheduleDto, AbsenceDto, ShiftDto, UserDto } from '@shared/dto';
import { useEmployees, useLocations, useSchedule } from '../api/hooks';
import { AbsenceDialog } from '../components/AbsenceDialog';
import { AbsencePopover } from '../components/AbsencePopover';
import { AutofillPanel } from '../components/AutofillPanel';
import { ClearShiftsDialog } from '../components/ClearShiftsDialog';
import { CoverPanel } from '../components/CoverPanel';
import { MonthGrid } from '../components/MonthGrid';
import { ShiftPanel } from '../components/ShiftPanel';
import { Toolbar } from '../components/Toolbar';
import { WeekGrid } from '../components/WeekGrid';
import {
  absentEmployeeIds,
  autofillScope,
  clearableShifts,
  type AutofillScope,
  monthLabel,
  openPlacesIn,
  rangeFor,
  shiftStatus,
  toDateString,
  weekDays,
  weekLabel,
} from '../lib/calendar';
import { useCalendarParams, type Lead } from '../state/useCalendarParams';
import { useRowOrder } from '../state/useRowOrder';
import { Spinner } from '../components/Spinner';

export function CalendarPage({ me }: { me: UserDto }) {
  const params = useCalendarParams(me.role);
  const { from, to } = rangeFor(params.range, params.date);
  const schedule = useSchedule(from, to);
  const locations = useLocations();
  const employees = useEmployees();
  // The order the user dragged the rows into, for each view, kept on the server.
  const [rowOrder, setRowOrder] = useRowOrder(params.view);
  const [onlyUnfilled, setOnlyUnfilled] = useState(false);
  const [onlyAbsent, setOnlyAbsent] = useState(false);
  const isManager = me.role === 'manager';
  const [selectedShiftId, setSelectedShiftId] = useState<number | null>(null);
  // Looked up in the latest schedule, so the open panel follows every change.
  const selectedShift = schedule.data?.shifts.find((s) => s.id === selectedShiftId);
  const selectedLocation = locations.data?.find((l) => l.id === selectedShift?.locationId);
  const closeShift = useCallback(() => setSelectedShiftId(null), []);

  const [absentEmployeeId, setAbsentEmployeeId] = useState<number | null>(null);
  const absentEmployee = employees.data?.find((e) => e.id === absentEmployeeId);
  const closeAbsenceDialog = useCallback(() => setAbsentEmployeeId(null), []);
  const [freedShifts, setFreedShifts] = useState<ShiftDto[] | null>(null);
  const closeCover = useCallback(() => setFreedShifts(null), []);
  const [openAbsence, setOpenAbsence] = useState<AbsenceDto | null>(null);
  const closeAbsence = useCallback(() => setOpenAbsence(null), []);

  // Fixed when the panel opens, so the proposals stay the ones the manager is editing.
  const [autofillAt, setAutofillAt] = useState<AutofillScope | null>(null);
  const closeAutofill = useCallback(() => setAutofillAt(null), []);
  // Fixed when the dialog opens, like Autofill's scope, so it clears what it counted.
  const [clearing, setClearing] = useState<{ shiftIds: number[]; people: number[] } | null>(null);
  const closeClear = useCallback(() => setClearing(null), []);

  // The side panels take turns.
  const openShift = (shiftId: number) => {
    setFreedShifts(null);
    setAutofillAt(null);
    setSelectedShiftId(shiftId);
  };
  const markAbsent = (employeeId: number) => {
    setSelectedShiftId(null);
    setFreedShifts(null);
    setAutofillAt(null);
    setAbsentEmployeeId(employeeId);
  };
  const openAutofill = () => {
    setSelectedShiftId(null);
    setFreedShifts(null);
    setAutofillAt(scope);
  };

  // Offered in the Location view only: it is the one view where filtering keeps every counted shift.
  const canFilter = isManager && params.view === 'location';

  const canFilterAbsent = isManager && params.view === 'employee';

  // In the Location view, where both filters are offered, the one chosen first leads: it offers
  // everything, and narrows what the other offers to what fits it in the days on screen. With
  // locations first, the employee list has only the people on a shift there; with people first,
  // the location list has only the locations where they have a shift. What is chosen is never
  // changed by the other filter, nor by moving to other days: a choice the days on screen do not
  // fit stays in its list, ticked, so it can be seen and unticked.
  const allShifts = schedule.data?.shifts;
  const employeesAt = (placeIds: number[]) => {
    const ids = new Set(allShifts?.filter((s) => placeIds.includes(s.locationId)).flatMap((s) => s.assignments.map((a) => a.employeeId)));
    return (employees.data ?? []).filter((e) => ids.has(e.id) || params.people.includes(e.id));
  };
  const locationsWith = (personIds: number[]) => {
    const ids = new Set(
      allShifts?.filter((s) => s.assignments.some((a) => personIds.includes(a.employeeId))).map((s) => s.locationId),
    );
    return (locations.data ?? []).filter((l) => ids.has(l.id) || params.places.includes(l.id));
  };
  const synced = params.view === 'location' && allShifts !== undefined;
  const leadOf = (people: number[], places: number[], lead: Lead): Lead =>
    places.length === 0 ? 'people' : people.length === 0 ? 'places' : lead;
  const lead = leadOf(params.people, params.places, params.lead);
  const employeeChoices =
    synced && lead === 'places' && params.places.length > 0 ? employeesAt(params.places) : (employees.data ?? []);
  const locationChoices =
    synced && lead === 'people' && params.people.length > 0 ? locationsWith(params.people) : (locations.data ?? []);

  // The employee filter. Ids in the address that are no employee (a stale or mistyped link) are left out.
  const people = params.people.filter((id) => employees.data?.some((e) => e.id === id));
  const chosen = new Set(people);
  // The location filter, in the Location view only; ids that are no location are left out.
  const places = params.view === 'location' ? params.places.filter((id) => locations.data?.some((l) => l.id === id)) : [];
  const chosenPlaces = new Set(places);
  // A filter chosen while the other is off becomes the lead; emptied, it hands the lead over.
  const setPeople = (next: number[]) => params.set({ people: next, lead: leadOf(next, params.places, lead) });
  const setPlaces = (next: number[]) => params.set({ places: next, lead: leadOf(params.people, next, lead) });
  // A month focused on a location the filter hides shows all the chosen ones, as the toolbar says.
  const focus = params.view === 'location' && places.length > 0 && !places.includes(params.focus as number) ? 'all' : params.focus;
  // Only the chosen people's shifts and absences; shifts that still need people stay, to be filled.
  // With locations chosen, only the shifts there.
  const shown: ScheduleDto | undefined =
    schedule.data && (chosen.size > 0 || chosenPlaces.size > 0)
      ? {
          ...schedule.data,
          shifts: schedule.data.shifts.filter(
            (s) =>
              (chosen.size === 0 || shiftStatus(s) !== 'filled' || s.assignments.some((a) => chosen.has(a.employeeId))) &&
              (chosenPlaces.size === 0 || chosenPlaces.has(s.locationId)),
          ),
          absences: chosen.size > 0 ? schedule.data.absences.filter((a) => chosen.has(a.employeeId)) : schedule.data.absences,
        }
      : schedule.data;

  const error = schedule.error ?? locations.error ?? employees.error;
  const unfilledCount = shown?.shifts.filter((s) => shiftStatus(s) !== 'filled').length ?? 0;
  // With nothing unfilled the button is gone, so the filter must not keep hiding every shift.
  const showOnlyUnfilled = canFilter && onlyUnfilled && unfilledCount > 0;
  const scope = autofillScope(params.range, params.date, focus, toDateString(new Date()), places);
  const label = params.range === 'week' ? weekLabel(params.date) : monthLabel(params.date);
  // Exactly the shifts on screen: with the unfilled filter on, the filled ones it hides are left alone.
  const onScreen = (shown?.shifts ?? []).filter((s) => !showOnlyUnfilled || shiftStatus(s) !== 'filled');
  const clearable = clearableShifts(onScreen, scope, people, { date: toDateString(new Date()), time: format(new Date(), 'HH:mm') });
  const absentCount = absentEmployeeIds(shown?.absences ?? [], params.range, params.date).size;
  // As with unfilled: with nobody away the button is gone, and so is its filter.
  const showOnlyAbsent = canFilterAbsent && onlyAbsent && absentCount > 0;
  const filtering = people.length > 0 || places.length > 0 || showOnlyUnfilled || showOnlyAbsent;
  const clearFilters = () => {
    setOnlyUnfilled(false);
    setOnlyAbsent(false);
    params.set({ people: [], places: [] });
  };

  return (
    <>
      <Toolbar
        params={params}
        locations={locations.data ?? []}
        employees={employees.data ?? []}
        filters={{
          employees: employeeChoices,
          locations: locationChoices,
          people,
          places,
          setPeople,
          setPlaces,
          active: filtering,
          clear: clearFilters,
        }}
        unfilled={
          canFilter && unfilledCount > 0
            ? { count: unfilledCount, active: showOnlyUnfilled, toggle: () => setOnlyUnfilled(!showOnlyUnfilled) }
            : undefined
        }
        autofill={
          canFilter
            ? { disabled: openPlacesIn(shown?.shifts ?? [], scope) === 0, open: openAutofill }
            : undefined
        }
        clear={
          canFilter
            ? {
                disabled: clearable.length === 0,
                open: () => setClearing({ shiftIds: clearable.map((s) => s.id), people }),
              }
            : undefined
        }
        absent={
          canFilterAbsent && absentCount > 0
            ? { count: absentCount, active: showOnlyAbsent, toggle: () => setOnlyAbsent(!showOnlyAbsent) }
            : undefined
        }
      />
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      {!(shown && locations.data && employees.data) ? (
        !error && (
          <div className="page-spinner">
            <Spinner label="Loading the calendar" />
          </div>
        )
      ) : params.range === 'week' ? (
        <WeekGrid
          view={params.view}
          days={weekDays(params.date)}
          schedule={shown}
          locations={locations.data}
          employees={employees.data}
          me={me}
          onlyUnfilled={showOnlyUnfilled}
          onlyAbsent={showOnlyAbsent}
          onShiftClick={openShift}
          onAbsenceClick={setOpenAbsence}
          onMarkAbsent={isManager ? markAbsent : undefined}
          people={people}
          places={places}
          sort={params.sort}
          onSort={(sort) => params.set({ sort })}
          order={rowOrder}
          onReorder={(order) => {
            setRowOrder(order);
            // A dragged order replaces sorting by hours.
            if (params.sort !== 'name') params.set({ sort: 'name' });
          }}
          onReset={() => {
            setRowOrder(null);
            if (params.sort !== 'name') params.set({ sort: 'name' });
          }}
        />
      ) : (
        <MonthGrid
          view={params.view}
          date={params.date}
          focus={focus}
          schedule={shown}
          people={people}
          locations={places.length > 0 ? locations.data.filter((l) => chosenPlaces.has(l.id)) : locations.data}
          employees={employees.data}
          me={me}
          onlyUnfilled={showOnlyUnfilled}
          onlyAbsent={showOnlyAbsent}
          onShiftClick={openShift}
          onAbsenceClick={setOpenAbsence}
          onDayClick={(date) => params.set({ range: 'week', date })}
        />
      )}
      {autofillAt && canFilter && locations.data && (
        <AutofillPanel
          scope={autofillAt}
          title={label}
          shifts={schedule.data?.shifts ?? []}
          locations={locations.data}
          onClose={closeAutofill}
        />
      )}
      {clearing && canFilter && (
        <ClearShiftsDialog
          shiftIds={clearing.shiftIds}
          people={(employees.data ?? []).filter((e) => clearing.people.includes(e.id))}
          onClose={closeClear}
        />
      )}
      {selectedShift && selectedLocation && employees.data && (
        <ShiftPanel
          shift={selectedShift}
          location={selectedLocation}
          employees={employees.data}
          me={me}
          travelWarnings={schedule.data?.travelWarnings}
          onClose={closeShift}
        />
      )}
      {freedShifts && locations.data && employees.data && (
        <CoverPanel
          shifts={freedShifts}
          locations={locations.data}
          employees={employees.data}
          me={me}
          onClose={closeCover}
        />
      )}
      {absentEmployee && (
        <AbsenceDialog
          employee={absentEmployee}
          onClose={closeAbsenceDialog}
          onCreated={(result) => {
            setAbsentEmployeeId(null);
            setFreedShifts(result.freedShifts);
          }}
        />
      )}
      {openAbsence && (
        <AbsencePopover
          absence={openAbsence}
          employeeName={employees.data?.find((e) => e.id === openAbsence.employeeId)?.name ?? ''}
          onClose={closeAbsence}
          onSaved={(result) => {
            setOpenAbsence(null);
            // Days the absence gained may have freed shifts: list them for covering, as after marking it.
            if (result.freedShifts.length > 0) setFreedShifts(result.freedShifts);
          }}
        />
      )}
    </>
  );
}
