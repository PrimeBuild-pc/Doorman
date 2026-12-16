import { createHash } from 'node:crypto';
import {
  ChannelType,
  DiscordAPIError,
  MessageFlags,
  PermissionFlagsBits,
  escapeMarkdown,
  type Client,
  type Message,
} from 'discord.js';
import { prisma, type OfferSubscription } from '@doorman/database';
import { OFFER_DAY, OFFER_SUBSCRIPTION_DAYS, offerTitle, offerWords } from '@doorman/shared';

const TICK = 60_000;
const LEASE = 5 * TICK;
const BATCH_SIZE = 25;
const MAX_ENTRIES = 8;

export function nextOfferDigest(now: Date): Date {
  const next = new Date(now);
  next.setUTCHours(18, 0, 0, 0);
  return next > now ? next : new Date(next.getTime() + OFFER_DAY);
}

export async function collectOffer(message: Message): Promise<void> {
  if (
    !message.inGuild() ||
    message.author.id === message.client.user.id ||
    ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(message.channel.type)
  )
    return;
  const firstLine = (text: string | null | undefined) =>
    text?.split('\n').find((line) => line.trim());
  const headline =
    message.embeds.find((embed) => embed.title)?.title ??
    firstLine(message.content) ??
    firstLine(message.embeds.find((embed) => embed.description)?.description) ??
    '';
  const title = offerTitle(headline);
  if (!title) return;
  const sources = await prisma.offerSource.findMany({
    where: { guildId: message.guildId, kind: 'DISCORD', channelId: message.channelId },
    select: { id: true, keywords: true },
  });
  const words = ` ${offerWords(headline)} `;
  const matching = sources.filter(
    ({ keywords }) =>
      !keywords.length || keywords.some((keyword) => words.includes(` ${keyword} `)),
  );
  if (!matching.length) return;
  await prisma.offer.createMany({
    data: matching.map(({ id }) => ({
      sourceId: id,
      externalId: message.id,
      title,
      url: message.url,
    })),
    skipDuplicates: true,
  });
}

function discordError(error: unknown, ...codes: number[]): boolean {
  return error instanceof DiscordAPIError && codes.includes(Number(error.code));
}

async function deliver(
  client: Client,
  subscription: OfferSubscription,
  cutoff: Date,
  leaseUntil: Date,
): Promise<void> {
  const { guildId, userId, categories, expiresAt, cursorAt, nextDigestAt, locale } = subscription;
  const claimed = { guildId, userId, leaseUntil, expiresAt };
  const guild = client.guilds.cache.get(guildId);
  if (!guild?.available) return;

  const member = await guild.members
    .fetch({ user: userId, force: true })
    .catch((error: unknown) => {
      if (discordError(error, 10007)) return null;
      throw error;
    });
  if (!member) {
    await prisma.offerSubscription.deleteMany({ where: claimed });
    return;
  }

  const sources = await prisma.offerSource.findMany({
    where: { guildId, category: { in: categories } },
    select: { id: true, kind: true, channelId: true, category: true },
  });
  const readable = await Promise.all(
    sources.map(async ({ kind, channelId }) => {
      if (kind !== 'DISCORD') return true;
      if (!channelId) return false;
      const channel = await guild.channels
        .fetch(channelId, { force: true })
        .catch((error: unknown) => {
          if (discordError(error, 10003, 50001, 50013)) return null;
          throw error;
        });
      return (
        channel
          ?.permissionsFor(member)
          ?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]) ?? false
      );
    }),
  );
  const offers = await prisma.offer.findMany({
    where: {
      sourceId: { in: sources.filter((_, index) => readable[index]).map(({ id }) => id) },
      receivedAt: { gt: cursorAt, lte: cutoff },
    },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    take: MAX_ENTRIES + 1,
    include: { source: { select: { category: true } } },
  });

  if (
    offers.length &&
    (await prisma.offerSubscription.count({
      where: { ...claimed, AND: [{ expiresAt: { gt: new Date() } }] },
    }))
  ) {
    const it = locale === 'it';
    const header = it ? 'Offerte da' : 'Offers from';
    const more = it
      ? 'Altre offerte disponibili nelle fonti.'
      : 'More offers are available at the sources.';
    const content = [
      `**${header} ${escapeMarkdown(offerTitle(guild.name))}**`,
      ...offers
        .slice(0, MAX_ENTRIES)
        .map(
          ({ source, title, url }) =>
            `• ${escapeMarkdown(source.category)} · ${escapeMarkdown(title)}\n  <${url}>`,
        ),
    ];
    // Keep the entire digest in one DM, including when source links are long.
    while (content.join('\n').length + more.length + 1 > 2000) content.pop();
    if (content.length - 1 < offers.length) content.push(more);
    const nonce = createHash('sha256')
      .update(`${guildId}:${userId}:${nextDigestAt.toISOString()}`)
      .digest('hex')
      .slice(0, 25);
    await member
      .send({
        content: content.join('\n'),
        nonce,
        enforceNonce: true,
        allowedMentions: { parse: [] },
        flags: MessageFlags.SuppressEmbeds,
      })
      .catch((error: unknown) => {
        if (!discordError(error, 50007)) throw error; // The member's DMs are closed.
      });
  }
  const tomorrow = new Date(cutoff);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  tomorrow.setUTCHours(18, 0, 0, 0);
  await prisma.offerSubscription.updateMany({
    where: claimed,
    data: { cursorAt: cutoff, nextDigestAt: tomorrow, leaseUntil: null },
  });
}

export async function processOfferDigests(client: Client<true>): Promise<void> {
  if (!client.isReady()) return;
  const cutoff = new Date();
  const due = {
    expiresAt: { gt: cutoff },
    nextDigestAt: { lte: cutoff },
    OR: [{ leaseUntil: null }, { leaseUntil: { lte: cutoff } }],
  };
  await prisma.offerSubscription.deleteMany({ where: { expiresAt: { lte: cutoff } } });
  await prisma.offer.deleteMany({
    where: {
      receivedAt: { lte: new Date(cutoff.getTime() - OFFER_DAY * OFFER_SUBSCRIPTION_DAYS) },
    },
  });
  const subscriptions = await prisma.offerSubscription.findMany({
    where: due,
    orderBy: { nextDigestAt: 'asc' },
    take: BATCH_SIZE,
  });
  await Promise.all(
    subscriptions.map(async (subscription) => {
      const { guildId, userId, nextDigestAt, expiresAt } = subscription;
      const leaseUntil = new Date(cutoff.getTime() + LEASE);
      try {
        const claim = await prisma.offerSubscription.updateMany({
          where: { ...due, guildId, userId, AND: [{ nextDigestAt, expiresAt }] },
          data: { leaseUntil },
        });
        if (claim.count) await deliver(client, subscription, cutoff, leaseUntil);
      } catch (error) {
        // Avoid logging the provider request body, which can carry private offer details.
        console.warn('Offer digest failed; will retry', {
          guildId,
          code: (error as { code?: unknown }).code,
        });
      }
    }),
  );
}

export function startOfferDigests(client: Client<true>): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await processOfferDigests(client);
    } catch (error) {
      console.error('Could not process offer digests', error);
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(() => void tick(), TICK).unref();
}
