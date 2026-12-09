import { ReportsAccess } from './ReportQueue';

export default function ReportsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold text-slate-900">신고 관리</h1>
      <ReportsAccess />
    </main>
  );
}
