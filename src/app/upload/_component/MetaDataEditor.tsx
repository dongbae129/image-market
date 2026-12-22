'use client';

import React, { useState, KeyboardEvent } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Globe, X, Rocket, Loader2 } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { UploadImageItem } from '@/app/upload/page';
import { privateApi } from '@libs/client/axiosIntercepotr';
import type { ProductDetailType } from '@app/product/[id]/page';
import type { BoardEditorData } from '@app/upload/_component/ProductEditor';
import { useCurrentUser } from '@libs/client/useCurrentUser';
import { getImageRatio } from '@libs/client/getImageRatio';

const BOARD_CATEGORIES = [
  '작품 피드백',
  '노하우 & 팁',
  '자유수다',
  '협업/구인',
  '공지사항'
];
type UploadType = 'product' | 'board';

interface MetadataEditorProps {
  images: UploadImageItem[];
  uploadType: UploadType;
  setUploadType: (type: UploadType) => void;
  mode: 'create' | 'edit';
  productId?: string;
  initialProduct?: ProductDetailType['product'];
  boardId?: string;
  initialBoard?: BoardEditorData;
  removedBoardImageIds: number[];
}

export default function MetadataEditor({
  images,
  uploadType,
  setUploadType,
  mode,
  productId,
  initialProduct,
  boardId,
  initialBoard,
  removedBoardImageIds
}: MetadataEditorProps) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState(
    initialBoard?.title ?? initialProduct?.title ?? ''
  );
  const [description, setDescription] = useState(
    initialBoard?.description ?? initialProduct?.description ?? ''
  );
  const [category, setCategory] = useState(
    initialBoard?.category ?? BOARD_CATEGORIES[0]
  );
  const [tags, setTags] = useState<string[]>(
    (initialBoard?.boardTag?.hashtag ?? initialProduct?.hashtag?.hashtag ?? '')
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean)
  );
  const [productAuth, setProductAuth] = useState(initialProduct?.auth ?? false);
  const [tagInput, setTagInput] = useState('');
  const { data: account } = useCurrentUser();
  const draftKey = account?.user?.id
    ? `upload:${account.user.id}:${uploadType}:${productId ?? boardId ?? 'new'}`
    : null;
  const [savedKey, setSavedKey] = useState<string | null>(null);
  React.useEffect(() => {
    try {
      setSavedKey(
        draftKey && sessionStorage.getItem(draftKey) ? draftKey : null
      );
    } catch {
      setSavedKey(null);
    }
  }, [draftKey]);
  const saveDraft = () => {
    if (!draftKey) return false;
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          title,
          description,
          tags,
          tagInput,
          category,
          productAuth
        })
      );
      setSavedKey(draftKey);
      return true;
    } catch {
      return false;
    }
  };
  const clearDraft = () => {
    if (!draftKey) return;
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      /* Storage disabled */
    }
    setSavedKey(null);
  };
  const restoreDraft = () => {
    if (!draftKey) return;
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey) ?? 'null');
      if (
        !draft ||
        typeof draft.title !== 'string' ||
        typeof draft.description !== 'string' ||
        !Array.isArray(draft.tags) ||
        !draft.tags.every((tag: unknown) => typeof tag === 'string') ||
        typeof draft.tagInput !== 'string' ||
        typeof draft.category !== 'string' ||
        typeof draft.productAuth !== 'boolean'
      )
        throw new Error();
      setTitle(draft.title);
      setDescription(draft.description);
      setTags(draft.tags);
      setTagInput(draft.tagInput);
      setCategory(draft.category);
      setProductAuth(draft.productAuth);
      setSavedKey(null);
    } catch {
      alert('저장된 내용을 불러올 수 없습니다.');
    }
  };
  const [uploadProgress, setUploadProgress] = useState(0);
  const canDeleteProduct =
    mode === 'edit' && uploadType === 'product' && Boolean(productId);
  const deleteProduct = useMutation({
    mutationFn: (id: string) => privateApi.delete(`/api/product/${id}`),
    onSuccess: (_, id) => {
      clearDraft();
      void queryClient.invalidateQueries({
        predicate: ({ queryKey: [key, productKey] }) =>
          key === 'getProducts' ||
          key === 'getSearchProducts' ||
          key === 'userProducts' ||
          (key === 'product' && String(productKey) === id),
        refetchType: 'none'
      });
      router.replace('/');
    }
  });
  const deleteError = axios.isAxiosError<{ message?: string }>(
    deleteProduct.error
  )
    ? deleteProduct.error.response?.data?.message
    : undefined;
  const deleteInProgress = deleteProduct.isPending || deleteProduct.isSuccess;

  const handleTabSwitch = (newType: UploadType) => {
    setUploadType(newType);
    router.replace(`${pathname}?type=${newType}`, { scroll: false });
  };

  const handleAddTag = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const trimmed = tagInput.trim().replace(/^#/, '');
      if (trimmed && !tags.includes(trimmed)) {
        setTags([...tags, trimmed]);
        setTagInput('');
      }
    }
  };
  const modifyCategory = (category: string) => {
    const data = category.replace(/[\s&/]/g, '');
    return data;
  };

  // ⭐ FormData 전송 방식으로 변경
  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (mode === 'edit') {
        if (uploadType === 'board') {
          if (!boardId) throw new Error('Board ID is required for editing');
          let imageKeys: string[] | undefined;
          if (images.length) {
            const fileInfos = images.map((item) => ({
              name: item.file.name,
              ext: item.file.name.split('.').pop()?.toLowerCase() ?? ''
            }));
            const { data } = await privateApi.post<{
              tickets: {
                url: string;
                fields: Record<string, string>;
                tempUrl: string;
              }[];
            }>('/api/product/init', { fileInfos });
            await Promise.all(
              data.tickets.map(async (ticket, index) => {
                const file = images[index].file;
                const form = new FormData();
                Object.entries(ticket.fields).forEach(([key, value]) =>
                  form.append(key, value)
                );
                if (!ticket.fields['Content-Type'])
                  form.append(
                    'Content-Type',
                    file.type || `image/${fileInfos[index].ext}`
                  );
                form.append('file', file);
                await axios.post(ticket.url, form);
              })
            );
            imageKeys = data.tickets.map((ticket) => `temp/${ticket.tempUrl}`);
          }
          return privateApi.put(`/api/board/${boardId}`, {
            title,
            description,
            boardtag: tags.join(','),
            ...(imageKeys ? { imageKeys } : {}),
            ...(removedBoardImageIds.length
              ? { removedImageIds: removedBoardImageIds }
              : {})
          });
        }
        if (!productId) throw new Error('Product ID is required for editing');

        let tempKey: string | undefined;
        let ratio: string | undefined;
        if (images.length > 0) {
          const file = images[0].file;
          ratio = await getImageRatio(file);
          const extension = file.name.split('.').pop()?.toLowerCase();
          if (!extension) throw new Error('Image extension is required');

          const { data } = await privateApi.post<{
            tickets: {
              url: string;
              fields: Record<string, string>;
              tempUrl: string;
            }[];
          }>('/api/product/init', {
            fileInfos: [{ name: file.name, ext: extension }]
          });
          const ticket = data.tickets[0];
          if (!ticket) throw new Error('Upload ticket was not issued');

          const s3Form = new FormData();
          Object.entries(ticket.fields).forEach(([key, value]) => {
            s3Form.append(key, value);
          });
          if (!ticket.fields['Content-Type']) {
            const contentType =
              file.type ||
              (extension === 'jpg' ? 'image/jpeg' : `image/${extension}`);
            s3Form.append('Content-Type', contentType);
          }
          s3Form.append('file', file);
          await axios.post(ticket.url, s3Form);
          tempKey = `temp/${ticket.tempUrl}`;
        }

        return privateApi.put(`/api/product/${productId}/setting`, {
          title,
          description,
          hashtag: tags.join(','),
          productAuth,
          ...(initialProduct?.status === 'PROCESSING'
            ? { replacingKey: initialProduct.image }
            : {}),
          ...(tempKey ? { tempKey, ratio } : {})
        });
      }

      const endpoint = `/api/${uploadType}`;

      // JSON 객체 대신 멀티파트 폼데이터 생성
      // const formData = new FormData();
      // formData.append('title', title);
      // formData.append('description', description);

      // if (uploadType === 'board') {
      //   formData.append('category', modifyCategory(category));
      // }

      // // 태그 배열은 서버 파싱 방식에 따라 다름 (여기선 다중 append 방식)
      const hashtags = tags.join(',');
      // formData.append('hashtag', hashtags);
      // // ⭐ 실제 파일 객체(File)를 순서대로 FormData에 담음
      // images.forEach((item) => {
      //   formData.append('images', item.file);
      // });
      // console.log(images, 'imageeess');
      // Product has one primary image and one ratio field; board posts can have multiple images.
      const uploadImages =
        uploadType === 'product' ? images.slice(0, 1) : images;
      const ratio =
        uploadType === 'product' && uploadImages[0]
          ? await getImageRatio(uploadImages[0].file)
          : undefined;
      const fileInfos = uploadImages.map((value) => {
        const fileName = value.file.name;
        return {
          name: fileName,
          ext: fileName.split('.').pop()?.toLowerCase() as string
        };
      });

      type TicketType = {
        url: string;
        fields: Record<string, string>;
        tempUrl: string;
      };
      const { data }: { data: { ok: boolean; tickets: TicketType[] } } =
        fileInfos.length
          ? await privateApi.post('/api/product/init', { fileInfos })
          : { data: { ok: true, tickets: [] } };

      const urls = data.tickets.map((v: TicketType) => ({
        url: v.tempUrl
      }));
      const s3UploadPromise = data.tickets.map((v, i) => {
        const s3Form = new FormData();
        if (!v.fields['Content-Type'])
          s3Form.append(
            'Content-Type',
            uploadImages[i].file.type || `image/${fileInfos[i].ext}`
          );
        Object.entries(v.fields).forEach(([k, v]) => {
          s3Form.append(k, v);
        });
        s3Form.append('file', uploadImages[i].file);
        return axios.post(v.url, s3Form);
      });
      await Promise.all(s3UploadPromise);
      if (uploadType === 'product') {
        if (!uploadImages[0] || !data.tickets[0]) {
          throw new Error('상품 대표 이미지가 필요합니다.');
        }
        return await privateApi.post(endpoint, {
          title,
          description,
          hashtag: hashtags,
          productAuth,
          ratio,
          tempKey: `temp/${data.tickets[0].tempUrl}`
        });
      } else {
        return await privateApi.post(endpoint, {
          title,
          description,
          hashtags,
          category: modifyCategory(category),
          urls
        });
      }
    },
    retry: false,
    onSuccess: (res) => {
      clearDraft();
      const id = productId ?? boardId ?? res.data.id;
      if (res.data.imageFailed) {
        window.location.replace(`/${uploadType}/${id}/setting`);
        return;
      }
      window.location.assign(`/${uploadType}/${id}`);
    },
    onError: () => {
      setUploadProgress(0);
      saveDraft();
    }
  });

  const handleSubmit = () => {
    if (
      uploadType === 'product' &&
      (mode === 'create' ||
        initialProduct?.status === 'FAILED' ||
        initialProduct?.status === 'PROCESSING') &&
      images.length === 0
    ) {
      alert('최소 1장의 이미지가 필요합니다.');
      return;
    }
    if (!title.trim()) {
      alert('제목을 입력해주세요.');
      return;
    }

    setUploadProgress(0);
    if (
      initialProduct?.status === 'PROCESSING' &&
      !window.confirm(
        '처리 중인 이미지를 새 파일로 교체할까요? 기존 이미지의 처리 결과는 반영되지 않습니다.'
      )
    )
      return;
    saveDraft();
    uploadMutation.mutate();
  };

  return (
    <div className="lg:col-span-7 bg-white rounded-[2rem] p-6 sm:p-8 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-slate-100 flex flex-col h-[580px]">
      {/* 상단 탭 스위치 */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
        {mode === 'create' ? (
          <div className="bg-slate-100/80 p-1.5 rounded-xl inline-flex items-center">
            <button
              type="button"
              onClick={() => handleTabSwitch('product')}
              className={`px-4 py-1.5 rounded-lg text-xs transition-all ${uploadType === 'product' ? 'font-extrabold bg-white text-slate-900 shadow-sm' : 'font-bold text-slate-500 hover:text-slate-900'}`}
            >
              작품 갤러리
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('board')}
              className={`px-4 py-1.5 rounded-lg text-xs transition-all ${uploadType === 'board' ? 'font-extrabold bg-white text-slate-900 shadow-sm' : 'font-bold text-slate-500 hover:text-slate-900'}`}
            >
              게시판
            </button>
          </div>
        ) : (
          <span className="text-xs font-bold text-slate-500">
            {uploadType === 'board' ? '게시글 정보 수정' : '상품 정보 수정'}
          </span>
        )}
        {mode === 'edit' && uploadType === 'product' ? (
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <input
              type="checkbox"
              checked={productAuth}
              onChange={(event) => setProductAuth(event.target.checked)}
            />
            유료 상품
          </label>
        ) : mode === 'create' ? (
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-900 transition-colors"
          >
            <Globe className="w-3.5 h-3.5" /> 전체 공개
          </button>
        ) : null}
      </div>

      <div className="flex-1 flex flex-col space-y-4 overflow-y-auto no-scrollbar pb-2">
        {draftKey && savedKey === draftKey && !uploadMutation.isPending && (
          <div className="flex flex-wrap gap-2 items-center text-xs text-slate-600">
            <span>
              이 탭에 저장된 내용이 있습니다. 이미지는 다시 선택해주세요.
            </span>
            <button
              type="button"
              className="font-bold text-indigo-700"
              onClick={restoreDraft}
            >
              작성 내용 복원
            </button>
            <button type="button" onClick={clearDraft}>
              기록 삭제
            </button>
          </div>
        )}
        {uploadType === 'board' && mode === 'create' && (
          <div className="space-y-1.5 mb-2">
            <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest">
              게시판 카테고리
            </label>
            <div className="flex flex-wrap gap-1.5">
              {BOARD_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${category === cat ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              uploadType === 'product'
                ? '멋진 작품의 제목을 지어주세요'
                : '게시글 제목을 입력해주세요'
            }
            className="w-full text-2xl sm:text-3xl font-extrabold text-slate-900 placeholder:text-slate-300 bg-transparent border-none p-0 no-ring"
          />
        </div>

        <div className="flex-1 min-h-[100px]">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="이야기를 자세히 들려주세요..."
            className="w-full h-full text-sm font-medium text-slate-600 placeholder:text-slate-300 bg-slate-50/50 hover:bg-slate-50 focus:bg-slate-50 rounded-xl border border-transparent focus:border-slate-200 p-4 no-ring resize-none transition-colors"
          ></textarea>
        </div>

        <div>
          <label className="block text-[10px] font-extrabold text-slate-400 uppercase tracking-widest mb-2">
            태그 (Keywords)
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold shadow-sm"
              >
                #{tag}{' '}
                <X
                  onClick={() => setTags(tags.filter((t) => t !== tag))}
                  className="w-3 h-3 cursor-pointer hover:text-rose-400"
                />
              </span>
            ))}
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={handleAddTag}
              placeholder="+ 새 태그 입력..."
              className="w-full bg-transparent border-none text-xs font-bold text-slate-700 placeholder:text-slate-400 p-1 no-ring w-28"
            />
          </div>
        </div>
      </div>

      {uploadMutation.isError && (
        <div
          role="alert"
          className="mb-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900"
        >
          <p className="font-semibold">업로드를 완료하지 못했습니다.</p>
          <p className="mt-1 text-xs">
            {axios.isAxiosError(uploadMutation.error) &&
            [400, 409, 503].includes(
              uploadMutation.error.response?.status ?? 0
            ) &&
            typeof uploadMutation.error.response?.data?.message === 'string'
              ? uploadMutation.error.response.data.message
              : '입력한 내용은 그대로 남아 있습니다. 연결을 확인하고 다시 시도해주세요.'}
          </p>
        </div>
      )}
      {deleteProduct.isError && (
        <p role="alert" className="mb-2 text-xs text-rose-700">
          {deleteError || '상품을 삭제하지 못했습니다. 다시 시도해 주세요.'}
        </p>
      )}
      <div className="pt-4 border-t border-slate-100 flex items-center justify-between mt-auto">
        <button
          type="button"
          disabled={deleteInProgress}
          onClick={() =>
            mode === 'edit' && uploadType === 'board' && boardId
              ? router.push(`/board/${boardId}`)
              : mode === 'edit' && productId
                ? router.push(`/product/${productId}`)
                : router.back()
          }
          className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
        >
          취소
        </button>
        <div className="flex gap-2">
          {mode === 'edit' && uploadType === 'board' && boardId && (
            <button
              type="button"
              onClick={async () => {
                if (
                  !window.confirm(
                    '게시글과 댓글이 함께 삭제되며 복구할 수 없습니다. 삭제할까요?'
                  )
                )
                  return;
                try {
                  await privateApi.delete(`/api/board/${boardId}`);
                  clearDraft();
                  window.location.assign('/board');
                } catch {
                  alert('게시글을 삭제하지 못했습니다. 다시 시도해 주세요.');
                }
              }}
              className="px-4 py-2 text-xs font-bold text-rose-700 bg-white border border-rose-200 rounded-lg"
            >
              삭제
            </button>
          )}
          {canDeleteProduct ? (
            <button
              type="button"
              disabled={uploadMutation.isPending || deleteInProgress}
              onClick={() => {
                if (
                  productId &&
                  window.confirm(
                    '상품을 삭제하면 목록에서 내려가며, 기존 구매자의 다운로드 권한은 유지됩니다. 삭제할까요?'
                  )
                )
                  deleteProduct.mutate(productId);
              }}
              className="px-4 py-2 text-xs font-bold text-rose-700 bg-white border border-rose-200 rounded-lg disabled:opacity-50"
            >
              {deleteInProgress ? '삭제 중...' : '삭제'}
            </button>
          ) : (
            <button
              disabled={uploadMutation.isPending}
              onClick={() =>
                alert(
                  saveDraft()
                    ? '이 탭에 작성 내용을 저장했습니다. 이미지 파일은 제외됩니다.'
                    : '저장할 수 없습니다. 로그인과 브라우저 저장 설정을 확인해주세요.'
                )
              }
              className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg shadow-sm transition-all"
            >
              임시저장
            </button>
          )}

          <button
            onClick={handleSubmit}
            disabled={uploadMutation.isPending || deleteInProgress}
            className="relative overflow-hidden px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 disabled:cursor-not-allowed text-white text-xs font-extrabold rounded-lg shadow-[0_4px_14px_0_rgb(79,70,229,0.39)] hover:shadow-[0_6px_20px_rgba(79,70,229,0.23)] transition-all flex items-center gap-1.5"
          >
            {uploadMutation.isPending && (
              <div
                className="absolute left-0 top-0 bottom-0 bg-indigo-800 transition-all duration-300 ease-out"
                style={{ width: `${uploadProgress}%` }}
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {uploadMutation.isPending ? (
                <>
                  {mode === 'edit' ? '저장 중...' : '업로드 중...'}{' '}
                  {uploadProgress}%{' '}
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                </>
              ) : (
                <>
                  {uploadMutation.isError
                    ? '다시 시도'
                    : mode === 'edit'
                      ? '변경사항 저장'
                      : '작성하기'}
                  <Rocket className="w-3.5 h-3.5" />
                </>
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
