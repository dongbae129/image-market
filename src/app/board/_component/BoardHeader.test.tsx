import { fireEvent, render, screen } from '@testing-library/react';
import BoardHeader from './BoardHeader';
import { useCurrentUser } from '@libs/client/useCurrentUser';

const mockPush = jest.fn();
let mockPathname = '/';
let mockSearchParams = new URLSearchParams();
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ push: mockPush })
}));
jest.mock('@components/themeToggle', () => ({
  __esModule: true,
  default: () => null
}));
jest.mock('@libs/client/useCurrentUser', () => ({
  useCurrentUser: jest.fn()
}));

const currentUser = jest.mocked(useCurrentUser);

beforeEach(() => {
  mockPathname = '/';
  mockSearchParams = new URLSearchParams();
  mockPush.mockClear();
});

test('does not offer a sign-in link while the current session is being checked', () => {
  currentUser.mockReturnValue({ isPending: true } as ReturnType<
    typeof useCurrentUser
  >);
  render(<BoardHeader />);
  const status = screen.getByRole('status', { name: '계정 확인 중' });
  expect(status).toBeInTheDocument();
  expect(status.querySelector('img')).toBeNull();
  expect(
    screen.queryByRole('link', { name: '로그인' })
  ).not.toBeInTheDocument();
});

test('links the avatar to the signed-in user and uses their current profile photo', () => {
  const photo = 'https://example.test/profile/256x/avatar.webp';
  currentUser.mockReturnValue({
    data: { ok: true, user: { id: 17, image: photo } }
  } as ReturnType<typeof useCurrentUser>);
  render(<BoardHeader />);
  const link = screen.getByRole('link', { name: '내 프로필' });
  expect(link).toHaveAttribute('href', '/profile/17');
  expect(link.querySelector('img')).toHaveAttribute('src', photo);
});

test('shows the shared default avatar and the sign-in link to a guest', () => {
  currentUser.mockReturnValue({ data: null } as ReturnType<
    typeof useCurrentUser
  >);
  render(<BoardHeader />);
  const link = screen.getByRole('link', { name: '로그인' });
  expect(link).toHaveAttribute('href', '/signin');
  expect(link.querySelector('img')).toHaveAttribute(
    'src',
    '/localimages/default-avatar.svg'
  );
});

test('uses the server avatar until the client cache records a photo change or logout', () => {
  const initialUser = { id: 17, image: '/server-avatar.webp' };
  currentUser.mockReturnValue({ isPending: true } as ReturnType<
    typeof useCurrentUser
  >);
  const { rerender } = render(<BoardHeader initialUser={initialUser} />);
  const avatar = () =>
    screen.getByRole('link', { name: '내 프로필' }).querySelector('img');
  expect(avatar()).toHaveAttribute('src', '/server-avatar.webp');

  currentUser.mockReturnValue({
    data: { ok: true, user: { id: 17, image: '/updated-avatar.webp' } }
  } as ReturnType<typeof useCurrentUser>);
  rerender(<BoardHeader initialUser={initialUser} />);
  expect(avatar()).toHaveAttribute('src', '/updated-avatar.webp');

  currentUser.mockReturnValue({ data: null } as ReturnType<
    typeof useCurrentUser
  >);
  rerender(<BoardHeader initialUser={initialUser} />);
  expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute(
    'href',
    '/signin'
  );
});

test('keeps purchases and report management out of the shared header', () => {
  currentUser.mockReturnValue({
    data: { ok: true, canModerate: true, user: { id: 17, image: null } }
  } as ReturnType<typeof useCurrentUser>);
  render(<BoardHeader />);
  expect(
    screen.queryByRole('link', { name: '구매 내역' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: '신고 관리' })
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: '댓글 신고 내역' })
  ).toBeInTheDocument();
});

test('submits the Feen search without changing literal plus and ampersand characters', () => {
  currentUser.mockReturnValue({ data: null } as ReturnType<
    typeof useCurrentUser
  >);
  render(<BoardHeader />);
  fireEvent.change(screen.getByRole('textbox', { name: '검색어' }), {
    target: { value: '  C++ & Blender  ' }
  });
  fireEvent.submit(screen.getByRole('search'));
  const url = new URL(mockPush.mock.calls[0][0], 'https://example.test');
  expect(url.pathname).toBe('/product');
  expect(url.searchParams.get('search')).toBe('C++ & Blender');
});

test('starts a new board search on page one and keeps the current category', () => {
  mockPathname = '/board';
  mockSearchParams = new URLSearchParams({
    search: '조명',
    category: 'feedback',
    page: '3'
  });
  currentUser.mockReturnValue({ data: null } as ReturnType<
    typeof useCurrentUser
  >);
  render(<BoardHeader />);
  const input = screen.getByRole('textbox', { name: '검색어' });
  expect(input).toHaveValue('조명');
  expect(
    screen.getByRole('button', { name: '검색 대상: 게시판' })
  ).toBeInTheDocument();
  fireEvent.change(input, { target: { value: '블렌더' } });
  fireEvent.click(screen.getByRole('button', { name: '검색' }));
  const url = new URL(mockPush.mock.calls[0][0], 'https://example.test');
  expect(url.pathname).toBe('/board');
  expect(url.searchParams.get('search')).toBe('블렌더');
  expect(url.searchParams.get('category')).toBe('feedback');
  expect(url.searchParams.has('page')).toBe(false);
});
