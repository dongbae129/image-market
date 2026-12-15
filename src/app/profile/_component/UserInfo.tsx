'use client';
import { privateApi } from '@libs/client/axiosIntercepotr';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import { profileAvatarSrc } from '@libs/profileAvatar';
import { User } from '@prisma/client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
type Props = {
  name: string;
  ownerEmail?: User['email'];
};
type ProfileUser = Pick<
  User,
  'id' | 'name' | 'image' | 'followed' | 'following'
> &
  Partial<Pick<User, 'email' | 'emailActive' | 'coin' | 'bonusCoupon'>>;
type UserResponse = {
  ok: boolean;
  user: ProfileUser;
};
export default function UserInfo({ name, ownerEmail }: Props) {
  const tags = ['이건', '나중에', '테스트', '할게'];
  const { data: currentUser } = useCurrentUser();

  const { data } = useQuery<UserResponse>({
    queryKey: ['userInfo', name],
    queryFn: async () => {
      const res = await privateApi(`/api/user/${name}`);
      return res.data;
    }
  });
  if (!data?.user) return null;
  const owner =
    currentUser?.ok && currentUser.user?.id === data.user.id
      ? currentUser.user
      : undefined;
  const profile = owner ?? data.user;
  const email = currentUser === undefined ? ownerEmail : owner?.email;
  return (
    <section className="flex flex-col items-center text-center pb-10 border-b border-slate-200/80">
      {/* 프로필 이미지 */}
      <div className="w-20 h-20 rounded-full bg-white border border-slate-200 flex items-center justify-center overflow-hidden shadow-sm mb-4">
        <img
          src={profileAvatarSrc(profile.image)}
          alt=""
          className="h-full w-full object-cover"
        />
      </div>

      {/* 이름 및 아이디 */}
      <div className="space-y-1">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          {profile.name}
        </h1>
        {email && <p className="text-xs text-slate-400 font-mono">{email}</p>}
      </div>

      {/* 태그 리스트 */}
      <div className="flex flex-wrap gap-1.5 justify-center mt-3">
        {tags.map((tag) => (
          <span
            key={tag}
            className="px-2.5 py-0.5 text-[11px] text-slate-500 bg-slate-200/50 rounded-full font-medium"
          >
            #{tag}
          </span>
        ))}
      </div>

      {/* 통계 정보 (텍스트 위주로 가볍게 표현) */}
      <div className="flex items-center gap-4 mt-5 text-xs text-slate-500">
        <div>
          <span>팔로워 </span>
          <span className="font-semibold text-slate-800">
            {data?.user?.followed}
          </span>
        </div>
        <div className="w-px h-3 bg-slate-200" />
        <div>
          <span>팔로잉 </span>
          <span className="font-semibold text-slate-800">
            {data?.user?.following}
          </span>
        </div>
      </div>

      {/* 액션 버튼 그룹 (둥근 알약 모양으로 나란히 배치) */}
      <div className="flex items-center gap-2 mt-5">
        <button className="px-4 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-full text-xs font-medium transition duration-150">
          공유
        </button>
        {owner && (
          <Link
            href="/profile/settings"
            className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 transition duration-150 hover:bg-slate-100"
          >
            프로필 수정
          </Link>
        )}
      </div>
    </section>
  );
}
