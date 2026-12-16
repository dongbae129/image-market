export const profileUserKey = (id: string) => ['userInfo', id] as const;

export const profileProductsKey = (id: string, isOwner: boolean) =>
  isOwner
    ? (['userProducts', id, 'owner'] as const)
    : (['userProducts', id] as const);
