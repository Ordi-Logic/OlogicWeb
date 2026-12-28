import logo from '../assets/logo.png';
import { tr } from '../i18n';

export function Brand() {
  return (
    <div className="brand">
      <img src={logo} alt="" />
      <div><strong>OlogicWeb</strong><small>{tr('par Ordi-Logic')}</small></div>
    </div>
  );
}
