import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageType, PermissionFlagsBits, PermissionsBitField, type Message } from 'discord.js';
import { prisma } from '@doorman/database';
import { handleReviewMessage } from './reviews.js';

vi.mock('@doorman/database', () => ({
  prisma: { guild: { findUnique: vi.fn(), update: vi.fn() } },
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.guild.findUnique).mockResolvedValue({ reviewChannelId: 'reviews' } as never);
  vi.mocked(prisma.guild.update).mockResolvedValue({
    reviewCount: 10,
    messageLocale: 'it',
  } as never);
});

function fixture(over: Record<string, unknown> = {}, staff = false) {
  const review = { react: vi.fn() };
  const send = vi.fn().mockResolvedValue(review);
  const message = {
    inGuild: () => true,
    guildId: 'guild',
    channelId: 'reviews',
    type: MessageType.Default,
    system: false,
    content: '!suggest Ottimo servizio',
    createdAt: new Date('2026-09-21T12:00:00Z'),
    attachments: new Map(),
    author: { bot: false, displayName: 'Mario', displayAvatarURL: () => 'https://x/a.png' },
    member: {
      displayName: 'Mario',
      permissions: new PermissionsBitField(staff ? PermissionFlagsBits.ManageGuild : 0n),
    },
    channel: { send },
    delete: vi.fn(),
    ...over,
  };
  return { message: message as unknown as Message, send, review, remove: message.delete };
}

describe('reviews', () => {
  it('publishes a numbered embed without the old prefix, votes, then deletes', async () => {
    const { message, send, review, remove } = fixture();
    await handleReviewMessage(message);
    const embed = send.mock.calls[0][0].embeds[0].toJSON();
    expect(embed.title).toBe('Recensione #10');
    expect(embed.description).toBe('Ottimo servizio');
    expect(embed.author.name).toBe('Mario');
    expect(remove).toHaveBeenCalled();
    expect(review.react.mock.calls).toEqual([['⬆️'], ['⬇️']]);
  });

  it.each([
    ['another channel', { channelId: 'chat' }, false],
    ['a reply', { type: MessageType.Reply }, false],
    ['a bot', { author: { bot: true } }, false],
    ['staff chatter', { content: 'grazie!' }, true],
    ['an empty message', { content: '' }, false],
  ])('leaves %s alone', async (_label, over, staff) => {
    const { message, send, remove } = fixture(over, staff);
    await handleReviewMessage(message);
    expect(send).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps the original and gives the number back when posting fails', async () => {
    const { message, send, remove } = fixture();
    send.mockRejectedValue(new Error('Missing permissions'));
    await expect(handleReviewMessage(message)).rejects.toThrow('Missing permissions');
    expect(remove).not.toHaveBeenCalled();
    expect(prisma.guild.update).toHaveBeenLastCalledWith({
      where: { id: 'guild' },
      data: { reviewCount: { decrement: 1 } },
    });
  });
});
