import axios from 'axios';
import { sign } from 'jsonwebtoken';
import { isActiveAccount } from '@libs/server/userAccount';
import client from '@libs/server/client';
import { NextRequest, NextResponse } from 'next/server';
import { setDeletionDecisionCookie } from '@app/api/_lib/deletionDecisionCookie';
import { generateAndSaveTokens } from '@app/api/_lib/tokenService';
import { setAuthCookies } from '@app/api/_lib/authCookies';
import {
  createDeletionLoginChallenge,
  createDeletionReauthProof,
  createEmailReauthProof,
  readDeletionReauthState,
  readEmailReauthState
} from '@libs/server/userDeletion';
export interface kakaoUserInfoResponse {
  id: number;
  connected_at: string;
  kakao_account: {
    profile: {
      nickname: string;
      thumbnail_image_url: string;
      profile_image_url: string;
    };
    email: string;
    gender: string;
  };
}

export const POST = async (req: NextRequest) => {
  const searchParams = req.nextUrl.searchParams;

  const code = searchParams.get('code');
  const oauthState = searchParams.get('state');

  const grant_type = 'authorization_code';
  const client_id = process.env.NEXT_PUBLIC_KAKAO_CLIENT_ID;
  const redirect_uri = process.env.NEXT_PUBLIC_KAKAO_REDIRECT_URI;
  const client_secret = process.env.NEXT_PUBLIC_KAKAO_CLIENT_SECRET;
  try {
    const { access_token } = await axios
      .post(
        `https://kauth.kakao.com/oauth/token?grant_type=${grant_type}&client_id=${client_id}&redirect_uri=${redirect_uri}&client_secret=${client_secret}&code=${code}`,
        {
          headers: {
            'Content-type': 'application/x-www-form-urlencoded;charset=utf-8'
          }
        }
      )
      .then((res) => {
        return res.data;
      });
    const userInfo = await axios
      .get<kakaoUserInfoResponse>('https://kapi.kakao.com/v2/user/me', {
        headers: {
          Authorization: `Bearer ${access_token}`
        }
      })
      .then((res) => {
        return res.data;
      });

    if (oauthState) {
      let expectedUserId: number;
      let reauthPurpose: 'deletion' | 'email';
      try {
        expectedUserId = readDeletionReauthState(oauthState);
        reauthPurpose = 'deletion';
      } catch {
        try {
          expectedUserId = readEmailReauthState(oauthState);
          reauthPurpose = 'email';
        } catch {
          return NextResponse.json(
            {
              ok: false,
              message: '카카오 재인증 요청이 만료되었거나 올바르지 않습니다.'
            },
            { status: 401 }
          );
        }
      }
      const linked = await client.socialUser.findUnique({
        where: { userId: expectedUserId },
        select: { socialId: true, type: true }
      });
      if (
        !linked ||
        linked.type !== 'kakao' ||
        linked.socialId !== userInfo.id.toString()
      ) {
        return NextResponse.json(
          { ok: false, message: '연결된 카카오 계정과 일치하지 않습니다.' },
          { status: 403 }
        );
      }
      return reauthPurpose === 'deletion'
        ? NextResponse.json({
            ok: true,
            deletionReauthProof: createDeletionReauthProof(expectedUserId)
          })
        : NextResponse.json({
            ok: true,
            emailReauthProof: createEmailReauthProof(expectedUserId)
          });
    }

    const existingSocial = await client.socialUser.findUnique({
      where: { socialId: userInfo.id.toString() },
      include: {
        user: {
          select: {
            id: true,
            delete: true,
            deletionStatus: true,
            deletedAt: true,
            deletionScheduledAt: true,
            deletionRequestedAt: true,
            sessionVersion: true
          }
        }
      }
    });
    if (
      existingSocial?.user.deletionStatus === 'PENDING' &&
      existingSocial.user.deletionRequestedAt &&
      !existingSocial.user.delete &&
      !existingSocial.user.deletedAt
    ) {
      const finalConfirmation = Boolean(
        existingSocial.user.deletionScheduledAt &&
          existingSocial.user.deletionScheduledAt <= new Date()
      );
      const response = NextResponse.json({
        ok: false,
        pendingDeletion: true,
        deletionRequestedAt: existingSocial.user.deletionRequestedAt,
        userId: existingSocial.user.id,
        deletionScheduledAt: existingSocial.user.deletionScheduledAt,
        deletionExpired: finalConfirmation,
        message: finalConfirmation
          ? '탈퇴 유예기간이 끝났습니다. 최종 탈퇴 여부를 선택해주세요.'
          : '탈퇴 신청된 계정입니다. 취소 여부만 선택할 수 있습니다.'
      });
      return setDeletionDecisionCookie(
        response,
        createDeletionLoginChallenge(
          existingSocial.user.id,
          existingSocial.user.deletionRequestedAt
        )
      );
    }
    if (
      existingSocial &&
      (existingSocial.user.delete ||
        existingSocial.user.deletionStatus !== 'ACTIVE' ||
        existingSocial.user.deletedAt)
    ) {
      return NextResponse.json(
        { ok: false, message: '탈퇴가 완료된 계정입니다.' },
        { status: 403 }
      );
    }
    const unlinkPending = await client.userDeletionJob.findFirst({
      where: {
        provider: 'kakao',
        providerUserId: userInfo.id.toString(),
        status: { in: ['SCHEDULED', 'UNLINK_PENDING'] }
      },
      select: { id: true }
    });
    if (unlinkPending) {
      return NextResponse.json(
        { ok: false, message: '탈퇴 계정의 카카오 연결 해제를 처리 중입니다.' },
        { status: 423 }
      );
    }

    const kakaoImage =
      userInfo.kakao_account.profile?.thumbnail_image_url ||
      '/localimages/default-avatar.svg';

    if (existingSocial) {
      const { accessToken, refreshToken } = await generateAndSaveTokens(
        String(existingSocial.user.id),
        existingSocial.user.sessionVersion
      );
      await client.$transaction([
        client.user.updateMany({
          where: {
            id: existingSocial.user.id,
            avatarSource: 'AUTO',
            deletionStatus: 'ACTIVE',
            deletedAt: null,
            delete: false,
            OR: [{ image: null }, { image: { not: kakaoImage } }]
          },
          data: { image: kakaoImage }
        }),
        client.socialUser.update({
          where: { id: existingSocial.id },
          data: { accessToken, refreshToken }
        })
      ]);
      await setAuthCookies(accessToken, refreshToken);
      return NextResponse.json({ ok: true, userInfo, accessToken });
    }

    const email = userInfo.kakao_account.email;
    if (!email)
      return NextResponse.json(
        { ok: false, message: '카카오 계정의 이메일을 확인할 수 없습니다.' },
        { status: 400 }
      );
    const localAccount = await client.user.findUnique({
      where: { email },
      select: {
        id: true,
        delete: true,
        deletedAt: true,
        deletionStatus: true,
        localUser: { select: { id: true } },
        socialUser: { select: { id: true } }
      }
    });
    if (localAccount) {
      if (
        !isActiveAccount(localAccount) ||
        !localAccount.localUser ||
        localAccount.socialUser
      )
        return NextResponse.json(
          { ok: false, message: '카카오를 연결할 수 없는 계정입니다.' },
          { status: 403 }
        );
      const linkProof = sign(
        {
          purpose: 'kakao-profile-link',
          userId: localAccount.id,
          socialId: String(userInfo.id),
          kakaoImage
        },
        process.env.ACCESS_TOKEN_SECRET,
        { expiresIn: '5m' }
      );
      return NextResponse.json({ ok: true, reason: 1, linkProof });
    }

    const user = await client.user.create({
      data: {
        email,
        emailActive: true,
        image: kakaoImage,
        name: userInfo.kakao_account.profile?.nickname,
        socialUser: { create: { socialId: String(userInfo.id), type: 'kakao' } }
      }
    });
    const { accessToken, refreshToken } = await generateAndSaveTokens(
      String(user.id),
      user.sessionVersion
    );
    await setAuthCookies(accessToken, refreshToken);
    return NextResponse.json({ ok: true, userInfo: user, accessToken });
  } catch (error) {
    console.error(
      'Kakao login failed:',
      axios.isAxiosError(error) ? error.code : undefined
    );
    return NextResponse.json(
      {
        ok: false,
        message: '카카오 로그인을 완료하지 못했습니다.'
      },
      {
        status: 500
      }
    );
  }
};
// const Kakao = async (
//   req: NextApiRequest,
//   res: NextApiResponse<ResponseType>
// ) => {
//   const code = req.query.code;

//   const grant_type = 'authorization_code';
//   const client_id = process.env.NEXT_PUBLIC_KAKAO_CLIENT_ID;
//   const redirect_uri = process.env.NEXT_PUBLIC_KAKAO_REDIRECT_URI;
//   const client_secret = process.env.NEXT_PUBLIC_KAKAO_CLIENT_SECRET;
//   try {
//     console.log(code, 'AS');
//     const { access_token, refresh_token } = await axios
//       .post(
//         `https://kauth.kakao.com/oauth/token?grant_type=${grant_type}&client_id=${client_id}&redirect_uri=${redirect_uri}&client_secret=${client_secret}&code=${code}`,
//         {
//           headers: {
//             'Content-type': 'application/x-www-form-urlencoded;charset=utf-8'
//           }
//         }
//       )
//       .then((res) => {
//         return res.data;
//       })
//       .catch((e) => console.log(e.response.data, 'tokenerror'));
//     const userInfo = await axios
//       .get<kakaoUserInfoResponse>('https://kapi.kakao.com/v2/user/me', {
//         headers: {
//           Authorization: `Bearer ${access_token}`
//         }
//       })
//       .then((res) => {
//         return res.data;
//       });

//     let jwtAccessToken;
//     let jwtRefreshToken;
//     // const jwtAccessToken = createAccessToken(userInfo.id, -1);
//     // const jwtRefreshToken = createRefreshToken(userInfo.id, -1);

//     const exitUser = await client.user.findUnique({
//       where: {
//         email: userInfo.kakao_account.email
//       }
//     });
//     if (exitUser) {
//       jwtAccessToken = createAccessToken(exitUser.id, -1);
//       jwtRefreshToken = createRefreshToken(exitUser.id, -1);
//       const findsocialUser = await client.socialUser.findFirst({
//         where: {
//           socialId: userInfo.id.toString()
//         }
//       });
//       if (findsocialUser) {
//         // user가 있고 social이 있으니깐 그냥 로그인
//         // socialuser에 kakao_accesstoken 저장
//         await client.socialUser.update({
//           where: {
//             socialId: userInfo.id.toString()
//           },
//           data: {
//             accessToken: jwtAccessToken,
//             refreshToken: jwtRefreshToken
//           }
//         });
//         sendRefreshToken(res, jwtRefreshToken);

//         return res.json({
//           ok: true,
//           userInfo,
//           accessToken: jwtAccessToken
//           // 바꾸기
//           // accessToken: jwtAccessToken
//         });
//       } else {
//         // user가 있고 social이 없으니깐 local이 있는거라 해당 이메일로 연동할거냐고 물어봐야함

//         return res.json({
//           ok: true,
//           userId: exitUser.id,
//           message: 'have localuser and ask to need link social-login',
//           accessToken: jwtAccessToken,
//           reason: 1
//         });
//       }
//     } else {
//       try {
//         // user가 없어서 user create
//         const user = await client.user.create({
//           data: {
//             email: userInfo.kakao_account.email,
//             emailActive: true,
//             image: userInfo.kakao_account.profile.thumbnail_image_url || '',
//             name: userInfo.kakao_account.profile.nickname
//           }
//         });
//         // user도 만들고 social도 만듬
//         await client.socialUser.create({
//           data: {
//             socialId: userInfo.id.toString(),
//             type: 'kakao',
//             userId: user.id
//           }
//         });
//         jwtRefreshToken = createRefreshToken(user.id, -1);
//         jwtAccessToken = createAccessToken(user.id, -1);
//         sendRefreshToken(res, jwtRefreshToken);
//         return res.json({
//           ok: true,
//           userInfo: user,
//           accessToken: jwtAccessToken
//         });
//       } catch (error) {
//         console.error(error, 'user가 없어서 user create');
//       }
//     }
//   } catch (e: any) {
//     console.log(e, 'ERR');
//     res.json({
//       ok: false,
//       error: e.message
//     });
//   }
// };
// export default Kakao;
