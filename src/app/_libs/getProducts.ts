import type { Product } from '@prisma/client';

type FeedProduct = Pick<
  Product,
  'id' | 'image' | 'title' | 'auth' | 'ratio' | 'dominantColor'
>;

export const getProducts = async ({
  pageParam = 0
}): Promise<{ products: FeedProduct[] }> => {
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/api/product?id=${pageParam}`,
      {
        next: {
          tags: ['getProducts']
        }
      }
    );
    if (!res.ok) throw new Error('Products request failed');
    const data = await res.json();
    if (!Array.isArray(data.products))
      throw new Error('Invalid products response');
    return data;
  } catch (error) {
    console.error(error);
    throw new Error('products server fail');
  }
};
