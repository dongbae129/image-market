import client from '@libs/server/client';
import { checkActiveSession } from '@libs/server/userAccount';
import { NextRequest, NextResponse } from 'next/server';

type Props = {
  params: Promise<{
    userId: string;
  }>;
};
export const GET = async (req: NextRequest, { params }: Props) => {
  const pageParam = Number(req.nextUrl.searchParams.get('cursor'));
  const { userId } = await params;

  if (!userId)
    return NextResponse.json(
      {
        ok: false,
        message: 'login please'
      },
      {
        status: 404
      }
    );
  try {
    const includeFailed = req.nextUrl.searchParams.get('includeFailed') === '1';
    const headers = { 'Cache-Control': 'private, no-store' };
    if (includeFailed) {
      const session = await checkActiveSession();
      if (session.checkError)
        return NextResponse.json({ ok: false }, { status: 401, headers });
      if (Number(session.userId) !== Number(userId))
        return NextResponse.json({ ok: false }, { status: 403, headers });
    }
    const products = await client.product.findMany({
      where: {
        userId: +userId,
        saleStatus: 'ACTIVE',
        moderationHiddenAt: null,
        status: includeFailed
          ? { in: ['READY', 'FAILED', 'PROCESSING'] }
          : 'READY'
      },
      orderBy: { id: 'asc' },
      take: 6,
      skip: pageParam ? 1 : 0,
      ...(pageParam && { cursor: { id: pageParam } })
    });
    return NextResponse.json(
      { products },
      includeFailed ? { headers } : undefined
    );
  } catch (error) {
    console.error(error, 'EEERRR');
    return NextResponse.json(
      {
        ok: false
      },
      {
        status: 500
      }
    );
  }
};
// const userProducts = async (
//   req: NextApiRequest,
//   res: NextApiResponse<ResponseType>
// ) => {
//   if (req.method === 'GET') {
//     try {
//       const { userId } = req.query;
//       let lastId = 0;
//       if (req.query.id) lastId = +req.query.id.toString();

//       if (!userId)
//         return res.status(401).json({
//           ok: false,
//           message: 'not userId'
//         });
//       const products = await client.product.findMany({
//         where: {
//           userId: +userId
//         },
//         take: 6,
//         skip: lastId ? 1 : 0,
//         ...(lastId && { cursor: { id: lastId } })
//       });
//       return res.json({
//         ok: true,
//         products
//       });
//     } catch (e) {
//       console.error(e, 'faile method GET');
//       return res.status(501).json({
//         ok: false,
//         message: 'error server'
//       });
//     }
//   } else if (req.method === 'POST') {
//     return res.status(400).json({
//       ok: false,
//       meesage: '나중에'
//     });
//   }
// };
