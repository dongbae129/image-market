// import { R2Client } from '@app/r2client';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { NextRequest, NextResponse } from 'next/server';
import client from '@libs/server/client';
import { dbNow } from '@libs/server/utils';
import { checkActiveSession } from '@libs/server/userAccount';
import { nanoid } from 'nanoid';

const endpoint = process.env.NEXT_R2_S3_CLIENT_ENDPOINT!;
const accessKeyId = process.env.AWS_ACCESS_KEY_ID!;
const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY!;
const bucketName = process.env.AWS_S3_BUCKET_NAME!;
const S3 = new S3Client({
  region: 'auto',
  endpoint,
  credentials: {
    accessKeyId,
    secretAccessKey
  },
  forcePathStyle: true
});

const uploadImg = async (file: File, fileName: string) => {
  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: fileName,
    Body: Buffer.from(await file.arrayBuffer()),
    ContentType: file.type || undefined
  });
  try {
    const imgUrl = await S3.send(command);
    return imgUrl;
  } catch (error) {
    console.error(error, 'upload error');
    return 'upload fail';
  }
};

export const POST = async (request: NextRequest) => {
  const auth = await checkActiveSession();
  if (auth.checkError || !auth.userId) {
    return NextResponse.json(
      {
        ok: false,
        auth
      },
      {
        status: 401
      }
    );
  }

  const userId = Number(auth.userId);
  try {
    const form = await request.formData();
    const file = form.get('file');
    const title = form.get('title');
    const description = form.get('description');
    const productAuth = form.get('productAuth');
    const ratio = form.get('ratio');
    const hashtag = form.get('hashtag');
    if (
      typeof title !== 'string' ||
      !title ||
      typeof description !== 'string' ||
      !description ||
      typeof productAuth !== 'string' ||
      !productAuth ||
      typeof ratio !== 'string' ||
      !ratio ||
      (hashtag !== null && typeof hashtag !== 'string')
    )
      return NextResponse.json({
        ok: false,
        message: 'need to product information'
      });
    if (!file || typeof file === 'string')
      return NextResponse.json({ error: 'File is required.' });
    const nano = nanoid();
    const nanoImageKey = nano + file.name;
    const imgKey = await uploadImg(file, nanoImageKey);
    if (imgKey === 'upload fail')
      return NextResponse.json(
        { error: 'Failed to upload file.' },
        { status: 502 }
      );

    const now = dbNow();
    const product = await client.product.create({
      data: {
        image: nanoImageKey,
        title,
        description,
        userId,
        auth: Boolean(productAuth),
        ratio,
        createdAt: now,
        updatedAt: now
      }
    });
    await client.productHit.create({
      data: {
        hit: 0,
        productId: product.id
      }
    });
    await client.hashTag.create({
      data: {
        hashtag: hashtag ?? '',
        productId: product.id
      }
    });
    return NextResponse.json({
      ok: true,
      message: 'success make product',
      product: {
        id: product.id
      }
    });
  } catch (error) {
    console.error(error, 'error');
    return NextResponse.json(
      { error: 'Failed to upload product.' },
      { status: 500 }
    );
  }
};
