import Image from '@tiptap/extension-image';
import { EditorContent, useEditor as useTiptap, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, Quote, Redo2, Underline, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MediaPicker } from './MediaPicker';
import { LinkInput } from './LinkInput';
import { AiAssist } from './AiAssist';
import { Button, Modal } from '../ui';
import { BUILTIN_VARS, isSafeHref, type Settings } from '@ologic/shared';
import { useApi } from '../api';
import { useEditor as useDocument } from '../editor/store';
import { tr } from '../i18n';

export function RichText({ value, onChange, label, images, variables, readOnly }: { value: string; onChange: (html: string) => void; label: string; images?: boolean; variables?: boolean; readOnly?: boolean }) {
  const settings = useApi<Settings>('settings', Boolean(variables));
  const fields = useDocument((s) => s.template?.fields);
  const last = useRef(value);
  const change = useRef(onChange);
  useEffect(() => { change.current = onChange; });
  const [picking, setPicking] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const editor = useTiptap({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false, HTMLAttributes: { target: null, rel: null } } }), Image],
    content: value,
    editable: !readOnly,
    editorProps: { attributes: { 'aria-label': label, class: 'rich-body', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor: e }) => {
      last.current = e.isEmpty ? '' : e.getHTML();
      change.current(last.current);
    },
  });
  // Annuler, restaurer une révision ou changer de bloc remplace le texte affiché.
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      editor.commands.setContent(value, { emitUpdate: false });
    }
  }, [value, editor]);
  const on = useEditorState({ editor, selector: ({ editor: e }) => ({ bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), h2: e.isActive('heading', { level: 2 }), h3: e.isActive('heading', { level: 3 }), ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), quote: e.isActive('blockquote'), link: e.isActive('link') }) });
  const chain = () => editor.chain().focus();
  const tool = (name: string, icon: ReactNode, run: () => void, active?: boolean) => <button key={name} type="button" title={name} aria-label={name} aria-pressed={active} onClick={run}>{icon}</button>;
  const applyLink = () => {
    if (link) chain().extendMarkRange('link').setLink({ href: link }).run();
    else chain().extendMarkRange('link').unsetLink().run();
    setLink(null);
  };
  return (
    <div className="rich">
      {!readOnly && (
        <div className="rich-tools" role="toolbar" aria-label={tr('Mise en forme')}>
          {tool(tr('Gras'), <Bold size={15} />, () => chain().toggleBold().run(), on.bold)}
          {tool(tr('Italique'), <Italic size={15} />, () => chain().toggleItalic().run(), on.italic)}
          {tool(tr('Souligné'), <Underline size={15} />, () => chain().toggleUnderline().run(), on.underline)}
          {tool(tr('Titre 2'), <Heading2 size={15} />, () => chain().toggleHeading({ level: 2 }).run(), on.h2)}
          {tool(tr('Titre 3'), <Heading3 size={15} />, () => chain().toggleHeading({ level: 3 }).run(), on.h3)}
          {tool(tr('Liste'), <List size={15} />, () => chain().toggleBulletList().run(), on.ul)}
          {tool(tr('Liste numérotée'), <ListOrdered size={15} />, () => chain().toggleOrderedList().run(), on.ol)}
          {tool(tr('Citation'), <Quote size={15} />, () => chain().toggleBlockquote().run(), on.quote)}
          {tool(tr('Lien'), <Link2 size={15} />, () => setLink(String(editor.getAttributes('link').href ?? '')), on.link)}
          {images && tool(tr('Image'), <ImagePlus size={15} />, () => setPicking(true))}
          {tool(tr('Annuler'), <Undo2 size={15} />, () => chain().undo().run())}
          {tool(tr('Rétablir'), <Redo2 size={15} />, () => chain().redo().run())}
          <AiAssist actions={['write', 'rephrase', 'fix', 'shorten']} text={() => (editor.isEmpty ? '' : editor.getHTML())}
            onResult={({ text }, action) => { if (action === 'write') chain().insertContent(text ?? '').run(); else editor.chain().focus().setContent(text ?? '', { emitUpdate: true }).run(); }} />
          {variables && (
            <select className="rich-vars" aria-label={tr('Insérer une variable')} value="" onChange={(e) => chain().insertContent(`{{${e.target.value}}}`).run()}>
              <option value="" disabled>{tr('{{ }} Variable')}</option>
              {fields?.length ? <optgroup label={tr('Champs du modèle')}>{fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup> : null}
              {Object.entries(BUILTIN_VARS).filter(([name]) => !fields?.some((f) => f.key === name)).map(([name, text]) => <option key={name} value={name}>{tr(text)}</option>)}
              {settings.data?.variables?.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
            </select>
          )}
        </div>
      )}
      <EditorContent editor={editor} />
      {picking && <MediaPicker onClose={() => setPicking(false)} onPick={(src) => { chain().setImage({ src }).run(); setPicking(false); }} />}
      {link !== null && (
        <Modal title={tr('Lien')} onClose={() => setLink(null)} footer={<><Button onClick={() => setLink(null)}>{tr('Annuler')}</Button><Button variant="primary" disabled={!isSafeHref(link)} onClick={applyLink}>{link ? tr('Appliquer') : tr('Retirer le lien')}</Button></>}>
          <LinkInput label={tr('Adresse du lien')} value={link} onChange={setLink} />
        </Modal>
      )}
    </div>
  );
}
