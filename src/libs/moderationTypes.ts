export type ModerationTarget =
  | 'PRODUCT'
  | 'BOARD'
  | 'PRODUCT_COMMENT'
  | 'BOARD_COMMENT';

export type ModerationAction = 'DISMISS' | 'HIDE' | 'RESTORE' | 'VIOLATION';
export const commentReportCategories = {
  HARASSMENT: '욕설·모욕·괴롭힘',
  HATE: '혐오·차별',
  THREAT_OR_PRIVACY: '위협·개인정보 노출',
  SPAM_OR_FRAUD: '스팸·사기',
  OTHER: '기타'
} as const;
export type CommentReportCategory = keyof typeof commentReportCategories;
export type CommentModerationState =
  | 'VISIBLE'
  | 'AUTO_HIDDEN'
  | 'ADMIN_HIDDEN'
  | 'AUTHOR_DELETED';

export function isCommentReport(target: ModerationTarget) {
  return target === 'PRODUCT_COMMENT' || target === 'BOARD_COMMENT';
}

export type ModerationReportView = {
  id: number;
  targetType: ModerationTarget;
  targetId: number;
  reporterId: number;
  reason: string | null;
  category?: CommentReportCategory | null;
  targetVersion?: number;
  reportCount?: number;
  urgent?: boolean;
  reportBurst?: boolean;
  appealPending?: boolean;
  status: 'PENDING' | 'RESOLVED';
  createdAt: string;
  resolvedAt: string | null;
  resolvedById: number | null;
  outcome: ModerationAction | null;
  snapshotTitle: string | null;
  snapshotText: string | null;
  target: {
    exists: boolean;
    hidden: boolean;
    authorDeleted: boolean;
    parentId: number | null;
    canRestore: boolean;
    state?: CommentModerationState;
    isCurrentVersion?: boolean;
  };
};
