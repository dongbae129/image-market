import { HashTag, Product, ProductHit } from '@prisma/client';
import {
  dehydrate,
  HydrationBoundary,
  QueryClient
} from '@tanstack/react-query';
import { getProduct } from '@app/product/[id]/_lib/getProduct';
import ProductPage from '@app/product/[id]/_component/ProductPage';
import { notFound } from 'next/navigation';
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
  const queryClient = new QueryClient();
  const queryKey = ['product', id];
  await queryClient.prefetchQuery({
    queryKey,
    queryFn: () => getProduct(id) as unknown as Promise<ProductDetailType>,
    staleTime: 5_000
  });
  const data = queryClient.getQueryData<ProductDetailType>(queryKey);
  if (!data?.ok || !data.product) notFound();

  return (
    <div>
      <div className="productwrapout">
        <HydrationBoundary state={dehydrate(queryClient)}>
          <ProductPage key={id} id={id} />
        </HydrationBoundary>
      </div>
    </div>
  );
}
