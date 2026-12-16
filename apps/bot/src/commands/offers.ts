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
import { interactionLocale } from '../lib/i18n.js';

export const OFFER_SELECT = 'offers:categories';

const copy = {
  it: {
    empty: 'Questo server non ha ancora configurato categorie di offerte.',
    choose:
      'Scegli una o più categorie. Riceverai un riepilogo in DM quando ci sono nuove offerte. L’iscrizione dura 15 giorni.',
    select: 'Scegli le categorie',
    inactive: 'Non hai un’iscrizione attiva in questo server.',
    stopped: 'Iscrizione alle offerte disattivata.',
    saved: 'Iscrizione attiva fino a',
    categories: 'Categorie',
    dm: 'Consenti i messaggi diretti dal server per ricevere il riepilogo.',
    stale: 'Le categorie sono cambiate. Riapri il menu con /offerte attiva.',
  },
  en: {
    empty: 'This server has not configured any offer categories yet.',
    choose:
      'Choose one or more categories. You’ll get a DM digest when there are new offers. Subscriptions last 15 days.',
    select: 'Choose categories',
    inactive: 'You have no active subscription in this server.',
    stopped: 'Offer subscription turned off.',
    saved: 'Subscription active until',
    categories: 'Categories',
    dm: 'Allow direct messages from server members to receive the digest.',
    stale: 'The categories changed. Open the menu again with /offers subscribe.',
  },
};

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
  .addSubcommand((option) => option.setName('stop').setDescription('Stop receiving offer digests'));

export const italianOffers = {
  data: new SlashCommandBuilder()
    .setName('offerte')
    .setDescription('Gestisci il riepilogo privato delle offerte')
    .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((option) =>
      option.setName('attiva').setDescription('Scegli le categorie e iscriviti per 15 giorni'),
    )
    .addSubcommand((option) =>
      option.setName('stato').setDescription('Mostra le categorie e la scadenza'),
    )
    .addSubcommand((option) =>
      option.setName('disattiva').setDescription('Interrompi i riepiloghi delle offerte'),
    ),
  execute,
};

async function categoriesFor(guildId: string): Promise<string[]> {
  const sources = await prisma.offerSource.findMany({
    where: { guildId },
    select: { category: true },
    distinct: ['category'],
    orderBy: { category: 'asc' },
  });
  return sources.map((source) => source.category);
}

function expiryMessage(messages: typeof copy.en, expiresAt: Date, categories: string[]): string {
  return `${messages.saved} <t:${Math.floor(expiresAt.getTime() / 1000)}:f>\n${messages.categories} · ${categories.join(', ')}\n${messages.dm}`;
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guildId) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  const messages = interactionLocale(interaction) === 'it' ? copy.it : copy.en;
  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'stop' || subcommand === 'disattiva') {
    await prisma.offerSubscription.deleteMany({ where: { guildId, userId } });
    await interaction.editReply(messages.stopped);
    return;
  }

  const current = await prisma.offerSubscription.findUnique({
    where: { guildId_userId: { guildId, userId } },
  });
  const active = current && current.expiresAt > new Date() ? current : null;
  if (subcommand === 'status' || subcommand === 'stato') {
    await interaction.editReply({
      content: active
        ? expiryMessage(messages, active.expiresAt, active.categories)
        : messages.inactive,
      allowedMentions: { parse: [] },
    });
    return;
  }

  const categories = await categoriesFor(guildId);
  if (!categories.length) {
    await interaction.editReply(messages.empty);
    return;
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId(OFFER_SELECT)
    .setPlaceholder(messages.select)
    .setMinValues(1)
    .setMaxValues(categories.length)
    .addOptions(
      categories.map((category) => ({
        label: category,
        value: category,
        default: active?.categories.includes(category) ?? false,
      })),
    );
  await interaction.editReply({
    content: messages.choose,
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  });
}

export async function subscribe(interaction: StringSelectMenuInteraction): Promise<void> {
  if (!interaction.guildId) return;
  await interaction.deferUpdate();
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  const locale = interactionLocale(interaction);
  const messages = locale === 'it' ? copy.it : copy.en;
  const categories = [...new Set(interaction.values)];
  const available = await categoriesFor(guildId);
  if (!categories.length || categories.some((category) => !available.includes(category))) {
    await interaction.editReply({ content: messages.stale, components: [] });
    return;
  }
  const cursorAt = new Date();
  const expiresAt = new Date(cursorAt.getTime() + OFFER_SUBSCRIPTION_DAYS * OFFER_DAY);
  const nextDigestAt = nextOfferDigest(cursorAt);
  const config = { categories, locale, expiresAt, cursorAt, nextDigestAt, leaseUntil: null };
  await prisma.offerSubscription.upsert({
    where: { guildId_userId: { guildId, userId } },
    create: { guildId, userId, ...config },
    update: config,
  });
  await interaction.editReply({
    content: expiryMessage(messages, expiresAt, categories),
    components: [],
    allowedMentions: { parse: [] },
  });
}
