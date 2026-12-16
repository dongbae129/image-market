'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import ProductEditor from '@app/upload/_component/ProductEditor';

export default function BoardUploadPage() {
  const router = useRouter();
  const { data, isLoading } = useCurrentUser();

  useEffect(() => {
    if (!isLoading && !data?.user?.id) router.replace('/board');
  }, [data, isLoading, router]);

  if (isLoading || !data?.user?.id)
    return <div className="p-8 text-center">로그인 상태를 확인 중입니다.</div>;

  return <ProductEditor mode="create" defaultUploadType="board" />;
}
