import { ResponseType } from '@libs/server/utils';
import { NextApiRequest, NextApiResponse } from 'next';
import client from '@libs/server/client';
import bcrypt from 'bcrypt';
import { getLoginIdDigest } from '@libs/server/userDeletion';
const Signup = async (
  req: NextApiRequest,
  res: NextApiResponse<ResponseType>
) => {
  if (req.method === 'POST') {
    const { name, userId, password, email } = req.body;
    if (userId === '' || password === '') {
      res.json({
        ok: false,
        message: 'input the signup-information'
      });
    }
    let reserved;
    try {
      reserved = await client.userLoginIdReservation.findUnique({
        where: { digest: getLoginIdDigest(userId) }
      });
    } catch {
      return res.status(503).json({
        ok: false,
        message: '계정 식별 보호 설정이 완료될 때까지 가입할 수 없습니다.'
      });
    }
    const userExist = await client.localUser.findFirst({
      where: {
        memId: userId,
        email
      }
    });
    if (userExist || reserved) {
      return res.status(409).json({
        ok: false,
        error: 'existe duplicated userId or email'
      });
    } else {
      const hashedPassword = await bcrypt.hash(password, 10);
      const user = await client.user.create({
        data: {
          name: name ? name : 'Annoymous',
          email,
          emailActive: false
        }
      });
      await client.localUser.create({
        data: {
          memId: userId,
          password: hashedPassword,
          userId: user.id,
          email
        }
      });

      res.json({
        ok: true,
        message: 'signup success',
        user
      });
    }
  }
};

export default Signup;
