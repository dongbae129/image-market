import { useInfiniteQuery } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { useProfileUser } from '@app/profile/_lib/useProfileUser';
import UserMasnoryProducts from './UserMasnoryProducts';

jest.mock('@tanstack/react-query', () => ({ useInfiniteQuery: jest.fn() }));
jest.mock('@tanstack/react-virtual', () => ({
  useWindowVirtualizer: () => ({ scrollOffset: 0 })
}));
jest.mock('react-intersection-observer', () => ({
  useInView: () => ({ inView: false })
}));
jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ alt }: { alt: string }) => <img alt={alt} />
}));
jest.mock('@app/profile/_lib/useProfileUser', () => ({
  useProfileUser: jest.fn()
}));

function renderProducts(viewerId: number, status = 'READY') {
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
  jest.mocked(useInfiniteQuery).mockReturnValue({
    data: {
      pages: [
        {
          products: [
            {
              id: 42,
              title: '작품',
              image: 'art.jpg',
              ratio: '1',
              auth: true,
              status
            }
          ]
        }
      ]
    }
  } as ReturnType<typeof useInfiniteQuery>);
  render(<UserMasnoryProducts ssrItemCount={1} name="17" />);
}

test('shows the PRO badge and a separate settings link for the owner', () => {
  renderProducts(17);
  const detail = screen.getByRole('link', { name: /작품.*PRO/ });
  expect(detail).toHaveAttribute('href', '/product/42');
  expect(detail).not.toContainElement(
    screen.getByRole('link', { name: '작품 설정' })
  );
  expect(screen.getByRole('link', { name: '작품 설정' })).toHaveAttribute(
    'href',
    '/product/42/setting'
  );
});

test('lets the owner reach settings for a failed image without rendering a broken thumbnail', () => {
  renderProducts(17, 'FAILED');
  expect(screen.getByText('이미지 처리 실패')).toBeInTheDocument();
  expect(screen.queryByRole('img', { name: '작품' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: '작품 설정' })).toHaveAttribute(
    'href',
    '/product/42/setting'
  );
});

test('keeps product browsing available without settings on another profile', () => {
  renderProducts(18);
  expect(screen.getByRole('link', { name: /작품.*PRO/ })).toHaveAttribute(
    'href',
    '/product/42'
  );
  expect(
    screen.queryByRole('link', { name: '작품 설정' })
  ).not.toBeInTheDocument();
});
