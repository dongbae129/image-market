import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { privateApi } from '@libs/client/axiosIntercepotr';
import type { PublicComment } from '@libs/client/comments';
import axios from 'axios';
import BoardDetailPage from './_component/BoardDetailPage';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() })
}));
// Next substitutes its configured CDN loader at build time.
jest.mock('next/dist/shared/lib/image-loader', () =>
  jest.requireActual('@app/product/[id]/_lib/llTest')
);
jest.mock('react-intersection-observer', () => ({
  useInView: () => ({ ref: jest.fn(), inView: false })
}));

const createdAt = '2026-11-26T10:00:00.000Z';
const boardComment = {
  id: 1,
  description: '기존 댓글 내용',
  createdAt,
  userId: 30,
  user: { name: '댓글 작성자', image: null }
};

function renderBoard(
  viewerId: number,
  imageStatuses: string[],
  comment: PublicComment = boardComment
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } }
  });
  queryClient.setQueryData(['board-detail', '15'], {
    ok: true,
    board: {
      id: 15,
      title: '게시글 제목',
      description: '<p>게시글 본문</p>',
      category: 'free',
      createdAt,
      viewCount: 0,
      likeCount: 0,
      commentCount: 1,
      userId: 20,
      user: { id: 20, name: '작성자', image: null, deletionStatus: 'ACTIVE' },
      boardChat: [{ id: 1 }],
      boardHit: null,
      boardTag: null,
      images: imageStatuses.map((status, index) => ({
        id: index + 101,
        image: `photo-${index + 1}.jpg`,
        dominantColor: null,
        status
      }))
    }
  });
  queryClient.setQueryData(['userInfo'], { ok: true, user: { id: viewerId } });
  queryClient.setQueryData(['board-comments', '15'], {
    pages: [
      {
        ok: true,
        comments: [comment],
        nextCursor: null
      }
    ],
    pageParams: [0]
  });

  render(
    <QueryClientProvider client={queryClient}>
      <BoardDetailPage boardId="15" />
    </QueryClientProvider>
  );
  return queryClient;
}

test('board author cannot manage a comment written by someone else', () => {
  renderBoard(20, []);

  expect(screen.queryByRole('button', { name: '댓글 수정' })).toBeNull();
  expect(screen.queryByRole('button', { name: '댓글 삭제' })).toBeNull();
  expect(screen.getByRole('button', { name: '댓글 신고' })).toBeVisible();
});

test('a signed-in reader can report a public comment with an anonymized author', () => {
  renderBoard(20, [], {
    ...boardComment,
    userId: null,
    user: { name: '[deleted] 사용자', image: null }
  });

  expect(screen.getByRole('button', { name: '댓글 신고' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '댓글 수정' })).toBeNull();
  expect(screen.queryByRole('button', { name: '댓글 삭제' })).toBeNull();
});

test('failed edits keep the draft and a successful retry updates the board comment', async () => {
  const user = userEvent.setup();
  const patch = jest.spyOn(privateApi, 'patch');
  patch.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({
    data: { ok: true }
  });
  const get = jest.spyOn(axios, 'get').mockResolvedValue({
    data: {
      ok: true,
      comments: [{ ...boardComment, description: '수정한 댓글' }],
      nextCursor: null
    }
  });
  renderBoard(30, []);

  try {
    expect(screen.queryByRole('button', { name: '댓글 신고' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '댓글 수정' }));
    const textbox = screen.getByRole('textbox', { name: '댓글 수정 내용' });
    expect(textbox).toHaveValue('기존 댓글 내용');
    await user.clear(textbox);
    await user.type(textbox, '수정한 댓글');
    await user.click(screen.getByRole('button', { name: '수정 저장' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(textbox).toHaveValue('수정한 댓글');
    await user.click(screen.getByRole('button', { name: '수정 저장' }));

    expect(await screen.findByText('수정한 댓글')).toBeVisible();
    expect(patch).toHaveBeenLastCalledWith(
      '/api/chat/board/15/1',
      { description: '수정한 댓글' },
      expect.anything()
    );
  } finally {
    patch.mockRestore();
    get.mockRestore();
  }
});

test('confirmed board comment deletion updates the count without recording another view', async () => {
  const user = userEvent.setup();
  const remove = jest
    .spyOn(privateApi, 'delete')
    .mockResolvedValue({ data: { ok: true, commentCount: 0 } });
  const get = jest.spyOn(axios, 'get').mockResolvedValue({
    data: { ok: true, comments: [], nextCursor: null }
  });
  const client = renderBoard(30, []);

  try {
    await user.click(screen.getByRole('button', { name: '댓글 삭제' }));
    expect(remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '삭제 취소' }));
    expect(screen.getByText('기존 댓글 내용')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '댓글 삭제' }));
    await user.click(screen.getByRole('button', { name: '삭제 확인' }));

    expect(
      await screen.findByRole('heading', { name: '댓글 0개' })
    ).toBeVisible();
    expect(screen.queryByText('기존 댓글 내용')).toBeNull();
    expect(remove).toHaveBeenCalledWith(
      '/api/chat/board/15/1',
      expect.anything()
    );
    expect(client.getQueryState(['board-detail', '15'])?.isInvalidated).toBe(
      true
    );
    expect(client.getQueryState(['board-detail', '15'])?.fetchStatus).toBe(
      'idle'
    );
    expect(get).toHaveBeenCalledWith(
      '/api/chat/board/15?comment=0',
      expect.anything()
    );
    expect(get).not.toHaveBeenCalledWith('/api/board/15', expect.anything());
  } finally {
    remove.mockRestore();
    get.mockRestore();
  }
});

test('a backend failure gives the author a static replacement slot alongside loading and usable images', async () => {
  renderBoard(20, ['READY', 'FAILED', 'PROCESSING']);

  expect(screen.getByText('게시글 본문')).toBeVisible();
  expect(screen.getByText('기존 댓글 내용')).toBeVisible();
  const readyImage = screen.getByRole('img', { name: '게시글 사진 1' });
  fireEvent.load(readyImage);
  await waitFor(() => expect(readyImage).toHaveClass('opacity-100'));
  const replace = screen.getByRole('link', {
    name: /게시글 사진 2.*이미지 교체/
  });
  expect(replace).toHaveAttribute('href', '/board/15/setting');
  expect(replace.closest('button')).toBeNull();
  const failedSlot = screen.getByRole('group', { name: '게시글 사진 2' });
  expect(failedSlot.querySelector('.animate-pulse, .animate-spin')).toBeNull();
  expect(
    screen.getByRole('status', { name: '게시글 사진 3 처리 중' })
  ).toBeVisible();
});

test('a reader has no replacement action for a backend failure', () => {
  renderBoard(21, ['FAILED']);

  expect(
    screen.getByRole('group', { name: '게시글 사진 1' })
  ).toHaveTextContent('이미지 처리 실패');
  expect(
    screen.queryByRole('link', { name: /이미지 교체/ })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /다시 불러오기/ })
  ).not.toBeInTheDocument();
});

test('retrying a thumbnail requests the same attachment with a fresh URL and leaves neighboring images intact', async () => {
  const user = userEvent.setup();
  renderBoard(21, ['READY', 'READY']);

  const thumbnail = screen.getByRole('img', { name: '게시글 사진 1' });
  const originalSrc = new URL((thumbnail as HTMLImageElement).src);
  const originalSrcSet = thumbnail.getAttribute('srcset');
  const neighbor = screen.getByRole('img', { name: '게시글 사진 2' });
  const neighborSrc = neighbor.getAttribute('src');
  fireEvent.error(thumbnail);

  const retry = screen.getByRole('button', {
    name: /게시글 사진 1.*다시 불러오기/
  });
  expect(retry.parentElement?.closest('button')).toBeNull();
  await user.click(retry);

  const retriedImage = screen.getByRole('img', {
    name: '게시글 사진 1'
  }) as HTMLImageElement;
  const retrySrc = new URL(retriedImage.src);
  expect(retrySrc.pathname).toBe(originalSrc.pathname);
  expect(retrySrc.href).not.toBe(originalSrc.href);
  expect(retriedImage.getAttribute('srcset')).not.toBe(originalSrcSet);
  expect(neighbor).toHaveAttribute('src', neighborSrc);
  expect(
    screen.queryByRole('button', { name: '닫기' })
  ).not.toBeInTheDocument();
  fireEvent.load(retriedImage);
  await waitFor(() => expect(retriedImage).toHaveClass('opacity-100'));
});

test('gallery navigation moves among ready images across a failed slot', async () => {
  const user = userEvent.setup();
  renderBoard(20, ['READY', 'FAILED', 'READY']);

  await user.click(screen.getByRole('button', { name: '게시글 사진 1' }));
  expect(screen.getByText('1 / 2')).toBeVisible();
  await user.keyboard('{ArrowRight}');
  expect(screen.getByText('2 / 2')).toBeVisible();
  expect(screen.getAllByRole('img', { name: '게시글 사진 3' })).toHaveLength(2);
  await user.keyboard('{Escape}');
  expect(
    screen.queryByRole('button', { name: '닫기' })
  ).not.toBeInTheDocument();
});

test('retrying a full-size image keeps the gallery open on the same attachment', async () => {
  const user = userEvent.setup();
  renderBoard(21, ['READY']);

  await user.click(screen.getByRole('button', { name: '게시글 사진 1' }));
  const image = screen.getAllByRole('img', {
    name: '게시글 사진 1'
  })[1] as HTMLImageElement;
  const originalSrc = new URL(image.src);
  fireEvent.error(image);
  await user.click(
    screen.getByRole('button', { name: /게시글 사진 1.*다시 불러오기/ })
  );

  expect(screen.getByRole('button', { name: '닫기' })).toBeVisible();
  const retriedImage = screen.getAllByRole('img', {
    name: '게시글 사진 1'
  })[1] as HTMLImageElement;
  const retrySrc = new URL(retriedImage.src);
  expect(retrySrc.pathname).toBe('/736x/photo-1.jpg');
  expect(retrySrc.href).not.toBe(originalSrc.href);
  fireEvent.load(retriedImage);
  expect(retriedImage).toHaveClass('opacity-100');
});
