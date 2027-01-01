import { BUILTIN_VARS, type Settings } from '@ologic/shared';
import { useApi } from '../api';
import { useEditor } from '../editor/store';
import { tr } from '../i18n';

/** Menu d'insertion d'une variable `{{nom}}`. */
export function VariableSelect({ onInsert }: { onInsert: (text: string) => void }) {
  const settings = useApi<Settings>('settings');
  const fields = useEditor((s) => s.template?.fields);
  return (
    <select className="rich-vars" aria-label={tr('Insérer une variable')} value="" onChange={(e) => onInsert(`{{${e.target.value}}}`)}>
      <option value="" disabled>{tr('{{ }} Variable')}</option>
      {fields?.length ? <optgroup label={tr('Champs du modèle')}>{fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup> : null}
      {Object.entries(BUILTIN_VARS).filter(([name]) => !fields?.some((f) => f.key === name)).map(([name, text]) => <option key={name} value={name}>{tr(text)}</option>)}
      {settings.data?.variables?.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
    </select>
  );
}
