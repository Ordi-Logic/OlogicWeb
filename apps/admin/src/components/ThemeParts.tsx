import { type PartKey, type Tokens } from '@ologic/shared';
import { THEME_PARTS } from '../catalog';
import { CssInput } from '../editor/StylePanel';
import { SelectField } from '../ui';
import { ColorInput } from './ColorInput';
import { tr } from '../i18n';

/** Réglages des composants d'un thème. Un réglage vide est retiré : l'apparence par défaut s'applique. */
export function ThemeParts({ value = {}, onChange }: { value?: Tokens['parts']; onChange: (parts: Tokens['parts']) => void }) {
  const set = (key: PartKey) => (v: string) => {
    const next = { ...value, [key]: v };
    if (!v) delete next[key];
    onChange(next);
  };
  return (
    <>
      <p className="hint">{tr('« Par défaut » suit les réglages généraux du thème. Un réglage choisi ici l’emporte sur le CSS du site, sauf sur une règle marquée')} <code>!important</code>.</p>
      {THEME_PARTS.map((group, i) => (
        <details key={group.id} className="part-group" open={i === 0}>
          <summary>{group.label}</summary>
          {group.settings.map((s) => {
            const current = value[s.key] ?? '';
            if (s.kind === 'color') return <ColorInput key={s.key} label={s.label} value={current} onChange={set(s.key)} />;
            if (s.kind === 'size') return <div key={s.key} className="field"><CssInput label={s.label} value={current} placeholder={tr('Par défaut')} onChange={set(s.key)} /></div>;
            return <SelectField key={s.key} label={s.label} value={current} options={[{ value: '', label: tr('Par défaut') }, ...s.options.map(([v, label]) => ({ value: v, label }))]} onChange={set(s.key)} />;
          })}
        </details>
      ))}
    </>
  );
}
