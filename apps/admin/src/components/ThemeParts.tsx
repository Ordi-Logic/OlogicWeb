import { THEME_PARTS, type PartKey, type Tokens } from '@ologic/shared';
import { CssInput } from '../editor/StylePanel';
import { SelectField } from '../ui';
import { ColorInput } from './ColorInput';

/** Réglages des composants d'un thème. Un réglage vide est retiré : l'apparence par défaut s'applique. */
export function ThemeParts({ value = {}, onChange }: { value?: Tokens['parts']; onChange: (parts: Tokens['parts']) => void }) {
  const set = (key: PartKey) => (v: string) => {
    const next = { ...value, [key]: v };
    if (!v) delete next[key];
    onChange(next);
  };
  return (
    <>
      <p className="hint">« Par défaut » suit les réglages généraux du thème. Le CSS du site garde la priorité : s’il redéfinit un composant, le réglage correspondant n’a pas d’effet.</p>
      {THEME_PARTS.map((group, i) => (
        <details key={group.id} className="part-group" open={i === 0}>
          <summary>{group.label}</summary>
          {group.settings.map((s) => {
            const current = value[s.key] ?? '';
            if (s.kind === 'color') return <ColorInput key={s.key} label={s.label} value={current} onChange={set(s.key)} />;
            if (s.kind === 'size') return <div key={s.key} className="field"><CssInput label={s.label} value={current} placeholder="Par défaut" onChange={set(s.key)} /></div>;
            return <SelectField key={s.key} label={s.label} value={current} options={[{ value: '', label: 'Par défaut' }, ...s.options.map(([v, label]) => ({ value: v, label }))]} onChange={set(s.key)} />;
          })}
        </details>
      ))}
    </>
  );
}
