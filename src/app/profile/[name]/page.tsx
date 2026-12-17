import { Product } from '@prisma/client';
import {
  dehydrate,
  HydrationBoundary,
  QueryClient
} from '@tanstack/react-query';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import {
  getBoardsServer,
  profileBoardsKey
} from '@app/board/_lib/getBoardsServer';
import { getUserProducts } from '@app/profile/_lib/getUserProducts';
import ProfilePage from '@app/profile/_component/ProfilePage';
import {
  getUserInfo,
  type ProfileResponse
} from '@app/profile/_lib/getUserInfo';
import {
  profileProductsKey,
  profileUserKey
} from '@app/profile/_lib/profileQueries';

type Props = {
  params: Promise<{
    name: string;
  }>;
  searchParams: Promise<{ tab?: string | string[]; page?: string | string[] }>;
};
export interface GetProductsResponse {
  // ok: boolean;
  products: Product[];
}

// Check the SSR thumbnails when the initial masonry layout becomes visible.
const prepareThumbnails = `(() => {
  function prepare() {
    for (const image of document.querySelectorAll('img[data-profile-thumbnail]')) {
      if (image.dataset.thumbnailDisplay === 'fade') continue;

      if (image.complete && image.naturalWidth > 0) {
        image.dataset.thumbnailDisplay = 'immediate';
      } else {
        image.dataset.thumbnailDisplay = 'loading';
        image.addEventListener('load', () => {
          if (image.dataset.thumbnailDisplay === 'loading') {
            image.dataset.thumbnailDisplay = 'fade';
          }
        }, { once: true });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', prepare, { once: true });
  } else {
    prepare();
  }
})();`;

export default async function MyProducts({ params, searchParams }: Props) {
  const { name } = await params;
  if (!/^\d+$/.test(name) || Number(name) <= 0 || Number(name) > 2_147_483_647)
    notFound();
  const { tab, page } = await searchParams;
  const activeTab = Array.isArray(tab) ? tab[0] : tab;
  const requestedPage = Number(Array.isArray(page) ? page[0] : page);
  const pageNumber =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const boardPage = activeTab === 'boards' ? pageNumber : undefined;

  const queryClient = new QueryClient();
  await Promise.all([
    queryClient.prefetchQuery({
      queryKey: profileUserKey(name),
      queryFn: () => getUserInfo(name)
    }),
    boardPage !== undefined
      ? queryClient.prefetchQuery({
          queryKey: profileBoardsKey(name, boardPage),
          queryFn: ({ signal }) =>
            getBoardsServer(boardPage, name, undefined, signal)
        })
      : undefined
  ]);
  const profile = queryClient.getQueryData<ProfileResponse>(
    profileUserKey(name)
  );
  const isOwner = Boolean(profile?.ok && profile.user.email !== undefined);
  const productsKey = profileProductsKey(name, isOwner);
  if (boardPage === undefined) {
    const accessToken = isOwner
      ? (await cookies()).get('accessToken')?.value
      : undefined;
    await queryClient.prefetchInfiniteQuery({
      queryKey: productsKey,
      queryFn: ({ pageParam = 0 }) =>
        getUserProducts(name, pageParam, isOwner, accessToken),
      initialPageParam: 0
    });
  }
  // await queryClient.prefetchInfiniteQuery({
  //   queryKey: ['userProducts', name],
  //   queryFn: ({ pageParam = 0 }) => getUserProducts(name, pageParam),
  //   initialPageParam: 0
  // });

  const initialQueryData: { pages?: GetProductsResponse[] } | undefined =
    queryClient.getQueryData(productsKey);
  let ssrItemCount = 0;
  if (initialQueryData?.pages?.[0]?.products) {
    ssrItemCount = initialQueryData.pages[0].products.length; // (e.g., 6)
  }
  const dehydratedState = dehydrate(queryClient);
  return (
    <div>
      <HydrationBoundary state={dehydratedState}>
        <ProfilePage
          ssrItemCount={ssrItemCount}
          name={name}
          boardPage={boardPage}
        />
      </HydrationBoundary>
      {ssrItemCount > 0 && (
        <script dangerouslySetInnerHTML={{ __html: prepareThumbnails }} />
      )}
    </div>
  );
  // const countRef = useRef<HTMLDivElement>(null);
  // const [divWidth, setDivWidth] = useState(0);
  // const { ref, inView } = useInView({
  //   threshold: 0.3
  // });
  // const router = useRouter();

  // const getProducts = ({ pageParam = 0 }) =>
  //   newAxios
  //     .get(`/api/user/${name}/products?id=${pageParam}`)
  //     .then((res) => res.data);

  // const { data, hasNextPage, fetchNextPage, isLoading, isFetchingNextPage } =
  //   useInfiniteQuery({
  //     queryKey: ['userProducts'],
  //     queryFn: getProducts,
  //     initialPageParam: 0,
  //     getNextPageParam: (lastPage, allPage) => {
  //       const lastPageLength = lastPage.products.length;
  //       if (lastPageLength === 0 || lastPageLength < 6) return undefined;
  //       return lastPageLength >= 6 && lastPage.products[lastPageLength - 1].id;
  //     },
  //     enabled: !!name
  //   });

  // useEffect(() => {
  //   if (countRef.current) {
  //     const test = +window
  //       .getComputedStyle(countRef.current)
  //       .getPropertyValue('width')
  //       .slice(0, -2);

  //     const size =
  //       +window
  //         .getComputedStyle(countRef.current)
  //         .getPropertyValue('font-size')
  //         .slice(0, -2) * 3;
  //     setDivWidth((test - size) / 4);
  //     console.log('in');
  //   }
  //   console.log('out');
  // }, []);
  // useEffect(() => {
  //   if (inView && hasNextPage) fetchNextPage();
  // }, [inView, hasNextPage, fetchNextPage]);
  // const convertUrl = (image: string) => {
  //   return image.endsWith('.jpeg') ? image.replace(/\.jpeg$/i, '.jpg') : image;
  // };
  // return (
  //   <div>
  //     <div className="product-wrap" ref={countRef}>
  //       <ResponsiveMasonry
  //         columnsCountBreakPoints={{ 350: 2, 750: 3, 900: 5, 1200: 6 }}
  //       >
  //         <Masonry
  //           /*columnsCount={masonryColumn}*/ gutter="1em"
  //           className="mas"
  //         >
  //           {data ? (
  //             data.pages.map((products) =>
  //               products.products.map((product: Product) => (
  //                 <div
  //                   key={product.id}
  //                   className="product"
  //                   style={{ height: divWidth * Number(product.ratio) }}
  //                   ref={ref}
  //                 >
  //                   {divWidth ? (
  //                     <Link href={`/product/${product.id}`} passHref>
  //                       <div className="imgwrap">
  //                         <NextImage
  //                           alt=""
  //                           // src={`/uploads/${product.image}`}
  //                           src={`474x/${convertUrl(product.image)}`}
  //                           // layout="fill"
  //                           fill={true}
  //                           // width={'100%'}
  //                           // height={divWidth * Number(product.ratio)}
  //                           sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 250px"
  //                           // objectFit="contain"
  //                           // style={{
  //                           //   // width: '100%',
  //                           //   height: divWidth * Number(product.ratio),
  //                           //   objectFit: 'fill'
  //                           // }}
  //                           // priority={true}
  //                         />
  //                       </div>
  //                     </Link>
  //                   ) : (
  //                     <></>
  //                   )}
  //                   <span className="product-title">{product.title}</span>
  //                 </div>
  //               ))
  //             )
  //           ) : (
  //             <></>
  //           )}
  //         </Masonry>
  //       </ResponsiveMasonry>
  //       {isFetchingNextPage ? (
  //         <div>Loading...</div>
  //       ) : (
  //         <div ref={ref} style={{ height: '100px' }}></div>
  //       )}
  //     </div>
  //     <style jsx>{`
  //       .arrow {
  //         z-index: 2;
  //         width: 6.67vw;
  //         height: 6.67vw;
  //         background-repeat: no-repeat;
  //         background-position: center;
  //         position: absolute;
  //         top: 50%;
  //         transform: translateY(-50%);
  //         color: transparent;
  //       }
  //       .main_wrap {
  //         position: relative;
  //       }
  //       .product-wrap {
  //         width: 94vw;
  //         margin: 0 auto;
  //         .imgwrap {
  //           position: relative;
  //           cursor: pointer;
  //           display: block;
  //           width: 100%;
  //           height: 90%;
  //           border-radius: 20px;
  //           overflow: hidden;
  //         }

  //         .product-title {
  //           display: inline-block;
  //         }
  //       }

  //       .imgwrap:hover {
  //         filter: brightness(60%);
  //       }
  //     `}</style>
  //   </div>
  // );
}
