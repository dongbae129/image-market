'use client';
import { useQueryClient } from '@tanstack/react-query';

import { useRouter } from 'next/navigation';
import axios from 'axios';

const useLogout = () => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const logout = async () => {
    try {
      const { data } = await axios.post('/api/auth/logout?type=local');
      if (data.success) {
        await queryClient.cancelQueries({
          queryKey: ['userInfo'],
          exact: true
        });
        queryClient.setQueryData(['userInfo'], null);
        queryClient.removeQueries({
          predicate: ({ queryKey: [scope, id, visibility] }) =>
            (scope === 'userInfo' && typeof id === 'string') ||
            (scope === 'userProducts' && visibility === 'owner') ||
            scope === 'profileUploads' ||
            scope === 'product' ||
            scope === 'product-purchases'
        });
        router.refresh();
      }
    } catch (e) {
      console.log(e, 'error');
    }
  };
  return logout;
};
export default useLogout;
