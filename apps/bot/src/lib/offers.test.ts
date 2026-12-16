import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChannelType,
  MessageFlags,
  type ChatInputCommandInteraction,
  type Client,
  type Message,
  type StringSelectMenuInteraction,
} from 'discord.js';
import { prisma } from '@doorman/database';
import { data, execute, subscribe } from '../commands/offers.js';
import { collectOffer, processOfferDigests } from './offers.js';

vi.mock('@doorman/database', () => ({
  prisma: {
    offerSource: { findMany: vi.fn() },
    offer: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
    offerSubscription: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
  },
}));

const now = new Date('2026-07-01T18:05:00Z');
const digestAt = new Date('2026-07-01T18:00:00Z');
const expiresAt = new Date('2026-07-15T17:00:00Z');
const subscription = {
  guildId: 'guild',
  userId: 'member',
  categories: ['GPU', 'SSD'],
  locale: 'it',
  cursorAt: new Date('2026-06-30T18:00:00Z'),
  nextDigestAt: digestAt,
  expiresAt,
  leaseUntil: null,
};
const offers = [
  { source: { category: 'GPU' }, title: 'Recent GPU', url: 'https://example.com/gpu' },
];
const sources = [
  { id: 'private', kind: 'DISCORD', channelId: 'private', category: 'GPU' },
  { id: 'public', kind: 'WEBHOOK', channelId: null, category: 'GPU' },
];

function fixture() {
  const send = vi.fn().mockResolvedValue(undefined);
  const channelAccess = vi.fn().mockReturnValue(false);
  const guild = {
    available: true,
    name: 'Test Guild',
    members: { fetch: vi.fn().mockResolvedValue({ send }) },
    channels: {
      fetch: vi.fn().mockResolvedValue({ permissionsFor: () => ({ has: channelAccess }) }),
    },
  };
  const client = {
    isReady: () => true,
    guilds: { cache: new Map([['guild', guild]]) },
  } as unknown as Client<true>;
  return { client, send, guild, channelAccess };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.mocked(prisma.offerSubscription.findMany).mockResolvedValue([subscription]);
  vi.mocked(prisma.offerSubscription.updateMany).mockResolvedValue({ count: 1 });
  vi.mocked(prisma.offerSubscription.count).mockResolvedValue(1);
  vi.mocked(prisma.offerSource.findMany).mockResolvedValue(sources as never);
  vi.mocked(prisma.offer.findMany).mockResolvedValue(offers as never);
});

afterEach(() => vi.useRealTimers());

describe('offer commands', () => {
  it('registers English commands and opens the private signup menu', async () => {
    const registration = data.toJSON();
    expect(registration.name).toBe('offers');
    expect(registration.options?.map((option) => option.name)).toEqual([
      'subscribe', 'status', 'unsubscribe',
    ]);
    vi.mocked(prisma.offerSubscription.findUnique).mockResolvedValue(null);
    const deferReply = vi.fn();
    const editReply = vi.fn();
    await execute({
      guildId: 'guild',
      user: { id: 'member' },
      locale: 'it',
      options: { getSubcommand: () => 'subscribe' },
      deferReply,
      editReply,
    } as unknown as ChatInputCommandInteraction);

    expect(deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(editReply).toHaveBeenCalledWith(expect.objectContaining({
      components: [expect.objectContaining({ components: [expect.anything()] })],
    }));
    expect(prisma.offerSubscription.createMany).not.toHaveBeenCalled();
  });

  it('requires an active subscriber to unsubscribe before changing categories', async () => {
    vi.mocked(prisma.offerSubscription.findUnique).mockResolvedValue(subscription);
    vi.mocked(prisma.offerSubscription.deleteMany).mockResolvedValue({ count: 1 });
    const editReply = vi.fn();
    const interaction = {
      guildId: 'guild',
      user: { id: 'member' },
      options: { getSubcommand: () => 'subscribe' },
      deferReply: vi.fn(),
      editReply,
    };
    await execute(interaction as unknown as ChatInputCommandInteraction);
    expect(editReply).toHaveBeenLastCalledWith(expect.stringContaining('/offers unsubscribe'));
    expect(prisma.offerSource.findMany).not.toHaveBeenCalled();

    interaction.options.getSubcommand = () => 'unsubscribe';
    await execute(interaction as unknown as ChatInputCommandInteraction);
    expect(prisma.offerSubscription.deleteMany).toHaveBeenCalledWith({
      where: { guildId: 'guild', userId: 'member', expiresAt: { gt: now } },
    });
    expect(editReply).toHaveBeenLastCalledWith(expect.stringContaining('Offer digests are off'));
  });

  it.each(['sent', 'blocked', 'duplicate'])('handles signup confirmation when %s', async (outcome) => {
    const send = vi.fn();
    if (outcome === 'blocked') send.mockRejectedValue({ code: 50007 });
    else send.mockResolvedValue(undefined);
    vi.mocked(prisma.offerSubscription.createMany).mockResolvedValue({
      count: outcome === 'duplicate' ? 0 : 1,
    });
    const editReply = vi.fn();
    await subscribe({
      guildId: 'guild',
      user: { id: 'member', send },
      values: ['GPU'],
      deferUpdate: vi.fn(),
      editReply,
    } as unknown as StringSelectMenuInteraction);

    expect(prisma.offerSubscription.deleteMany).toHaveBeenCalledWith({
      where: { guildId: 'guild', userId: 'member', expiresAt: { lte: now } },
    });
    expect(prisma.offerSubscription.createMany).toHaveBeenCalledWith({
      data: expect.objectContaining({
        categories: ['GPU'],
        expiresAt: new Date('2026-07-16T18:05:00Z'),
        cursorAt: now,
      }),
      skipDuplicates: true,
    });
    if (outcome === 'duplicate') {
      expect(send).not.toHaveBeenCalled();
      expect(editReply).toHaveBeenCalledWith(expect.objectContaining({
        content: expect.stringContaining('/offers unsubscribe'),
      }));
      return;
    }
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('GPU') }));
    const reply = editReply.mock.calls[0]?.[0].content;
    expect(reply).toContain(outcome === 'sent' ? 'Check your DMs' : 'didn’t deliver');
    expect(reply).toContain('Reminder:');
    expect(reply).toContain('support.discord.com');
  });
});

describe('offer digests', () => {
  it.each([
    ['ASUS RTX5070Ti 16 GB GDDR5', 'gpu'],
    ['Unclassified deal', 'other'],
  ])('routes %s to %s using the first line of bridge embeds', async (headline, sourceId) => {
    vi.mocked(prisma.offerSource.findMany).mockResolvedValue([
      { id: 'gpu', keywords: ['rtx'] },
      { id: 'memory', keywords: ['ram', 'ddr 5'] },
      { id: 'storage', keywords: ['ssd'] },
      { id: 'other', keywords: [] },
    ] as never);
    const message = {
      inGuild: () => true,
      author: { id: 'bridge' },
      client: { user: { id: 'doorman' } },
      id: 'post',
      channel: { type: ChannelType.GuildText },
      channelId: 'mixed',
      guildId: 'guild',
      embeds: [{ description: `${headline}\nScopri anche tutte le offerte SSD` }],
      content: '',
      url: 'https://discord.com/channels/guild/mixed/post',
    } as unknown as Message;
    await collectOffer(message);
    expect(prisma.offer.createMany).toHaveBeenCalledWith({
      data: [
        {
          sourceId,
          externalId: 'post',
          title: headline,
          url: message.url,
        },
      ],
      skipDuplicates: true,
    });
  });

  it('filters categories, excludes unreadable channels and sends one DM for the claimed window', async () => {
    const { client, send, channelAccess } = fixture();
    await processOfferDigests(client);
    expect(prisma.offerSource.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { guildId: 'guild', category: { in: ['GPU', 'SSD'] } },
      }),
    );
    expect(channelAccess).toHaveBeenCalled();
    expect(prisma.offer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sourceId: { in: ['public'] },
          receivedAt: { gt: subscription.cursorAt, lte: now },
        },
      }),
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        enforceNonce: true,
        allowedMentions: { parse: [] },
        content: expect.stringContaining('Recent GPU'),
      }),
    );
  });

  it('only queries active subscriptions and does not send if the member unsubscribed before delivery', async () => {
    const { client, send } = fixture();
    vi.mocked(prisma.offerSubscription.count).mockResolvedValue(0);
    await processOfferDigests(client);
    expect(prisma.offerSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ expiresAt: { gt: now } }),
      }),
    );
    expect(prisma.offerSubscription.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: now } },
    });
    expect(send).not.toHaveBeenCalled();
  });
});
