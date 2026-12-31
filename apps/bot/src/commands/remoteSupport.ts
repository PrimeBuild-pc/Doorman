import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  OverwriteType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';

export const data = new SlashCommandBuilder()
  .setName('assistenza-remota')
  .setDescription('Invia al cliente la guida e il download di RustDesk nel ticket.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export function configuration(env = process.env) {
  const {
    REMOTE_SUPPORT_GUILD_ID: guildId,
    REMOTE_SUPPORT_STAFF_ROLE_ID: staffRoleId,
    REMOTE_SUPPORT_TICKET_CATEGORY_IDS,
    REMOTE_SUPPORT_TICKET_BOT_ID: ticketBotId,
    REMOTE_SUPPORT_DOWNLOAD_URL,
  } = env;
  const categoryIds = REMOTE_SUPPORT_TICKET_CATEGORY_IDS?.split(',').map((id) => id.trim()) ?? [];
  const url = URL.parse(REMOTE_SUPPORT_DOWNLOAD_URL ?? '');
  const isSnowflake = (id: string) => /^\d{17,20}$/.test(id);
  if (
    !guildId ||
    !staffRoleId ||
    !ticketBotId ||
    !categoryIds.length ||
    ![guildId, staffRoleId, ticketBotId, ...categoryIds].every(isSnowflake) ||
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password
  )
    return null;
  return { guildId, staffRoleId, ticketBotId, categoryIds, downloadUrl: url.href };
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const config = configuration();
  const privateReply = (content: string) =>
    interaction.reply({ content, flags: MessageFlags.Ephemeral });

  if (
    !config ||
    !interaction.inCachedGuild() ||
    interaction.guildId !== config.guildId ||
    (interaction.user.id !== interaction.guild.ownerId &&
      !interaction.member.roles.cache.has(config.staffRoleId))
  ) {
    await privateReply('Il comando è riservato allo staff.');
    return;
  }

  const { channel, guild } = interaction;
  const ticketBotOverwrite =
    channel?.type === ChannelType.GuildText
      ? channel.permissionOverwrites.cache.get(config.ticketBotId)
      : undefined;
  if (
    channel?.type !== ChannelType.GuildText ||
    !channel.parentId ||
    !config.categoryIds.includes(channel.parentId) ||
    ticketBotOverwrite?.type !== OverwriteType.Member ||
    !ticketBotOverwrite.allow.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.ManageChannels,
    ]) ||
    !channel.permissionOverwrites.cache.get(guild.id)?.deny.has(PermissionFlagsBits.ViewChannel)
  ) {
    await privateReply('Usa il comando dentro un ticket privato di assistenza aperto.');
    return;
  }

  const guide = new EmbedBuilder()
    .setTitle('Assistenza remota Prime Build')
    .setColor(0x5865f2)
    .setDescription(
      [
        `**[Scarica RustDesk-Assistenza.zip per Windows](${config.downloadUrl})**`,
        '',
        '1. Estrai tutti i file dallo ZIP e avvia RustDesk. È già configurato.',
        '2. Durante la chiamata, comunica al tecnico il codice che vedi. Tieni eventuali password fuori dalla chat.',
        '3. Accetta la richiesta di connessione concordata con il tecnico. A fine assistenza, termina la sessione e chiudi RustDesk.',
      ].join('\n'),
    );
  await interaction.reply({ embeds: [guide], allowedMentions: { parse: [] } });
}
