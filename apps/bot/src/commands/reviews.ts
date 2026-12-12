import {
  ChannelType,
  GatewayIntentBits,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { prisma } from '@doorman/database';
import { requireGuildManager } from './authorization.js';
import { publishReview } from '../lib/reviews.js';
import { descriptionLocalizations, interactionLocale, t } from '../lib/i18n.js';

const NEEDED = [
  'ViewChannel',
  'SendMessages',
  'EmbedLinks',
  'AttachFiles',
  'ReadMessageHistory',
  'AddReactions',
  'ManageMessages',
] as const;

export const data = new SlashCommandBuilder()
  .setName('reviews')
  .setDescription(t('en', 'reviewsDescription'))
  .setDescriptionLocalizations(descriptionLocalizations('reviewsDescription'))
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addSubcommand((sub) =>
    sub
      .setName('setup')
      .setDescription('Enable reviews in a channel.')
      .addChannelOption((option) =>
        option
          .setName('channel')
          .setDescription('Review channel')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true),
      )
      .addIntegerOption((option) =>
        option.setName('next').setDescription('Number of the next review').setMinValue(1),
      ),
  )
  .addSubcommand((sub) => sub.setName('off').setDescription('Disable reviews.'))
  .addSubcommand((sub) =>
    sub
      .setName('convert')
      .setDescription('Turn an existing message of the review channel into a review.')
      .addStringOption((option) =>
        option.setName('message_id').setDescription('Message ID').setRequired(true),
      ),
  );

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!(await requireGuildManager(interaction)) || !interaction.inCachedGuild()) return;
  await interaction.deferReply({ ephemeral: true });

  const locale = interactionLocale(interaction);
  const { guild, options } = interaction;
  const where = { id: guild.id };
  const answer = async (content: string) => void (await interaction.editReply({ content }));
  const subcommand = options.getSubcommand();

  if (subcommand === 'off') {
    await prisma.guild.update({ where, data: { reviewChannelId: null } });
    return answer(t(locale, 'reviewsOff'));
  }

  if (!interaction.client.options.intents.has(GatewayIntentBits.MessageContent))
    return answer(t(locale, 'reviewsNoIntent'));

  if (subcommand === 'setup') {
    const channel = options.getChannel('channel', true, [ChannelType.GuildText]);
    const permissions = (await guild.members.fetchMe()).permissionsIn(channel);
    const missing = NEEDED.filter((name) => !permissions.has(PermissionFlagsBits[name]));
    if (missing.length > 0)
      return answer(
        t(locale, 'reviewsMissing', {
          channel: `<#${channel.id}>`,
          permissions: missing.join(', '),
        }),
      );
    const next = options.getInteger('next');
    const row = await prisma.guild.update({
      where,
      data: { reviewChannelId: channel.id, ...(next ? { reviewCount: next - 1 } : {}) },
    });
    return answer(
      t(locale, 'reviewsOn', { channel: `<#${channel.id}>`, next: row.reviewCount + 1 }),
    );
  }

  const row = await prisma.guild.findUnique({ where });
  const channel = row?.reviewChannelId
    ? await guild.channels.fetch(row.reviewChannelId).catch(() => null)
    : null;
  if (!channel?.isTextBased()) return answer(t(locale, 'reviewsNotSet'));
  const id = options.getString('message_id', true).trim();
  const message = /^\d{17,20}$/.test(id)
    ? await channel.messages.fetch(id).catch(() => null)
    : null;
  const done = message ? await publishReview(message) : false;
  return answer(t(locale, done ? 'reviewsDone' : 'reviewsSkipped'));
}
