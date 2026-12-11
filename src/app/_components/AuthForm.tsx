import { labelOb } from '@libs/client/data/data';
import { forwardRef } from 'react';
import type { ComponentProps, ReactNode } from 'react';

export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-[70vh] items-start justify-center bg-slate-50 px-4 py-10 sm:py-16">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white px-6 py-8 shadow-sm sm:px-8 sm:py-10">
        {children}
      </section>
    </main>
  );
}

export const AuthField = forwardRef<
  HTMLInputElement,
  ComponentProps<'input'> & { label: string; id: string }
>(function AuthField({ label, ...props }, ref) {
  return (
    <div>
      <label
        htmlFor={props.id}
        className="block text-sm font-semibold text-slate-800"
      >
        {labelOb[label] ?? label}
      </label>
      <input
        {...props}
        ref={ref}
        className="mt-2 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
      />
    </div>
  );
});

export function AuthSubmit({
  loading,
  children
}: {
  loading: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={loading}
      aria-busy={loading}
      className="min-h-11 w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors enabled:hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
    >
      {loading ? 'Loading...' : children}
    </button>
  );
}
