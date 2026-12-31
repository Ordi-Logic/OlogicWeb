import { Download } from 'lucide-react';
import { useState } from 'react';
import { dayIn, type ReportChoices, type ReportGroup, type Settings } from '@ologic/shared';
import { useApi } from '../../api';
import { Button, download, Empty, Loader, PageHead, SelectField, TextField } from '../../ui';
import { lang, tr } from '../../i18n';

/** Le PDF lui-même : ce qu'on voit est ce qui s'imprime. */
function Preview({ query }: { query: string }) {
  // Plusieurs navigateurs mobiles n'affichent pas un PDF dans la page.
  if (!navigator.pdfViewerEnabled) return <Empty>{tr('Ce navigateur n’affiche pas les PDF : exportez le rapport pour le consulter.')}</Empty>;
  const src = `/api/shop/report.pdf?${query}&inline=1&lang=${lang}#view=FitH&navpanes=0`;
  // Un nouveau cadre par rapport : changer son adresse ajouterait une entrée à l'historique.
  return <iframe key={src} className="report-preview" src={src} title={tr('Aperçu du rapport')} />;
}

function Report({ today }: { today: string }) {
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [group, setGroup] = useState<ReportGroup>('day');
  const [product, setProduct] = useState('');
  const [category, setCategory] = useState('');
  const [payment, setPayment] = useState('');
  const choices = useApi<ReportChoices>('shop/report/choices');
  const query = new URLSearchParams({ from, to, group, product, category, payment }).toString();
  const named = (values: string[] = []) => values.map((v) => ({ value: v, label: v }));
  return (
    <>
      <PageHead title={tr('Rapports de vente')} intro={tr('Commandes payées, au jour du paiement. Les commandes annulées et remboursées sont exclues.')}>
        <Button icon={<Download size={15} />} onClick={() => download(`/api/shop/report.pdf?${query}`)}>{tr('Exporter (PDF)')}</Button>
        <Button icon={<Download size={15} />} onClick={() => download(`/api/shop/report.csv?${query}`)}>{tr('Exporter (CSV)')}</Button>
      </PageHead>
      <div className="report-filters">
        <TextField label={tr('Du')} type="date" value={from} max={to} onChange={setFrom} />
        <TextField label={tr('Au')} type="date" value={to} min={from} onChange={setTo} />
        <SelectField label={tr('Regrouper')} value={group} options={[{ value: 'day', label: tr('Par jour') }, { value: 'month', label: tr('Par mois') }]} onChange={(v) => setGroup(v as ReportGroup)} />
        <SelectField label={tr('Produit')} value={product} options={[{ value: '', label: tr('Tous les produits') }, ...(choices.data?.products ?? [])]} onChange={setProduct} />
        <SelectField label={tr('Catégorie')} value={category} options={[{ value: '', label: tr('Toutes les catégories') }, ...named(choices.data?.categories)]} onChange={setCategory} />
        <SelectField label={tr('Paiement')} value={payment} options={[{ value: '', label: tr('Tous les modes') }, ...named(choices.data?.payments)]} onChange={setPayment} />
      </div>
      <Preview query={query} />
    </>
  );
}

export function Reports() {
  const settings = useApi<Settings>('settings');
  return <Loader query={settings}>{() => <Report today={dayIn(settings.data!.timeZone)} />}</Loader>;
}
