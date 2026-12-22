import { Product, User } from '@prisma/client';

export type ProductClient = {
  ok: boolean;
  product: Product & {
    user: Pick<User, 'id' | 'name' | 'image'> &
      Partial<Pick<User, 'deletionStatus'>>;
  };
  timeExpired?: 'R' | 'F' | 'P';
};

export const getProduct = async (
  productId: string,
  accessToken?: string
): Promise<ProductClient> => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/api/product/${productId}`,
    {
      cache: 'no-store',
      headers: accessToken
        ? { Authorization: `Bearer ${accessToken}` }
        : undefined,
      next: {
        tags: ['product', productId]
      }
    }
  );

  if (!res.ok) throw new Error('상품 정보를 불러오지 못했습니다.');
  return res.json();
};
