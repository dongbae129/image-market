import { fireEvent, render, screen } from '@testing-library/react';
import { privateApi } from '@libs/client/axiosIntercepotr';
import ReportButton from './ReportButton';

jest.mock('@libs/client/axiosIntercepotr', () => ({
  privateApi: { post: jest.fn() }
}));

beforeEach(() => jest.resetAllMocks());

test('sends the target and optional reason once the reporter submits', async () => {
  jest.mocked(privateApi.post).mockResolvedValue({ data: { reportId: 18 } });
  render(
    <ReportButton targetType="BOARD_COMMENT" targetId={42} targetVersion={2} />
  );
  fireEvent.click(screen.getByRole('button', { name: '신고' }));
  fireEvent.change(screen.getByRole('combobox', { name: '신고 유형' }), {
    target: { value: 'SPAM_OR_FRAUD' }
  });
  fireEvent.change(screen.getByRole('textbox', { name: '신고 사유 (선택)' }), {
    target: { value: '  반복 홍보 댓글  ' }
  });
  fireEvent.click(screen.getByRole('button', { name: '신고 제출' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    '신고가 접수되었습니다.'
  );
  expect(privateApi.post).toHaveBeenCalledWith('/api/moderation/reports', {
    targetType: 'BOARD_COMMENT',
    targetId: 42,
    targetVersion: 2,
    category: 'SPAM_OR_FRAUD',
    reason: '반복 홍보 댓글'
  });
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

test('recognizes a duplicate report without offering another submission', async () => {
  jest.mocked(privateApi.post).mockRejectedValue({
    isAxiosError: true,
    response: { data: { error: 'ALREADY_REPORTED' } }
  });
  render(<ReportButton targetType="PRODUCT" targetId={42} />);
  fireEvent.click(screen.getByRole('button', { name: '신고' }));
  fireEvent.click(screen.getByRole('button', { name: '신고 제출' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    '이미 신고한 항목입니다.'
  );
  expect(
    screen.queryByRole('button', { name: '신고 제출' })
  ).not.toBeInTheDocument();
});
