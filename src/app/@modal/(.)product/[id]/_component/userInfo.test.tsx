import { render, screen } from '@testing-library/react';
import UserInfo from './userInfo';
import { useFeedDetail } from '../_lib/useFeedQuery';
import { useCurrentUser } from '@libs/client/useCurrentUser';

jest.mock('../_lib/useFeedQuery', () => ({ useFeedDetail: jest.fn() }));
jest.mock('@libs/client/useCurrentUser', () => ({ useCurrentUser: jest.fn() }));

beforeEach(() => {
  jest.mocked(useFeedDetail).mockReturnValue({
    data: {
      product: { user: { id: 17, name: '작품 작성자', image: null } }
    }
  } as ReturnType<typeof useFeedDetail>);
  jest
    .mocked(useCurrentUser)
    .mockReturnValue({ data: null } as ReturnType<typeof useCurrentUser>);
});

test('shows the public author name from a product response without email', () => {
  const { container } = render(<UserInfo productId="42" />);
  expect(screen.getByText('작품 작성자')).toBeInTheDocument();
  expect(container.querySelector('img')).toHaveAttribute(
    'src',
    '/localimages/default-avatar.svg'
  );
});

test.each([17, 21])(
  'shows the email only to the author (viewer %s)',
  (viewerId) => {
    const email = 'account@example.test';
    jest.mocked(useCurrentUser).mockReturnValue({
      data: { ok: true, user: { id: viewerId, email } }
    } as ReturnType<typeof useCurrentUser>);
    render(<UserInfo productId="42" />);
    expect(screen.getByRole('link', { name: '상세 보기' })).toHaveAttribute(
      'href',
      '/product/42'
    );
    expect(screen.queryByRole('button', { name: /신고/ })).not.toBeInTheDocument();
    if (viewerId === 17) {
      const name = screen.getByText('작품 작성자');
      expect(name.nextElementSibling).toBe(screen.getByText(email));
    } else {
      expect(screen.queryByText(email)).not.toBeInTheDocument();
    }
  }
);
