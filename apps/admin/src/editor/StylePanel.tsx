import type { Box, Device, ResponsiveStyle, Style } from '@ologic/shared';
import { zCss } from '@ologic/shared';
import { useEffect, useState } from 'react';
import { ColorInput } from '../components/ColorInput';
import { ImageInput } from '../components/MediaPicker';
import { SelectField } from '../ui';

/** Un nombre seul vaut des pixels. */
const unit = (v: string) => (/^-?\d+(\.\d+)?$/.test(v.trim()) && v.trim() !== '0' ? `${v.trim()}px` : v.trim());

export function CssInput({ label, value, onChange, placeholder = 'auto' }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const bad = !zCss.safeParse(unit(text)).success;
  const commit = () => { if (!bad && unit(text) !== value) onChange(unit(text)); };
  return <label className="css-input"><span>{label}</span><input value={text} placeholder={placeholder} aria-invalid={bad || undefined} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} /></label>;
}

function BoxInput({ label, value = {}, inherited = {}, onChange }: { label: string; value?: Box; inherited?: Box; onChange: (b: Box) => void }) {
  return (
    <fieldset className="box-input">
      <legend>{label}</legend>
      {(['top', 'right', 'bottom', 'left'] as const).map((s) => <CssInput key={s} label={{ top: 'Haut', right: 'Droite', bottom: 'Bas', left: 'Gauche' }[s]} value={value[s] ?? ''} placeholder={inherited[s] || '0'} onChange={(v) => onChange({ ...value, [s]: v })} />)}
    </fieldset>
  );
}

const ALIGN = [{ value: '', label: 'Par défaut' }, { value: 'start', label: 'Début' }, { value: 'center', label: 'Centre' }, { value: 'end', label: 'Fin' }, { value: 'stretch', label: 'Étirer' }];

export function StylePanel({ style, device, onChange, section }: { style: ResponsiveStyle; device: Device; onChange: (fn: (s: Style) => void) => void; section?: boolean }) {
  const s = style[device] ?? {};
  const base = device === 'desktop' ? {} : { ...style.desktop, ...(device === 'mobile' ? style.tablet : {}) };
  const text = (key: keyof Style, label: string) => <CssInput label={label} value={(s[key] as string) ?? ''} placeholder={(base[key] as string) || 'auto'} onChange={(v) => onChange((d) => void Object.assign(d, { [key]: v }))} />;
  const set = <K extends keyof Style>(key: K) => (v: string) => onChange((d) => void Object.assign(d, { [key]: v }));
  return (
    <>
      <BoxInput label="Marges extérieures" value={s.margin} inherited={base.margin} onChange={(b) => onChange((d) => void (d.margin = b))} />
      <BoxInput label="Marges intérieures" value={s.padding} inherited={base.padding} onChange={(b) => onChange((d) => void (d.padding = b))} />
      <fieldset className="box-input">
        <legend>Taille</legend>
        {!section && text('width', 'Largeur')}
        {!section && text('maxWidth', 'Largeur max.')}
        {text('minHeight', 'Hauteur min.')}
        {!section && text('maxHeight', 'Hauteur max.')}
        {section && text('gap', 'Espace entre blocs')}
      </fieldset>
      {!section && (
        <div className="two">
          <SelectField label="Position horizontale" value={s.justifySelf ?? ''} options={ALIGN} onChange={set('justifySelf')} />
          <SelectField label="Position verticale" value={s.alignSelf ?? ''} options={ALIGN} onChange={set('alignSelf')} />
        </div>
      )}
      <div className="two">
        <SelectField label="Alignement du texte" value={s.textAlign ?? ''} options={[{ value: '', label: 'Par défaut' }, { value: 'left', label: 'Gauche' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Droite' }, { value: 'justify', label: 'Justifié' }]} onChange={set('textAlign')} />
        <div className="size-field">{text('fontSize', 'Taille du texte')}</div>
      </div>
      <ColorInput label="Couleur du texte" value={s.color ?? ''} onChange={set('color')} />
      <ColorInput label="Couleur de fond" value={s.background ?? ''} onChange={set('background')} />
      <ImageInput label="Image de fond" value={s.backgroundImage ?? ''} onChange={set('backgroundImage')} />
      <fieldset className="box-input">
        <legend>Bordure et ombre</legend>
        {text('borderWidth', 'Épaisseur')}
        {text('borderRadius', 'Arrondi')}
        {text('boxShadow', 'Ombre')}
      </fieldset>
      <ColorInput label="Couleur de bordure" value={s.borderColor ?? ''} onChange={set('borderColor')} />
    </>
  );
}
