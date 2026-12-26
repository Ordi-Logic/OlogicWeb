import { LANG_NAMES, LANGS, type Lang } from '@ologic/shared';
import { lang, setLang, tr } from '../i18n';
import { SelectField } from '../ui';

/** Choix de la langue de l'administration. `onChoose` enregistre le choix avant le rechargement. */
export function LangSelect({ onChoose }: { onChoose?: (next: Lang) => Promise<unknown> }) {
  const choose = async (next: string) => {
    await onChoose?.(next as Lang);
    setLang(next as Lang);
  };
  return <SelectField label={tr('Langue de l’interface')} value={lang} options={LANGS.map((value) => ({ value, label: LANG_NAMES[value] }))} onChange={(next) => void choose(next)} />;
}
