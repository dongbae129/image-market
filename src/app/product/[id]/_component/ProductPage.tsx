'use client';
import ProductChat from '@app/product/[id]/_component/ProductChat';
import ProductChatForm from '@app/product/[id]/_component/ProductChatForm';
import ProductImage from '@app/product/[id]/_component/ProductImage';
import ProductInfo from '@app/product/[id]/_component/ProductInfo';
import { getProduct } from '@app/product/[id]/_lib/getProduct';
import { UserHashtagHit } from '@app/product/[id]/page';
import LoadingSkeleton from '@components/LoadingSkeleton';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import { Product } from '@prisma/client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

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
  const artworkRef = useRef<HTMLElement>(null);
  const detailsPanelRef = useRef<HTMLElement>(null);
  const trackedHitProductRef = useRef<string | undefined>(undefined);
  const [detailsHeight, setDetailsHeight] = useState<number>();
  const { data } = useQuery<ProductDetailType>({
    queryKey: ['product', id],
    queryFn: () => getProduct(id) as unknown as ProductDetailType,
    staleTime: 2 * 1000,
    refetchInterval: (query) =>
      query.state.data?.product?.status === 'PROCESSING' ? 2_000 : false
  });
  const product = data?.product;

  useEffect(() => {
    if (trackedHitProductRef.current === id) return;
    trackedHitProductRef.current = id;
    fetch(`/api/product/${id}`, { method: 'POST', keepalive: true }).catch(
      () => undefined
    );
  }, [id]);

  useLayoutEffect(() => {
    const artwork = artworkRef.current;
    const detailsPanel = detailsPanelRef.current;
    if (!artwork || !detailsPanel) return;

    const syncPanelHeight = () => {
      if (window.innerWidth >= 681) {
        setDetailsHeight(artwork.getBoundingClientRect().height);
        detailsPanel.style.overflowY = 'auto';
      } else {
        setDetailsHeight(undefined);
        detailsPanel.style.overflowY = 'visible';
      }
    };

    syncPanelHeight();
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(syncPanelHeight);
    observer?.observe(artwork);
    window.addEventListener('resize', syncPanelHeight);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncPanelHeight);
    };
  }, [product?.id, product?.status]);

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
          <ProductImage
            key={product.image}
            product={product}
            artworkRef={artworkRef}
          />
        </div>
        <aside
          className="product-sidebar"
          ref={detailsPanelRef}
          style={detailsHeight ? { height: `${detailsHeight}px` } : undefined}
        >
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
