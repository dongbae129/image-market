import type { NextRequest } from 'next/server';
import { changeComment } from '../../../commentHandlers';

type Props = { params: { boardId: string; commentId: string } };

export const PATCH = (req: NextRequest, { params }: Props) =>
  changeComment(req, 'PATCH', 'board', params.boardId, params.commentId);

export const DELETE = (req: NextRequest, { params }: Props) =>
  changeComment(req, 'DELETE', 'board', params.boardId, params.commentId);
