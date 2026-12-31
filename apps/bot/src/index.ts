import {
  ApplicationFlagsBitField,
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
} from 'discord.js';
import { getEnv } from '@doorman/shared';
import { prisma } from '@doorman/database';
import { collectOffer, startOfferDigests } from './lib/offers.js';
import { registerEvents } from './events/index.js';
import { commands, remoteSupport } from './commands/index.js';

const env = getEnv();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildInvites,
  ],
  // Lets GuildMemberRemove fire for members who joined before the bot started.
  partials: [Partials.GuildMember],
});

async function registerCommands(): Promise<void> {
  const rest = new REST().setToken(env.DISCORD_BOT_TOKEN);
  // Global registration (not per-guild): simpler for a self-hosted single-instance
  // bot, and the ~1h propagation delay only matters the very first time it runs.
  await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), {
    body: commands
      .filter((command) => command !== remoteSupport)
      .map((command) => command.data.toJSON()),
  });
  const remoteSupportConfig = remoteSupport.configuration();
  if (remoteSupportConfig) {
    await rest.post(
      Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, remoteSupportConfig.guildId),
      { body: remoteSupport.data.toJSON() },
    );
  }
}

registerEvents(client, registerCommands);
client.once(Events.ClientReady, startOfferDigests);
client.on(Events.MessageCreate, (message) =>
  collectOffer(message).catch((error: unknown) => {
    console.error('Could not collect Discord offer', { code: (error as { code?: unknown }).code });
  }),
);
client.on(Events.GuildMemberRemove, (member) => {
  void prisma.offerSubscription
    .deleteMany({
      where: { guildId: member.guild.id, userId: member.id },
    })
    .catch((error: unknown) => console.error('Could not remove offer subscription', error));
});
client.on(Events.GuildDelete, (guild) => {
  void prisma.offerSubscription
    .deleteMany({ where: { guildId: guild.id } })
    .catch((error: unknown) => console.error('Could not remove guild offer subscriptions', error));
});

// Message Content is privileged: asking for it while it is off in the portal makes login fail,
// so request it (for reviews and Discord offer sources) only when the application has it enabled.
async function enableMessageContentIntent(): Promise<void> {
  const rest = new REST().setToken(env.DISCORD_BOT_TOKEN);
  const app = (await rest.get(Routes.currentApplication())) as { flags?: number };
  const { GatewayMessageContent, GatewayMessageContentLimited } = ApplicationFlagsBitField.Flags;
  if ((app.flags ?? 0) & (GatewayMessageContent | GatewayMessageContentLimited)) {
    client.options.intents = client.options.intents.add(
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    );
  } else {
    console.warn('Message Content Intent is off: reviews and Discord offer sources are disabled.');
  }
}

// At boot the network/DNS may not be ready yet: retry transient errors instead of exiting,
// so a restart limit in Compose cannot leave the bot down. Bad tokens still exit at once.
const TRANSIENT = new Set(['EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT']);

async function login(attempt = 1): Promise<void> {
  try {
    await enableMessageContentIntent();
    await client.login(env.DISCORD_BOT_TOKEN);
  } catch (err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && TRANSIENT.has(code)) {
      const delay = Math.min(60_000, 5_000 * attempt);
      console.warn(`Discord unreachable (${code}); retrying in ${delay / 1000}s`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      return login(attempt + 1);
    }
    console.error('Failed to log in to Discord — check DISCORD_BOT_TOKEN.', err);
    process.exit(1);
  }
}

void login();
