import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import MasonryGrid from '@app/_components/MasonryFeed';

let mockInView = false;

jest.mock('react-intersection-observer', () => ({
  useInView: () => ({ ref: jest.fn(), inView: mockInView })
}));

jest.mock('@tanstack/react-virtual', () => ({
  useWindowVirtualizer: () => ({ scrollOffset: 0 })
}));

jest.mock('next/image', () =>
  function TestImage({ src, alt }: { src: string; alt: string }) {
    return <img src={src} alt={alt} />;
  }
);

test('uses the server first page and requests only the next cursor on scroll', async () => {
  const firstProduct = {
    id: 42,
    image: 'first.jpg',
    title: '첫 번째 결과',
    auth: false,
    ratio: '1.5',
    dominantColor: null
  };
  const initialSearchPage = {
    products: [firstProduct],
    nextCursor: 'next/+cursor'
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({
      products: [{ ...firstProduct, id: 43, title: '다음 페이지 결과' }],
      nextCursor: null
    })
  } as Response);
  const width = jest
    .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
    .mockReturnValue(900);
  const grid = () => (
    <QueryClientProvider client={client}>
      <MasonryGrid
        search="C++ 사진"
        initialSearchPage={initialSearchPage}
        ssrItemCount={1}
      />
    </QueryClientProvider>
  );

  try {
    const { rerender } = render(grid());
    expect(screen.getByRole('img', { name: '첫 번째 결과' })).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();

    mockInView = true;
    rerender(grid());
    expect(
      await screen.findByRole('img', { name: '다음 페이지 결과' })
    ).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost');
    expect(request.pathname).toBe('/api/search/products');
    expect(request.searchParams.get('search')).toBe('C++ 사진');
    expect(request.searchParams.get('cursor')).toBe(initialSearchPage.nextCursor);
  } finally {
    mockInView = false;
    fetchMock.mockRestore();
    width.mockRestore();
    client.clear();
  }
});
