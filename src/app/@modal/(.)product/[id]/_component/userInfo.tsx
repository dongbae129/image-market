'use client';
import { useFeedDetail } from '@app/@modal/(.)product/[id]/_lib/useFeedQuery';
import { profileAvatarSrc } from '@libs/profileAvatar';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import { ArrowUpRight } from 'lucide-react';

type Props = {
  productId: string;
};
export default function UserInfo({ productId }: Props) {
  const { data } = useFeedDetail(productId);
  const { data: currentUser } = useCurrentUser();
  const author = data?.product?.user;
  const email =
    currentUser?.ok && author && currentUser.user?.id === author.id
      ? currentUser.user.email
      : undefined;
  return (
    <div className="flex items-center space-x-2">
      <div className="flex overflow-hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-200">
        <img
          src={profileAvatarSrc(author?.image)}
          alt=""
          className="w-full h-full object-cover"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-bold text-gray-900">
          {author && (author.name || '사용자')}
        </span>
        {email && (
          <span className="break-all text-xs text-gray-600">{email}</span>
        )}
      </div>
      {productId && (
        // A document navigation opens the standalone product route from the modal.
        <a
          href={`/product/${encodeURIComponent(productId)}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-indigo-600"
        >
          상세 보기 <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
