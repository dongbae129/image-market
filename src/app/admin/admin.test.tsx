import { render, screen } from '@testing-library/react';
import { checkActiveSession } from '@libs/server/userAccount';
import { isModerationAdmin } from '@libs/server/moderationAccess';
import { moderationOverview } from '@libs/server/moderation';
import { auditEntries } from './audit/data';
import Overview from './page';
import AdminLayout from './layout';

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  cache: (fn: unknown) => fn
}));
jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(url);
  },
  usePathname: () => '/admin'
}));
jest.mock('@libs/server/userAccount', () => ({
  checkActiveSession: jest.fn()
}));
jest.mock('@libs/server/moderationAccess', () => ({
  isModerationAdmin: jest.fn()
}));
jest.mock('@libs/server/moderation', () => ({ moderationOverview: jest.fn() }));
jest.mock('./audit/data', () => ({ auditEntries: jest.fn() }));

beforeEach(() => {
  jest.resetAllMocks();
  jest
    .mocked(checkActiveSession)
    .mockResolvedValue({ checkError: false, userId: '42', sessionVersion: 0 });
});

test('redirects signed-out visitors before looking up permissions', async () => {
  jest
    .mocked(checkActiveSession)
    .mockResolvedValue({ checkError: true, message: 'expired' });
  await expect(Overview()).rejects.toThrow('/signin');
  expect(isModerationAdmin).not.toHaveBeenCalled();
});

test('denies access without reading dashboard data', async () => {
  jest.mocked(isModerationAdmin).mockResolvedValue(false);
  render(await AdminLayout({ children: 'private' }));
  expect(screen.getByText('관리자 권한이 필요합니다')).toBeInTheDocument();
  expect(screen.queryByText('private')).toBeNull();
  expect(await Overview()).toBeNull();
  expect(moderationOverview).not.toHaveBeenCalled();
  expect(auditEntries).not.toHaveBeenCalled();
});

test('links each count to the matching queue', async () => {
  jest.mocked(isModerationAdmin).mockResolvedValue(true);
  jest
    .mocked(moderationOverview)
    .mockResolvedValue({ pending: 3, urgent: 2, appeals: 1, reports: [] });
  jest.mocked(auditEntries).mockResolvedValue([]);
  render(await Overview());
  expect(isModerationAdmin).toHaveBeenCalledWith(42);
  expect(screen.getByRole('link', { name: /처리 대기/ })).toHaveAttribute(
    'href',
    '/admin/reports'
  );
  expect(screen.getByRole('link', { name: /긴급 검토/ })).toHaveAttribute(
    'href',
    '/admin/reports?priority=urgent'
  );
  expect(screen.getByRole('link', { name: /이의제기/ })).toHaveAttribute(
    'href',
    '/admin/reports?status=RESOLVED&priority=appeal'
  );
});
