import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { privateApi } from '@libs/client/axiosIntercepotr';
import MetadataEditor from './MetaDataEditor';

jest.mock('next/navigation', () => ({
  useRouter: jest.fn(),
  usePathname: () => '/product/42/setting'
}));
jest.mock('@libs/client/axiosIntercepotr', () => ({
  privateApi: { delete: jest.fn() }
}));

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
    prefetch: jest.fn()
  });
});

afterEach(() => jest.restoreAllMocks());

function renderEditor(mode: 'edit' | 'create' = 'edit') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MetadataEditor
        mode={mode}
        uploadType="product"
        productId={mode === 'edit' ? '42' : undefined}
        setUploadType={jest.fn()}
        images={[]}
        removedBoardImageIds={[]}
      />
    </QueryClientProvider>
  );
}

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
