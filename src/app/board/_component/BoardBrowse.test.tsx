import { render, screen } from '@testing-library/react';
import { ReadonlyURLSearchParams, useSearchParams } from 'next/navigation';
import { readBoardFilters } from '@libs/search';
import BoardBrowse from './BoardBrowse';

jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useSearchParams: jest.fn()
}));
jest.mock('./BoardPostList', () => ({
  __esModule: true,
  default: ({
    filters
  }: {
    filters: { search: string; category: string; page: number };
  }) => (
    <output>{`${filters.search}/${filters.category}/${filters.page}`}</output>
  )
}));

test('uses the restored URL for the result list even when the server props still describe page two', () => {
  const initial = readBoardFilters({
    search: 'e',
    category: 'chat',
    page: '2'
  });
  const params = jest.mocked(useSearchParams);
  params.mockReturnValue(
    new ReadonlyURLSearchParams('search=e&category=chat&page=2')
  );
  const { rerender } = render(
    <BoardBrowse initial={initial} bestPosts={[]} keywords={[]} />
  );
  expect(screen.getByRole('status')).toHaveTextContent('e/chat/2');

  params.mockReturnValue(new ReadonlyURLSearchParams('search=e&category=chat'));
  rerender(<BoardBrowse initial={initial} bestPosts={[]} keywords={[]} />);
  expect(screen.getByRole('status')).toHaveTextContent('e/chat/1');
  expect(screen.getByRole('link', { name: /자유수다/ })).toHaveAttribute(
    'aria-current',
    'page'
  );
});
