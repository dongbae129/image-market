import { render, screen, within } from '@testing-library/react';
import axios from 'axios';

import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient
} from '@tanstack/react-query';
import { privateApi } from '@libs/client/axiosIntercepotr';

import ProductChat from './_component/ProductChat';
import { Product } from '@prisma/client';
import ProductInfo, { UserHashtagHit } from './_component/ProductInfo';
import ProductImage from './_component/ProductImage';
import ProductChatForm from './_component/ProductChatForm';
import userEvent from '@testing-library/user-event';
import { useRouter } from 'next/router';

jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQuery: jest.fn(),
  useMutation: jest.fn(),
  useQueryClient: jest.fn()
}));
jest.mock('next/router', () => ({
  useRouter: jest.fn()
}));
jest.mock('react-intersection-observer', () => ({
  useInView: () => ({ ref: jest.fn(), inView: false })
}));
jest.mock('next/image', () => {
  const Img = ({ ...props }) => {
    return <img {...props} />;
  };
  Img.displayName = 'NextImage';
  return Img;
});

const propData = (check: boolean) => ({
  ok: true,
  product: {
    id: 5,
    image: 'path/imageTest',
    auth: check,
    versions: []
  } as Product & UserHashtagHit & { versions: [] }
});
describe('ProductDetail', () => {
  describe('ProductImage', () => {
    it('ProductImage with data and auth is true', () => {
      const product = propData(true).product;
      render(<ProductImage product={product} />);
      const img = screen.getByAltText(product.image);

      expect(img).toHaveAttribute(
        'src',
        `/watermark/watermark_${product.image}`
      );
      expect(img).toHaveAttribute('alt', product.image);
    });
    it('ProductImage with data and auth is false', () => {
      const product = propData(false).product;
      render(<ProductImage product={product} />);
      const img = screen.getByAltText(product.image);

      expect(img).toHaveAttribute('src', `/uploads/${product.image}`);
      expect(img).toHaveAttribute('alt', product.image);
    });
  });
  describe('ProductChat', () => {
    beforeEach(() => {
      (useQuery as jest.Mock).mockImplementation(() => ({
        data: { ok: true, user: { id: 10 } }
      }));
      const reactQuery = jest.requireActual('@tanstack/react-query');
      (useMutation as jest.Mock).mockImplementation(reactQuery.useMutation);
      (useQueryClient as jest.Mock).mockImplementation(
        reactQuery.useQueryClient
      );
    });
    afterEach(() => {
      jest.restoreAllMocks();
      jest.resetAllMocks();
    });
    it('shows one comment until expanded and respects comment ownership', async () => {
      const user = userEvent.setup();
      const queryClient = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity } }
      });
      queryClient.setQueryData(['getChats', 5], {
        pages: [
          {
            ok: true,
            comments: [
              {
                id: 1,
                userId: 10,
                user: { name: 'AAA', image: null },
                description: '내 댓글',
                createdAt: '2026-11-26T10:00:00.000Z'
              }
            ],
            nextCursor: 'older-comments'
          }
        ],
        pageParams: [0]
      });
      const get = jest.spyOn(axios, 'get').mockResolvedValue({
        data: {
          ok: true,
          comments: [
            {
              id: 2,
              userId: 11,
              user: { name: 'BBB', image: null },
              description: '다른 댓글',
              createdAt: '2026-11-26T09:00:00.000Z'
            }
          ],
          nextCursor: null
        }
      });

      render(
        <QueryClientProvider client={queryClient}>
          <ProductChat data={propData(true)} />
        </QueryClientProvider>
      );

      const [mine] = screen.getAllByRole('article');
      expect(screen.getAllByRole('article')).toHaveLength(1);
      expect(screen.queryByText('다른 댓글')).toBeNull();
      expect(get).not.toHaveBeenCalled();
      expect(within(mine).getByText('내 댓글')).toBeVisible();
      expect(
        within(mine).getByRole('button', { name: '댓글 수정' })
      ).toBeVisible();
      expect(
        within(mine).getByRole('button', { name: '댓글 삭제' })
      ).toBeVisible();
      expect(
        within(mine).queryByRole('button', { name: '댓글 신고' })
      ).toBeNull();
      await user.click(screen.getByRole('button', { name: '댓글 더 보기' }));
      await screen.findByText('다른 댓글');
      expect(get).toHaveBeenCalledWith(
        '/api/chat/product/5?comment=older-comments',
        expect.anything()
      );
      const another = screen.getAllByRole('article')[1];
      expect(
        within(another).getByRole('button', { name: '댓글 신고' })
      ).toBeVisible();
      expect(
        within(another).queryByRole('button', { name: '댓글 수정' })
      ).toBeNull();
      expect(
        within(another).queryByRole('button', { name: '댓글 삭제' })
      ).toBeNull();
    });
    it('prompts for login after a rejected product comment and keeps the draft', async () => {
      const user = userEvent.setup();
      const queryClient = new QueryClient();
      const post = jest.spyOn(privateApi, 'post').mockRejectedValue(
        Object.assign(new Error('Login required'), {
          isAxiosError: true,
          response: { status: 401 }
        })
      );

      try {
        render(
          <QueryClientProvider client={queryClient}>
            <ProductChatForm data={propData(false)} />
          </QueryClientProvider>
        );
        const input = screen.getByRole('textbox', { name: '댓글 입력' });
        await user.type(input, '댓글 초안');
        await user.click(screen.getByRole('button', { name: '등록' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
          '로그인이 필요합니다.'
        );
        expect(input).toHaveValue('댓글 초안');
        expect(post).toHaveBeenCalledWith(
          '/api/chat/product/5',
          { description: '댓글 초안' },
          { redirectOnAuthFailure: false }
        );
      } finally {
        post.mockRestore();
      }
    });
  });

  describe('ProductInfo', () => {
    it('ProductInfo with data', async () => {
      const productId = '5';
      const pushMock = jest.fn();
      const replaceMock = jest.fn();
      (useRouter as jest.Mock).mockReturnValue({
        push: pushMock,
        replace: replaceMock,
        prefetch: jest.fn().mockResolvedValue(null),
        route: '/',
        pathname: '/',
        query: {},
        asPath: '/',
        events: {
          on: jest.fn(),
          off: jest.fn()
        },
        beforePopState: jest.fn(() => null),
        isFallback: false
      });
      const mutateMock = jest.fn();
      (useMutation as jest.Mock).mockImplementation(() => ({
        mutate: mutateMock
      }));

      (useQuery as jest.Mock).mockImplementation(() => ({
        data: {
          ok: true,
          product: {
            user: {
              email: 'infoTest email',
              name: 'infoTest name'
            },
            title: 'info title',
            hashtag: {
              hashtag: 'a,b,c,d',
              id: 1,
              productId: 1
            },
            id: 1,
            description: 'infoTest descripion',
            auth: false
          }
        },
        isSuccess: true
      }));

      userEvent.setup();
      render(<ProductInfo productId="5" />);
      expect(screen.getByText('infoTest email')).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: 'info title' })
      ).toBeInTheDocument();
      expect(screen.getByRole('hashtag')).toHaveTextContent('#a#b#c#d');
      expect(screen.getByText('infoTest descripion')).toBeInTheDocument();
      const modifyButton = screen.getByText('수정하기');
      expect(modifyButton).toBeInTheDocument();
      expect(modifyButton).toHaveAttribute(
        'href',
        `/product/${productId}/setting`
      );
      const deleteButton = screen.getByText('삭제하기');
      expect(deleteButton).toBeInTheDocument();
      userEvent.click(deleteButton);

      const deleteMutateButton = await screen.findByRole('button', {
        name: '삭제'
      });
      expect(deleteMutateButton).toBeInTheDocument();
      await userEvent.click(deleteMutateButton);
      const onSuccess = (useMutation as jest.Mock).mock.calls[0][1].onSuccess;
      await onSuccess();

      expect(replaceMock).toHaveBeenCalledWith('/');
    });
  });
});
