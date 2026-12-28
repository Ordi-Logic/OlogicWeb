import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { useMemo } from 'react';
import { cssProblem } from '@ologic/shared';
import { tr } from '../i18n';
import { useDark } from '../theme';

export function CodeEditor({ value, onChange, language = 'css', height = '260px', readOnly, label }: { value: string; onChange: (v: string) => void; language?: 'css' | 'json'; height?: string; readOnly?: boolean; label: string }) {
  const extensions = useMemo(() => [language === 'css' ? css() : json(), EditorView.lineWrapping, EditorView.contentAttributes.of({ 'aria-label': label })], [language, label]);
  const dark = useDark();
  const problem = language === 'css' ? cssProblem(value) : null;
  return (
    <div className="code">
      <CodeMirror theme={dark ? 'dark' : 'light'} value={value} height={height} extensions={extensions} onChange={onChange} readOnly={readOnly} basicSetup={{ foldGutter: false }} />
      {problem && <small className="error" role="status">{problem}{tr('. Ce CSS est ignoré tant qu\'il n\'est pas corrigé.')}</small>}
    </div>
  );
}
