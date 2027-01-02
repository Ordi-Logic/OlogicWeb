import { useState, type ReactNode } from 'react';
import { formatMoney, MAX_PRICE, type ShopSettings } from '@ologic/shared';
import { useApi } from '../../api';
import { Field } from '../../ui';
import { locale } from '../../i18n';

/** Montant saisi en unités (virgule ou point), gardé en cents. */
export function MoneyField({ label, value, onChange, help }: { label: string; value: number; onChange: (cents: number) => void; help?: ReactNode }) {
  const shown = (cents: number) => (cents / 100).toFixed(2);
  const parse = (text: string) => (/^\s*\d*([.,]\d{0,2})?\s*$/.test(text) ? Math.round(Number(text.replace(',', '.') || 0) * 100) : NaN);
  const [text, setText] = useState(() => shown(value));
  // La valeur a changé ailleurs (rechargement) : la saisie la suit.
  const current = parse(text) === value ? text : shown(value);
  return (
    <Field label={label} help={help}>
      {(id) => (
        <input id={id} inputMode="decimal" value={current}
          onChange={(e) => {
            const cents = parse(e.target.value);
            if (!Number.isFinite(cents) || cents > MAX_PRICE) return;
            setText(e.target.value);
            onChange(cents);
          }}
          onBlur={() => setText(shown(value))} />
      )}
    </Field>
  );
}

/** Sans casse ni accents, pour les recherches. */
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function useMoney() {
  const settings = useApi<ShopSettings>('shop/settings');
  return (cents: number, currency: string = settings.data?.currency ?? 'CAD') => formatMoney(cents, currency, locale);
}
