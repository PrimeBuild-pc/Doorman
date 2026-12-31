'use client';

import { useState } from 'react';
import { MAX_CATEGORY_LENGTH, MAX_OFFER_KEYWORDS_LENGTH } from '@doorman/shared';
import { FormButton } from '../../form-button';

import { sourceCopy, sourceNames, type Kind } from './offer-source-labels';

export function OfferSourceForm({
  language,
  action,
  channels,
  field,
  label,
  primary,
}: {
  language: keyof typeof sourceCopy;
  action: (form: FormData) => Promise<void>;
  channels: { id: string; name: string }[];
  field: string;
  label: string;
  primary: string;
}) {
  const [kind, setKind] = useState<Kind>(channels.length ? 'DISCORD' : 'WEBHOOK');
  const copy = sourceCopy[language];
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className={label}>{copy.kind}</span>
          <select
            name="kind"
            className={field}
            value={kind}
            onChange={(event) => setKind(event.target.value as Kind)}
          >
            <option value="DISCORD" disabled={!channels.length}>
              {sourceNames.DISCORD}
            </option>
            <option value="WEBHOOK">{sourceNames.WEBHOOK}</option>
            <option value="TELEGRAM">{sourceNames.TELEGRAM}</option>
          </select>
        </label>
        <label>
          <span className={label}>{copy.category}</span>
          <input name="category" required maxLength={MAX_CATEGORY_LENGTH} className={field} />
        </label>
        {kind === 'DISCORD' && (
          <label>
            <span className={label}>{copy.channel}</span>
            <select name="channelId" required defaultValue="" className={field}>
              <option value="" disabled>
                {copy.choose}
              </option>
              {channels.map(({ id, name }) => (
                <option key={id} value={id}>
                  #{name}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'DISCORD' && (
          <label>
            <span className={label}>{copy.keywords}</span>
            <input name="keywords" maxLength={MAX_OFFER_KEYWORDS_LENGTH} className={field} />
            <span className="mt-1 block text-xs text-gray-400">{copy.keywordsHint}</span>
          </label>
        )}
        {kind === 'TELEGRAM' && (
          <label>
            <span className={label}>{copy.channelId}</span>
            <input name="channelId" required pattern="-100[0-9]{1,16}" className={field} />
          </label>
        )}
        {kind !== 'DISCORD' && (
          <label key={kind}>
            <span className={label}>{copy.secret}</span>
            <OfferSecretInput field={field} />
            <span className="mt-1 block text-xs text-gray-400">{copy.secretHint}</span>
          </label>
        )}
      </div>
      <FormButton className={primary}>{copy.add}</FormButton>
    </form>
  );
}

export function OfferSecretInput({ field }: { field: string }) {
  return (
    <input
      name="secret"
      type="password"
      autoComplete="new-password"
      required
      minLength={24}
      maxLength={128}
      pattern={'[A-Za-z0-9_\\-]{24,128}'}
      className={field}
    />
  );
}
