import { fireEvent, render, screen } from '@testing-library/react';
import type { ImageProps } from 'next/image';
import { boardCoverPollInterval } from '../_lib/getBoardsServer';
import BoardCoverImage from './BoardCoverImage';

jest.mock('next/image', () => ({
  __esModule: true,
  default: function MockImage({ loader, src, alt, onError }: ImageProps) {
    const path = String(src);
    return (
      <img
        src={loader ? loader({ src: path, width: 128 }) : path}
        alt={alt}
        onError={onError}
      />
    );
  }
}));

test('waits for processing to finish before requesting the cover image', () => {
  const { rerender } = render(
    <BoardCoverImage image="cover.jpg" status="PROCESSING" />
  );
  expect(screen.getByRole('status')).toHaveTextContent('이미지 처리 중');
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  rerender(<BoardCoverImage image="cover.jpg" status="READY" />);
  expect(screen.getByRole('img')).toHaveAttribute('src', '474x/cover.jpg');
});

test('shows a static failure for a failed conversion', () => {
  render(<BoardCoverImage image="cover.jpg" status="FAILED" />);
  expect(screen.getByText('이미지 처리 실패')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});

test('can retry a browser load failure without changing conversion status', () => {
  render(<BoardCoverImage image="cover.jpg" status="READY" />);
  fireEvent.error(screen.getByRole('img'));
  fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
  const retry = new URL(screen.getByRole('img').getAttribute('src')!);
  expect(retry.pathname).toBe('/474x/cover.jpg');
  expect(retry.searchParams.has('retry')).toBe(true);
});

test('polls only when a visible post cover is processing', () => {
  expect(
    boardCoverPollInterval({ boards: [{ images: [{ status: 'PROCESSING' }] }] })
  ).toBe(5000);
  expect(
    boardCoverPollInterval({
      boards: [
        { images: [{ status: 'FAILED' }, { status: 'PROCESSING' }] },
        { images: [] }
      ]
    })
  ).toBe(false);
});
