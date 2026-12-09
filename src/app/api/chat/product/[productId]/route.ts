import type { NextRequest } from 'next/server';
import { createComment, listComments } from '../../commentHandlers';

type Props = { params: { productId: string } };

export const dynamic = 'force-dynamic';

export const GET = (req: NextRequest, { params }: Props) =>
  listComments(req, 'product', params.productId);

export const POST = (req: NextRequest, { params }: Props) =>
  createComment(req, 'product', params.productId);
