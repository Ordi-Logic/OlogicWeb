import { tr } from '../i18n';
import { setTheme, useTheme, type AdminTheme } from '../theme';
import { SelectField } from '../ui';

export function ThemeSelect() {
  const theme = useTheme();
  return <SelectField label={tr('Apparence de l’interface')} value={theme} options={[{ value: 'system', label: tr('Système') }, { value: 'light', label: tr('Clair') }, { value: 'dark', label: tr('Sombre') }]} onChange={(v) => setTheme(v as AdminTheme)} />;
}
