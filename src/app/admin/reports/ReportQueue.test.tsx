import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { privateApi } from '@libs/client/axiosIntercepotr';
import type { ModerationReportView } from '@libs/moderationTypes';
import ReportQueue from './ReportQueue';

jest.mock('@libs/client/axiosIntercepotr', () => ({
  privateApi: { get: jest.fn(), patch: jest.fn() }
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() })
}));
const pending: ModerationReportView = {
  id: 18,
  targetType: 'BOARD_COMMENT',
  targetId: 42,
  reporterId: 10,
  reason: '스팸',
  status: 'PENDING',
  createdAt: '2026-12-07T08:00:00.000Z',
  resolvedAt: null,
  resolvedById: null,
  outcome: null,
  snapshotTitle: null,
  snapshotText: '검토해야 하는 댓글',
  target: {
    exists: true,
    hidden: false,
    authorDeleted: false,
    parentId: 11,
    canRestore: false
  }
};

function renderQueue(report: ModerationReportView) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ReportQueue
        reports={[report]}
        id={report.id}
        filters={{ status: report.status, beforeId: null }}
        nextCursor={null}
      />
    </QueryClientProvider>
  );
}

beforeEach(() => jest.resetAllMocks());

test('submits a hide decision for the selected pending report', async () => {
  jest.mocked(privateApi.patch).mockResolvedValue({ data: {} });
  renderQueue(pending);
  fireEvent.change(await screen.findByRole('textbox', { name: /검토 사유/ }), {
    target: { value: '검토 완료' }
  });
  fireEvent.click(await screen.findByRole('button', { name: '숨김 확정' }));
  await waitFor(() =>
    expect(privateApi.patch).toHaveBeenCalledWith(
      '/api/moderation/reports/18',
      { action: 'HIDE', reason: '검토 완료' }
    )
  );
});

test('cannot offer restoration for a comment already deleted by the author', async () => {
  renderQueue({
    ...pending,
    status: 'RESOLVED',
    outcome: 'HIDE',
    snapshotText: null,
    target: { ...pending.target, hidden: true, authorDeleted: true }
  });
  expect(await screen.findByText('삭제된 항목')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '공개 복구' })
  ).not.toBeInTheDocument();
});

test('offers restoration only on the report that still owns the hide decision', async () => {
  const resolved = { ...pending, status: 'RESOLVED', outcome: 'HIDE' } as const;
  const reports = [
    { ...resolved, target: { ...pending.target, hidden: true } },
    {
      ...resolved,
      id: 19,
      target: { ...pending.target, hidden: true, canRestore: true }
    }
  ];
  jest.mocked(privateApi.patch).mockResolvedValue({ data: {} });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReportQueue
        reports={reports}
        id={19}
        filters={{ status: 'RESOLVED', beforeId: null }}
        nextCursor={null}
      />
    </QueryClientProvider>
  );
  const [reason] = await screen.findAllByRole('textbox', { name: /검토 사유/ });
  fireEvent.change(reason, { target: { value: '복구 사유' } });
  fireEvent.click(await screen.findByRole('button', { name: '공개 복구' }));
  await waitFor(() =>
    expect(privateApi.patch).toHaveBeenCalledWith(
      '/api/moderation/reports/19',
      {
        action: 'RESTORE',
        reason: '복구 사유'
      }
    )
  );
});

test('keeps the report text out of the initial detail and preserves filters in links', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReportQueue
        reports={[pending]}
        id={null}
        filters={{
          status: 'PENDING',
          priority: 'urgent',
          target: 'BOARD_COMMENT',
          beforeId: 25
        }}
        nextCursor={18}
      />
    </QueryClientProvider>
  );
  expect(screen.queryByText(/검토해야 하는 댓글/)).toBeNull();
  expect(screen.getByRole('link', { name: /게시글 댓글/ })).toHaveAttribute(
    'href',
    '/admin/reports?status=PENDING&priority=urgent&target=BOARD_COMMENT&beforeId=25&id=18'
  );
  expect(screen.getByRole('link', { name: /다음 페이지/ })).toHaveAttribute(
    'href',
    '/admin/reports?status=PENDING&priority=urgent&target=BOARD_COMMENT&beforeId=18'
  );
});
