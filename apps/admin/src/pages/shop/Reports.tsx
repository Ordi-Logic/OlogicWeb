import { Download } from 'lucide-react';
import { useState } from 'react';
import { dayIn, type CurrencyReport, type ReportGroup, type SalesReport, type Settings } from '@ologic/shared';
import { useApi } from '../../api';
import { Button, download, Empty, Loader, PageHead, SelectField, TextField } from '../../ui';
import { locale, tr } from '../../i18n';
import { useMoney } from './common';

function Table({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <section>
      <h2>{title}</h2>
      <div className="report-table">
        <table>
          <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, n) => <td key={n}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function Currency({ report: c, group }: { report: CurrencyReport; group: ReportGroup }) {
  const format = useMoney();
  const money = (cents: number) => format(cents, c.currency);
  const s = c.summary;
  const known = s.sales - s.unknownSales;
  const tiles: [string, string][] = [
    [tr('Commandes'), s.orders.toLocaleString(locale)],
    [tr('Ventes après rabais'), money(s.sales)],
    [tr('Coûtant'), money(s.cost)],
    [tr('Profit'), money(s.profit)],
    [tr('Marge'), known > 0 ? `${(s.profit / known).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 })}` : '—'],
  ];
  return (
    <>
      <dl className="tiles">{tiles.map(([name, value]) => <div key={name} className="card"><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {s.unknownSales > 0 && <p className="hint" role="alert">{tr('{amount} de ventes sans coûtant : ce montant n’entre pas dans le profit. Saisissez le coûtant sur la fiche des produits.', { amount: money(s.unknownSales) })}</p>}
      {s.estimatedCost > 0 && <p className="hint">{tr('{amount} du coûtant est estimé d’après la fiche produit actuelle (*).', { amount: money(s.estimatedCost) })}</p>}
      <Table title={tr('Encaissements')} head={[tr('Élément'), tr('Montant')]} rows={[
        [tr('Sous-total'), money(s.subtotal)],
        [tr('Rabais'), money(s.discount)],
        [tr('Frais de livraison'), money(s.shipping)],
        ...s.taxes.map((x) => [`${x.name} (${x.rate.toLocaleString(locale)} %)`, money(x.amount)]),
        [tr('Total encaissé'), money(s.total)],
      ]} />
      <Table title={tr('Par produit')} head={[tr('Article'), tr('Qté'), tr('Ventes'), tr('Coûtant'), tr('Profit')]}
        rows={c.products.map((p) => [`${p.name}${p.estimated ? ' *' : ''}`, p.quantity.toLocaleString(locale), money(p.sales), money(p.cost), p.unknownSales === p.sales && p.sales ? '—' : money(p.profit)])} />
      <Table title={group === 'month' ? tr('Par mois') : tr('Par jour')} head={[tr('Période'), tr('Commandes'), tr('Total encaissé'), tr('Ventes'), tr('Coûtant'), tr('Profit')]}
        rows={c.periods.map((p) => [p.period, String(p.orders), money(p.total), money(p.sales), money(p.cost), money(p.profit)])} />
      <Table title={tr('Par mode de paiement')} head={[tr('Paiement'), tr('Commandes'), tr('Total encaissé')]} rows={c.payments.map((p) => [p.label, String(p.orders), money(p.total)])} />
    </>
  );
}

function Report({ today }: { today: string }) {
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [group, setGroup] = useState<ReportGroup>('day');
  const query = new URLSearchParams({ from, to, group }).toString();
  const report = useApi<SalesReport>(`shop/report?${query}`);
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
      </div>
      <Loader query={report}>
        {() => report.data!.currencies.length
          ? report.data!.currencies.map((c) => <Currency key={c.currency} report={c} group={report.data!.group} />)
          : <Empty>{tr('Aucune vente sur cette période.')}</Empty>}
      </Loader>
    </>
  );
}

export function Reports() {
  const settings = useApi<Settings>('settings');
  return <Loader query={settings}>{() => <Report today={dayIn(settings.data!.timeZone)} />}</Loader>;
}
