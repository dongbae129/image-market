import { NextRequest, NextResponse } from 'next/server';
import client from '@libs/server/client';
import { checkActiveSession } from '@libs/server/userAccount';

type Context = { params: Promise<{ userId: string }> };
const headers = { 'Cache-Control': 'private, no-store' };
async function owner({ params }: Context) {
  const auth = await checkActiveSession();
  if (auth.checkError || !auth.userId)
    return NextResponse.json({ ok: false }, { status: 401, headers });
  const userId = Number(auth.userId);
  if (userId !== Number((await params).userId))
    return NextResponse.json({ ok: false }, { status: 403, headers });
  return userId;
}

export async function GET(_request: NextRequest, context: Context) {
  const userId = await owner(context);
  if (typeof userId !== 'number') return userId;
  const status = { in: ['FAILED', 'PROCESSING'] };
  const [products, boards] = await Promise.all([
    client.product.findMany({
      where: { userId, moderationHiddenAt: null, saleStatus: 'ACTIVE', status },
      select: { id: true, title: true, status: true },
      orderBy: { id: 'desc' }
    }),
    client.board.findMany({
      where: {
        userId,
        moderationHiddenAt: null,
        deletionStatus: 'ACTIVE',
        images: { some: { status } }
      },
      select: { id: true, title: true, images: { select: { status: true } } },
      orderBy: { id: 'desc' }
    })
  ]);
  const rows = [
    ...products.map(({ id, title, status }) => ({
      id,
      title,
      type: 'product',
      total: 1,
      failed: Number(status === 'FAILED'),
      processing: Number(status === 'PROCESSING')
    })),
    ...boards.map(({ id, title, images }) => ({
      id,
      title,
      type: 'board',
      total: images.length,
      failed: images.filter((i) => i.status === 'FAILED').length,
      processing: images.filter((i) => i.status === 'PROCESSING').length
    }))
  ];
  return NextResponse.json(
    rows.sort((a, b) => Number(b.failed > 0) - Number(a.failed > 0)),
    { headers }
  );
}

export async function DELETE(request: NextRequest, context: Context) {
  const userId = await owner(context);
  if (typeof userId !== 'number') return userId;
  const id = Number(request.nextUrl.searchParams.get('productId'));
  if (!Number.isInteger(id) || id < 1 || id > 2147483647)
    return NextResponse.json({ ok: false }, { status: 400, headers });
  // Keep past purchase rights, and never withdraw a successfully retried image.
  const { count } = await client.product.updateMany({
    where: {
      id,
      userId,
      status: 'FAILED',
      saleStatus: 'ACTIVE',
      moderationHiddenAt: null
    },
    data: { saleStatus: 'WITHDRAWN' }
  });
  return NextResponse.json(
    { ok: count === 1 },
    { status: count ? 200 : 409, headers }
  );
}
