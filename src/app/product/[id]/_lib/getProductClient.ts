import { privateApi } from '@libs/client/axiosIntercepotr';
import type { ProductDetailType } from '../page';

export async function getProductClient(
  id: string,
  signal: AbortSignal,
  owner = false
) {
  const { data } = await privateApi.get<ProductDetailType>(
    `/api/product/${id}`,
    {
      signal,
      params: owner ? { owner: 1 } : undefined
    }
  );
  return data;
}
