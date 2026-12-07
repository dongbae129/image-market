'use client';

import { ImageOff, Loader2 } from 'lucide-react';
import Image, { type ImageLoader } from 'next/image';
import { useState } from 'react';
import cdnLoader from '@app/product/[id]/_lib/llTest';

const coverStateClass =
  'absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-100 px-1 text-center text-[10px] font-medium text-slate-600';

export default function BoardCoverImage({
  image,
  status
}: {
  image: string;
  status: string;
}) {
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  if (status === 'PROCESSING')
    return (
      <div className={coverStateClass} role="status">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
        이미지 처리 중
      </div>
    );

  if (status === 'FAILED')
    return (
      <div className={coverStateClass}>
        <ImageOff size={16} aria-hidden="true" />
        이미지 처리 실패
      </div>
    );

  if (loadFailed)
    return (
      <div className={coverStateClass}>
        <span>이미지 로딩 실패</span>
        <button
          type="button"
          className="rounded px-1 py-0.5 font-semibold text-indigo-700 underline focus-visible:outline focus-visible:outline-indigo-600"
          onClick={() => {
            setRetry((previous) => Math.max(Date.now(), previous + 1));
            setLoadFailed(false);
          }}
        >
          다시 불러오기
        </button>
      </div>
    );

  const retryLoader: ImageLoader = ({ src, width, quality }) => {
    const url = new URL(cdnLoader({ src, width, quality }));
    url.searchParams.set('retry', String(retry));
    return url.toString();
  };

  return (
    <Image
      className="object-cover object-top"
      src={`474x/${image}`}
      alt="게시글 대표 이미지"
      sizes="(max-width: 639px) 80px, 96px"
      fill
      loader={retry ? retryLoader : undefined}
      onError={() => setLoadFailed(true)}
    />
  );
}
