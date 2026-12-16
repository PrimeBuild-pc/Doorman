import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { prisma } from '@doorman/database';
import { POST } from './route';

vi.mock('@doorman/database', () => ({
  prisma: {
    offerSource: { findMany: vi.fn() },
    offer: { createMany: vi.fn() },
  },
}));

const secret = 'test-secret-with-24-or-more-characters';
const sourceId = 'caaaaaaaaaaaaaaaaaaaaaaaa';
const valid = { id: 'abc-123', title: 'Example GPU', url: 'https://example.com/gpu' };

function post(id: string, value: unknown, headers: HeadersInit = {}) {
  return POST(
    new Request(`https://doorman.example/api/offers/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(value),
    }),
    { params: Promise.resolve({ sourceId: id }) },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.offerSource.findMany).mockResolvedValue([]);
});

describe('offer source webhooks', () => {
  it('rejects unauthorized offers before writing anything', async () => {
    expect((await post(sourceId, valid)).status).toBe(401);
    expect(prisma.offerSource.findMany).not.toHaveBeenCalled();
    expect((await post(sourceId, valid, { Authorization: `Bearer ${secret}` })).status).toBe(401);
    expect(prisma.offer.createMany).not.toHaveBeenCalled();
  });

  it('authenticates JSON to one source and makes provider retries idempotent', async () => {
    vi.mocked(prisma.offerSource.findMany).mockResolvedValue([
      { id: sourceId, channelId: null },
    ] as never);
    expect((await post(sourceId, valid, { Authorization: `Bearer ${secret}` })).status).toBe(204);
    expect(prisma.offerSource.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: sourceId,
          kind: 'WEBHOOK',
          secretHash: createHash('sha256').update(secret).digest('hex'),
        },
      }),
    );
    expect(prisma.offer.createMany).toHaveBeenCalledWith({
      data: [{ sourceId, externalId: valid.id, title: valid.title, url: valid.url }],
      skipDuplicates: true,
    });
  });

  it('rejects oversized payloads and non-HTTP links', async () => {
    vi.mocked(prisma.offerSource.findMany).mockResolvedValue([
      { id: sourceId, channelId: null },
    ] as never);
    const headers = { Authorization: `Bearer ${secret}` };
    expect((await post(sourceId, { ...valid, title: 'a'.repeat(33_000) }, headers)).status).toBe(
      413,
    );
    expect((await post(sourceId, { ...valid, url: 'javascript:alert(1)' }, headers)).status).toBe(
      400,
    );
    expect(prisma.offer.createMany).not.toHaveBeenCalled();
  });

  it('routes a Telegram bot’s posts only to matching public channels', async () => {
    vi.mocked(prisma.offerSource.findMany).mockResolvedValue([
      { id: 'other', channelId: '-100111' },
      { id: 'matched', channelId: '-100123' },
    ] as never);
    const update = {
      channel_post: {
        chat: { id: -100123, type: 'channel', username: 'test_deals' },
        message_id: 42,
        caption: 'SSD\nshop details',
      },
    };
    const headers = { 'X-Telegram-Bot-Api-Secret-Token': secret };
    expect((await post('telegram', update, headers)).status).toBe(204);
    expect(prisma.offer.createMany).toHaveBeenCalledWith({
      data: [
        { sourceId: 'matched', externalId: '42', title: 'SSD', url: 'https://t.me/test_deals/42' },
      ],
      skipDuplicates: true,
    });
    update.channel_post.chat.id = -100456;
    expect((await post('telegram', update, headers)).status).toBe(204);
    expect(prisma.offer.createMany).toHaveBeenCalledTimes(1);
  });
});
