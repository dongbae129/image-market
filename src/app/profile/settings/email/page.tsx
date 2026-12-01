import ConfirmEmailChange from './_component/ConfirmEmailChange';
import { Suspense } from 'react';

export default function ConfirmEmailChangePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-50 px-4 py-16 text-slate-600">
          <p className="mx-auto max-w-md">이메일 변경을 준비하고 있습니다.</p>
        </main>
      }
    >
      <ConfirmEmailChange />
    </Suspense>
  );
}
