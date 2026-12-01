import client from '@libs/server/client';

// import { ResponseType } from '@libs/server/utils';
// // import { NextApiRequest, NextApiResponse } from 'next';
import bcrypt from 'bcrypt';
import { NextRequest, NextResponse } from 'next/server';
import { generateAndSaveTokens } from '@app/api/_lib/tokenService';
import { setAuthCookies } from '@app/api/_lib/authCookies';
import { createDeletionLoginChallenge } from '@libs/server/userDeletion';
import { setDeletionDecisionCookie } from '@app/api/_lib/deletionDecisionCookie';

export const GET = async (_req: NextRequest) => {
  return NextResponse.json(
    {
      message: 'TEST get'
    },
    {
      status: 400
    }
  );
};
export const POST = async (req: NextRequest) => {
  const body = await req.json();
  const { userId, password } = body;
  if (userId === '' || password === '') {
    return NextResponse.json({
      ok: false,
      error: 'id and password is required!'
    });
  }
  const user = await client.localUser.findFirst({
    where: {
      memId: userId
    }
  });
  let User;
  if (user) {
    User = await client.user.findUnique({
      where: {
        id: user?.userId
      }
    });
  }
  if (!user) {
    return NextResponse.json(
      {
        ok: false,
        message: 'invalid id or wrong password'
      },
      {
        status: 401
      }
    );
  } else if (
    User?.deletionStatus === 'PENDING' &&
    User.deletionRequestedAt &&
    !User.deletedAt
  ) {
    if (!(await bcrypt.compare(password, user.password)))
      return NextResponse.json(
        { message: 'invalid id or wrong password' },
        { status: 401 }
      );
    const response = NextResponse.json(
      {
        pendingDeletion: true,
        deletionRequestedAt: User.deletionRequestedAt,
        deletionScheduledAt: User.deletionScheduledAt,
        message: '탈퇴 신청된 계정입니다.'
      },
      { status: 423 }
    );
    return setDeletionDecisionCookie(
      response,
      createDeletionLoginChallenge(User.id, User.deletionRequestedAt)
    );
  } else if (
    User?.delete ||
    User?.deletionStatus !== 'ACTIVE' ||
    User?.deletedAt
  ) {
    return NextResponse.json(
      {
        ok: false,
        message: 'Forbidden user'
      },
      {
        status: 403
      }
    );
  } else {
    const comparepassw = await bcrypt.compare(password, user.password);
    if (comparepassw) {
      const { accessToken: acT, refreshToken: reT } = generateAndSaveTokens(
        user.userId.toString()
      );
      await setAuthCookies(acT, reT);
      // const accessToken = createAccessToken(user.userId, 1);
      // const refreshToken = createRefreshToken(user.userId, 1);

      // sendRefreshToken(refreshToken);
      // sendAccesToken(accessToken);

      return NextResponse.json({
        ok: true,
        message: 'login success',
        user: user?.id,
        accessToken: acT
      });
    } else {
      return NextResponse.json(
        {
          ok: false,
          error: 'id or password is incorrected!!!!'
        },
        {
          status: 401
        }
      );
    }
  }
};
// const Login = async (
//   req: NextApiRequest,
//   res: NextApiResponse<ResponseType>
// ) => {
//   if (req.method === 'GET') {
//     console.log(req.query, 'query');
//     return res.json({
//       ok: true
//     });
//   }
//   if (req.method === 'POST') {
//     const { userId, password } = req.body;
//     if (userId === '' || password === '') {
//       res.json({
//         ok: false,
//         error: 'id and password is required!'
//       });
//     }
//     const user = await client.localUser.findFirst({
//       where: {
//         memId: userId
//       }
//     });
//     let User;
//     if (user) {
//       User = await client.user.findUnique({
//         where: {
//           id: user?.userId
//         }
//       });
//     }
//     if (!user) {
//       res.status(401).json({
//         ok: false,
//         message: 'invalid id or wrong password'
//       });
//     } else if (User?.delete) {
//       return res.status(403).json({
//         ok: false,
//         message: 'Forbidden user'
//       });
//     } else {
//       const comparepassw = await bcrypt.compare(password, user.password);
//       if (comparepassw) {
//         const accessToken = createAccessToken(user.userId, 1);
//         const refreshToken = createRefreshToken(user.userId, 1);

//         sendRefreshToken(res, refreshToken);
//         // res.setHeader('Set-Cookie', 'test=aaaTEST');
//         res.json({
//           ok: true,
//           message: 'login success',
//           user: user?.id,
//           accessToken
//         });
//       } else {
//         res.json({
//           ok: false,
//           error: 'id or password is incorrected!!!!'
//         });
//       }
//     }
//   }
// };

// export default Login;
