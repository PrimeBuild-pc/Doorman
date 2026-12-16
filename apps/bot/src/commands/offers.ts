import {
  ActionRowBuilder,
  ApplicationIntegrationType,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import { prisma } from '@doorman/database';
import { OFFER_DAY, OFFER_SUBSCRIPTION_DAYS } from '@doorman/shared';
import { nextOfferDigest } from '../lib/offers.js';

export const OFFER_SELECT = 'offers:categories';

const dmReminder =
  'Reminder: Check **Content & Social → Social permissions** and make sure **Direct messages** are allowed for this server. ' +
  '[Discord’s guide to DM settings](https://support.discord.com/hc/en-us/articles/217916488-Blocking-Privacy-Settings#h_01J99ZQXJ9RAMJC447BY4MRVQ5)';
const alreadyActive =
  'You already have an active offer subscription in this server. To change categories, run `/offers unsubscribe`, then `/offers subscribe`.';
const noMentions = { parse: [] as [] };

export const data = new SlashCommandBuilder()
  .setName('offers')
  .setDescription('Manage your private offer digest')
  .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((option) =>
    option.setName('subscribe').setDescription('Choose categories and subscribe for 15 days'),
  )
  .addSubcommand((option) =>
    option.setName('status').setDescription('Show your categories and expiry'),
  )
  .addSubcommand((option) =>
    option.setName('unsubscribe').setDescription('Stop receiving offer digests'),
  );

async function categoriesFor(guildId: string): Promise<string[]> {
  const sources = await prisma.offerSource.findMany({
    where: { guildId },
    select: { category: true },
    distinct: ['category'],
    orderBy: { category: 'asc' },
  });
  return sources.map((source) => source.category);
}

function subscriptionDetails(expiresAt: Date, categories: string[]): string {
  return [
    `**Categories** · ${categories.join(', ')}`,
    `Active until <t:${Math.floor(expiresAt.getTime() / 1000)}:f>.`,
    'After it expires, run `/offers subscribe` to start another 15 days.',
  ].join('\n');
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guildId) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'unsubscribe') {
    const { count } = await prisma.offerSubscription.deleteMany({
      where: { guildId, userId, expiresAt: { gt: new Date() } },
    });
    await interaction.editReply(
      count
        ? 'Offer digests are off. Run `/offers subscribe` any time to start a new 15-day subscription.'
        : 'You have no active offer subscription in this server.',
    );
    return;
  }

  const current = await prisma.offerSubscription.findUnique({
    where: { guildId_userId: { guildId, userId } },
  });
  const active = current && current.expiresAt > new Date() ? current : null;
  if (subcommand === 'status') {
    await interaction.editReply({
      content: active
        ? subscriptionDetails(active.expiresAt, active.categories) + '\n\n' + dmReminder
        : 'You have no active offer subscription. Run `/offers subscribe` to choose categories.',
      allowedMentions: noMentions,
      flags: MessageFlags.SuppressEmbeds,
    });
    return;
  }
  if (active) {
    await interaction.editReply(alreadyActive);
    return;
  }

  const categories = await categoriesFor(guildId);
  if (!categories.length) {
    await interaction.editReply('This server has not configured any offer categories yet.');
    return;
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId(OFFER_SELECT)
    .setPlaceholder('Choose categories')
    .setMinValues(1)
    .setMaxValues(categories.length)
    .addOptions(categories.map((category) => ({ label: category, value: category })));
  await interaction.editReply({
    content:
      'Choose one or more categories. You’ll get a DM digest when there are new offers. Subscriptions last 15 days.',
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  });
}

export async function subscribe(interaction: StringSelectMenuInteraction): Promise<void> {
  if (!interaction.guildId) return;
  await interaction.deferUpdate();
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  const categories = [...new Set(interaction.values)];
  const available = await categoriesFor(guildId);
  if (!categories.length || categories.some((category) => !available.includes(category))) {
    await interaction.editReply({
      content: 'The categories changed. Open the menu again with `/offers subscribe`.',
      components: [],
    });
    return;
  }

  const cursorAt = new Date();
  const expiresAt = new Date(cursorAt.getTime() + OFFER_SUBSCRIPTION_DAYS * OFFER_DAY);
  await prisma.offerSubscription.deleteMany({
    where: { guildId, userId, expiresAt: { lte: cursorAt } },
  });
  // The guild/user key also handles a second menu submitted concurrently.
  const { count } = await prisma.offerSubscription.createMany({
    data: {
      guildId,
      userId,
      categories,
      locale: 'en',
      expiresAt,
      cursorAt,
      nextDigestAt: nextOfferDigest(cursorAt),
    },
    skipDuplicates: true,
  });
  if (!count) {
    await interaction.editReply({ content: alreadyActive, components: [] });
    return;
  }

  const details = subscriptionDetails(expiresAt, categories);
  const sent = await interaction.user
    .send({
      content:
        'Hi, I’m Doorman. Your offer alerts are on. I’ll send you a digest when I find new offers in these categories.\n\n' +
        details,
      allowedMentions: noMentions,
    })
    .then(() => true)
    .catch((error: unknown) => {
      console.warn('Could not send offer signup confirmation', {
        guildId,
        code: (error as { code?: unknown }).code,
      });
      return false;
    });
  await interaction.editReply({
    content:
      (sent
        ? '**Offer alerts are on.** Check your DMs for a confirmation from Doorman.'
        : '**Offer alerts are on.** Discord didn’t deliver the confirmation DM. You can also check Message Requests.') +
      '\n\n' + details + '\n\n' + dmReminder,
    components: [],
    allowedMentions: noMentions,
    flags: MessageFlags.SuppressEmbeds,
  });
}
