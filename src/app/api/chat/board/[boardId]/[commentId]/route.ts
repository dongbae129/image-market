import type { NextRequest } from 'next/server';
import { changeComment } from '../../../commentHandlers';

type Props = { params: Promise<{ boardId: string; commentId: string }> };

export const PATCH = async (req: NextRequest, { params }: Props) => {
  const { boardId, commentId } = await params;
  return changeComment(req, 'PATCH', 'board', boardId, commentId);
};

export const DELETE = async (req: NextRequest, { params }: Props) => {
  const { boardId, commentId } = await params;
  return changeComment(req, 'DELETE', 'board', boardId, commentId);
};
