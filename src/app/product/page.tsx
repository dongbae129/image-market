import MasonryGrid from '@app/_components/MasonryFeed';
import { parseSearch } from '@libs/search';
import { searchProducts } from '@libs/server/search';

export default async function ProductPage({
  searchParams
}: {
  searchParams: Promise<{ search?: string | string[] }>;
}) {
  const search = parseSearch((await searchParams).search);
  const initialSearchPage = search
    ? await searchProducts(search, null).catch((error) => {
        console.error('Failed to load the initial product search page', error);
        return undefined;
      })
    : undefined;
  return (
    <main className="mx-auto max-w-[1440px] px-6 py-6">
      <h1 className="mb-4 text-xl font-semibold">
        {search ? `“${search}” Feen 검색 결과` : 'Feen 검색'}
      </h1>
      {search ? (
        <MasonryGrid
          key={search}
          search={search}
          initialSearchPage={initialSearchPage}
          ssrItemCount={initialSearchPage?.products.length}
        />
      ) : (
        <p className="text-sm text-slate-600">
          {search === null
            ? '검색어를 100자·10단어 이내로 입력해 주세요.'
            : '상단 검색창에 검색어를 입력해 주세요.'}
        </p>
      )}
    </main>
  );
}
