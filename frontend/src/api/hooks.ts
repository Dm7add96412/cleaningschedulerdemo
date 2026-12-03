import { useMutation, useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  AssignmentDto,
  AutofillPreviewDto,
  CreateAbsenceResult,
  EmployeeDto,
  LocationDto,
  OpenDaysDto,
  PeriodDto,
  PlannerPeriodsDto,
  PlannerPreviewDto,
  ScheduleDto,
  ShiftDto,
  SuggestionDto,
  SwapDto,
  UserDto,
} from '@shared/dto';
import { dateWindows, type AutofillScope } from '../lib/calendar';
import { apiFetch, postJson } from './client';

export interface AbsenceRange {
  employeeId: number;
  startDate: string;
  endDate: string;
}

export interface NewAbsence extends AbsenceRange {
  type: 'sick' | 'holiday';
  note?: string;
}

export const useMe = () =>
  useQuery({ queryKey: ['me'], queryFn: () => apiFetch<UserDto>('/api/auth/me'), retry: false });

export function useLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ['login'],
    mutationFn: (body: { email: string; password: string }) => postJson<UserDto>('/api/auth/login', body),
    // Nothing cached for a previous user may be shown to the next one.
    onSuccess: (user) => {
      client.clear();
      client.setQueryData(['me'], user);
    },
  });
}

export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => postJson<void>('/api/auth/logout'),
    // An expired session makes logout fail, but the user is logged out either way.
    onSettled: () => client.clear(),
  });
}

const scheduleQuery = (from: string, to: string) => ({
  queryKey: ['schedule', from, to],
  queryFn: () => apiFetch<ScheduleDto>(`/api/schedule?from=${from}&to=${to}`),
});

export const useSchedule = (from: string, to: string, enabled = true) => useQuery({ ...scheduleQuery(from, to), enabled });

/**
 * The latest version of some shifts, wherever the calendar is. Falls back to the versions given
 * until the server has answered.
 */
export function useLiveShifts(shifts: ShiftDto[]): ShiftDto[] {
  const results = useQueries({
    queries: dateWindows(shifts.map((s) => s.date)).map(({ from, to }) => scheduleQuery(from, to)),
  });
  const latest = new Map(results.flatMap((r) => r.data?.shifts ?? []).map((s) => [s.id, s]));
  return shifts.map((s) => latest.get(s.id) ?? s);
}

export const useLocations = () =>
  useQuery({ queryKey: ['locations'], queryFn: () => apiFetch<LocationDto[]>('/api/locations') });

export const useEmployees = () =>
  useQuery({ queryKey: ['employees'], queryFn: () => apiFetch<EmployeeDto[]>('/api/employees') });

export const useSuggestions = (shiftId: number | null) =>
  useQuery({
    queryKey: ['suggestions', shiftId],
    queryFn: () => apiFetch<SuggestionDto[]>(`/api/shifts/${shiftId}/suggestions`),
    enabled: shiftId !== null,
  });

export const useAbsencePreview = (range: AbsenceRange | null) =>
  useQuery({
    queryKey: ['absence-preview', range],
    queryFn: () =>
      apiFetch<ShiftDto[]>(
        `/api/absences/preview?employeeId=${range!.employeeId}&startDate=${range!.startDate}&endDate=${range!.endDate}`,
      ),
    enabled: range !== null,
  });

/** Any change can alter the calendar, who is available, what an absence would free, and which swaps work. */
const refresh = (client: QueryClient) =>
  Promise.all(
    ['schedule', 'suggestions', 'absence-preview', 'swaps', 'planner-periods', 'open-days'].map((key) => client.invalidateQueries({ queryKey: [key] })),
  );

/** Refreshes even after a failure: a refused change usually means the screen is out of date. */
function useChange<Input, Result>(mutationFn: (input: Input) => Promise<Result>) {
  const client = useQueryClient();
  return useMutation({ mutationFn, onSettled: () => refresh(client) });
}

export const useAssign = () =>
  useChange(({ shiftId, employeeId }: { shiftId: number; employeeId: number }) =>
    postJson<AssignmentDto>(`/api/shifts/${shiftId}/assignments`, { employeeId }),
  );

export const useUnassign = () =>
  useChange((assignmentId: number) =>
    apiFetch<void>(`/api/assignments/${assignmentId}`, { method: 'DELETE' }),
  );

export const useCreateAbsence = () =>
  useChange((absence: NewAbsence) => postJson<CreateAbsenceResult>('/api/absences', absence));

/** New dates for an absence. Days it gains free that person's shifts, as when it was first made. */
export const useUpdateAbsence = () =>
  useChange(({ id, startDate, endDate }: { id: number; startDate: string; endDate: string }) =>
    apiFetch<CreateAbsenceResult>(`/api/absences/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ startDate, endDate }),
    }),
  );

export const useDeleteAbsence = () =>
  useChange((absenceId: number) => apiFetch<void>(`/api/absences/${absenceId}`, { method: 'DELETE' }));

/**
 * Saves nothing. Asked afresh each time the panel opens, as the schedule may have changed, but
 * never while it is open: the manager's edits belong to the proposals they are looking at.
 */
export const useAutofillPreview = (scope: AutofillScope | null) =>
  useQuery({
    queryKey: ['autofill', scope],
    queryFn: () => postJson<AutofillPreviewDto>('/api/autofill/preview', scope),
    enabled: scope !== null,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

export const useAutofillApply = () =>
  useChange((rows: { shiftId: number; employeeId: number }[]) =>
    postJson<AssignmentDto[]>('/api/autofill/apply', { assignments: rows }),
  );

/** Takes everyone, or only the given people, off the given shifts, except those that have started. */
export const useClearShifts = () =>
  useChange((request: { shiftIds: number[]; employeeIds?: number[] }) =>
    postJson<{ clearedShifts: number }>('/api/assignments/clear', request),
  );

/**
 * Ways to remove this person's tight trip at the shift: hand-overs, then swaps. Manager only. Finding
 * them is a long search, so it runs again only after a change, which refreshes it.
 */
export const useSwaps = (employeeId: number, shiftId: number) =>
  useQuery({
    queryKey: ['swaps', employeeId, shiftId],
    queryFn: () => apiFetch<SwapDto[]>(`/api/swaps?employeeId=${employeeId}&shiftId=${shiftId}`),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

export const useSwap = () =>
  useChange((swap: { employeeId: number; giveShiftId: number; otherEmployeeId: number; takeShiftId?: number }) =>
    postJson<AssignmentDto[]>('/api/swaps', swap),
  );

/** Manager only: the empty weeks and months the planner offers, and whether next week is empty. */
export const usePlannerPeriods = (enabled: boolean) =>
  useQuery({
    queryKey: ['planner-periods'],
    queryFn: () => apiFetch<PlannerPeriodsDto>('/api/planner/periods'),
    enabled,
  });

/**
 * A proposed plan for an empty period. Like Autofill's, it is the starting point of the manager's
 * edits, so it is asked for once and never again while the page is open.
 */
export const usePlanPreview = (period: PeriodDto | null) =>
  useQuery({
    queryKey: ['planner-preview', period],
    queryFn: () => postJson<PlannerPreviewDto>('/api/planner/preview', period),
    enabled: period !== null,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

/** For the date picker: the dates between two dates that have a shift still short of people. */
export const useOpenDays = (from: string, to: string) =>
  useQuery({
    queryKey: ['open-days', from, to],
    queryFn: () => apiFetch<OpenDaysDto>(`/api/schedule/open-days?from=${from}&to=${to}`),
    select: (data) => new Set(data.dates),
  });
