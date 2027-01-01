import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatMoney, type HandoutLine, type HandoutOrder } from '@ologic/shared';
import { api, queryClient, useAction, useApi } from '../../api';
import { Button, confirmAction, Empty, fmtDate, Loader, PageHead, SelectField, showError, TextField, toast, Stale } from '../../ui';
import { showValue } from '../../components/FormFields';
import { locale, tr } from '../../i18n';

/** Plusieurs portes à la fois : la liste suit les remises des autres. */
const REFRESH = 10_000;
const SHOWN = 50;

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cancelled = (o: HandoutOrder) => o.status === 'cancelled' || o.status === 'refunded';
const lineName = (l: HandoutLine) => (l.variantName ? `${l.name} — ${l.variantName}` : l.name);

function OrderCard({ order: o, product = '' }: { order: HandoutOrder; product?: string }) {
  const hand = useAction((body: { line: number; qty: number; collect?: boolean }) => api.post(`/api/handout/${o._id}`, body), 'handout', 'orders');
  const send = (body: { line: number; qty: number; collect?: boolean }) =>
    hand.mutate(body, {
      onSuccess: () => toast(body.qty > 0 ? tr('Remise notée') : tr('Remise annulée')),
      // Refus : une autre porte est peut-être passée avant.
      onError: (e) => { showError(e); void queryClient.invalidateQueries({ queryKey: ['handout'] }); },
    });
  const total = formatMoney(o.total, o.currency, locale);
  const collect = async (l: HandoutLine) => {
    if (await confirmAction({ title: tr('Encaisser {total}?', { total }), text: tr('La commande n° {n} sera marquée payée. Confirmez seulement après avoir reçu l’argent.', { n: o.number }), action: tr('Encaisser et remettre') })) send({ line: l.index, qty: l.qty - l.delivered, collect: true });
  };
  return (
    <section className="card door-order" aria-label={tr('Commande n° {n}', { n: o.number })}>
      <h2>{o.customer.name}</h2>
      <p className="hint">{tr('Commande n° {n}', { n: o.number })} · {o.customer.email}</p>
      {cancelled(o) && <p className="door-alert" role="alert">{tr('Commande annulée ou remboursée : ne rien remettre.')}</p>}
      {o.status === 'pending' && <p><span className="tag tag-warn">{tr('À payer : {total}', { total })}</span></p>}
      {o.lines.filter((l) => !product || l.productId === product).map((l) => (
        <div className="door-line" key={l.index}>
          <p><strong>{lineName(l)}</strong></p>
          {l.answers.map((a, n) => <p className="hint" key={n}>{a.label} : {showValue(a.value)}</p>)}
          <p><span className={l.delivered >= l.qty ? 'tag tag-ok' : 'tag'}>{tr('Remis {n} sur {total}', { n: l.delivered, total: l.qty })}</span></p>
          {!cancelled(o) && (
            <div className="door-actions">
              {l.delivered < l.qty && (o.status === 'pending' ? (
                <Button variant="primary" busy={hand.isPending} onClick={() => void collect(l)}>{tr('Encaisser et remettre')}</Button>
              ) : (
                <>
                  <Button variant="primary" busy={hand.isPending} onClick={() => send({ line: l.index, qty: 1 })}>{tr('Remettre 1')}</Button>
                  {l.qty - l.delivered > 1 && <Button busy={hand.isPending} onClick={() => send({ line: l.index, qty: l.qty - l.delivered })}>{tr('Tout remettre ({n})', { n: l.qty - l.delivered })}</Button>}
                </>
              ))}
              {l.delivered > 0 && <Button variant="ghost" busy={hand.isPending} onClick={() => send({ line: l.index, qty: -1 })}>{tr('Annuler une remise')}</Button>}
            </div>
          )}
        </div>
      ))}
      {o.log.length > 0 && (
        <details>
          <summary>{tr('Remises')}</summary>
          <ul className="list">
            {o.log.map((h, i) => {
              const l = o.lines.find((x) => x.index === h.line);
              return <li key={i}><span>{h.qty > 0 ? '+' : ''}{h.qty} × {l && lineName(l)} <small>{fmtDate(h.at)} · {h.by}</small></span></li>;
            })}
          </ul>
        </details>
      )}
    </section>
  );
}

export function Handout() {
  const list = useApi<HandoutOrder[]>('handout', true, REFRESH);
  const [product, setProduct] = useState('');
  const [search, setSearch] = useState('');
  return (
    <div className="door">
      <PageHead title={tr('Remise')} />
      <Stale query={list} />
      <Loader query={list}>
        {() => {
          const orders = list.data!;
          const lines = orders.flatMap((o) => o.lines);
          const products = [...new Map(lines.map((l) => [l.productId, l.name]))];
          const counted = lines.filter((l) => !product || l.productId === product);
          const words = plain(search.trim());
          const done = (o: HandoutOrder) => o.lines.every((l) => (product && l.productId !== product) || l.delivered >= l.qty);
          // Ce qui reste à remettre d'abord.
          const found = orders
            .filter((o) => (!product || o.lines.some((l) => l.productId === product)) && (!words || plain(`${o.number} ${o.customer.name} ${o.customer.email}`).includes(words)))
            .sort((a, b) => Number(done(a)) - Number(done(b)));
          if (!orders.length) return <Empty>{tr('Rien à remettre. Cochez « Suivre la remise » dans la fiche d’un produit.')}</Empty>;
          return (
            <>
              <SelectField label={tr('Article')} value={product} options={[{ value: '', label: tr('Tous') }, ...products.map(([value, label]) => ({ value, label }))]} onChange={setProduct} />
              <p className="door-count" role="status">{tr('{n} sur {total} remis', { n: counted.reduce((n, l) => n + l.delivered, 0), total: counted.reduce((n, l) => n + l.qty, 0) })}</p>
              <TextField label={tr('Rechercher : nom, courriel ou n°')} type="search" value={search} onChange={setSearch} />
              {found.slice(0, SHOWN).map((o) => <OrderCard key={o._id} order={o} product={product} />)}
              {found.length > SHOWN && <p className="hint">{tr('{n} autres commandes : précisez la recherche.', { n: found.length - SHOWN })}</p>}
              {!found.length && <Empty>{tr('Aucune commande trouvée.')}</Empty>}
            </>
          );
        }}
      </Loader>
    </div>
  );
}

/** Une seule commande, ouverte par son code QR. */
export function HandoutDetail() {
  const { id } = useParams();
  const order = useApi<HandoutOrder>(`handout/${id}`, true, REFRESH);
  return (
    <div className="door">
      <PageHead title={tr('Remise')}><Link className="btn" to="/porte">{tr('Toutes les commandes')}</Link></PageHead>
      <Stale query={order} />
      <Loader query={order}>{() => (order.data!.lines.length ? <OrderCard order={order.data!} /> : <Empty>{tr('Cette commande n’a rien à remettre.')}</Empty>)}</Loader>
    </div>
  );
}
