'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from './QueryBoundary';
import { useState } from 'react';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
type Props = {
  children: React.ReactNode;
};

function ReactQueryProvider({ children }: Props) {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      {children}
      <ReactQueryDevtools
        initialIsOpen={process.env.NEXT_PUBLIC_MODE === 'local'}
      />
    </QueryClientProvider>
  );
}

export default ReactQueryProvider;
