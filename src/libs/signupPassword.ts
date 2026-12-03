export const SIGNUP_PASSWORD_MIN_LENGTH = 10;
export const SIGNUP_PASSWORD_MAX_BYTES = 72;

const commonPasswords = new Set([
  '123456789012345',
  '1234567890123456',
  '12345678901234567890',
  'abcdefghijklmnop',
  'qwertyuiopasdfgh',
  'qwertyuiopasdfghjkl',
  'passwordpassword',
  'password12345678',
  '12345678password',
  'iloveyouiloveyou',
  'letmeinletmein123',
  'correcthorsebatterystaple'
]);

export function getSignupPasswordError(password: string, userId: string) {
  if (Array.from(password).length < SIGNUP_PASSWORD_MIN_LENGTH)
    return `비밀번호를 ${SIGNUP_PASSWORD_MIN_LENGTH}자 이상 입력해주세요.`;
  if (new TextEncoder().encode(password).length > SIGNUP_PASSWORD_MAX_BYTES)
    return `비밀번호는 UTF-8 기준 ${SIGNUP_PASSWORD_MAX_BYTES}바이트 이하여야 합니다.`;

  if (
    !/[A-Za-z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(password)
  )
    return '영문, 숫자, 특수문자를 각각 하나 이상 포함해주세요.';

  const candidate = password.trim().toLowerCase();
  if (
    !candidate ||
    commonPasswords.has(candidate) ||
    /^(\S{1,4})\1+$/.test(candidate) ||
    candidate === userId.trim().toLowerCase()
  )
    return '흔하거나 반복되는 비밀번호, 또는 로그인 아이디와 같은 비밀번호는 사용할 수 없습니다.';

  return null;
}
