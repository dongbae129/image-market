import { checkAuth } from '@libs/server/auth';
import client from '@libs/server/client';
import type { NextApiRequest, NextApiResponse } from 'next';
import bcrypt from 'bcrypt';
const UserSecurity = async (req: NextApiRequest, res: NextApiResponse) => {
  if (req.method === 'POST') {
    try {
      const auth = await checkAuth();
      const requestedUserId = Number(req.query.userId);
      if (
        auth.checkError ||
        !auth.userId ||
        !Number.isSafeInteger(requestedUserId)
      ) {
        return res.json({
          ok: false,
          message: 'need to login'
        });
      }

      const authenticatedUserId = Number(auth.userId);
      if (authenticatedUserId !== requestedUserId) {
        return res.status(403).json({ ok: false, message: 'forbidden' });
      }
      const user = await client.localUser.findUnique({
        where: { userId: authenticatedUserId }
      });
      if (!user) {
        return res.status(400).json({
          ok: false,
          message: "Social users can't change their password"
        });
      }
      if (!user)
        return res.json({
          ok: false,
          message: "dosen't exit the user"
        });
      const comparePassword = await bcrypt.compare(
        req.body.prevPassword,
        user?.password
      );
      if (comparePassword) {
        if (req.body.prevPassword === req.body.password) {
          return res.json({
            ok: false,
            message: '비밀번호가 동일합니다'
          });
        }
        const hashedPassword = await bcrypt.hash(req.body.password, 10);
        await client.localUser.update({
          where: {
            userId: authenticatedUserId
          },
          data: {
            password: hashedPassword
          }
        });
        return res.json({
          ok: true,
          message: 'success change password'
        });
      } else {
        return res.json({
          ok: false,
          message: '비밀번호가 일치하지 않습니다'
        });
      }
    } catch (error) {
      console.error(error);
      return res.status(500).json({
        ok: false,
        message: 'server error'
      });
    }
  } else {
    return res.status(404).json({
      ok: false,
      message: 'invalid url'
    });
  }
};

export default UserSecurity;
