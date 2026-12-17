import { getUserServer } from '@app/_libs/getUserServer';
import {
  dehydrate,
  HydrationBoundary,
  QueryClient
} from '@tanstack/react-query';
import ProfileSettingsForm from './ProfileSettingsForm';

export default async function ProfileSettingsPage() {
  const queryClient = new QueryClient();
  await queryClient.prefetchQuery({
    queryKey: ['userInfo'],
    queryFn: getUserServer
  });

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ProfileSettingsForm />
    </HydrationBoundary>
  );
}
