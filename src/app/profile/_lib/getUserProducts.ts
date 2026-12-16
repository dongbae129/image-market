import type { Product } from '@prisma/client';

export const getUserProducts = async (
  userId: string,
  pageParam = 0,
  includeFailed = false,
  accessToken?: string
): Promise<{ products: Product[] }> => {
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL || ''}/api/user/${userId}/products?cursor=${pageParam}${includeFailed ? '&includeFailed=1' : ''}`,
      includeFailed
        ? {
            cache: 'no-store',
            credentials: 'include',
            headers: accessToken
              ? { Authorization: `Bearer ${accessToken}` }
              : undefined
          }
        : {
            next: {
              tags: ['userProducts', userId]
            }
          }
    );
    if (!res.ok) throw new Error('Failed to load profile products');
    return res.json();
  } catch (error) {
    console.error(error);
    throw new Error('products server fail');
  }
};
