import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Product } from '@prisma/client';
import ProductPage from './_component/ProductPage';

jest.mock('next/dist/shared/lib/image-loader', () =>
  jest.requireActual('./_lib/llTest')
);
jest.mock('./_component/ProductModal', () => () => null);
jest.mock('./_component/ProductChat', () => () => null);
jest.mock('./_component/ProductChatForm', () => () => null);

const product = {
  id: 5,
  userId: 10,
  title: '예제 작품',
  image: 'example.jpg',
  user: { id: 10, name: '작성자' },
  likesCount: 0,
  commentsCount: 0,
  productHit: { hit: 0 },
  versions: []
};

function renderProduct(status: Product['status'], viewerId?: number) {
  const client = new QueryClient();
  client.setQueryData(['product', '5'], {
    ok: true,
    product: { ...product, status }
  });
  client.setQueryData(
    ['userInfo'],
    viewerId ? { ok: true, user: { id: viewerId } } : null
  );
  render(
    <QueryClientProvider client={client}>
      <ProductPage id="5" />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response());
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('gives the author a link to replace a failed image in Product settings', () => {
  renderProduct('FAILED', 10);
  expect(
    screen.getByRole('heading', { name: '이미지 처리에 실패했습니다.' })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: '이미지 다시 올리기' })
  ).toHaveAttribute('href', '/product/5/setting');
  expect(screen.queryByRole('img', { name: product.title })).toBeNull();
});

test.each([undefined, 11])(
  'shows a failed image to viewer %s without showing the replacement link',
  (viewerId) => {
    renderProduct('FAILED', viewerId);
    expect(
      screen.getByRole('heading', { name: '이미지 처리에 실패했습니다.' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: '이미지 다시 올리기' })
    ).toBeNull();
  }
);

test('keeps the processing screen while the Product image is processing', () => {
  renderProduct('PROCESSING', 10);
  expect(screen.getByText(/이미지를 우주/)).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '이미지 다시 올리기' })).toBeNull();
});

test('retries a failed browser image request without sending another Product view', async () => {
  renderProduct('READY', 11);
  const initialImage = screen.getByRole('img', {
    name: product.title
  }) as HTMLImageElement;
  const initialUrl = new URL(initialImage.src);
  expect(initialUrl.pathname).toBe('/736x/example.jpg');

  fireEvent.error(initialImage);
  expect(screen.getByRole('alert')).toHaveTextContent(
    '이미지를 불러오지 못했습니다.'
  );
  await userEvent.click(
    screen.getByRole('button', { name: '이미지 다시 불러오기' })
  );

  const retriedImage = screen.getByRole('img', {
    name: product.title
  }) as HTMLImageElement;
  const retriedUrl = new URL(retriedImage.src);
  expect(retriedUrl.origin).toBe(initialUrl.origin);
  expect(retriedUrl.pathname).toBe(initialUrl.pathname);
  expect(retriedUrl.href).not.toBe(initialUrl.href);
  expect(retriedImage.srcset).toContain(
    `retry=${retriedUrl.searchParams.get('retry')}`
  );
  expect(
    jest.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')
  ).toEqual([['/api/product/5', { method: 'POST', keepalive: true }]]);
});
