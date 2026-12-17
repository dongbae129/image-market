import { useInfiniteQuery } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { useProfileUser } from '@app/profile/_lib/useProfileUser';
import UserMasnoryProducts from './UserMasnoryProducts';

jest.mock('@tanstack/react-query', () => ({ useInfiniteQuery: jest.fn() }));
jest.mock('@tanstack/react-virtual', () => ({
  useWindowVirtualizer: () => ({ scrollOffset: 0 })
}));
jest.mock('react-intersection-observer', () => ({
  useInView: () => ({ inView: false })
}));
jest.mock('next/image', () => {
  const { forwardRef } = jest.requireActual<typeof import('react')>('react');
  type ImageProps = Pick<
    ComponentProps<'img'>,
    'alt' | 'className' | 'onLoad' | 'onError'
  >;
  return {
    __esModule: true,
    default: forwardRef<HTMLImageElement, ImageProps>(
      ({ alt, className, onLoad, onError }, ref) => (
        <img
          ref={ref}
          alt={alt}
          className={className}
          onLoad={onLoad}
          onError={onError}
        />
      )
    )
  };
});
jest.mock('@app/profile/_lib/useProfileUser', () => ({
  useProfileUser: jest.fn()
}));

function renderProducts(
  viewerId: number,
  status = 'READY',
  dominantColor?: string
) {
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
              status,
              dominantColor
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

test.each([
  ['#aa6b58', 'rgb(170, 107, 88)'],
  [undefined, 'rgb(241, 245, 249)']
])(
  'uses dominant color %s or light gray until the thumbnail image loads',
  (dominantColor, color) => {
    renderProducts(18, 'READY', dominantColor);
    const thumbnail = screen.getByRole('img', { name: '작품' });
    const card = thumbnail.closest<HTMLElement>('[data-masonry-item]');
    expect(card?.style.backgroundColor).toBe(color);
    expect(thumbnail).toHaveAttribute('data-thumbnail-display', 'loading');

    fireEvent.load(thumbnail);

    expect(thumbnail).toHaveAttribute('data-thumbnail-display', 'fade');
  }
);

test('shows a complete thumbnail immediately and keeps it out of the fade on load', () => {
  const complete = jest.spyOn(HTMLImageElement.prototype, 'complete', 'get');
  const naturalWidth = jest.spyOn(
    HTMLImageElement.prototype,
    'naturalWidth',
    'get'
  );
  complete.mockReturnValue(true);
  naturalWidth.mockReturnValue(474);
  try {
    renderProducts(18);
    const thumbnail = screen.getByRole('img', { name: '작품' });
    expect(thumbnail).toHaveAttribute('data-thumbnail-display', 'immediate');

    fireEvent.load(thumbnail);

    expect(thumbnail).toHaveAttribute('data-thumbnail-display', 'immediate');
  } finally {
    complete.mockRestore();
    naturalWidth.mockRestore();
  }
});

test('keeps the detail link available if the thumbnail fails to load', () => {
  renderProducts(18);
  fireEvent.error(screen.getByRole('img', { name: '작품' }));
  expect(
    screen.getByRole('link', { name: /이미지를 불러오지 못했습니다/ })
  ).toHaveAttribute('href', '/product/42');
});
