import { S3Client } from '@aws-sdk/client-s3';
import { v4 as uuIdV4 } from 'uuid';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { NextRequest, NextResponse } from 'next/server';
import { checkActiveSession } from '@libs/server/userAccount';

import client from '@libs/server/client';
import { z } from 'zod';
const types = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif'
};
const files = z
  .array(
    z
      .object({
        name: z.string().min(1),
        ext: z.enum(['jpg', 'jpeg', 'png', 'webp', 'avif'])
      })
      .refine((file) => file.name.toLowerCase().endsWith('.' + file.ext))
  )
  .min(1)
  .max(3);
export const POST = async (req: NextRequest) => {
  const auth = await checkActiveSession();
  if (auth.checkError || !auth.userId) {
    return NextResponse.json(
      { ok: false, message: '로그인이 필요합니다.' },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = files.safeParse(body?.fileInfos);
  if (!parsed.success)
    return NextResponse.json(
      {
        ok: false,
        message: 'JPG, PNG, WebP, AVIF 이미지를 최대 3장까지 선택해주세요.'
      },
      { status: 400 }
    );
  const s3 = new S3Client({ region: process.env.AWS_REGION });
  const tickets = await Promise.all(
    parsed.data.map(async ({ ext }) => {
      const tempUrl = uuIdV4() + '.' + ext;
      const { url, fields } = await createPresignedPost(s3, {
        Bucket: process.env.AWS_S3_BUCKET_NAME!,
        Key: 'temp/' + tempUrl,
        Fields: { 'Content-Type': types[ext] },
        Conditions: [['content-length-range', 1, 10485760]],
        Expires: 60
      });
      return { url, fields, tempUrl };
    })
  );
  // S3 must start within 60s. Allow time for an in-flight transfer and the final API request.
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  const userId = Number(auth.userId);
  await client.imageUploadTicket.deleteMany({
    where: { userId, expiresAt: { lte: new Date() } }
  });
  await client.imageUploadTicket.createMany({
    data: tickets.map(({ tempUrl }) => ({
      tempKey: 'temp/' + tempUrl,
      userId,
      expiresAt
    }))
  });
  return NextResponse.json({ ok: true, tickets });
};
