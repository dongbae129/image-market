import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import Signin from './signin/page';

afterEach(() => jest.restoreAllMocks());

async function submitLogin() {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Signin />
    </QueryClientProvider>
  );
  await user.type(screen.getByLabelText('아이디'), 'sample');
  await user.type(screen.getByLabelText('비밀번호'), 'example');
  await user.click(screen.getByRole('button', { name: 'LOGIN' }));
}

test('submits credentials to the BFF and waits for navigation without a token in the response', async () => {
  const post = jest
    .spyOn(axios, 'post')
    .mockResolvedValue({ data: { success: true } });
  await submitLogin();
  expect(post).toHaveBeenCalledWith('/api/auth/login', {
    userId: 'sample',
    password: 'example'
  });
  expect(
    await screen.findByRole('button', { name: /loading/i })
  ).toBeDisabled();
});

test('shows a BFF login error and allows another attempt', async () => {
  jest
    .spyOn(axios, 'post')
    .mockRejectedValue({ response: { data: { message: '로그인 실패' } } });
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  await submitLogin();
  await waitFor(() => expect(alert).toHaveBeenCalledWith('로그인 실패'));
  expect(screen.getByRole('status')).toHaveTextContent('로그인 실패');
  expect(screen.getByRole('button', { name: 'LOGIN' })).toBeEnabled();
});
