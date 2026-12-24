'use client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useInView } from 'react-intersection-observer';
import { useEffect, useRef, useState, useMemo } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual'; // 가상화 훅 추가
import { normalizeRatio } from '@app/_libs/normalizeRatio';
import styles from '@app/_components/MasonryFeed.module.scss';
import Image from 'next/image';
// import PreloadLink from '@components/PreLoadLink';
import Link from 'next/link';
import { Settings } from 'lucide-react';
import ProductProBadge from '@components/ProductProBadge';
import { useProfileUser } from '@app/profile/_lib/useProfileUser';
import { profileProductsKey } from '@app/profile/_lib/profileQueries';
import { getUserProducts } from '@app/profile/_lib/getUserProducts';
import { privateApi } from '@libs/client/axiosIntercepotr';
import type { Product } from '@prisma/client';
import thumbnailStyles from './ProfileThumbnail.module.css';

function prepareThumbnail(image: HTMLImageElement | null) {
  if (image && !image.dataset.thumbnailDisplay) {
    image.dataset.thumbnailDisplay =
      image.complete && image.naturalWidth > 0 ? 'immediate' : 'loading';
  }
}

function ProfileThumbnail({
  src,
  title,
  eager
}: {
  src: string;
  title: string;
  eager: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-100 p-4 text-center text-sm text-slate-700">
        <span className="font-semibold">{title}</span>
        <span className="text-xs">이미지를 불러오지 못했습니다.</span>
      </div>
    );
  }

  return (
    <Image
      ref={prepareThumbnail}
      src={src}
      alt={title}
      fill
      sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 250px"
      priority={eager}
      loading={eager ? 'eager' : 'lazy'}
      data-profile-thumbnail
      suppressHydrationWarning
      onLoad={({ currentTarget }) => {
        if (currentTarget.dataset.thumbnailDisplay === 'loading') {
          currentTarget.dataset.thumbnailDisplay = 'fade';
        }
      }}
      onError={() => setFailed(true)}
      className={`object-cover ${thumbnailStyles.thumbnail}`}
    />
  );
}

// type ProductProps = {
//   ok: boolean;
//   product: Product;
// };
// --- 상수 및 유틸 ---
const GAP = 16;
const MIN_CARD_WIDTH = 220;

function calculateOptimalLayout(containerWidth: number) {
  if (!containerWidth || containerWidth <= 0) {
    return { columnWidth: MIN_CARD_WIDTH, columnCount: 1 };
  }

  const maxPossibleColumns = Math.max(
    1,
    Math.floor((containerWidth + GAP) / (MIN_CARD_WIDTH + GAP))
  );
  const idealWidth =
    (containerWidth - (maxPossibleColumns - 1) * GAP) / maxPossibleColumns;

  let columnCount = maxPossibleColumns;
  let columnWidth = idealWidth;

  if (idealWidth < MIN_CARD_WIDTH && maxPossibleColumns > 1) {
    columnCount = maxPossibleColumns - 1;
    if (columnCount < 1) columnCount = 1;
    columnWidth = (containerWidth - (columnCount - 1) * GAP) / columnCount;
    columnWidth = Math.max(MIN_CARD_WIDTH, columnWidth);
  }

  return { columnWidth: Math.floor(columnWidth), columnCount };
}

export default function UserMasnoryProducts({
  ssrItemCount = 0,
  name
}: {
  ssrItemCount: number;
  name: string;
}) {
  const { ref: inViewRef, inView } = useInView({ threshold: 0.5 });
  const containerRef = useRef<HTMLDivElement>(null);
  const [enableTransitions, setEnableTransitions] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [layoutParams, setLayoutParams] = useState({
    columnWidth: 0,
    columnCount: 0
  });
  const { data: profile, isPending: profilePending } = useProfileUser(name);
  const isOwner = Boolean(profile?.ok && profile.user.email !== undefined);
  // --- 1. Window Virtualizer 설정 ---
  // 별도의 element ref 없이 브라우저 window 스크롤을 감지합니다.
  const virtualizer = useWindowVirtualizer({
    count: 0, // Masonry는 row 기반이 아니므로 count를 0으로 두고 scrollOffset만 활용합니다.
    estimateSize: () => 0,
    overscan: 0
  });

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, status } =
    useInfiniteQuery({
      queryKey: profileProductsKey(name, isOwner),
      queryFn: async ({ pageParam, signal }) => {
        if (!isOwner) return getUserProducts(name, pageParam);
        const { data } = await privateApi.get<{ products: Product[] }>(
          `/api/user/${name}/products`,
          { params: { cursor: pageParam, includeFailed: 1 }, signal }
        );
        return data;
      },
      initialPageParam: 0,
      enabled: !profilePending,
      staleTime: 5_000,
      getNextPageParam: (lastPage) => {
        const { products } = lastPage;
        if (products.length < 6) return undefined;
        return products[products.length - 1].id;
      }
    });

  // 무한 스크롤 트리거
  useEffect(() => {
    if (inView && hasNextPage && !isFetchingNextPage && status !== 'error') {
      fetchNextPage();
    }
  }, [inView, hasNextPage, isFetchingNextPage, fetchNextPage, status]);

  // Hydration 및 리사이즈 이벤트
  useEffect(() => {
    setIsHydrated(true);
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;

    const updateLayoutParams = () => {
      if (containerRef.current) {
        const params = calculateOptimalLayout(containerRef.current.offsetWidth);
        setLayoutParams((prevParams) => {
          if (
            params.columnWidth !== prevParams.columnWidth ||
            params.columnCount !== prevParams.columnCount
          ) {
            return params;
          }
          return prevParams;
        });
      }
    };

    const handleResize = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(updateLayoutParams, 150);
    };

    updateLayoutParams();
    const transitionTimer = setTimeout(() => {
      setEnableTransitions(true);
    }, 150);

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(debounceTimer);
      clearTimeout(transitionTimer);
    };
  }, []);

  // 전체 데이터 플랫화
  const allItems = useMemo(
    () => data?.pages?.flatMap((page) => page?.products) ?? [],
    [data]
  );

  // --- 2. 전체 아이템 위치 계산 (기존 로직 유지) ---
  // 가상화를 하더라도 전체 높이를 알아야 스크롤바가 유지되므로 위치 계산은 전체 다 수행합니다.
  const { positions, containerHeight } = useMemo(() => {
    if (
      !isHydrated ||
      !containerRef.current ||
      allItems.length === 0 ||
      layoutParams.columnCount === 0
    ) {
      return { positions: [], containerHeight: 'auto' };
    }

    type Position = {
      top: number;
      left: number;
      width: number;
      height: number;
    };
    const { columnWidth, columnCount } = layoutParams;
    const columnHeights: number[] = new Array(columnCount).fill(0);
    const newPositions: Position[] = [];

    allItems.forEach((item) => {
      let shortestColumnIndex = 0;
      for (let i = 1; i < columnCount; i++) {
        if (columnHeights[i] < columnHeights[shortestColumnIndex]) {
          shortestColumnIndex = i;
        }
      }

      const top = columnHeights[shortestColumnIndex];
      const left = shortestColumnIndex * (columnWidth + GAP);
      const itemHeight = columnWidth * normalizeRatio(Number(item.ratio));

      columnHeights[shortestColumnIndex] += itemHeight + GAP;
      newPositions.push({ top, left, width: columnWidth, height: itemHeight });
    });

    return {
      positions: newPositions,
      containerHeight: Math.max(0, ...columnHeights) - GAP
    };
  }, [allItems, isHydrated, layoutParams]);

  // --- 3. 뷰포트 기반 렌더링 아이템 필터링 (가상화 핵심) ---
  const visibleItems = useMemo(() => {
    // Hydration 전이거나 위치 계산이 안 됐으면, 초기 SSR 아이템만 리턴하거나 빈 배열
    if (!isHydrated || positions.length === 0) {
      return allItems.slice(0, ssrItemCount).map((item, index) => ({
        item,
        index,
        pos: null // 초기엔 위치 정보 없음 (early script가 처리)
      }));
    }

    const scrollY = virtualizer.scrollOffset || 0;
    // 윈도우 높이 (SSR일 땐 기본값)
    const windowHeight =
      typeof window !== 'undefined' ? window.innerHeight : 1000;

    // 버퍼: 위아래로 800px 정도 미리 렌더링해서 스크롤 시 깜빡임 방지
    const buffer = 800;
    const rangeStart = scrollY - buffer;
    const rangeEnd = scrollY + windowHeight + buffer;

    // 전체 아이템 중 현재 보고 있는 범위에 겹치는 것만 필터링
    const visibleResults = [];
    for (let i = 0; i < allItems.length; i++) {
      const pos = positions[i];
      if (!pos) continue;

      const itemBottom = pos.top + pos.height;
      // 아이템의 바닥이 범위 시작보다 아래 && 아이템 머리가 범위 끝보다 위
      if (itemBottom > rangeStart && pos.top < rangeEnd) {
        visibleResults.push({
          item: allItems[i],
          index: i,
          pos: pos
        });
      }
    }
    return visibleResults;
  }, [allItems, positions, virtualizer.scrollOffset, isHydrated, ssrItemCount]);

  return (
    <>
      <div
        ref={containerRef}
        data-masonry-container="true"
        className="relative mx-auto"
        style={{
          // 전체 컨테이너 높이를 명시해야 스크롤바가 정상적으로 생성됨
          height:
            isHydrated && typeof containerHeight === 'number'
              ? `${containerHeight}px`
              : 'auto',
          transition: enableTransitions ? 'height 300ms ease' : 'none'
        }}
        suppressHydrationWarning
      >
        {visibleItems.map(({ item, index, pos }) => {
          const isClientItem = index >= ssrItemCount;
          const convertedUrl = item.image.endsWith('.jpeg')
            ? item.image.replace(/\.jpeg$/i, '.jpg')
            : item.image;
          return (
            <div
              suppressHydrationWarning
              key={item.id}
              data-masonry-item="true"
              data-ratio={item.ratio}
              data-client-item={isClientItem ? 'true' : undefined}
              className={`${styles.card} rounded-lg overflow-hidden absolute`}
              style={{
                ...(isHydrated && pos
                  ? {
                      width: `${pos.width}px`,
                      height: `${pos.height}px`,
                      transform: `translate(${pos.left}px, ${pos.top}px)`,
                      // willChange 최적화 추가: 브라우저에게 변화 힌트 제공
                      willChange: 'transform',
                      transition: enableTransitions
                        ? 'transform 300ms ease-in-out, width 150ms ease-in-out'
                        : 'none'
                    }
                  : {
                      // SSR 초기 상태 (early script가 처리할 영역)
                      width: `${MIN_CARD_WIDTH}px`,
                      aspectRatio: `${normalizeRatio(+item.ratio)}`,
                      visibility: 'hidden',
                      top: 0,
                      left: 0
                    }),
                backgroundColor: item.dominantColor || '#f1f5f9'
              }}
            >
              {item.status === 'FAILED' || item.status === 'PROCESSING' ? (
                <div className="flex h-full flex-col items-center justify-center gap-1 bg-slate-100 p-4 text-center text-slate-700">
                  <span className="text-sm font-semibold">{item.title}</span>
                  <span className="text-xs">
                    {item.status === 'FAILED'
                      ? '이미지 처리 실패'
                      : '이미지 처리 중'}
                  </span>
                  {isOwner && (
                    <Link
                      href={`/product/${item.id}/setting`}
                      className="text-xs font-semibold text-indigo-700 underline"
                    >
                      이미지 다시 올리기
                    </Link>
                  )}
                  {item.auth && <ProductProBadge />}
                </div>
              ) : (
                <a
                  href={`/product/${item.id}`}
                  className="relative block h-full w-full"
                >
                  <ProfileThumbnail
                    key={convertedUrl}
                    src={`474x/${convertedUrl}`}
                    title={item.title}
                    eager={index < 6}
                  />
                  {item.auth && <ProductProBadge />}
                </a>
              )}
              {isOwner && (
                <Link
                  href={`/product/${item.id}/setting`}
                  aria-label={`${item.title} 설정`}
                  className="absolute right-2 top-2 z-20 flex size-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md transition hover:bg-indigo-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                >
                  <Settings size={16} aria-hidden="true" />
                </Link>
              )}
            </div>
          );
        })}
      </div>

      <div ref={inViewRef} className="h-10 w-full" />
      {isFetchingNextPage && (
        <p className="text-center py-4 text-gray-400 text-sm">
          Loading more...
        </p>
      )}

      {status === 'error' && (
        <p role="alert" className="text-center py-4 text-sm">
          상품 목록을 불러오지 못했습니다.{' '}
          <button type="button" onClick={() => void fetchNextPage()}>
            다시 시도
          </button>
        </p>
      )}
      {!hasNextPage && status === 'success' && (
        <p className="text-center py-10 text-gray-400 text-sm">
          No more items to load.
        </p>
      )}
    </>
  );
}
