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
import { data, execute, italianOffers, subscribe } from '../commands/offers.js';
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
      upsert: vi.fn(),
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
  it.each([
    { command: { data, execute }, name: 'offers', subcommands: ['subscribe', 'status', 'stop'] },
    { command: italianOffers, name: 'offerte', subcommands: ['attiva', 'stato', 'disattiva'] },
  ])('registers /$name and opens its private signup menu', async ({ command, name, subcommands }) => {
    const registration = command.data.toJSON();
    expect(registration.name).toBe(name);
    expect(registration.options?.map((option) => option.name)).toEqual(subcommands);
    vi.mocked(prisma.offerSubscription.findUnique).mockResolvedValue(null);
    const deferReply = vi.fn();
    const editReply = vi.fn();
    await command.execute({
      guildId: 'guild',
      user: { id: 'member' },
      locale: 'en-US',
      options: { getSubcommand: () => subcommands[0] },
      deferReply,
      editReply,
    } as unknown as ChatInputCommandInteraction);

    expect(deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(editReply).toHaveBeenCalledWith(expect.objectContaining({
      components: [expect.objectContaining({ components: [expect.anything()] })],
    }));
    expect(prisma.offerSubscription.upsert).not.toHaveBeenCalled();
  });
});

describe('offer digests', () => {
  it('uses the first line of bridge embeds and routes the post to the matching category', async () => {
    vi.mocked(prisma.offerSource.findMany).mockResolvedValue([
      { id: 'gpu', keywords: ['rtx'] },
      { id: 'memory', keywords: ['ram', 'ddr 5'] },
      { id: 'storage', keywords: ['ssd'] },
    ] as never);
    const message = {
      inGuild: () => true,
      author: { id: 'bridge' },
      client: { user: { id: 'doorman' } },
      id: 'post',
      channel: { type: ChannelType.GuildText },
      channelId: 'mixed',
      guildId: 'guild',
      embeds: [{ description: 'ASUS RTX5070Ti 16 GB GDDR5\nScopri anche tutte le offerte SSD' }],
      content: '',
      url: 'https://discord.com/channels/guild/mixed/post',
    } as unknown as Message;
    await collectOffer(message);
    expect(prisma.offer.createMany).toHaveBeenCalledWith({
      data: [
        {
          sourceId: 'gpu',
          externalId: 'post',
          title: 'ASUS RTX5070Ti 16 GB GDDR5',
          url: message.url,
        },
      ],
      skipDuplicates: true,
    });
  });

  it('only activates a selected subscription and resets it for exactly 15 days', async () => {
    const interaction = {
      guildId: 'guild',
      user: { id: 'member' },
      locale: 'it',
      values: ['GPU'],
      deferUpdate: vi.fn(),
      editReply: vi.fn(),
    } as unknown as StringSelectMenuInteraction;
    await subscribe(interaction);
    const expiresAt = new Date('2026-07-16T18:05:00Z');
    expect(prisma.offerSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { guildId_userId: { guildId: 'guild', userId: 'member' } },
        update: expect.objectContaining({ categories: ['GPU'], expiresAt, cursorAt: now }),
      }),
    );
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
