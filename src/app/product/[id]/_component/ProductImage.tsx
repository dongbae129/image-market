import { Product } from '@prisma/client';
import Image, { type ImageLoaderProps } from 'next/image';
import { RefObject, useState } from 'react';
import { UserHashtagHit } from '../page';
import ProductProBadge from '@components/ProductProBadge';
import loadProductImage from '../_lib/llTest';

type ProductImageProps = {
  product: (Product & UserHashtagHit) | undefined;
  artworkRef?: RefObject<HTMLElement>;
};
function ProductImage({ product, artworkRef }: ProductImageProps) {
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  if (!product) return null;
  const image = product.image.endsWith('.jpeg')
    ? product.image.replace(/\.jpeg$/i, '.jpg')
    : product.image;
  const retryImage = () => {
    const now = Date.now();
    setRetry((previous) => Math.max(now, previous + 1));
    setLoadFailed(false);
  };
  const loadRetriedImage = ({ src, width, quality }: ImageLoaderProps) =>
    `${loadProductImage({ src, width, quality })}&retry=${retry}`;

  return (
    <article className="product-panel product-visual" ref={artworkRef}>
      <div className="product-art">
        {loadFailed ? (
          <div className="product-image-recovery product-art-recovery">
            <p role="alert">이미지를 불러오지 못했습니다.</p>
            <button
              className="product-image-recovery-action"
              type="button"
              onClick={retryImage}
            >
              이미지 다시 불러오기
            </button>
          </div>
        ) : (
          <>
            <Image
              src={`736x/${image}`}
              alt={product.title}
              fill
              sizes="(max-width: 680px) 100vw, 65vw"
              priority={!retry}
              loading={retry ? 'eager' : undefined}
              loader={retry ? loadRetriedImage : undefined}
              onError={() => setLoadFailed(true)}
            />
            {product.auth && <ProductProBadge />}
          </>
        )}
      </div>
    </article>
  );
}
export default ProductImage;
