import { boardCategories } from '@libs/search';

export function getCategoryData(category: string) {
  const match = Object.values(boardCategories).find(
    ({ value }) => value === category
  );
  return {
    color: match?.color ?? 'bg-slate-50 text-slate-600',
    name: match?.label ?? (category || '기타')
  };
}
