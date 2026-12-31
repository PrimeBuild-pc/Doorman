export const sourceCopy = {
  it: {
    title: 'Fonti delle offerte',
    description:
      'Una categoria per fonte. I membri scelgono le categorie con /offers subscribe e ricevono il riepilogo in DM.',
    none: 'Nessuna fonte configurata.',
    kind: 'Tipo di fonte',
    category: 'Categoria',
    channel: 'Canale Discord',
    keywords: 'Parole chiave (facoltative)',
    keywordsHint:
      'Separa parole o frasi con virgole. Per ogni canale, una sola fonte senza parole chiave raccoglie i post che non corrispondono alle altre.',
    channelId: 'ID canale pubblico Telegram',
    choose: 'Scegli un canale',
    secret: 'Segreto del webhook',
    secretHint:
      'Da 24 a 128 caratteri: lettere, cifre, trattino o underscore. Per lo stesso bot Telegram usa lo stesso segreto.',
    add: 'Aggiungi fonte',
    remove: 'Rimuovi',
    endpoint: 'Indirizzo webhook',
    rotate: 'Cambia il segreto',
    save: 'Salva segreto',
    full: 'Raggiunto il limite di 25 fonti per server.',
  },
  en: {
    title: 'Offer sources',
    description:
      'Assign one category per source. Members choose their categories with /offers subscribe and get a digest by DM.',
    none: 'No sources configured.',
    kind: 'Source type',
    category: 'Category',
    channel: 'Discord channel',
    keywords: 'Keywords (optional)',
    keywordsHint:
      'Separate words or phrases with commas. One source per channel can leave this empty to collect posts that match no keyword sources.',
    channelId: 'Public Telegram channel ID',
    choose: 'Choose a channel',
    secret: 'Webhook secret',
    secretHint:
      'Use 24 to 128 letters, digits, hyphens or underscores. Use the same secret for sources served by the same Telegram bot.',
    add: 'Add source',
    remove: 'Remove',
    endpoint: 'Webhook URL',
    rotate: 'Change secret',
    save: 'Save secret',
    full: 'The server has reached its 25-source limit.',
  },
};

export type Kind = 'DISCORD' | 'WEBHOOK' | 'TELEGRAM';

export const sourceNames: Record<Kind, string> = {
  DISCORD: 'Discord',
  WEBHOOK: 'Webhook JSON',
  TELEGRAM: 'Telegram',
};
