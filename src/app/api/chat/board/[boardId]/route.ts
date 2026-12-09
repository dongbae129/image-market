import type { NextRequest } from 'next/server';
import { createComment, listComments } from '../../commentHandlers';

type Props = { params: { boardId: string } };

export const dynamic = 'force-dynamic';

export const GET = (req: NextRequest, { params }: Props) =>
  listComments(req, 'board', params.boardId);

export const POST = (req: NextRequest, { params }: Props) =>
  createComment(req, 'board', params.boardId);
