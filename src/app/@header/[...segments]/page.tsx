import LayoutHeader from '@app/_components/LayoutHeader';
import QueryBoundary from '@app/_utils/QueryBoundary';
import Header from '@app/board/_component/BoardHeader';
import { getUserInfo } from '@app/profile/_lib/getUserInfo';

type Props = {
  params: Promise<{ segments: string[] }>;
};

export default async function HeaderSlot({ params }: Props) {
  const { segments } = await params;
  const [section, profileId] = segments;
  if (section === 'admin') return null;
  const numericProfileId = Number(profileId);
  if (
    section === 'profile' &&
    segments.length === 2 &&
    /^\d+$/.test(profileId) &&
    numericProfileId > 0 &&
    numericProfileId <= 2_147_483_647
  ) {
    const profile = await getUserInfo(profileId).catch(() => null);
    // The profile API includes an email only for the authenticated owner.
    if (profile?.ok && profile.user.email !== undefined) {
      const { id, image } = profile.user;
      return (
        <QueryBoundary>
          <Header initialUser={{ id, image }} />
        </QueryBoundary>
      );
    }
  }

  return (
    <LayoutHeader
      reuseCurrentUser={
        segments.length === 2 &&
        ((section === 'profile' && profileId === 'settings') ||
          ((section === 'product' || section === 'board') &&
            /^\d+$/.test(profileId)))
      }
    />
  );
}
