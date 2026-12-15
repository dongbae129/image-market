'use client';
import React, { useState } from 'react';
import UserImage from './UserImage';
import ProductBtnModifty from './ProductBtnModifty';
import Input from '@app/_components/input';
import { useQuery } from '@tanstack/react-query';
import { HashTag, Product, ProductHit } from '@prisma/client';
import { useForm } from 'react-hook-form';
import ProductModal from './ProductModal';
import { getProduct } from '@app/product/[id]/_lib/getProduct';
import sanitizeHtml from 'sanitize-html';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import ReportButton from '@components/ReportButton';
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
type ProductInfoProps = {
  productId: string;
  data?: ProductDetailType;
  ownerEmail?: string;
};
function ProductInfo({
  productId,
  data: initialData,
  ownerEmail
}: ProductInfoProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const { register } = useForm();
  const { data: queryData } = useQuery<ProductDetailType>({
    queryKey: ['product', productId],
    queryFn: () =>
      getProduct(productId) as unknown as Promise<ProductDetailType>,
    enabled: !!productId && !initialData,
    initialData: initialData
  });
  const data = initialData?.product ? initialData : queryData;
  const product = data?.product;
  const { data: currentUserData } = useCurrentUser();
  const currentUser = currentUserData?.ok ? currentUserData.user : undefined;
  const canManage = Boolean(product && currentUser?.id === product.userId);
  const email =
    currentUserData === undefined
      ? ownerEmail
      : canManage
        ? currentUser?.email
        : undefined;
  const onClickDelete = () => setModalOpen((prev) => !prev);
  return (
    <>
      {canManage && (
        <ProductModal
          modalOpen={modalOpen}
          productId={productId}
          setModalOpen={setModalOpen}
        />
      )}
      {product && (
        <>
          <div className="productInfo">
            <UserImage user={product.user} email={email} />
            <ProductBtnModifty
              onClickDelete={onClickDelete}
              productId={productId}
              productAuth={product.auth}
              canManage={canManage}
              productVersionId={product.versions?.[0]?.id}
            />
            {canManage && (
              <div className="product-auth-control">
                <Input
                  label="checkAuth"
                  name="checkAuth"
                  type="checkbox"
                  register={register('checkAuth')}
                />
              </div>
            )}
          </div>
          {currentUser && !canManage && (
            <div className="mb-2 flex justify-end">
              <ReportButton
                targetType="PRODUCT"
                targetId={product.id}
                label="상품 신고"
              />
            </div>
          )}
          {product.user.deletionStatus === 'PENDING' && (
            <p className="my-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              판매자가 탈퇴를 신청했습니다. 이 계정의 상품은 현재 구매할 수
              없습니다.
            </p>
          )}
          <h1>{product.title}</h1>
          <div
            className="product-description"
            dangerouslySetInnerHTML={{
              __html: sanitizeHtml(product.description ?? '')
            }}
          />
          <div className="hashtagwrap" role="list" aria-label="작품 태그">
            {product.hashtag?.hashtag
              ?.split(',')
              .filter(Boolean)
              .map((hash, i) => (
                <span className="hashtag" key={`${hash}-${i}`}>
                  <span>#</span>
                  <span>{hash.trim()}</span>
                </span>
              ))}
          </div>
        </>
      )}
    </>
  );
}
export default ProductInfo;
