import { getHeaderUserServer, getUserServer } from '@app/_libs/getUserServer';
import Header from '@app/board/_component/BoardHeader';
import {
  dehydrate,
  HydrationBoundary,
  QueryClient
} from '@tanstack/react-query';

export default async function LayoutHeader({
  reuseCurrentUser = false
}: {
  reuseCurrentUser?: boolean;
} = {}) {
  const getSession = reuseCurrentUser ? getUserServer : getHeaderUserServer;
  const session = await getSession().catch(() => undefined);
  if (session === undefined) return <Header />;

  const user = session?.ok ? session.user : null;
  const header = (
    <Header initialUser={user ? { id: user.id, image: user.image } : null} />
  );
  if (!reuseCurrentUser) return header;

  // The header mounts before the page's hydration boundary.
  const queryClient = new QueryClient();
  queryClient.setQueryData(['userInfo'], session);
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      {header}
    </HydrationBoundary>
  );
}
