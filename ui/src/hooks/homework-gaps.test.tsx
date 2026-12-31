import { act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { server } from '../test/msw/server';
import { renderHookWithProviders } from '../test/render-hook-with-providers';

import {
  homeworkAssignmentsKeyRoot,
  homeworkKeys,
  useDeleteHomework,
  useHomeworkSectionOverrides,
  useHomeworkSubmissionFile,
  useSetHomeworkSectionOverrides,
  useUpdateHomework,
} from './homework';
import { lessonDeliveryKeys, useRemoveLessonDelivery } from './study-plans';
import { syllabusTopicKeys, useCommitSyllabusUpload, useValidateSyllabusUpload } from './syllabus';

const opts = { tenantId: 'tenant-1' };
const settings = { overrides: { defaultDueDays: 3 }, effective: { defaultDueDays: 3 } };

afterEach(() => vi.restoreAllMocks());

describe('homework gap hooks', () => {
  it('patches a homework and marks its detail stale', async () => {
    let body: unknown;
    server.use(
      http.patch('/api/v1/homework/h1', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ id: 'h1' });
      }),
    );
    const { result, queryClient } = renderHookWithProviders(() => useUpdateHomework(), opts);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await act(() => result.current.mutateAsync({ id: 'h1', input: { title: 'New' } }));
    expect(body).toEqual({ title: 'New' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: homeworkKeys.detail('h1') });
  });

  it('deletes a homework and drops its detail', async () => {
    server.use(http.delete('/api/v1/homework/h1', () => HttpResponse.json({ deleted: true })));
    const { result, queryClient } = renderHookWithProviders(() => useDeleteHomework(), opts);
    const remove = vi.spyOn(queryClient, 'removeQueries');
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await act(() => result.current.mutateAsync('h1'));
    expect(remove).toHaveBeenCalledWith({ queryKey: homeworkKeys.detail('h1') });
    expect(remove).toHaveBeenCalledWith({ queryKey: [...homeworkAssignmentsKeyRoot, 'h1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [...homeworkKeys.all, 'analytics'] });
  });

  it('reads a section override', async () => {
    server.use(
      http.get('/api/v1/homework/sections/s1/overrides', () => HttpResponse.json(settings)),
    );
    const { result } = renderHookWithProviders(() => useHomeworkSectionOverrides('s1'), opts);
    await waitFor(() => expect(result.current.data).toEqual(settings));
  });

  it('puts the whole override object', async () => {
    let body: unknown;
    server.use(
      http.put('/api/v1/homework/sections/s1/overrides', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(settings);
      }),
    );
    const { result } = renderHookWithProviders(() => useSetHomeworkSectionOverrides(), opts);
    await act(() => result.current.mutateAsync({ sectionId: 's1', input: { defaultDueDays: 3 } }));
    expect(body).toEqual({ defaultDueDays: 3 });
  });

  it('turns a submission file into an object URL and revokes it on unmount', async () => {
    server.use(
      http.get('/api/v1/homework-submissions/sub1/files/0', () =>
        HttpResponse.arrayBuffer(new ArrayBuffer(4), {
          headers: { 'Content-Type': 'image/jpeg' },
        }),
      ),
    );
    URL.createObjectURL = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    URL.revokeObjectURL = revoke;
    const { result, unmount } = renderHookWithProviders(
      () => useHomeworkSubmissionFile('sub1', 0),
      opts,
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.url).toBe('blob:x');
    unmount();
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });

  it('removes a lesson delivery and refreshes deliveries', async () => {
    server.use(
      http.delete('/api/v1/lesson-deliveries/d1', () => new HttpResponse(null, { status: 204 })),
    );
    const { result, queryClient } = renderHookWithProviders(() => useRemoveLessonDelivery(), opts);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await act(() => result.current.mutateAsync('d1'));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: lessonDeliveryKeys.all });
  });

  it('maps a syllabus upload validation into a preview', async () => {
    server.use(
      http.post('/api/v1/syllabus-topics/bulk/validate', () =>
        HttpResponse.json({
          staging_id: 's',
          expires_at: 'x',
          rows_to_create: 2,
          preview: [],
          errors: [],
          hard_error_count: 0,
        }),
      ),
    );
    const { result } = renderHookWithProviders(() => useValidateSyllabusUpload(), opts);
    let preview: unknown;
    await act(async () => {
      preview = await result.current.mutateAsync({ file: new File(['a'], 'a.csv') });
    });
    expect(preview).toMatchObject({ staging_id: 's', summary: { rows_to_create: 2 } });
  });

  it('commits a syllabus upload and refreshes topics', async () => {
    let body: unknown;
    server.use(
      http.post('/api/v1/syllabus-topics/bulk/commit', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ total_rows: 1, success_count: 1, created_topic_ids: ['t'] });
      }),
    );
    const { result, queryClient } = renderHookWithProviders(() => useCommitSyllabusUpload(), opts);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await act(() => result.current.mutateAsync('s'));
    expect(body).toEqual({ staging_id: 's' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: syllabusTopicKeys.lists() });
  });
});
