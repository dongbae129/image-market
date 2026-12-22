/** @jest-environment node */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { sign } from 'jsonwebtoken';
import { cookies, headers } from 'next/headers';
import { renderToStaticMarkup } from 'react-dom/server';
import LayoutHeader from '@app/_components/LayoutHeader';
import HeaderSlot from '@app/@header/[...segments]/page';
import { GET as getHeaderUser } from '@app/api/user/header/route';
import { createAccessToken } from '@libs/server/auth';
import ProfileRoute from './page';

const mockFindUser = jest.fn();

jest.mock('@libs/server/client', () => ({
  __esModule: true,
  default: {
    user: { findUnique: (query: unknown) => mockFindUser(query) }
  }
}));
jest.mock('next/headers', () => ({ cookies: jest.fn(), headers: jest.fn() }));
jest.mock('next/navigation', () => ({
  usePathname: () => '/profile/17',
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams()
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
const signingKey = 'header-test-signing-key';

beforeEach(() => mockFindUser.mockReset());

afterEach(() => jest.restoreAllMocks());

test.each([
  ['owner', ownerEmail],
  ['visitor', null],
  ['expired', null],
  ['revoked', null],
  ['inactive', null],
  ['restoring', null],
  [null, null]
])(
  'renders the viewer header and only the owner email in the first HTML (%s)',
  async (session, email) => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NEXT_PUBLIC_API_URL: 'http://profile.test',
      ACCESS_TOKEN_SECRET: signingKey
    });
    const viewerId = session === 'visitor' ? 18 : 17;
    const accessToken =
      session === 'expired'
        ? sign({ userId: '17' }, signingKey, { expiresIn: -1 })
        : session && session !== 'restoring'
          ? createAccessToken(String(viewerId), 0, 2)
          : undefined;

    jest.mocked(cookies).mockResolvedValue({
      get: (key: string) => {
        if (key === 'accessToken' && accessToken) return { value: accessToken };
        if (key === 'refreshToken' && session === 'restoring')
          return { value: 'refresh-cookie' };
        return undefined;
      }
    } as Awaited<ReturnType<typeof cookies>>);
    mockFindUser.mockResolvedValue({
      id: viewerId,
      image: '/viewer-avatar.webp',
      delete: false,
      deletedAt: null,
      deletionStatus: session === 'inactive' ? 'PENDING' : 'ACTIVE',
      sessionVersion: session === 'revoked' ? 3 : 2
    });
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === '/api/user/17/products') {
          expect(url.searchParams.get('includeFailed')).toBe(
            session === 'owner' ? '1' : null
          );
          expect(new Headers(init?.headers).get('Authorization')).toBe(
            session === 'owner' ? `Bearer ${accessToken}` : null
          );
          return Response.json({ products: [{ id: 42 }] });
        }
        const auth = new Headers(init?.headers).get('Authorization');
        expect(auth).toBe(accessToken ? `Bearer ${accessToken}` : null);
        if (accessToken) expect(init?.cache).toBe('no-store');
        if (url.pathname === '/api/user/header') {
          jest.mocked(headers).mockResolvedValue(new Headers(init?.headers));
          const response = await getHeaderUser();
          if (session === 'visitor') {
            expect(response.headers.get('cache-control')).toBe(
              'private, no-store'
            );
            await expect(response.clone().json()).resolves.toEqual({
              ok: true,
              user: { id: viewerId, image: '/viewer-avatar.webp' }
            });
          }
          return response;
        }
        expect(url.pathname).toBe('/api/user/17');
        if (session === 'owner') {
          return Response.json({
            ok: true,
            user: { ...profile, image: '/owner-avatar.webp', email: ownerEmail }
          });
        }
        return Response.json({ ok: true, user: profile });
      });

    const [headerSlot, page] = await Promise.all([
      HeaderSlot({ params: Promise.resolve({ segments: ['profile', '17'] }) }),
      ProfileRoute({
        params: Promise.resolve({ name: '17' }),
        searchParams: Promise.resolve({})
      })
    ]);
    const header =
      headerSlot?.type === LayoutHeader ? await LayoutHeader() : headerSlot;
    const queryClient = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        {header}
        {page}
      </QueryClientProvider>
    );

    expect(html).toContain(profile.name);
    expect(html).not.toContain('<script');
    // A separately rendered server segment must not depend on a parent cache
    // from another render, or expose another visitor's hydrated profile.
    const standalone = renderToStaticMarkup(<>{header}{page}</>);
    expect(standalone).toContain(profile.name);
    expect(standalone.includes(ownerEmail)).toBe(email === ownerEmail);
    expect(html.includes(ownerEmail)).toBe(email === ownerEmail);
    expect(html).not.toContain(visitorEmail);
    expect(html.match(/<header\b/g)).toHaveLength(1);
    if (session === 'owner') {
      expect(html).toMatch(/aria-label="내 프로필"[^>]*href="\/profile\/17"/);
      expect(html).toContain('/owner-avatar.webp');
    } else if (session === 'visitor') {
      expect(html).toMatch(/aria-label="내 프로필"[^>]*href="\/profile\/18"/);
      expect(html).toContain('/viewer-avatar.webp');
    } else if (session === 'restoring') {
      expect(html).toContain('계정 확인 중');
      expect(html).not.toContain('aria-label="내 프로필"');
      expect(html).not.toContain('aria-label="로그인"');
    } else {
      expect(html).toMatch(/aria-label="로그인"[^>]*href="\/signin"/);
      expect(html).not.toContain('/viewer-avatar.webp');
    }
    expect(queryClient.getQueryData(['userInfo', '17'])).toEqual({
      ok: true,
      user:
        session === 'owner'
          ? { ...profile, image: '/owner-avatar.webp', email: ownerEmail }
          : profile
    });
    expect(
      Boolean(queryClient.getQueryData(['userProducts', '17', 'owner']))
    ).toBe(session === 'owner');
    expect(html.includes('프로필 수정')).toBe(session === 'owner');
    const usesHeaderApi = Boolean(accessToken && session !== 'owner');
    expect(
      [
        ...new Set(
          fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname)
        )
      ].sort()
    ).toEqual([
      '/api/user/17',
      '/api/user/17/products',
      ...(usesHeaderApi ? ['/api/user/header'] : [])
    ]);
    if (usesHeaderApi && session !== 'expired') {
      expect(mockFindUser).toHaveBeenCalledTimes(1);
      expect(mockFindUser).toHaveBeenCalledWith({
        where: { id: viewerId },
        select: {
          id: true,
          image: true,
          delete: true,
          deletionStatus: true,
          deletedAt: true,
          sessionVersion: true
        }
      });
    } else {
      expect(mockFindUser).not.toHaveBeenCalled();
    }
  }
);
