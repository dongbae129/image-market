type Props = {
  commentCount: number;
  buttonRef: React.Ref<HTMLButtonElement>;
  isOpen: boolean;
  onOpen: () => void;
};
export default function MoreCommentButton({
  buttonRef,
  isOpen,
  onOpen,
  commentCount
}: Props) {
  return (
    <div>
      <button
        ref={buttonRef}
        type="button"
        aria-controls="product-comment-sheet"
        aria-expanded={isOpen}
        onClick={onOpen}
        className="w-full text-sm text-gray-400 font-medium"
        style={{ height: '20px' }} // 🌟 버튼 높이도 20px로 강제 고정
      >
        댓글 {commentCount}개 모두 보기
      </button>
    </div>
  );
}
