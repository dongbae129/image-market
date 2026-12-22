import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { privateApi } from '@libs/client/axiosIntercepotr';
import axios from 'axios';
import type { ComponentProps } from 'react';
import { getImageRatio } from '@libs/client/getImageRatio';
import MetadataEditor from './MetaDataEditor';

jest.mock('@libs/client/useCurrentUser', () => ({
  useCurrentUser: () => ({ data: { user: { id: 7 } } })
}));
jest.mock('next/navigation', () => ({
  useRouter: jest.fn(),
  usePathname: () => '/product/42/setting'
}));
jest.mock('@libs/client/axiosIntercepotr', () => ({
  privateApi: { delete: jest.fn(), post: jest.fn() }
}));
jest.mock('@libs/client/getImageRatio', () => ({ getImageRatio: jest.fn() }));

const replace = jest.fn();
const deleteProduct = jest.mocked(privateApi.delete);

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(useRouter).mockReturnValue({
    replace,
    back: jest.fn(),
    forward: jest.fn(),
    refresh: jest.fn(),
    push: jest.fn(),
    prefetch: jest.fn(),
    bfcacheId: 'test'
  });
});

afterEach(() => jest.restoreAllMocks());

function renderEditor(
  mode: 'edit' | 'create' = 'edit',
  images: ComponentProps<typeof MetadataEditor>['images'] = []
) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MetadataEditor
        mode={mode}
        uploadType="product"
        productId={mode === 'edit' ? '42' : undefined}
        setUploadType={jest.fn()}
        images={images}
        removedBoardImageIds={[]}
      />
    </QueryClientProvider>
  );
}

test('uploads the image with its signed ticket before creating a product', async () => {
  const image = new File(['image data'], 'fixture.png', { type: 'image/png' });
  jest.mocked(getImageRatio).mockResolvedValue('1.00');
  jest
    .mocked(privateApi.post)
    .mockResolvedValueOnce({
      data: {
        tickets: [
          {
            url: 'https://example.test/s3',
            tempUrl: 'fixture.png',
            fields: { key: 'temp/fixture.png' }
          }
        ]
      }
    })
    .mockResolvedValueOnce({ data: { id: 42, type: 'product' } });
  const upload = jest.spyOn(axios, 'post').mockResolvedValue({ status: 204 });
  renderEditor('create', [{ file: image, preview: 'blob:fixture' }]);
  fireEvent.change(
    screen.getByPlaceholderText('멋진 작품의 제목을 지어주세요'),
    { target: { value: '업그레이드 테스트' } }
  );
  fireEvent.click(screen.getByRole('button', { name: '작성하기' }));

  await waitFor(() => expect(privateApi.post).toHaveBeenCalledTimes(2));
  expect(privateApi.post).toHaveBeenNthCalledWith(
    1,
    expect.stringMatching(/api\/product\/init$/),
    { fileInfos: [{ name: 'fixture.png', ext: 'png' }] }
  );
  const [url, form] = upload.mock.calls[0] as [string, FormData];
  expect(url).toBe('https://example.test/s3');
  expect(form.get('key')).toBe('temp/fixture.png');
  expect(form.get('file')).toBe(image);
  expect(upload.mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(privateApi.post).mock.invocationCallOrder[1]
  );
  expect(privateApi.post).toHaveBeenNthCalledWith(
    2,
    '/api/product',
    expect.objectContaining({
      title: '업그레이드 테스트',
      tempKey: 'temp/fixture.png'
    })
  );
});

test('replaces the draft button and withdraws the product after confirmation', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  deleteProduct.mockResolvedValue({ data: { ok: true } });
  renderEditor();

  expect(
    screen.queryByRole('button', { name: '임시저장' })
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '삭제' }));
  expect(confirm).toHaveBeenCalled();
  await waitFor(() =>
    expect(deleteProduct).toHaveBeenCalledWith('/api/product/42')
  );
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
});

test('does not delete when the confirmation is canceled', () => {
  jest.spyOn(window, 'confirm').mockReturnValue(false);
  renderEditor();
  fireEvent.click(screen.getByRole('button', { name: '삭제' }));
  expect(deleteProduct).not.toHaveBeenCalled();
});

test('reports a deletion failure and leaves the editor open', async () => {
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  deleteProduct.mockRejectedValue(new Error('network error'));
  renderEditor();
  fireEvent.click(screen.getByRole('button', { name: '삭제' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '상품을 삭제하지 못했습니다.'
  );
  expect(replace).not.toHaveBeenCalled();
});

test('keeps the draft button in the create editor', () => {
  renderEditor('create');
  expect(screen.getByRole('button', { name: '임시저장' })).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '삭제' })
  ).not.toBeInTheDocument();
});
test('after a failed upload the current user can restore the text without the file', async () => {
  jest.spyOn(window, 'alert').mockImplementation(() => {});
  jest.mocked(getImageRatio).mockResolvedValue('1');
  jest.mocked(privateApi.post).mockRejectedValueOnce(new Error('offline'));
  renderEditor('create', [
    { file: new File(['a'], 'image.jpg'), preview: 'blob:file' }
  ]);
  fireEvent.change(
    screen.getByPlaceholderText('멋진 작품의 제목을 지어주세요'),
    { target: { value: '보존할 제목' } }
  );
  fireEvent.click(screen.getByRole('button', { name: '작성하기' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '업로드를 완료하지 못했습니다.'
  );
  expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
  expect(screen.getByDisplayValue('보존할 제목')).toBeInTheDocument();
  cleanup();
  renderEditor('create');
  fireEvent.click(
    await screen.findByRole('button', { name: '작성 내용 복원' })
  );
  expect(screen.getByDisplayValue('보존할 제목')).toBeInTheDocument();
  expect(privateApi.post).toHaveBeenCalledTimes(1);
  sessionStorage.clear();
});
