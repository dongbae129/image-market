import type { NextRequest } from 'next/server';
import { changeComment } from '../../../commentHandlers';

type Props = { params: { productId: string; commentId: string } };

export const PATCH = (req: NextRequest, { params }: Props) =>
  changeComment(req, 'PATCH', 'product', params.productId, params.commentId);

export const DELETE = (req: NextRequest, { params }: Props) =>
  changeComment(req, 'DELETE', 'product', params.productId, params.commentId);
