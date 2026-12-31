<p align="center">
  <img src="docs/assets/in-development.svg" alt="In development" width="420">
</p>

<p align="center">
  <img src="docs/assets/banner.svg" alt="Doorman — a self-hosted Discord community bot" width="100%">
</p>

<p align="center">
  <a href="https://github.com/PrimeBuild-pc/Doorman/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/PrimeBuild-pc/Doorman?style=plastic&amp;logo=git&amp;logoColor=white"></a>
  <a href="https://github.com/PrimeBuild-pc/Doorman/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/PrimeBuild-pc/Doorman?style=plastic&amp;logo=github"></a>
  <a href="https://github.com/PrimeBuild-pc/Doorman/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/PrimeBuild-pc/Doorman?style=plastic&amp;logo=github"></a>
</p>

<p align="center">
  <a href="https://github.com/PrimeBuild-pc/Doorman/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/PrimeBuild-pc/Doorman/ci.yml?branch=main&amp;style=plastic&amp;logo=githubactions&amp;label=CI"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2ea44f?style=plastic"></a>
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-your%20infrastructure-2dd4a7?style=plastic">
  <img alt="Privacy-first" src="https://img.shields.io/badge/privacy-first-2dd4a7?style=plastic">
</p>

<p align="center">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=plastic&amp;logo=typescript&amp;logoColor=white">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-111111?style=plastic&amp;logo=nextdotjs&amp;logoColor=white">
  <img alt="discord.js v14" src="https://img.shields.io/badge/discord.js-v14-5865F2?style=plastic&amp;logo=discord&amp;logoColor=white">
</p>

<p align="center"><i>Welcome members, publish reviews and deliver personalized offer digests from your own server.</i></p>

---

# Doorman

A self-hosted Discord bot for communities: autorole, welcome cards (6 colour themes or your own banner, with the member's join number), welcome and goodbye messages (random defaults in 5 languages or your own text with `{user}`, `{username}`, `{server}`, `{memberCount}`), invite-based roles and an approval queue for accounts that are too new. A dashboard with Discord login; `/doorman-status` and `/doorman-pending` commands for users who can manage the server. It also supports numbered review embeds and private, opt-in offer digests.

**In development:** the account-age filter is not complete anti-raid protection; invite attribution is best-effort. Do not automatically assign administrative roles.

## Getting started

You need Docker Engine/Desktop with Linux containers, a recent Compose v2, Bash and OpenSSL.

```bash
git clone --config core.autocrlf=false https://github.com/PrimeBuild-pc/Doorman.git
cd Doorman
bash install.sh
```

First prepare the Discord app using the [self-hosting guide](docs/self-hosting.md): intents, OAuth, minimum permissions and role hierarchy. The installer hides the token and Client Secret, generates random passwords, **does not overwrite `.env`** and asks for confirmation before downloading/starting services. The dashboard stays on `127.0.0.1:3000`; remote access requires HTTPS or an SSH tunnel.

After startup, open `http://localhost:3000` and log in with Discord (for a remote homelab, open the guide's SSH tunnel first). Then, for each server:

1. Click **Invite Doorman** next to the server: the link already asks for exactly the permissions Doorman needs.
2. Open the server and, in **Welcome & goodbye messages**, pick the welcome channel, a card theme and the message language. The live preview shows the embed, the card and the goodbye exactly as members will see them; optionally write your own texts.
3. Under **Roles on join & anti-raid**, tick the roles to give new members (Doorman must sit above them in Discord's role list).
4. In Discord, turn off the built-in join message (**Server Settings → Engagement → System Messages → Send a random welcome message**) and any other bot's welcome, so members are greeted once.

The bot logs at startup whether it is missing a permission in any welcome channel.

## Reviews

Optionally, messages posted in a review channel become numbered embeds with vote reactions: `/reviews setup`. See [setup](docs/self-hosting.md#reviews-optional).

## Personalized offers

Add Discord channels, public Telegram channels or JSON webhooks in the dashboard under **Offer sources**. Assign your own category to each source, such as GPUs, SSDs or anything relevant to your community. Point feeds you already use at one of these sources.

Members run `/offers subscribe` to choose one or more categories and get an immediate confirmation DM. Doorman sends a daily digest when new offers are available. Members can subscribe again after 15 days or use `/offers unsubscribe` to stop early and change categories. See the [offer source setup](docs/self-hosting.md#personalized-offers-optional).

For Discord channels that carry multiple categories, add keyword-based sources and optionally one source without keywords to collect unmatched posts.

## Interface languages

The dashboard and Discord interface support English (`en`), Italian (`it`), Spanish (`es`), Russian (`ru`) and Chinese (`zh`, Simplified Chinese text for all Chinese locales). The offers interface is available in English and Italian, with English used for other locales. The installer and operational documentation are English-only.

- Dashboard: choose **Language** and apply it. The choice is stored in the `doorman_locale` browser cookie for one year, including across logout. Without a valid choice, the browser's `Accept-Language` preferences select the highest-priority supported language; otherwise English is used. Regional variants share their base language. The page language, dates, labels, help and safe errors follow this choice.
- Discord: slash command descriptions follow the Discord client language; replies use the interaction's user locale (the guild locale only if the interaction locale is absent). Public welcomes, goodbyes and cards use the language chosen per server in the dashboard (default English). Unsupported or invalid Discord locales fall back to English. Command registration updates localized names and descriptions on the next normal bot startup.

Server/channel/role names, usernames, invite codes, uploaded images and other user content are never translated. Logs, developer errors and code comments remain English. Member and server names on welcome cards may use any script; the Docker image includes Latin/Cyrillic and CJK fonts.

## Multiple servers, one installation

Invite the same app to each desired server; roles, banners, invites and approvals are separated by server ID. Every settings access or change checks current Discord permissions and the bot's presence. Only non-privileged roles, including in channel overrides, below Doorman can be assigned. A Discord error is not recorded as a successful approval.

Requests from previous joins are superseded; simultaneous joins with ambiguous invites do not receive an invite-based role. This installation is for trusted communities, **not a public multi-tenant service** or proof of members' identities.

## Architecture and costs

`apps/bot` (discord.js) and `apps/web` (Next.js) share PostgreSQL (`packages/database`) and the banner volume. Compose runs a single schema job first, then the bot and web, as non-root users. The code is TypeScript in a pnpm monorepo.

The bot needs no AI model, LLM key or AI subscription. Any coding-agent subscriptions are separate development tools: they neither fund nor host Doorman. You still pay for your host, storage/backups, network and any domain. Discord receives API requests, messages and welcome images; the database and original banners reside on your host.

- [Installation, configuration, backups, updates and troubleshooting](docs/self-hosting.md)
- [Development and local checks](docs/development.md)
- [Infrastructure checks without deployment](docs/infra-checks.md)
- [Safe agent assistance](docs/agent-operations.md)

## How it works

Two containers share one PostgreSQL database and the banner volume. The bot reacts to Discord events; the dashboard is where administrators sign in with Discord and change the settings. A one-shot schema job prepares the database before either starts.

```mermaid
flowchart LR
    M(["New member"]) -- "joins" --> DC["Discord"]
    Admin(["Server administrator"]) -- "browser" --> Web["Web dashboard (Next.js)"]
    Web -- "OAuth sign-in and permission checks" --> DC
    DC -- "gateway events" --> Bot["Bot (discord.js)"]
    Bot -- "roles, welcome card, review messages" --> DC
    Schema["Schema job, runs first"] --> DB[("PostgreSQL")]
    Web <--> DB
    Bot <--> DB
    Web -- "banner upload" --> Vol[("Banner volume")]
    Bot -- "reads banners" --> Vol
```

## Support the project

Doorman is free and open source. If it helps you, you can support its development:

[![Ko-fi](https://img.shields.io/badge/Support-Ko--fi-FF5E5B?style=plastic&logo=ko-fi&logoColor=white)](https://ko-fi.com/primebuild) [![PayPal](https://img.shields.io/badge/Support-PayPal-0070BA?style=plastic&logo=paypal&logoColor=white)](https://paypal.me/PrimeBuildOfficial)

[MIT](LICENSE) license.
