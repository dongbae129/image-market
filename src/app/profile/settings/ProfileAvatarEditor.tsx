'use client';

import { MAX_PROFILE_AVATAR_BYTES } from '@libs/profileAvatar';
import { ImagePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const defaultAvatar = '/localimages/default-avatar.svg';

export type AvatarDraft = File | 'default' | null;

export default function ProfileAvatarEditor({
  image,
  source,
  draft,
  onChange,
  busy
}: {
  image: string | null;
  source?: string;
  draft: AvatarDraft;
  onChange: (draft: AvatarDraft) => void;
  busy: boolean;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string>();
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!(draft instanceof File)) {
      setPreview(undefined);
      return;
    }
    const url = URL.createObjectURL(draft);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [draft]);

  const openFilePicker = () => fileInput.current?.click();
  const displayedImage =
    draft === 'default'
      ? defaultAvatar
      : (draft && preview) || image || defaultAvatar;

  return (
    <div className="mt-6 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 sm:px-5 sm:py-4">
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        hidden
        disabled={busy}
        onChange={(event) => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!selected) return;
          if (selected.size > MAX_PROFILE_AVATAR_BYTES) {
            setNotice('1MB 이하의 사진을 선택해주세요.');
            return;
          }
          setNotice('');
          onChange(selected);
        }}
      />
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
        <button
          type="button"
          aria-label="프로필 사진 변경"
          disabled={busy}
          onClick={openFilePicker}
          className="group relative size-20 shrink-0 overflow-hidden rounded-full bg-white shadow-sm ring-1 ring-slate-200 transition-shadow enabled:hover:ring-indigo-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50"
        >
          <img
            src={displayedImage}
            alt=""
            className="h-full w-full object-cover transition-transform duration-200 motion-safe:group-hover:scale-105 motion-safe:group-focus-visible:scale-105"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 grid place-items-center bg-black/50 text-sm font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          >
            변경
          </span>
        </button>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              disabled={busy}
              onClick={openFilePicker}
              className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg border border-indigo-200 bg-white px-3 text-sm font-semibold text-indigo-700 transition-colors enabled:hover:border-indigo-300 enabled:hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50"
            >
              <ImagePlus size={16} aria-hidden="true" />
              사진 변경
            </button>
            <button
              type="button"
              disabled={
                busy || draft === 'default' || (source === 'DEFAULT' && !draft)
              }
              onClick={() => {
                setNotice('');
                onChange(source === 'DEFAULT' ? null : 'default');
              }}
              className="inline-flex min-h-10 items-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition-colors enabled:hover:border-slate-300 enabled:hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50"
            >
              기본 이미지로 변경
            </button>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            JPEG, PNG, WebP, AVIF · 최대 1MB
          </p>
          {notice && (
            <p role="status" className="text-xs leading-relaxed text-red-700">
              {notice}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
