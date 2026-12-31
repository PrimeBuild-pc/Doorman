import { createHash } from 'node:crypto';
import { prisma } from '@doorman/database';
import { OFFER_SECRET_PATTERN, offerTitle, offerUrl } from '@doorman/shared';

const BODY_LIMIT = 32 * 1024;

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

async function body(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Empty request');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > BODY_LIMIT) {
        await reader.cancel();
        throw new RangeError('Body too large');
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    reader.releaseLock();
  }
}

function normalize(payload: unknown, telegram: boolean) {
  const input = record(payload);
  if (!telegram) {
    const { id, title, url } = input;
    if (typeof id !== 'string' || !/^[\x21-\x7e]{1,128}$/.test(id)) return null;
    return {
      externalId: id,
      title: typeof title === 'string' ? offerTitle(title) : '',
      url: typeof url === 'string' ? offerUrl(url) : null,
      channelId: null,
    };
  }
  const post = record(input.channel_post);
  const chat = record(post.chat);
  const messageId = post.message_id;
  if (
    chat.type !== 'channel' ||
    typeof chat.id !== 'number' ||
    !Number.isSafeInteger(chat.id) ||
    typeof messageId !== 'number' ||
    !Number.isSafeInteger(messageId) ||
    messageId <= 0 ||
    typeof chat.username !== 'string' ||
    !/^[A-Za-z0-9_]{5,32}$/.test(chat.username)
  )
    return null;
  const text = post.text ?? post.caption;
  return {
    externalId: String(messageId),
    title:
      typeof text === 'string'
        ? offerTitle(text.split('\n').find((line) => line.trim()) ?? '')
        : '',
    url: `https://t.me/${chat.username}/${messageId}`,
    channelId: String(chat.id),
  };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ sourceId: string }> },
): Promise<Response> {
  const { sourceId } = await params;
  const telegram = sourceId === 'telegram';
  if (!telegram && !/^c[a-z0-9]{24}$/.test(sourceId)) return new Response(null, { status: 404 });
  const token = telegram
    ? request.headers.get('x-telegram-bot-api-secret-token')
    : request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token || !OFFER_SECRET_PATTERN.test(token)) return new Response(null, { status: 401 });
  const secretHash = createHash('sha256').update(token).digest('hex');
  const sources = await prisma.offerSource.findMany({
    where: {
      ...(telegram ? {} : { id: sourceId }),
      kind: telegram ? 'TELEGRAM' : 'WEBHOOK',
      secretHash,
    },
    select: { id: true, channelId: true },
  });
  if (!sources.length) return new Response(null, { status: 401 });
  if (
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  ) {
    return new Response(null, { status: 415 });
  }
  let payload: unknown;
  try {
    payload = await body(request);
  } catch (error) {
    return new Response(null, { status: error instanceof RangeError ? 413 : 400 });
  }
  const offer = normalize(payload, telegram);
  if (!offer?.title || !offer.url) return new Response(null, { status: telegram ? 204 : 400 });
  const { externalId, title, url, channelId } = offer;
  const matching = sources.filter((source) => source.channelId === channelId);
  if (matching.length) {
    await prisma.offer.createMany({
      data: matching.map(({ id }) => ({ sourceId: id, externalId, title, url })),
      skipDuplicates: true,
    });
  }
  return new Response(null, { status: 204 });
}
