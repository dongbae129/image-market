import UserCard from '@app/_components/userCard';
import { render, screen } from '@testing-library/react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import ResponsiveProducts from '@app/_components/ResponsiveProducts';
import { useInView } from 'react-intersection-observer';

jest.mock('@libs/client/logout', () => () => jest.fn());
jest.mock('react-responsive-masonry', () => ({
  __esModule: true,
  default: 'div',
  ResponsiveMasonry: 'div'
}));
jest.mock('@tanstack/react-query', () => ({
  useQuery: jest.fn(),
  useQueryClient: jest.fn(),
  useInfiniteQuery: jest.fn()
}));

jest.mock('react-intersection-observer', () => ({
  useInView: jest.fn()
}));
describe('Main Page Test', () => {
  describe('UserCard Test', () => {
    it.each([true, false])(
      'only links to the dashboard for moderators (canModerate=%s)',
      (canModerate) => {
        (useQuery as jest.Mock).mockImplementation(() => ({
          data: {
            ok: true,
            canModerate,
            user: {
              id: 1,
              name: 'usercard name test',
              email: 'usercard email test',
              coin: 10000,
              bonusCoupon: 3
            }
          }
        }));
        render(<UserCard />);
        expect(screen.getByText('usercard name test')).toBeInTheDocument();
        expect(screen.getByText('usercard email test')).toBeInTheDocument();
        expect(
          screen.getByRole('link', { name: /usercard name test/ })
        ).toHaveAttribute('href', '/profile/1');
        expect(screen.getByText('10,000')).toBeInTheDocument();
        expect(screen.getByText('3')).toBeInTheDocument();
        const dashboard = screen.queryByRole('link', {
          name: /관리자 대시보드/
        });
        if (canModerate) expect(dashboard).toHaveAttribute('href', '/admin');
        else expect(dashboard).toBeNull();
      }
    );
    it('when logged out', () => {
      (useQuery as jest.Mock).mockImplementation(() => ({
        data: {
          ok: false
        }
      }));
      render(<UserCard />);
      expect(screen.getByText('로그인')).toBeInTheDocument();
      expect(screen.getByText('비밀번호 찾기')).toBeInTheDocument();
    });
  });
  describe('Main Products', () => {
    it('products come out well', () => {
      (useInfiniteQuery as jest.Mock).mockImplementation(() => ({
        data: {
          pages: [
            {
              products: [
                {
                  id: 1,
                  ratio: 1.0,
                  image: 'image test 1',
                  title: 'title test 1'
                },
                {
                  id: 2,
                  ratio: 2.0,
                  image: 'image test 2',
                  title: 'title test 2'
                },
                {
                  id: 3,
                  ratio: 3.0,
                  image: 'image test 3',
                  title: 'title test 3'
                }
              ]
            }
          ]
        },
        hasNextPage: false,
        fetchNextPage: jest.fn(),
        isFetchingNextPage: false
      }));
      (useInView as jest.Mock).mockImplementation(() => ({
        ref: jest.fn(),
        inView: false
      }));
      render(<ResponsiveProducts />);
      expect(screen.getAllByRole('link')).toHaveLength(3);
      expect(screen.getAllByText(/title/g)).toHaveLength(3);
    });
  });
});
