import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import {
  getBoardsServer,
  profileBoardsKey
} from '@app/board/_lib/getBoardsServer';
import { useProfileUser } from '@app/profile/_lib/useProfileUser';
import ProfilePage from './ProfilePage';

jest.mock('./UserInfo', () => () => null);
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
