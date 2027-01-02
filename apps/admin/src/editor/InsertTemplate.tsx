import { useState } from 'react';
import { templateProps } from '@ologic/blocks';
import type { BlockTemplate } from '@ologic/shared';
import { useApi } from '../api';
import { TemplateForm } from '../components/TemplateForm';
import { Button, Modal } from '../ui';
import { findBlock, insertBlock } from './ops';
import { edit, select, useEditor } from './store';
import { tr } from '../i18n';

function Form({ template }: { template: BlockTemplate }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const close = () => useEditor.setState({ pending: null });
  const insert = () => {
    const { pending, device } = useEditor.getState();
    let id = '';
    edit((c) => {
      id = insertBlock(c, pending!.sectionId, 'modele', device, pending!.placement, pending!.parent);
      findBlock(c, id)!.block.props = templateProps(template, values);
    });
    close();
    select({ kind: 'block', id });
  };
  return (
    <Modal title={template.name} onClose={close} footer={<><Button onClick={close}>{tr('Annuler')}</Button><Button variant="primary" onClick={insert}>{tr('Insérer')}</Button></>}>
      <TemplateForm fields={template.fields} values={values} onChange={(key, v) => setValues((x) => ({ ...x, [key]: v }))} />
    </Modal>
  );
}

/** Formulaire présenté au moment d'insérer un bloc modèle. */
export function InsertTemplate() {
  const id = useEditor((s) => s.pending?.templateId);
  const templates = useApi<BlockTemplate[]>('blockTemplates', Boolean(id));
  const template = templates.data?.find((t) => t._id === id);
  return template ? <Form key={id} template={template} /> : null;
}
