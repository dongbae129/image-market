import { useState } from 'react';
import Image, { type ImageLoader } from 'next/image';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import loadImage from '@app/product/[id]/_lib/llTest';

type Props = {
  image: string;
  status: string;
  label: string;
  replacementHref?: string;
  onOpen: () => void;
};

const tileClass =
  'relative h-28 w-28 shrink-0 overflow-hidden rounded-[10px] bg-slate-100';
const recoveryClass =
  'rounded px-2 py-1 font-semibold text-indigo-700 underline underline-offset-2 hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

function ThumbnailSkeleton({ label }: { label?: string }) {
  return (
    <div
      role={label ? 'status' : undefined}
      aria-label={label}
      className="absolute inset-0 flex animate-pulse items-center justify-center bg-slate-200"
    >
      <Loader2
        aria-hidden="true"
        className="h-5 w-5 animate-spin text-slate-500"
      />
    </div>
  );
}

export default function BoardImageThumbnail({
  image,
  status,
  label,
  replacementHref,
  onOpen
}: Props) {
  const [requestState, setRequestState] = useState<
    'loading' | 'loaded' | 'failed'
  >('loading');
  const [retryToken, setRetryToken] = useState(0);

  const retry = () => {
    setRequestState('loading');
    setRetryToken((previous) => Math.max(Date.now(), previous + 1));
  };
  const retryLoader: ImageLoader = ({ src, width, quality }) =>
    `${loadImage({ src, width, quality })}&retry=${retryToken}`;

  if (
    status === 'FAILED' ||
    (status === 'READY' && requestState === 'failed')
  ) {
    return (
      <div
        role="group"
        aria-label={label}
        className={`${tileClass} flex flex-col items-center justify-center gap-1 px-2 text-center text-[10px] text-slate-600`}
      >
        <p>
          {status === 'FAILED'
            ? '이미지 처리 실패'
            : '이미지를 불러오지 못했습니다'}
        </p>
        {status === 'READY' ? (
          <button
            type="button"
            aria-label={`${label} 다시 불러오기`}
            className={recoveryClass}
            onClick={retry}
          >
            다시 불러오기
          </button>
        ) : (
          replacementHref && (
            <Link
              href={replacementHref}
              aria-label={`${label} 이미지 교체`}
              className={recoveryClass}
            >
              이미지 교체
            </Link>
          )
        )}
      </div>
    );
  }

  if (status !== 'READY') {
    return (
      <div className={tileClass}>
        <ThumbnailSkeleton label={`${label} 처리 중`} />
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      className={tileClass}
    >
      {requestState === 'loading' && <ThumbnailSkeleton />}
      <Image
        key={retryToken}
        className={`object-cover object-top transition-opacity duration-200 ${requestState === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
        src={`474x/${image}`}
        loader={retryToken ? retryLoader : undefined}
        alt={label}
        fill
        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 250px"
        onLoad={() => setRequestState('loaded')}
        onError={() => setRequestState('failed')}
      />
    </button>
  );
}
