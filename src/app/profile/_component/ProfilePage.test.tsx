import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { privateApi } from '@libs/client/axiosIntercepotr';
import {
  getBoardsServer,
  profileBoardsKey
} from '@app/board/_lib/getBoardsServer';
import { useProfileUser } from '@app/profile/_lib/useProfileUser';
import ProfilePage from './ProfilePage';

jest.mock('./UserInfo', () => () => null);
jest.mock('@libs/client/axiosIntercepotr', () => ({
  privateApi: { get: jest.fn(async () => ({ data: [] })), delete: jest.fn() }
}));
jest.mock(
  './UserMasnoryProducts',
  () =>
    function ProductFeed() {
      return <p>상품 목록</p>;
    }
);
jest.mock('@app/board/_lib/getBoardsServer', () => ({
  ...jest.requireActual('@app/board/_lib/getBoardsServer'),
  getBoardsServer: jest.fn()
}));
jest.mock('@app/profile/_lib/useProfileUser', () => ({
  useProfileUser: jest.fn()
}));

beforeEach(() => {
  jest.mocked(useProfileUser).mockReturnValue({
    data: { ok: false }
  } as ReturnType<typeof useProfileUser>);
});

function renderProfile(boardPage?: number, client = new QueryClient()) {
  render(
    <QueryClientProvider client={client}>
      <ProfilePage name="17" ssrItemCount={0} boardPage={boardPage} />
    </QueryClientProvider>
  );
}

const boardMeta = (page: number, totalPages: number) => ({
  page,
  totalPages,
  limit: 7,
  totalItems: totalPages * 7,
  hasNext: page < totalPages,
  hasPrev: page > 1
});

test('shows the existing product feed by default and links to the board tab', () => {
  renderProfile();
  expect(screen.queryByText('업로드 관리')).not.toBeInTheDocument();
  expect(screen.getByText('상품 목록')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '상품' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(screen.getByRole('link', { name: '게시판' })).toHaveAttribute(
    'href',
    '?tab=boards'
  );
  expect(getBoardsServer).not.toHaveBeenCalled();
});

test('renders the prefetched board page immediately without requesting it again', () => {
  const client = new QueryClient();
  client.setQueryData(profileBoardsKey('17', 2), {
    boards: [],
    meta: boardMeta(2, 3)
  });

  renderProfile(2, client);

  expect(screen.getByText('표시할 게시글이 없습니다.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '다음' })).toHaveAttribute(
    'href',
    '?tab=boards&page=3'
  );
  expect(getBoardsServer).not.toHaveBeenCalled();
});

test('uses the profile author and preserves the board tab in pagination', async () => {
  jest.mocked(getBoardsServer).mockResolvedValue({
    boards: [
      {
        id: 42,
        title: '작성한 게시글',
        description: '',
        category: '자유수다',
        createdAt: new Date().toISOString(),
        user: { name: null },
        images: [],
        viewCount: 0,
        commentCount: 0,
        likeCount: 0
      }
    ],
    meta: boardMeta(2, 3)
  });
  renderProfile(2);
  expect(
    await screen.findByRole('link', { name: '작성한 게시글' })
  ).toHaveAttribute('href', '/board/42');
  expect(screen.getByRole('link', { name: '다음' })).toHaveAttribute(
    'href',
    '?tab=boards&page=3'
  );
  expect(getBoardsServer).toHaveBeenCalledWith(2, '17');
  expect(screen.queryByText('상품 목록')).not.toBeInTheDocument();
});

test('can return to an existing board page after the requested page disappears', async () => {
  jest.mocked(getBoardsServer).mockResolvedValue({
    boards: [],
    meta: boardMeta(2, 1)
  });
  renderProfile(2);
  expect(
    await screen.findByRole('link', { name: '마지막 페이지로 이동' })
  ).toHaveAttribute('href', '?tab=boards&page=1');
});

test.each([17, 18, null])(
  'shows the board settings link only to the profile owner (viewer %s)',
  async (viewerId) => {
    jest.mocked(useProfileUser).mockReturnValue({
      data: {
        ok: true,
        user: {
          id: 17,
          name: null,
          image: null,
          followed: 0,
          following: 0,
          ...(viewerId === 17 && { email: 'owner@example.test' })
        }
      }
    } as ReturnType<typeof useProfileUser>);
    jest.mocked(getBoardsServer).mockResolvedValue({
      boards: [
        {
          id: 42,
          title: '작성한 게시글',
          description: '',
          category: '자유수다',
          createdAt: new Date().toISOString(),
          user: { name: '작성자' },
          images: [],
          viewCount: 0,
          commentCount: 0,
          likeCount: 0
        }
      ],
      meta: boardMeta(1, 1)
    });

    renderProfile(1);
    const post = await screen.findByRole('link', { name: '작성한 게시글' });
    const settings = screen.queryByRole('link', { name: '작성한 게시글 설정' });
    expect(post).toHaveAttribute('href', '/board/42');
    if (viewerId === 17) {
      expect(settings).toHaveAttribute('href', '/board/42/setting');
      expect(post).not.toContainElement(settings);
    } else {
      expect(settings).not.toBeInTheDocument();
    }
  }
);
test('owner filters failed and processing uploads and can replace the right attachments', async () => {
  jest.mocked(useProfileUser).mockReturnValue({
    data: { ok: true, user: { id: 17, email: 'owner@example.test' } }
  } as ReturnType<typeof useProfileUser>);
  const client = new QueryClient();
  client.setQueryData(
    ['profileUploads', '17'],
    [
      {
        type: 'product',
        id: 4,
        title: '일몰',
        failed: 1,
        processing: 0,
        total: 1
      },
      {
        type: 'board',
        id: 8,
        title: '여행기',
        failed: 1,
        processing: 1,
        total: 3
      },
      {
        type: 'product',
        id: 9,
        title: '바다',
        failed: 0,
        processing: 1,
        total: 1
      }
    ]
  );
  render(
    <QueryClientProvider client={client}>
      <ProfilePage name="17" ssrItemCount={0} uploadsTab />
    </QueryClientProvider>
  );
  expect(screen.getByRole('link', { name: /업로드 관리/ })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(
    screen.getByRole('link', { name: '일몰 다시 올리기' })
  ).toHaveAttribute('href', '/product/4/setting');
  expect(
    screen.getByRole('link', { name: '여행기 이미지 교체' })
  ).toHaveAttribute('href', '/board/8/setting');
  fireEvent.click(screen.getByRole('button', { name: /실패 2/ }));
  expect(screen.queryByText('바다')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /처리 중 2/ }));
  expect(screen.queryByText('일몰')).not.toBeInTheDocument();
  expect(screen.getByText('여행기')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /전체 3/ }));
  fireEvent.click(screen.getByRole('button', { name: '일몰 삭제' }));
  expect(privateApi.delete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '삭제 확인' }));
  await waitFor(() =>
    expect(screen.queryByText('일몰')).not.toBeInTheDocument()
  );
  expect(privateApi.delete).toHaveBeenCalledWith(
    '/api/user/17/uploads?productId=4'
  );
  expect(screen.getByText('여행기')).toBeInTheDocument();
});
