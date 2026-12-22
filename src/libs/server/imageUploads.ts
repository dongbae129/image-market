import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import type { Prisma, Product } from '@prisma/client';
import client from './client';

const sqs = new SQSClient({ region: process.env.AWS_REGION, maxAttempts: 1 });
export class UploadConflict extends Error {}

type ImageMessage = {
  tableType: 'BOARD' | 'PRODUCT';
  feenId: number;
  tempKeys: { boardImageId: { id: number }; tempUrl: string }[];
};

export function imageMessage(
  tableType: ImageMessage['tableType'],
  feenId: number,
  keys: string[],
  images: { id: number }[] = [{ id: feenId }]
): ImageMessage {
  return {
    tableType,
    feenId,
    tempKeys: keys.map((tempUrl, i) => ({
      tempUrl,
      boardImageId: { id: images[i].id }
    }))
  };
}

export async function claimImages(
  tx: Prisma.TransactionClient,
  userId: number,
  message: ImageMessage
) {
  for (const { tempUrl } of message.tempKeys) {
    // Consumption rolls back together with the post if any write fails.
    const result = await tx.imageUploadTicket.deleteMany({
      where: { tempKey: tempUrl, userId, expiresAt: { gt: new Date() } }
    });
    if (result.count !== 1)
      throw new UploadConflict(
        '업로드가 만료되었거나 이미 사용되었습니다. 이미지를 다시 선택해주세요.'
      );
  }
  return message;
}

type PreviousProduct = Pick<
  Product,
  'image' | 'title' | 'description' | 'ratio' | 'auth' | 'status'
> & {
  hashtag: { hashtag: string } | null;
  versions: { id: number }[];
};

async function compensate(message: ImageMessage, previous?: PreviousProduct) {
  const { feenId, tableType, tempKeys } = message;
  return client.$transaction(async (tx) => {
    // A timed-out request may have reached SQS. Never revert a completed or superseded upload.
    if (tableType === 'BOARD') {
      let failed = false;
      for (const { tempUrl, boardImageId } of tempKeys) {
        const changed = await tx.boardImage.updateMany({
          where: {
            id: boardImageId.id,
            boardId: feenId,
            image: tempUrl.slice(5),
            status: 'PROCESSING'
          },
          data: { status: 'FAILED' }
        });
        if (changed.count) failed = true;
      }
      return failed;
    }
    const image = tempKeys[0].tempUrl.slice(5);
    const restore = previous?.status === 'READY' ? previous : null;
    const changed = await tx.product.updateMany({
      where: { id: feenId, image, status: 'PROCESSING', saleStatus: 'ACTIVE' },
      data: restore
        ? {
            title: restore.title,
            description: restore.description,
            auth: restore.auth,
            image: restore.image,
            ratio: restore.ratio,
            status: 'READY'
          }
        : { status: 'FAILED' }
    });
    if (!changed.count) return false;
    await tx.productVersion.updateMany({
      where: { productId: feenId, imageKey: image, status: 'ACTIVE' },
      data: { status: 'TAKEN_DOWN' }
    });
    if (restore) {
      const active = restore.versions[0];
      if (active)
        await tx.productVersion.updateMany({
          where: { id: active.id, productId: feenId, status: 'RETIRED' },
          data: { status: 'ACTIVE' }
        });
      if (restore.hashtag) {
        const { hashtag } = restore.hashtag;
        await tx.hashTag.upsert({
          where: { productId: feenId },
          create: { productId: feenId, hashtag },
          update: { hashtag }
        });
      } else await tx.hashTag.deleteMany({ where: { productId: feenId } });
    }
    return true;
  });
}

export async function dispatchImages(
  message: ImageMessage,
  previous?: PreviousProduct
) {
  if (!message.tempKeys.length) return true;
  try {
    if (!process.env.AWS_SQS_QUEUE_URL) throw new Error('Missing queue URL');
    await sqs.send(
      new SendMessageCommand({
        QueueUrl: process.env.AWS_SQS_QUEUE_URL,
        MessageBody: JSON.stringify(message)
      })
    );
    return true;
  } catch {
    console.error('Image delivery failed', message.tableType, message.feenId);
    return !(await compensate(message, previous));
  }
}
