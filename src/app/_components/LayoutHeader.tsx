import { getHeaderUserServer, getUserServer } from '@app/_libs/getUserServer';
import Header from '@app/board/_component/BoardHeader';
import { dehydrate, QueryClient } from '@tanstack/react-query';
import QueryBoundary from '@app/_utils/QueryBoundary';

export default async function LayoutHeader({
  reuseCurrentUser = false
}: {
  reuseCurrentUser?: boolean;
} = {}) {
  const getSession = reuseCurrentUser ? getUserServer : getHeaderUserServer;
  const session = await getSession().catch(() => undefined);
  const user = session?.ok ? session.user : null;
  const header = (
    <Header
      initialUser={
        session === undefined
          ? undefined
          : user
            ? { id: user.id, image: user.image }
            : null
      }
    />
  );
  if (!reuseCurrentUser || session === undefined)
    return <QueryBoundary>{header}</QueryBoundary>;

  // The header mounts before the page's hydration boundary.
  const queryClient = new QueryClient();
  queryClient.setQueryData(['userInfo'], session);
  return <QueryBoundary state={dehydrate(queryClient)}>{header}</QueryBoundary>;
}
