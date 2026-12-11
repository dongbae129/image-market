import axios from 'axios';
import { checkAuth } from '@libs/server/auth';
import {
  isActiveSessionAccount,
  sessionAccountSelect
} from '@libs/server/userAccount';
import client from '@libs/server/client';
import { NextRequest, NextResponse } from 'next/server';

type PaymentDetails = {
  amount: number;
  merchant_uid: string;
  buyer_email: string;
  buyer_name: string;
  name: string;
  pg_provider: string;
};

export const POST = async (req: NextRequest) => {
  const auth = await checkAuth();
  if (auth?.checkError || !auth.userId)
    return NextResponse.json(
      {
        ok: false,
        auth
      },
      {
        status: 401
      }
    );
  const body = await req.json();
  const imp_uid = body.imp_uid;

  console.log(imp_uid, 'imp_uid');
  const id = Number(auth.userId);

  try {
    const dbUser = await client?.user.findUnique({
      where: {
        id
      },
      select: sessionAccountSelect
    });
    if (!isActiveSessionAccount(dbUser, auth.sessionVersion))
      return NextResponse.json(
        {
          ok: false,
          message: '다시 로그인해주세요.'
        },
        {
          status: 401
        }
      );
    if (!imp_uid)
      return NextResponse.json(
        {
          ok: false,
          message: 'no uid'
        },
        {
          status: 401
        }
      );
    const getToken = await axios.post('https://api.iamport.kr/users/getToken', {
      imp_key: '8091898149498656',
      imp_secret:
        '214a96ce39699d46f3a7c77a78bd73a943d3d2162d587a2460a47a6138792e9f5f0b4d0de8c5bc1d'
    });
    const { access_token } = getToken.data.response;

    const getPaymentData = await axios.get<{ response: PaymentDetails }>(
      `https://api.iamport.kr/payments/${imp_uid}`,
      {
        headers: {
          Authorization: access_token
        }
      }
    );

    //   iamport에서 데이터 받아오기
    const paymentData = getPaymentData.data.response;

    // db에서 데이터 받아와서 교차검증(가격)

    const { amount, merchant_uid, buyer_email, buyer_name, name, pg_provider } =
      paymentData;

    console.log(
      id,
      amount,
      merchant_uid,
      buyer_email,
      buyer_name,
      name,
      pg_provider,
      ' payload test'
    );

    const payProduct = await client?.payProduct.findFirst({
      where: {
        amount
      }
    });

    if (!payProduct)
      return NextResponse.json(
        {
          ok: false,
          message: 'failed to payment'
        },
        {
          status: 401
        }
      );

    await client.$transaction(async (tx) => {
      const credited = await tx.user.updateMany({
        where: {
          id,
          delete: false,
          deletionStatus: 'ACTIVE',
          deletedAt: null,
          sessionVersion: auth.sessionVersion
        },
        data: {
          coin: { increment: payProduct.basicCoin + payProduct.bonusCoin },
          bonusCoupon: { increment: payProduct.bonusCoupon }
        }
      });
      if (credited.count !== 1) throw new Error('ACCOUNT_NOT_ACTIVE');
      await tx.payDetail.create({
        data: {
          createdAt: new Date(),
          userId: id,
          paid_amount: amount,
          merchant_uid,
          buyer_email,
          buyer_name,
          name,
          pg_provider
        }
      });
    });

    return NextResponse.json({
      ok: true,
      message: 'success payment'
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_NOT_ACTIVE') {
      return NextResponse.json(
        { ok: false, message: '탈퇴 신청된 계정은 결제할 수 없습니다.' },
        { status: 423 }
      );
    }
    console.error(error);
    return NextResponse.json(
      {
        ok: false,
        message: 'fail pay'
      },
      {
        status: 500
      }
    );
  }
};
// const Pay = async (req: NextApiRequest, res: NextApiResponse<ResponseType>) => {
//   if (req.method === 'POST') {
//     const auth = checkAuth(req, res, 0);
//     if (auth?.checkError)
//       return res.status(401).json({
//         ok: false,
//         auth
//       });

//     const { id } = auth.payload as TokenPayload;

//     try {
//       const dbUser = await client?.user.findUnique({
//         where: {
//           id
//         }
//       });
//       if (!dbUser)
//         return res.status(401).json({
//           ok: false,
//           message: 'no user'
//         });
//       const { imp_uid } = req.body.response;
//       const getToken = await axios.post(
//         'https://api.iamport.kr/users/getToken',
//         {
//           imp_key: '8091898149498656',
//           imp_secret:
//             '214a96ce39699d46f3a7c77a78bd73a943d3d2162d587a2460a47a6138792e9f5f0b4d0de8c5bc1d'
//         }
//       );
//       const { access_token } = getToken.data.response;

//       const getPaymentData = await axios
//         .get(`https://api.iamport.kr/payments/${imp_uid}`, {
//           headers: {
//             Authorization: access_token
//           }
//         })
//         .catch((e) => console.error(e, 'EEError'));

//       //   iamport에서 데이터 받아오기
//       const paymentData = (getPaymentData as any).data.response;

//       // db에서 데이터 받아와서 교차검증(가격)

//       const {
//         amount,
//         merchant_uid,
//         buyer_email,
//         buyer_name,
//         name,
//         pg_provider
//       } = paymentData;

//       const payProduct = await client?.payProduct.findFirst({
//         where: {
//           amount
//         }
//       });

//       if (!payProduct)
//         return res.json({
//           ok: false,
//           message: 'failed to payment'
//         });

//       await client?.payDetail.create({
//         data: {
//           userId: id,
//           paid_amount: amount,
//           merchant_uid: merchant_uid,
//           buyer_email,
//           buyer_name,
//           name,
//           pg_provider
//         }
//       });
//       await client?.user.update({
//         where: {
//           id
//         },
//         data: {
//           coin: dbUser.coin + payProduct.basicCoin + payProduct.bonusCoin,
//           bonusCoupon: dbUser.bonusCoupon + payProduct.bonusCoupon
//         }
//       });

//       return res.json({
//         ok: true,
//         message: 'success payment'
//       });
//     } catch (error) {
//       console.error(error);
//     }
//   }
// };

// export default Pay;
