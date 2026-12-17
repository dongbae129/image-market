'use client';
import { profileAvatarSrc } from '@libs/profileAvatar';
import { useProfileUser } from '@app/profile/_lib/useProfileUser';
import Link from 'next/link';
type Props = {
  name: string;
};
export default function UserInfo({ name }: Props) {
  const tags = ['이건', '나중에', '테스트', '할게'];
  const { data } = useProfileUser(name);
  if (!data?.ok) return null;
  const profile = data.user;
  const email = profile.email;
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
            {profile.followed}
          </span>
        </div>
        <div className="w-px h-3 bg-slate-200" />
        <div>
          <span>팔로잉 </span>
          <span className="font-semibold text-slate-800">
            {profile.following}
          </span>
        </div>
      </div>

      {/* 액션 버튼 그룹 (둥근 알약 모양으로 나란히 배치) */}
      <div className="flex items-center gap-2 mt-5">
        <button className="px-4 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-full text-xs font-medium transition duration-150">
          공유
        </button>
        {email !== undefined && (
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
