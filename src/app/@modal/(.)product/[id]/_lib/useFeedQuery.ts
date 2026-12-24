'use client';
import { getProductClient } from '@app/product/[id]/_lib/getProductClient';
import type { ProductClient } from '@app/product/[id]/_lib/getProduct';
import { useQuery, useQueryClient } from '@tanstack/react-query';

export function useFeedDetail(productId: string) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: ['product', +productId],
    queryFn: ({ signal }) => getProductClient(productId, signal),
    initialData: () => {
      // 리스트 캐시에서 초기 데이터(썸네일 등) 가져오기
      return queryClient.getQueryData<ProductClient>(['product', +productId]);
    }
    // placeholderData: () => {
    //   // 리스트 캐시에서 초기 데이터(썸네일 등) 가져오기
    //   return queryClient.getQueryData<ProductClient>(['product', +productId]);
    // }
    // staleTime: 60000 // 1분 동안은 캐시된 데이터 사용
  });
}
