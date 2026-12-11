import SvgIcon from '@app/_components/svgIcon';
import Link from 'next/link';
import SvgData from '@/json/data.json';

const redirect_uri = process.env.NEXT_PUBLIC_KAKAO_REDIRECT_URI;
export const KAKAO_AUTH_URL = `https://kauth.kakao.com/oauth/authorize?client_id=${process.env.NEXT_PUBLIC_KAKAO_CLIENT_ID}&redirect_uri=${redirect_uri}&response_type=code`;

type Props = {
  snsMessage: string;
  separationMessage: string;
};

export default function SnsSign({ snsMessage, separationMessage }: Props) {
  const { google, kakao, naver } = SvgData.SVG;
  const providers = [
    {
      label: '카카오',
      href: KAKAO_AUTH_URL,
      icon: kakao,
      viewBox: '0 0 25 25'
    },
    { label: '네이버', href: '#', icon: naver, viewBox: '0 0 25 25' },
    { label: 'Google', href: '#', icon: google, viewBox: '0 0 48 48' }
  ];

  return (
    <>
      <Link
        href="/"
        className="mx-auto flex w-fit rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600"
      >
        <img
          src="/localimages/pinz-logo.svg"
          alt="Pinz 홈"
          width={84}
          height={28}
        />
      </Link>
      <h1
        data-testid="testh"
        className="mt-7 text-center text-2xl font-bold tracking-tight text-slate-900"
      >
        환영합니다
      </h1>
      <div className="mt-6">
        <p className="text-sm font-semibold text-slate-800">SNS {snsMessage}</p>
        <div className="mt-2.5 grid grid-cols-3 gap-3">
          {providers.map(({ label, href, icon, viewBox }) => (
            <Link
              key={label}
              href={href}
              aria-label={`${label} ${snsMessage}`}
              className="flex h-11 items-center justify-center rounded-lg border border-slate-200 bg-white transition-colors hover:border-indigo-200 hover:bg-indigo-50/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <span aria-hidden="true" className="block size-6">
                <SvgIcon svgInfo={icon} viewBox={viewBox} />
              </span>
            </Link>
          ))}
        </div>
      </div>
      <div className="mt-7 flex items-center gap-3 text-center text-xs font-medium leading-5 text-slate-500">
        <span aria-hidden="true" className="h-px flex-1 bg-slate-200" />
        <span>{separationMessage}</span>
        <span aria-hidden="true" className="h-px flex-1 bg-slate-200" />
      </div>
    </>
  );
}
