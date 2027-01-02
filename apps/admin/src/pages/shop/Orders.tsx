import { Download, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ORDER_NEXT, ORDER_STATUS, type Order, type OrderStatus } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../../api';
import { Button, confirmAction, download, Empty, fmtDate, fmtSize, Loader, PageHead, SelectField, showError, TextField, toast } from '../../ui';
import { showValue } from '../../components/FormFields';
import { locale, tr } from '../../i18n';
import { plain, useMoney } from './common';

const statusLabel = (s: OrderStatus) => tr(ORDER_STATUS[s]);
const tone = (s: OrderStatus) => (s === 'pending' ? 'tag tag-warn' : s === 'cancelled' || s === 'refunded' ? 'tag' : 'tag tag-ok');
const ACTIONS: Record<OrderStatus, string> = {
  pending: tr('En attente de paiement'),
  paid: tr('Marquer payée'),
  ready: tr('Marquer prête'),
  shipped: tr('Marquer expédiée'),
  done: tr('Terminer'),
  cancelled: tr('Annuler la commande'),
  refunded: tr('Marquer remboursée'),
};

export function Orders() {
  const list = useApi<Order[]>('orders');
  const money = useMoney();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const words = plain(search).split(/\s+/).filter(Boolean);
  const shown = list.data?.filter((o) => (!status || o.status === status) && words.every((w) => plain(`${o.number} ${o.customer.name} ${o.customer.email}`).includes(w))) ?? [];
  return (
    <>
      <PageHead title={tr('Commandes')}>
        <Button icon={<Download size={15} />} onClick={() => download('/api/orders.csv')}>{tr('Exporter (CSV)')}</Button>
      </PageHead>
      <TextField label={tr('Rechercher : nom, courriel ou n°')} type="search" value={search} onChange={setSearch} />
      <SelectField label={tr('Statut')} value={status} options={[{ value: '', label: tr('Tous') }, ...(Object.keys(ORDER_STATUS) as OrderStatus[]).map((s) => ({ value: s, label: statusLabel(s) }))]} onChange={setStatus} />
      <Loader query={list}>
        {() => shown.length ? (
          <ul className="list">
            {shown.map((o) => (
              <li key={o._id}>
                <span><Link to={`/boutique/commandes/${o._id}`}>{tr('Commande n° {n}', { n: o.number })}</Link> <small>{o.customer.name} · {fmtDate(o.createdAt)}</small></span>
                <span>{o.extraPayments && <span className="tag tag-warn">{tr('Paiement en double')}</span>} {money(o.totals.total, o.currency)} <span className={tone(o.status)}>{statusLabel(o.status)}</span></span>
              </li>
            ))}
          </ul>
        ) : <Empty>{list.data!.length ? tr('Aucune commande trouvée.') : tr('Aucune commande.')}</Empty>}
      </Loader>
    </>
  );
}

function OrderView({ order: o }: { order: Order }) {
  const money = useMoney();
  const manager = useCan('boutique');
  const navigate = useNavigate();
  const [tracking, setTracking] = useState(o.tracking);
  // Le message part de la mutation : au changement de statut, l'écran est remonté avant la fin du rafraîchissement.
  const change = useAction((status: OrderStatus) => api.post<Order>(`/api/orders/${o._id}/status`, { status, tracking }).then((r) => { toast(tr('Commande mise à jour')); return r; }), 'orders');
  const remove = useAction(() => api.del(`/api/orders/${o._id}`), 'orders');
  const set = async (status: OrderStatus) => {
    if ((status === 'cancelled' || status === 'refunded') && !(await confirmAction({
      title: tr('Commande n° {n}', { n: o.number }),
      text: status === 'cancelled' ? tr('La commande sera annulée, le stock rendu et le client avisé.') : tr('Faites d’abord le remboursement chez Stripe, PayPal, Square ou votre banque : cette action ne déplace aucun argent.'),
      action: ACTIONS[status], danger: true,
    }))) return;
    change.mutate(status, { onError: showError });
  };
  return (
    <>
      <PageHead title={tr('Commande n° {n}', { n: o.number })} intro={`${fmtDate(o.createdAt)} · ${o.payment.label}`}>
        {o.history.some((h) => h.status === 'paid') && <Button icon={<Download size={15} />} onClick={() => download(`/api/orders/${o._id}/invoice.pdf`)}>{tr('Facture (PDF)')}</Button>}
        {ORDER_NEXT[o.status].map((s) => <Button key={s} variant={s === 'cancelled' || s === 'refunded' ? 'default' : 'primary'} busy={change.isPending} onClick={() => void set(s)}>{ACTIONS[s]}</Button>)}
      </PageHead>
      <p><span className={tone(o.status)}>{statusLabel(o.status)}</span></p>
      {o.stockWarning && <p className="hint" role="alert">{tr('Payée après son annulation : le stock n’a pas pu être réservé. Vérifiez la disponibilité des articles.')}</p>}
      {o.extraPayments?.map((p) => (
        <p key={p.captureId} className="hint" role="alert">
          {tr('Autre paiement de {amount} reçu le {date} (référence {reference}) alors que la commande était déjà payée. Vérifiez chez le fournisseur et remboursez le trop-perçu.', { amount: money(p.amount, p.currency), date: fmtDate(p.at), reference: p.captureId })}
        </p>
      ))}
      <div className="split">
        <div>
          <ul className="list">
            {o.lines.map((l, i) => (
              <li key={i}>
                <span>
                  <strong>{l.qty} × {l.name}{l.variantName && ` — ${l.variantName}`}</strong> {l.sku && <small>{l.sku}</small>}
                  {l.answers.map((a, n) => <span key={n} style={{ display: 'block', whiteSpace: 'pre-line' }}>{a.label} : {showValue(a.value)}</span>)}
                  {(l.handout || l.delivered) && <span style={{ display: 'block' }}>{tr('Remis {n} sur {total}', { n: l.delivered ?? 0, total: l.qty })}</span>}
                  {l.files.map((f) => <span key={f.fileId} style={{ display: 'block' }}>{f.label} : <a href={`/api/orders/${o._id}/files/${f.fileId}`} download>{f.name}</a> <small>{fmtSize(f.size)}</small></span>)}
                </span>
                <span>{money(l.unitPrice * l.qty, o.currency)}</span>
              </li>
            ))}
          </ul>
          <ul className="list">
            <li><span>{tr('Sous-total')}</span><span>{money(o.totals.subtotal, o.currency)}</span></li>
            {o.totals.discount > 0 && <li><span>{tr('Rabais')} {o.promoCode}</span><span>-{money(o.totals.discount, o.currency)}</span></li>}
            {o.shippingMethod && <li><span>{o.shippingMethod.label}</span><span>{money(o.totals.shipping, o.currency)}</span></li>}
            {o.totals.taxes.map((x) => <li key={x.name}><span>{x.name} ({x.rate.toLocaleString(locale)} %)</span><span>{money(x.amount, o.currency)}</span></li>)}
            <li><strong>{tr('Total')}</strong><strong>{money(o.totals.total, o.currency)}</strong></li>
          </ul>
        </div>
        <div>
          <h2>{tr('Client')}</h2>
          <p>{o.customer.name}<br /><a href={`mailto:${o.customer.email}`}>{o.customer.email}</a>{o.customer.phone && <><br />{o.customer.phone}</>}</p>
          {o.address && <p style={{ whiteSpace: 'pre-line' }}>{[o.address.line1, o.address.line2, `${o.address.city} ${o.address.region} ${o.address.postal}`, o.address.country].filter(Boolean).join('\n')}</p>}
          {o.termsAcceptedAt && <p className="hint">{tr('Conditions acceptées le {date}', { date: fmtDate(o.termsAcceptedAt) })}</p>}
          {o.note && <p style={{ whiteSpace: 'pre-line' }}><strong>{tr('Note')}</strong><br />{o.note}</p>}
          {o.shippingMethod && (
            <>
              <TextField label={tr('Numéro de suivi')} value={tracking} help={tr('Envoyé au client quand la commande est marquée expédiée.')} onChange={setTracking} />
              {tracking !== o.tracking && <Button busy={change.isPending} onClick={() => change.mutate(o.status, { onError: showError })}>{tr('Enregistrer')}</Button>}
            </>
          )}
          {o.handouts && (
            <>
              <h2>{tr('Remises')}</h2>
              <ul className="list">{o.handouts.map((h, i) => <li key={i}><span>{h.qty > 0 ? '+' : ''}{h.qty} × {o.lines[h.line]?.name} <small>{fmtDate(h.at)} · {h.by}</small></span></li>)}</ul>
            </>
          )}
          <h2>{tr('Historique')}</h2>
          <ul className="list">{o.history.map((h, i) => <li key={i}><span>{statusLabel(h.status)} <small>{fmtDate(h.at)}{h.by && ` · ${h.by}`}</small></span></li>)}</ul>
          {manager && o.status === 'cancelled' && (
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={async () => { if (await confirmAction({ title: tr('Supprimer la commande?'), text: tr('La commande, les renseignements du client et ses fichiers seront supprimés définitivement.'), action: tr('Supprimer'), danger: true })) remove.mutate(undefined, { onSuccess: () => navigate('/boutique/commandes'), onError: showError }); }}>{tr('Supprimer')}</Button>
          )}
        </div>
      </div>
    </>
  );
}

export function OrderDetail() {
  const { id } = useParams();
  const order = useApi<Order>(`orders/${id}`);
  return <Loader query={order}>{() => <OrderView key={`${id}-${order.data!.status}`} order={order.data!} />}</Loader>;
}
