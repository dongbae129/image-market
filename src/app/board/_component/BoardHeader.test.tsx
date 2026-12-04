import { render, screen } from '@testing-library/react';
import BoardHeader from './BoardHeader';
import { useCurrentUser } from '@libs/client/useCurrentUser';

jest.mock('next/navigation', () => ({ usePathname: () => '/' }));
jest.mock('@components/themeToggle', () => ({
  __esModule: true,
  default: () => null
}));
jest.mock('@libs/client/useCurrentUser', () => ({
  useCurrentUser: jest.fn()
}));

const currentUser = jest.mocked(useCurrentUser);

test('does not offer a sign-in link while the current session is being checked', () => {
  currentUser.mockReturnValue({ isPending: true } as ReturnType<
    typeof useCurrentUser
  >);
  render(<BoardHeader />);
  expect(
    screen.getByRole('status', { name: '계정 확인 중' })
  ).toBeInTheDocument();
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
