import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  AssignmentDto,
  CreateAbsenceResult,
  EmployeeDto,
  LocationDto,
  ScheduleDto,
  ShiftDto,
  SuggestionDto,
  UserDto,
} from '@shared/dto';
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

export const useSchedule = (from: string, to: string) =>
  useQuery({
    queryKey: ['schedule', from, to],
    queryFn: () => apiFetch<ScheduleDto>(`/api/schedule?from=${from}&to=${to}`),
  });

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

/** Any change can alter the calendar, who is available, and what an absence would free. */
const refresh = (client: QueryClient) =>
  Promise.all(
    ['schedule', 'suggestions', 'absence-preview'].map((key) => client.invalidateQueries({ queryKey: [key] })),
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

export const useDeleteAbsence = () =>
  useChange((absenceId: number) => apiFetch<void>(`/api/absences/${absenceId}`, { method: 'DELETE' }));
