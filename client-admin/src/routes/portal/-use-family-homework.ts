/**
 * [8.10.7.5.10] The family homework list (`GET /students/:id/homework`, 4-14):
 * the server checks the guardian link, so only a linked child resolves. Shared
 * by the portal homework page and the portal homework card.
 */
import { apiClient } from '@biddaloy/ui/api';
import type { components } from '@biddaloy/ui/api';
import { shouldRetryQuery } from '@biddaloy/ui/hooks';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export type FamilyHomeworkList = components['schemas']['FamilyHomeworkListDto'];

export function familyHomeworkQueryOptions(studentId: string | undefined) {
  return queryOptions({
    queryKey: ['students', studentId, 'homework'] as const,
    queryFn: async ({ signal }) =>
      (await apiClient.get<FamilyHomeworkList>(`/students/${studentId}/homework`, { signal })).data,
    enabled: studentId !== undefined,
    retry: shouldRetryQuery,
  });
}

export function useFamilyHomework(studentId: string | undefined) {
  return useQuery(familyHomeworkQueryOptions(studentId));
}

/** `POST /homework-assignments/:id/submissions`: replaces whatever was sent before (D1). */
export function useSendHomework(studentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: async ({ assignmentId, files }: { assignmentId: string; files: File[] }) => {
      const form = new FormData();
      form.append('student_id', studentId);
      for (const file of files) form.append('files', file);
      await apiClient.post(`/homework-assignments/${assignmentId}/submissions`, form);
    },
    // Also on error: a 409 means the card is out of date.
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: familyHomeworkQueryOptions(studentId).queryKey,
      }),
  });
}
