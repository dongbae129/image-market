'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { boardHref, parseBoardCategory, parseSearch } from '@libs/search';
import {
  ChevronDown,
  Search,
  Image as ImageIcon,
  FileText
} from 'lucide-react';

type SearchType = 'feen' | 'board';

export default function SearchBox() {
  const pathname = usePathname();
  const params = useSearchParams();
  const board = pathname === '/board' || pathname.startsWith('/board/');
  const search =
    pathname === '/board' || pathname === '/product'
      ? (params?.get('search') ?? '')
      : '';
  const category =
    pathname === '/board' ? parseBoardCategory(params?.get('category')) : null;
  return (
    <SearchForm
      key={JSON.stringify([pathname, search, category])}
      board={board}
      search={search}
      category={category}
    />
  );
}

function SearchForm({
  board,
  search,
  category
}: {
  board: boolean;
  search: string;
  category: ReturnType<typeof parseBoardCategory>;
}) {
  const router = useRouter();
  const [searchType, setSearchType] = useState<SearchType>(
    board ? 'board' : 'feen'
  );
  const [query, setQuery] = useState(search);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState('');

  const selectedLabel = searchType === 'feen' ? 'Feen' : '게시판';

  return (
    <form
      className="relative w-full max-w-2xl"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const search = parseSearch(query);
        if (search === null) {
          setError('검색어를 100자·10단어 이내로 입력해 주세요.');
          return;
        }
        if (!search && searchType === 'feen') {
          setError('검색어를 입력해 주세요.');
          return;
        }
        setError('');
        setIsOpen(false);
        router.push(
          searchType === 'board'
            ? boardHref({ search, category, page: 1 })
            : `/product?${new URLSearchParams({ search })}`
        );
      }}
    >
      {/* Search Bar */}
      <div
        className="
          flex h-12 items-center
          rounded-full
          border border-gray-200
          bg-white
          px-2
          shadow-sm
          transition
          focus-within:border-gray-300
          focus-within:shadow-md
        "
      >
        {/* Search Type Selector */}
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-label={`검색 대상: ${selectedLabel}`}
          aria-expanded={isOpen}
          className="
            flex h-9 w-[108px] shrink-0
            items-center
            rounded-full
            bg-gray-100
            px-3
            transition
            hover:bg-gray-200
          "
        >
          {searchType === 'feen' ? (
            <ImageIcon size={16} strokeWidth={2} />
          ) : (
            <FileText size={16} strokeWidth={2} />
          )}

          <span className="flex-1 text-center text-sm font-medium text-gray-800">
            {selectedLabel}
          </span>

          <ChevronDown
            size={15}
            strokeWidth={2}
            className={`transition-transform ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {/* Search Input */}
        <input
          type="text"
          aria-label="검색어"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setError('');
          }}
          placeholder="검색어를 입력하세요."
          className="
            min-w-0
            flex-1
            bg-transparent
            px-4
            text-sm
            text-gray-900
            outline-none
            placeholder:text-gray-400
          "
        />

        {/* Search Button */}
        <button
          type="submit"
          aria-label="검색"
          className="
            flex h-9 w-9 shrink-0
            items-center justify-center
            rounded-full
            text-gray-600
            transition
            hover:bg-gray-100
          "
        >
          <Search size={20} strokeWidth={2} />
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="absolute left-2 top-full z-50 rounded bg-white px-2 py-1 text-xs text-rose-700 shadow"
        >
          {error}
        </p>
      )}

      {/* Dropdown */}
      {isOpen && (
        <div
          className="
            absolute left-2 top-14 z-50
            w-[108px]
            overflow-hidden
            rounded-xl
            border border-gray-200
            bg-white
            p-1
            shadow-lg
          "
        >
          <button
            type="button"
            onClick={() => {
              setSearchType('feen');
              setIsOpen(false);
            }}
            className={`
              flex w-full items-center
              gap-2
              rounded-lg
              px-3 py-2.5
              text-sm
              transition
              ${
                searchType === 'feen'
                  ? 'bg-gray-100 font-medium text-gray-900'
                  : 'text-gray-600 hover:bg-gray-50'
              }
            `}
          >
            <ImageIcon size={16} />

            <span className="flex-1 text-left">Feen</span>

            {searchType === 'feen' && <span className="text-xs">✓</span>}
          </button>

          <button
            type="button"
            onClick={() => {
              setSearchType('board');
              setIsOpen(false);
            }}
            className={`
              flex w-full items-center
              gap-2
              rounded-lg
              px-3 py-2.5
              text-sm
              transition
              ${
                searchType === 'board'
                  ? 'bg-gray-100 font-medium text-gray-900'
                  : 'text-gray-600 hover:bg-gray-50'
              }
            `}
          >
            <FileText size={16} />

            <span className="flex-1 text-left">게시판</span>

            {searchType === 'board' && <span className="text-xs">✓</span>}
          </button>
        </div>
      )}
    </form>
  );
}
