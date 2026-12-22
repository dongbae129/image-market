/** @jest-environment node */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cookies } from 'next/headers';
import { renderToStaticMarkup } from 'react-dom/server';
import ProductDetail from './page';

jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useRouter: () => ({})
}));
jest.mock('./_component/ProductImage', () => () => null);
jest.mock('./_component/ProductChat', () => () => null);
jest.mock('./_component/ProductChatForm', () => () => null);

const product = {
  id: 5,
  userId: 17,
  title: '작품 제목',
  user: { id: 17, name: '작성자', image: null }
};
const ownerEmail = 'seller@example.test';
const visitorEmail = 'visitor@example.test';

afterEach(() => jest.restoreAllMocks());

test.each(['owner', 'visitor', 'expired', null])(
  'renders an email only for the seller in the first HTML (%s)',
  async (viewer) => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NEXT_PUBLIC_API_URL: 'http://products.test'
    });
    jest.mocked(cookies).mockResolvedValue({
      get: (key: string) =>
        key === 'accessToken' && viewer ? { value: viewer } : undefined
    } as Awaited<ReturnType<typeof cookies>>);
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === '/api/product/5') {
          expect(new Headers(init?.headers).get('Authorization')).toBe(
            viewer ? `Bearer ${viewer}` : null
          );
          return Response.json({ ok: true, product });
        }
        if (url.pathname === '/api/chat/product/5') {
          return Response.json({ ok: true, comments: [], nextCursor: null });
        }
        expect(url.pathname).toBe('/api/user');
        expect(init?.cache).toBe('no-store');
        const auth = new Headers(init?.headers).get('Authorization');
        if (auth === 'Bearer owner') {
          return Response.json({
            ok: true,
            user: { id: 17, email: ownerEmail }
          });
        }
        if (auth === 'Bearer visitor') {
          return Response.json({
            ok: true,
            user: { id: 18, email: visitorEmail }
          });
        }
        return Response.json({ ok: false }, { status: 401 });
      });

    const page = await ProductDetail({ params: Promise.resolve({ id: '5' }) });
    const queryClient = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>{page}</QueryClientProvider>
    );

    expect(html).toContain(product.title);
    expect(html.includes(ownerEmail)).toBe(viewer === 'owner');
    expect(html).not.toContain(visitorEmail);
    expect(queryClient.getQueryData(['product', '5'])).toEqual({
      ok: true,
      product
    });
    const viewerEmail = viewer === 'owner' ? ownerEmail : visitorEmail;
    expect(queryClient.getQueryData(['userInfo'])).toEqual(
      viewer === 'owner' || viewer === 'visitor'
        ? {
            ok: true,
            user: { id: viewer === 'owner' ? 17 : 18, email: viewerEmail }
          }
        : null
    );
    const paths = fetchMock.mock.calls.map(
      ([input]) => new URL(String(input)).pathname
    );
    expect(paths.filter((path) => path === '/api/user')).toHaveLength(
      viewer ? 1 : 0
    );
  }
);
