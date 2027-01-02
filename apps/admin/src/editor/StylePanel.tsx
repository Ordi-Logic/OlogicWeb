import type { Box, Device, ResponsiveStyle, Style } from '@ologic/shared';
import { zCss } from '@ologic/shared';
import { useEffect, useState } from 'react';
import { ColorInput } from '../components/ColorInput';
import { ImageInput } from '../components/MediaPicker';
import { SelectField } from '../ui';
import { tr } from '../i18n';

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
      {(['top', 'right', 'bottom', 'left'] as const).map((s) => <CssInput key={s} label={{ top: tr('Haut'), right: tr('Droite'), bottom: tr('Bas'), left: tr('Gauche') }[s]} value={value[s] ?? ''} placeholder={inherited[s] || '0'} onChange={(v) => onChange({ ...value, [s]: v })} />)}
    </fieldset>
  );
}

const ALIGN = [{ value: '', label: tr('Par défaut') }, { value: 'start', label: tr('Début') }, { value: 'center', label: tr('Centre') }, { value: 'end', label: tr('Fin') }, { value: 'stretch', label: tr('Étirer') }];

/** Un choix parmi quelques tailles; une valeur saisie dans les réglages avancés reste affichée. */
function Preset({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  const list = options.map(([v, l]) => ({ value: v, label: l }));
  if (!list.some((o) => o.value === value)) list.push({ value, label: tr('Personnalisé') });
  return <SelectField label={label} value={value} options={list} onChange={onChange} />;
}

/** L'essentiel du style, sans rien à taper. `textSize` : seulement là où les titres ne fixent pas leur propre taille. */
export function SimpleStylePanel({ style, device, onChange, section, textSize }: { style: ResponsiveStyle; device: Device; onChange: (fn: (s: Style) => void) => void; section?: boolean; textSize?: boolean }) {
  const s = style[device] ?? {};
  const set = <K extends keyof Style>(key: K) => (v: string) => onChange((d) => void Object.assign(d, { [key]: v }));
  // Une section s'espace en haut et en bas; un bloc, tout autour.
  const sides = section ? (['top', 'bottom'] as const) : (['top', 'right', 'bottom', 'left'] as const);
  const values = sides.map((side) => s.padding?.[side] ?? '');
  const spacing = values.every((v) => v === values[0]) ? values[0]! : 'autre';
  const space = (v: string) => onChange((d) => void (d.padding = { ...d.padding, ...Object.fromEntries(sides.map((side) => [side, v])) }));
  return (
    <>
      {textSize && <Preset label={tr('Taille du texte')} value={s.fontSize ?? ''} onChange={set('fontSize')} options={[['', tr('Par défaut')], ['0.875rem', tr('Petit')], ['1.25rem', tr('Grand')], ['1.5rem', tr('Très grand')]]} />}
      <SelectField label={tr('Alignement du texte')} value={s.textAlign ?? ''} options={[{ value: '', label: tr('Par défaut') }, { value: 'left', label: tr('Gauche') }, { value: 'center', label: tr('Centre') }, { value: 'right', label: tr('Droite') }, { value: 'justify', label: tr('Justifié') }]} onChange={set('textAlign')} />
      <Preset label={section ? tr('Espace en haut et en bas') : tr('Espace intérieur')} value={spacing} onChange={space}
        options={section ? [['', tr('Par défaut')], ['0', tr('Aucun')], ['16px', tr('Petit')], ['64px', tr('Grand')], ['96px', tr('Très grand')]] : [['', tr('Par défaut')], ['8px', tr('Petit')], ['24px', tr('Moyen')], ['48px', tr('Grand')]]} />
      <ColorInput label={tr('Couleur du texte')} value={s.color ?? ''} onChange={set('color')} />
      <ColorInput label={tr('Couleur de fond')} value={s.background ?? ''} onChange={set('background')} />
      {section && <ImageInput label={tr('Image de fond')} value={s.backgroundImage ?? ''} onChange={set('backgroundImage')} />}
    </>
  );
}

export function StylePanel({ style, device, onChange, section }: { style: ResponsiveStyle; device: Device; onChange: (fn: (s: Style) => void) => void; section?: boolean }) {
  const s = style[device] ?? {};
  const base = device === 'desktop' ? {} : { ...style.desktop, ...(device === 'mobile' ? style.tablet : {}) };
  const text = (key: keyof Style, label: string) => <CssInput label={label} value={(s[key] as string) ?? ''} placeholder={(base[key] as string) || 'auto'} onChange={(v) => onChange((d) => void Object.assign(d, { [key]: v }))} />;
  const set = <K extends keyof Style>(key: K) => (v: string) => onChange((d) => void Object.assign(d, { [key]: v }));
  return (
    <>
      <BoxInput label={tr('Marges extérieures')} value={s.margin} inherited={base.margin} onChange={(b) => onChange((d) => void (d.margin = b))} />
      <BoxInput label={tr('Marges intérieures')} value={s.padding} inherited={base.padding} onChange={(b) => onChange((d) => void (d.padding = b))} />
      <fieldset className="box-input">
        <legend>{tr('Taille')}</legend>
        {!section && text('width', tr('Largeur'))}
        {!section && text('maxWidth', tr('Largeur max.'))}
        {text('minHeight', tr('Hauteur min.'))}
        {!section && text('maxHeight', tr('Hauteur max.'))}
        {section && text('gap', tr('Espace entre blocs'))}
      </fieldset>
      {!section && (
        <div className="two">
          <SelectField label={tr('Position horizontale')} value={s.justifySelf ?? ''} options={ALIGN} onChange={set('justifySelf')} />
          <SelectField label={tr('Position verticale')} value={s.alignSelf ?? ''} options={ALIGN} onChange={set('alignSelf')} />
        </div>
      )}
      <div className="two">
        <SelectField label={tr('Alignement du texte')} value={s.textAlign ?? ''} options={[{ value: '', label: tr('Par défaut') }, { value: 'left', label: tr('Gauche') }, { value: 'center', label: tr('Centre') }, { value: 'right', label: tr('Droite') }, { value: 'justify', label: tr('Justifié') }]} onChange={set('textAlign')} />
        <div className="size-field">{text('fontSize', tr('Taille du texte'))}</div>
      </div>
      <ColorInput label={tr('Couleur du texte')} value={s.color ?? ''} onChange={set('color')} />
      <ColorInput label={tr('Couleur de fond')} value={s.background ?? ''} onChange={set('background')} />
      <ImageInput label={tr('Image de fond')} value={s.backgroundImage ?? ''} onChange={set('backgroundImage')} />
      <fieldset className="box-input">
        <legend>{tr('Bordure et ombre')}</legend>
        {text('borderWidth', tr('Épaisseur'))}
        {text('borderRadius', tr('Arrondi'))}
        {text('boxShadow', tr('Ombre'))}
      </fieldset>
      <ColorInput label={tr('Couleur de bordure')} value={s.borderColor ?? ''} onChange={set('borderColor')} />
    </>
  );
}
