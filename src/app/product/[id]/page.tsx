import { HashTag, Product, ProductHit } from '@prisma/client';
import {
  dehydrate,
  HydrationBoundary,
  QueryClient
} from '@tanstack/react-query';
import { getProduct } from '@app/product/[id]/_lib/getProduct';
import { getUserServer } from '@app/_libs/getUserServer';
import ProductPage from '@app/product/[id]/_component/ProductPage';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import {
  commentListPath,
  commentQueryKey,
  type CommentPage
} from '@libs/client/comments';
import './product-detail.css';

export interface UserHashtagHit {
  user: {
    id: number;
    name: string | null;
    image?: string | null;
    deletionStatus?: string;
  };
  hashtag: HashTag;
  productHit: ProductHit;
}

export type ProductDetailType = {
  ok: boolean;
  product: Product &
    UserHashtagHit & { versions: { id: number; version: number }[] };
};

/*
  const autoResizeTextarea = () => {
    const textarea =
      document.querySelector<HTMLTextAreaElement>('.autoTextarea');

    if (textarea) {
      textarea.style.height = 'auto';
      const height = textarea.scrollHeight; // 높이
      textarea.style.height = `${height + 8}px`;
    }
  };
*/
type Props = {
  params: Promise<{
    id: string;
  }>;
};
export default async function ProductDetail({ params }: Props) {
  const { id } = await params;
  const accessToken = (await cookies()).get('accessToken')?.value;
  const queryClient = new QueryClient();
  const queryKey = ['product', id];
  const [currentUser] = await Promise.all([
    getUserServer().catch(() => undefined),
    queryClient.prefetchQuery({
      queryKey,
      queryFn: () =>
        getProduct(id, accessToken) as unknown as Promise<ProductDetailType>,
      staleTime: 5_000
    }),
    queryClient.prefetchInfiniteQuery({
      queryKey: commentQueryKey('product', id),
      queryFn: async ({ signal }): Promise<CommentPage> => {
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}${commentListPath('product', id, 0, true)}`,
          { cache: 'no-store', signal }
        );
        if (!response.ok) throw new Error('댓글을 불러오지 못했습니다.');
        return response.json();
      },
      initialPageParam: 0
    })
  ]);
  const data = queryClient.getQueryData<ProductDetailType>(queryKey);
  if (!data?.ok || !data.product) notFound();
  if (currentUser !== undefined) {
    queryClient.setQueryData(['userInfo'], currentUser);
  }
  const ownerEmail =
    currentUser?.ok && currentUser.user?.id === data.product.userId
      ? currentUser.user.email
      : undefined;

  return (
    <div>
      <div className="productwrapout">
        <HydrationBoundary state={dehydrate(queryClient)}>
          <ProductPage key={id} id={id} ownerEmail={ownerEmail} />
        </HydrationBoundary>
      </div>
    </div>
  );
}
