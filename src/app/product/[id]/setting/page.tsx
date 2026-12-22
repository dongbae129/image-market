'use client';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import ProductEditor from '@app/upload/_component/ProductEditor';
import { ProductDetailType } from '@app/product/[id]/page';
import { privateApi } from '@libs/client/axiosIntercepotr';
import { useCurrentUser } from '@libs/client/useCurrentUser';

const ProductSetting = () => {
  const { id: productId } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { data: viewer, isLoading: userLoading } = useCurrentUser();
  const queryKey = ['product', productId] as const;

  const { data, isLoading, isError } = useQuery<ProductDetailType>({
    queryKey,
    queryFn: async ({ signal }) =>
      (
        await privateApi.get<ProductDetailType>(`/api/product/${productId}`, {
          signal
        })
      ).data,
    initialData: () => queryClient.getQueryData<ProductDetailType>(queryKey),
    initialDataUpdatedAt: () =>
      queryClient.getQueryState(queryKey)?.dataUpdatedAt,
    staleTime: 5_000,
    enabled: !!productId && !!viewer?.ok,
    retry: false
  });

  if (isLoading || userLoading) {
    return (
      <div className="p-8 text-center">상품 정보를 불러오는 중입니다.</div>
    );
  }

  if (!viewer?.ok || !viewer.user)
    return <div className="p-8 text-center">로그인이 필요합니다.</div>;
  if (isError || !data?.ok || !data.product) {
    return (
      <div className="p-8 text-center">상품 정보를 불러오지 못했습니다.</div>
    );
  }

  if (viewer.user.id !== data.product.userId)
    return <div className="p-8 text-center">작성자만 수정할 수 있습니다.</div>;

  return (
    <ProductEditor
      key={productId}
      mode="edit"
      productId={productId}
      initialProduct={data.product}
    />
  );
};

export default ProductSetting;
