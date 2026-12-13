import type { NextRequest } from 'next/server';
import { changeComment } from '../../../commentHandlers';

type Props = { params: Promise<{ productId: string; commentId: string }> };

export const PATCH = async (req: NextRequest, { params }: Props) => {
  const { productId, commentId } = await params;
  return changeComment(req, 'PATCH', 'product', productId, commentId);
};

export const DELETE = async (req: NextRequest, { params }: Props) => {
  const { productId, commentId } = await params;
  return changeComment(req, 'DELETE', 'product', productId, commentId);
};
