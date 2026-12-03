export type Role = 'manager' | 'employee';
/** 'absent' only appears in masked responses sent to employees about colleagues. */
export type AbsenceType = 'sick' | 'holiday' | 'absent';

export interface UserDto { id: number; name: string; email: string; role: Role; color: string; maxWeeklyHours: number | null }
export interface LocationDto { id: number; name: string; address: string; description: string; latitude: number | null; longitude: number | null }
export interface EmployeeDto { id: number; name: string; color: string; maxWeeklyHours: number }
export interface AssignmentDto { id: number; shiftId: number; employeeId: number }
export interface ShiftDto { id: number; locationId: number; date: string; startTime: string; endTime: string; requiredStaff: number; assignments: AssignmentDto[] }
export interface AbsenceDto { id: number; employeeId: number; type: AbsenceType; startDate: string; endDate: string; note: string | null }
/** Two of a person's shifts that follow each other too closely to cycle between. Manager only. */
export interface TravelWarningDto { employeeId: number; fromShiftId: number; toShiftId: number; neededMinutes: number; gapMinutes: number; message: string }
export interface ScheduleDto { from: string; to: string; shifts: ShiftDto[]; absences: AbsenceDto[]; travelWarnings: TravelWarningDto[] }
export interface SuggestionDto { employeeId: number; name: string; color: string; available: boolean; weekHours: number; workedHereBefore: boolean; travelWarning: string | null; reasons: string[] }
export interface CreateAbsenceResult { absence: AbsenceDto; freedShifts: ShiftDto[] }
/** One open place and who autofill would put there. */
export interface AutofillPlaceDto { shiftId: number; proposed: SuggestionDto | null; alternatives: SuggestionDto[] }
export interface AutofillPreviewDto { places: AutofillPlaceDto[] }
/** A row of an autofill that could not be made, and why. */
export interface AutofillConflictDto { shiftId: number; employeeId: number; reasons: string[] }
/** One of a person's shifts, as a swap describes it. */
export interface SwapShiftDto { shiftId: number; date: string; startTime: string; endTime: string; locationName: string }
/**
 * A way to remove a tight trip: the employee gives `give` to the other and takes their `take`, or,
 * with `take` null, hands `give` over to someone free.
 */
export interface SwapDto { employeeId: number; employeeName: string; otherEmployeeId: number; otherEmployeeName: string; give: SwapShiftDto; take: SwapShiftDto | null }
/** Why a swap could not be made. */
export interface SwapConflictDto { reasons: string[] }
/** Structured detail of a refused request that the client can show, such as which rows failed. */
export type ConflictDetails = AutofillConflictDto[] | SwapConflictDto[];
export interface ApiErrorBody { error: { code: string; message: string; details?: ConflictDetails } }
/** A week (Monday to Sunday) or a calendar month, by its first and last dates. */
export interface PeriodDto { from: string; to: string }
/** What the shift planner offers: empty future periods, and next week if nobody is planned yet. */
export interface PlannerPeriodsDto { weeks: PeriodDto[]; months: PeriodDto[]; nextWeekEmpty: PeriodDto | null }
/** A proposed plan. In each place, `weekHours` is the person's running total: previous period plus planned so far. */
export interface PlannerPreviewDto { previousHours: { employeeId: number; hours: number }[]; places: AutofillPlaceDto[] }
/** The dates that have a shift still short of people. */
export interface OpenDaysDto { dates: string[] }
/** The order the user dragged the calendar's rows into in each view: location or person ids; null is the default. */
export interface RowOrdersDto { location: number[] | null; employee: number[] | null }
