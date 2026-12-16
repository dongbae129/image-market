import {
  dehydrate,
  HydrationBoundary,
  QueryClient
} from '@tanstack/react-query';
import BoardDetailPage from './_component/BoardDetailPage';
import { getUserServer } from '@app/_libs/getUserServer';

type Props = {
  params: Promise<{
    id: string;
  }>;
};
export default async function BoardDetail({ params }: Props) {
  const queryClient = new QueryClient();
  const { id } = await params;
  await Promise.all([
    queryClient.prefetchQuery({
      queryKey: ['board-detail', id],
      queryFn: async () => {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/api/board/${id}`,
          {
            next: {
              tags: ['board-detail', id]
            },
            cache: 'no-store'
          }
        );
        return res.json();
      }
    }),
    queryClient.prefetchQuery({
      queryKey: ['userInfo'],
      queryFn: getUserServer
    })
  ]);
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BoardDetailPage boardId={id} />
    </HydrationBoundary>
  );
}
