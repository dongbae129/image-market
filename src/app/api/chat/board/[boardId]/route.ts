import type { NextRequest } from 'next/server';
import { createComment, listComments } from '../../commentHandlers';

type Props = { params: Promise<{ boardId: string }> };

export const dynamic = 'force-dynamic';

export const GET = async (req: NextRequest, { params }: Props) => {
  const { boardId } = await params;
  return listComments(req, 'board', boardId);
};

export const POST = async (req: NextRequest, { params }: Props) => {
  const { boardId } = await params;
  return createComment(req, 'board', boardId);
};
