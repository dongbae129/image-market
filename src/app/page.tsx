import { Product } from '@prisma/client';
import Main from '@components/Main';
import { dehydrate, QueryClient } from '@tanstack/react-query';
import QueryBoundary from '@app/_utils/QueryBoundary';
import { getUserServer } from '@app/_libs/getUserServer';
import { getProducts } from '@app/_libs/getProducts';
import Header from '@app/board/_component/BoardHeader';

export const dynamic = 'force-dynamic';
// import { useSelector } from 'react-redux';
// import { cookies } from 'next/headers';
// import { useQuery } from '@tanstack/react-query';

export interface GetProductsResponse {
  // ok: boolean;
  products: Product[];
}

export default async function Home() {
  const queryClient = new QueryClient();
  await Promise.all([
    queryClient.prefetchInfiniteQuery({
      queryKey: ['getProducts'],
      queryFn: getProducts,
      initialPageParam: 0
    }),
    queryClient.prefetchQuery({
      queryKey: ['userInfo'],
      queryFn: getUserServer,
      staleTime: Infinity
    })
  ]);
  const initialQueryData: { pages?: GetProductsResponse[] } | undefined =
    queryClient.getQueryData(['getProducts']);

  let ssrItemCount = 0;
  if (initialQueryData?.pages?.[0]?.products) {
    ssrItemCount = initialQueryData.pages[0].products.length; // (e.g., 6)
  }
  const dehydratedState = dehydrate(queryClient);

  return (
    <QueryBoundary state={dehydratedState}>
      <Header />
      <div>
        <Main ssrItemCount={ssrItemCount} />
      </div>
    </QueryBoundary>
  );
}
