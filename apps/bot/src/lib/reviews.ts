import { EmbedBuilder, MessageType, PermissionFlagsBits, type Message } from 'discord.js';
import { prisma } from '@doorman/database';
import { resolveLocale } from '@doorman/shared';
import { t } from './i18n.js';

const PREFIX = /^\s*[!/]suggest\b\s*/i;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

/**
 * Reposts a message as a numbered review embed with vote reactions, then deletes the original.
 * Returns false, leaving the message alone, when there is nothing to publish.
 */
export async function publishReview(message: Message): Promise<boolean> {
  if (!message.inGuild() || message.author.bot || message.system) return false;
  const text = message.content.replace(PREFIX, '').trim();
  // The original gets deleted, so its files must be uploaded again.
  const files = [...message.attachments.values()].map((file, i) => ({
    attachment: file.url,
    name: `${i + 1}-${file.name.replace(/[^\w.-]/g, '_')}`,
  }));
  if (!text && files.length === 0) return false;

  const where = { id: message.guildId };
  const guild = await prisma.guild.update({ where, data: { reviewCount: { increment: 1 } } });
  const embed = new EmbedBuilder()
    .setColor(0x4f545c)
    .setAuthor({
      name: message.member?.displayName ?? message.author.displayName,
      iconURL: message.author.displayAvatarURL(),
    })
    .setTitle(t(resolveLocale(guild.messageLocale), 'reviewTitle', { number: guild.reviewCount }))
    .setTimestamp(message.createdAt);
  if (text) embed.setDescription(text);
  const image = files.find((file) => IMAGE.test(file.name));
  if (image) embed.setImage(`attachment://${image.name}`);

  let review: Message;
  try {
    review = await message.channel.send({
      embeds: [embed],
      files,
      allowedMentions: { parse: [] },
    });
  } catch (err) {
    await prisma.guild.update({ where, data: { reviewCount: { decrement: 1 } } });
    throw err;
  }
  // Delete only after the copy exists: a failure here leaves a duplicate, never a lost review.
  await message.delete();
  await review.react('⬆️');
  await review.react('⬇️');
  return true;
}

/** New messages in the review channel. Replies and staff chatter stay as they are. */
export async function handleReviewMessage(message: Message): Promise<void> {
  if (!message.inGuild() || message.author.bot || message.type !== MessageType.Default) return;
  const guild = await prisma.guild.findUnique({ where: { id: message.guildId } });
  if (guild?.reviewChannelId !== message.channelId) return;
  // Staff can still publish one on purpose by starting it with !suggest.
  const isStaff = message.member?.permissions.has(PermissionFlagsBits.ManageGuild);
  if (isStaff && !PREFIX.test(message.content)) return;
  await publishReview(message);
}
