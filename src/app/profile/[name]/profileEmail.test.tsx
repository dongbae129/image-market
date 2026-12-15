/** @jest-environment node */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cookies } from 'next/headers';
import { renderToStaticMarkup } from 'react-dom/server';
import { LayoutHeader } from '@app/board/_component/BoardHeader';
import ProfileRoute from './page';

jest.mock('next/headers', () => ({ cookies: jest.fn() }));
jest.mock('next/navigation', () => ({
  usePathname: () => '/profile/17',
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(),
  useSelectedLayoutSegments: () => ['profile', '17']
}));
jest.mock('../_component/UserMasnoryProducts', () => () => null);

const profile = {
  id: 17,
  name: 'Profile fixture',
  image: null,
  followed: 0,
  following: 0
};
const ownerEmail = 'owner@example.test';
const visitorEmail = 'visitor@example.test';

afterEach(() => jest.restoreAllMocks());

test.each([
  ['owner', ownerEmail],
  ['visitor', null],
  ['expired', null],
  [null, null]
])(
  'renders the viewer header and only the owner email in the first HTML (%s)',
  async (session, email) => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NEXT_PUBLIC_API_URL: 'http://profile.test'
    });
    jest.mocked(cookies).mockResolvedValue({
      get: (key: string) =>
        key === 'accessToken' && session ? { value: session } : undefined
    } as Awaited<ReturnType<typeof cookies>>);
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === '/api/user/17/products') {
          return Response.json({ products: [] });
        }
        const auth = new Headers(init?.headers).get('Authorization');
        expect(auth).toBe(session ? `Bearer ${session}` : null);
        if (session) expect(init?.cache).toBe('no-store');
        if (url.pathname === '/api/user') {
          if (session === 'expired')
            return Response.json({ ok: false }, { status: 401 });
          return Response.json({
            ok: true,
            user:
              session === 'owner'
                ? { ...profile, email: ownerEmail }
                : { id: 18, image: '/viewer-avatar.webp', email: visitorEmail }
          });
        }
        expect(url.pathname).toBe('/api/user/17');
        if (auth === 'Bearer owner') {
          return Response.json({
            ok: true,
            user: { ...profile, email: ownerEmail }
          });
        }
        return Response.json({ ok: true, user: profile });
      });

    const page = await ProfileRoute({
      params: Promise.resolve({ name: '17' }),
      searchParams: Promise.resolve({})
    });
    const queryClient = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <LayoutHeader />
        {page}
      </QueryClientProvider>
    );

    expect(html).toContain(profile.name);
    expect(html.includes(ownerEmail)).toBe(email === ownerEmail);
    expect(html).not.toContain(visitorEmail);
    expect(html.match(/<header\b/g)).toHaveLength(1);
    expect(html).not.toContain('계정 확인 중');
    if (session === 'owner') {
      expect(html).toMatch(/aria-label="내 프로필"[^>]*href="\/profile\/17"/);
    } else if (session === 'visitor') {
      expect(html).toMatch(/aria-label="내 프로필"[^>]*href="\/profile\/18"/);
      expect(html).toContain('/viewer-avatar.webp');
    } else {
      expect(html).toMatch(/aria-label="로그인"[^>]*href="\/signin"/);
    }
    expect(queryClient.getQueryData(['userInfo', '17'])).toEqual({
      ok: true,
      user: profile
    });
    expect(
      fetchMock.mock.calls
        .map(([input]) => new URL(String(input)).pathname)
        .sort()
    ).toEqual([
      ...(session ? ['/api/user'] : []),
      '/api/user/17',
      '/api/user/17/products'
    ]);
  }
);
