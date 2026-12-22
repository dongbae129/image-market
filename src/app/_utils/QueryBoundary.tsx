'use client';

import {
  HydrationBoundary,
  QueryClient,
  QueryClientContext,
  QueryClientProvider,
  type DehydratedState
} from '@tanstack/react-query';
import { useContext, useState, type ReactNode } from 'react';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { refetchOnWindowFocus: false, retry: false }
    }
  });
}

// Share the layout cache when present. An independently rendered segment
// must own its fallback cache rather than sharing user data across requests.
export default function QueryBoundary({
  children,
  state
}: {
  children: ReactNode;
  state?: DehydratedState;
}) {
  const parent = useContext(QueryClientContext);
  const [client] = useState(() => parent ?? createQueryClient());
  const content = state ? (
    <HydrationBoundary state={state}>{children}</HydrationBoundary>
  ) : (
    children
  );
  if (parent) return content;
  return <QueryClientProvider client={client}>{content}</QueryClientProvider>;
}
