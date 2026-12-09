import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { privateApi } from '@libs/client/axiosIntercepotr';
import InterceptedProductPage from './page';

const mockRouter = { back: jest.fn() };
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: '42' }),
  useRouter: () => mockRouter
}));
let mockInView = false;
jest.mock('react-intersection-observer', () => ({
  useInView: () => ({ ref: jest.fn(), inView: mockInView })
}));
jest.mock('./_component/modalImage', () => () => null);
jest.mock('./_component/userInfo', () => () => null);

const firstComment = {
  id: 98,
  userId: 18,
  user: { name: '댓글 작성자', image: null },
  description: '하나뿐인 댓글입니다.',
  createdAt: '2026-11-26T10:00:00.000Z'
};

function renderModal(nextCursor: string | null = null, viewerId?: number) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } }
  });
  client.setQueryData(['product', 42], {
    ok: true,
    product: { id: 42, commentsCount: nextCursor ? 2 : 1, likesCount: 0 }
  });
  client.setQueryData(
    ['userInfo'],
    viewerId
      ? { ok: true, user: { id: viewerId, name: '로그인 사용자', image: null } }
      : null
  );
  const commentPage = {
    pages: [
      {
        ok: true,
        comments: [firstComment],
        nextCursor
      }
    ],
    pageParams: [0]
  };
  client.setQueryData(['getChats', 42], commentPage);

  render(
    <QueryClientProvider client={client}>
      <InterceptedProductPage />
    </QueryClientProvider>
  );
  return client;
}

test('a signed-out guest can open the sheet to read the only product comment', async () => {
  const user = userEvent.setup();
  renderModal();

  const open = await screen.findByRole('button', {
    name: '댓글 1개 모두 보기'
  });
  expect(open).toHaveAttribute('aria-expanded', 'false');
  await user.click(open);
  expect(open).toHaveAttribute('aria-expanded', 'true');
  const sheet = screen.getByRole('region', { name: '댓글' });
  expect(within(sheet).getByText('하나뿐인 댓글입니다.')).toBeVisible();
  expect(within(sheet).queryByRole('button', { name: '댓글 수정' })).toBeNull();
  expect(within(sheet).queryByRole('button', { name: '댓글 삭제' })).toBeNull();
  expect(within(sheet).queryByRole('button', { name: '댓글 신고' })).toBeNull();
});

test('an expired product comment session prompts for login and keeps the draft', async () => {
  const user = userEvent.setup();
  const post = jest.spyOn(privateApi, 'post').mockRejectedValue(
    Object.assign(new Error('Login required'), {
      isAxiosError: true,
      response: { status: 401 }
    })
  );
  const get = jest.spyOn(axios, 'get').mockResolvedValue({
    data: { ok: true, comments: [firstComment], nextCursor: null }
  });

  try {
    renderModal(null, 42);
    const draft = screen.getByRole('textbox', { name: '댓글 입력' });
    await user.type(draft, '전송할 댓글');
    await user.click(screen.getByRole('button', { name: '댓글 작성' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '로그인이 필요합니다.'
    );
    expect(draft).toHaveValue('전송할 댓글');
    expect(post).toHaveBeenCalledWith(
      '/api/chat/product/42',
      { description: '전송할 댓글' },
      { redirectOnAuthFailure: false }
    );
  } finally {
    post.mockRestore();
    get.mockRestore();
  }
});

test('an open sheet waits for a background refresh before requesting the encoded next cursor', async () => {
  const user = userEvent.setup();
  const cursor = '2026-11-26T10:00:00+09:00/98';
  const firstPage = { ok: true, comments: [firstComment], nextCursor: cursor };
  let finishRefresh!: (response: { data: typeof firstPage }) => void;
  const refresh = new Promise<{ data: typeof firstPage }>((resolve) => {
    finishRefresh = resolve;
  });
  const get = jest
    .spyOn(axios, 'get')
    .mockReturnValueOnce(refresh)
    .mockResolvedValueOnce({
      data: {
        ok: true,
        comments: [
          { ...firstComment, id: 97, description: '이전 댓글입니다.' }
        ],
        nextCursor: null
      }
    });

  try {
    mockInView = true;
    const client = renderModal(cursor);
    act(() => {
      void client.invalidateQueries({ queryKey: ['getChats', 42] });
    });
    await user.click(
      screen.getByRole('button', { name: '댓글 2개 모두 보기' })
    );
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenNthCalledWith(
      1,
      '/api/chat/product/42?comment=0',
      expect.anything()
    );
    expect(get.mock.calls[0][1]?.signal?.aborted).toBe(false);

    finishRefresh({ data: firstPage });
    expect(await screen.findByText('이전 댓글입니다.')).toBeVisible();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(get).toHaveBeenNthCalledWith(
      2,
      '/api/chat/product/42?comment=2026-11-26T10%3A00%3A00%2B09%3A00%2F98',
      expect.anything()
    );
  } finally {
    mockInView = false;
    get.mockRestore();
  }
});
