export const targets = {
  PRODUCT: '상품',
  BOARD: '게시글',
  PRODUCT_COMMENT: '상품 댓글',
  BOARD_COMMENT: '게시글 댓글'
};
export const actions = {
  HIDE: '숨김',
  RESTORE: '복구',
  DISMISS: '위반 없음',
  VIOLATION: '위반 확인'
};
export const panel = 'rounded-2xl border border-slate-200 bg-white shadow-sm';
export const button =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50';
export function dateTime(date: string | Date) {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    dateStyle: 'short',
    timeStyle: 'short',
    hour12: false
  }).format(new Date(date));
}
export function Badge({
  appeal,
  urgent,
  done
}: {
  appeal?: boolean;
  urgent?: boolean;
  done?: boolean;
}) {
  const [label, style] = appeal
    ? ['이의제기', 'bg-violet-50 text-violet-700']
    : done
      ? ['처리 완료', 'bg-emerald-50 text-emerald-700']
      : urgent
        ? ['긴급 검토', 'bg-rose-50 text-rose-700']
        : ['처리 대기', 'bg-amber-50 text-amber-800'];
  return (
    <span
      className={
        'inline-block shrink-0 rounded-md px-2 py-1 text-xs font-semibold ' +
        style
      }
    >
      {label}
    </span>
  );
}
