import {
  dehydrate,
  HydrationBoundary,
  QueryClient
} from '@tanstack/react-query';
import BoardDetailPage from './_component/BoardDetailPage';
import { getUserServer } from '@app/_libs/getUserServer';
import {
  commentListPath,
  commentQueryKey,
  type CommentPage
} from '@libs/client/comments';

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
    }),
    queryClient.prefetchInfiniteQuery({
      queryKey: commentQueryKey('board', id),
      queryFn: async ({ signal }): Promise<CommentPage> => {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}${commentListPath('board', id, 0)}`,
          { cache: 'no-store', signal }
        );
        if (!res.ok) throw new Error('댓글을 불러오지 못했습니다.');
        const data: CommentPage = await res.json();
        if (!data.ok) throw new Error('댓글을 불러오지 못했습니다.');
        return data;
      },
      initialPageParam: 0 as number | string
    })
  ]);
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BoardDetailPage boardId={id} />
    </HydrationBoundary>
  );
}
