import type { NextRequest } from 'next/server';
import { createComment, listComments } from '../../commentHandlers';

type Props = { params: Promise<{ productId: string }> };

export const dynamic = 'force-dynamic';

export const GET = async (req: NextRequest, { params }: Props) => {
  const { productId } = await params;
  return listComments(req, 'product', productId);
};

export const POST = async (req: NextRequest, { params }: Props) => {
  const { productId } = await params;
  return createComment(req, 'product', productId);
};
