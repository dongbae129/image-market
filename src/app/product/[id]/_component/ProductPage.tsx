'use client';
import ProductChat from '@app/product/[id]/_component/ProductChat';
import ProductChatForm from '@app/product/[id]/_component/ProductChatForm';
import ProductImage from '@app/product/[id]/_component/ProductImage';
import ProductInfo from '@app/product/[id]/_component/ProductInfo';
import { getProductClient } from '../_lib/getProductClient';
import { UserHashtagHit } from '@app/product/[id]/page';
import LoadingSkeleton from '@components/LoadingSkeleton';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import { Product } from '@prisma/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef } from 'react';

type ProductDetailType = {
  ok: boolean;
  product: Product &
    UserHashtagHit & { versions: { id: number; version: number }[] };
};
type ProductPageProps = {
  id: string;
  ownerEmail?: string;
};

const formatCount = (value?: number) =>
  new Intl.NumberFormat('ko-KR').format(value ?? 0);

function ProductImageFailure({ product }: { product: Product }) {
  const { data: currentUser } = useCurrentUser();
  const canManage = currentUser?.ok && currentUser.user?.id === product.userId;

  return (
    <main className="product-detail">
      <section className="product-empty product-image-recovery">
        <h1>이미지 처리에 실패했습니다.</h1>
        <p>{product.title}</p>
        {canManage && (
          <Link
            className="product-image-recovery-action"
            href={`/product/${product.id}/setting`}
          >
            이미지 다시 올리기
          </Link>
        )}
      </section>
    </main>
  );
}

export default function ProductPage({ id, ownerEmail }: ProductPageProps) {
  const trackedHitProductRef = useRef<string | undefined>(undefined);
  const client = useQueryClient();
  const { data, isError, refetch } = useQuery<ProductDetailType>({
    queryKey: ['product', id],
    queryFn: ({ queryKey, signal }) => {
      const status =
        client.getQueryData<ProductDetailType>(queryKey)?.product?.status;
      return getProductClient(
        id,
        signal,
        status === 'PROCESSING' || status === 'FAILED'
      );
    },
    staleTime: 2 * 1000,
    refetchInterval: (query) =>
      !query.state.error && query.state.data?.product?.status === 'PROCESSING'
        ? 2_000
        : false
  });
  const product = data?.product;

  useEffect(() => {
    if (trackedHitProductRef.current === id) return;
    trackedHitProductRef.current = id;
    fetch(`/api/product/${id}`, { method: 'POST', keepalive: true }).catch(
      () => undefined
    );
  }, [id]);

  if (isError && product?.status !== 'READY')
    return (
      <main className="product-detail">
        <div className="product-empty">
          <p>상품 정보를 불러오지 못했습니다.</p>
          <button type="button" onClick={() => void refetch()}>
            다시 시도
          </button>
        </div>
      </main>
    );
  if (product?.status === 'PROCESSING') return <LoadingSkeleton />;
  if (product?.status === 'FAILED')
    return <ProductImageFailure product={product} />;
  if (!product)
    return (
      <main className="product-detail">
        <p className="product-empty">상품 정보를 불러오지 못했습니다.</p>
      </main>
    );

  return (
    <main className="product-detail">
      <section className="product-detail-grid" aria-label="작품 상세">
        <div className="product-main-column">
          <ProductImage key={product.image} product={product} />
        </div>
        <aside className="product-sidebar">
          <ProductInfo productId={id} data={data} ownerEmail={ownerEmail} />
          <div className="product-stats" aria-label="작품 반응 및 조회수">
            <span>
              <b aria-hidden="true">♡</b>
              {formatCount(product.likesCount)} 좋아요
            </span>
            <span>
              <b aria-hidden="true">◉</b>
              {formatCount(product.productHit?.hit)} 조회
            </span>
            <span>
              <b aria-hidden="true">▤</b>
              {formatCount(product.commentsCount)} 댓글
            </span>
          </div>
          <ProductChat data={data} totalCount={product.commentsCount} />
          <ProductChatForm data={data} />
        </aside>
      </section>
    </main>
  );
}
