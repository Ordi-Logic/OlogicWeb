import { CheckCircle2, Circle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Order, PaySettings, Product, ShopSettings } from '@ologic/shared';
import { useApi, useCan } from '../../api';
import { local } from '../../storage';
import { Button } from '../../ui';
import { tr } from '../../i18n';

const HIDDEN = 'ol-admin-shop-setup-hidden';

/** Les commandes à traiter et ce qui manque pour vendre, d'après le contenu réel de la boutique. */
function Status({ products, always }: { products: Product[]; always: boolean }) {
  const admin = useCan('admin');
  const shop = useApi<ShopSettings>('shop/settings');
  const pay = useApi<PaySettings>('shop/pay');
  const mail = useApi<{ configured: boolean; links: boolean }>('mail');
  const orders = useApi<Order[]>('orders');
  const [hidden, setHidden] = useState(() => local.get(HIDDEN) === '1');
  if (!shop.data || !pay.data || !mail.data || !orders.data || (!always && !products.length)) return null;
  // Un paiement en ligne en attente se règle seul; un paiement hors ligne attend la boutique.
  const waiting = orders.data.filter((o) => o.status === 'paid' || (o.status === 'pending' && o.payment.method === 'offline')).length;
  const s = shop.data;
  const { stripe, paypal, square } = pay.data;
  const sold = products.filter((p) => p.status === 'published');
  const settings = (tab: string) => `/boutique/reglages?onglet=${tab}`;
  const steps: { to: string; label: string; done: boolean; optional?: boolean }[] = [
    { to: '/boutique/produits', label: tr('Mettre un premier produit en vente'), done: sold.length > 0 },
    ...(sold.some((p) => p.shippable) ? [{ to: settings('livraison'), label: tr('Choisir un mode de livraison'), done: s.shippingMethods.length > 0 }] : []),
    { to: settings('paiements'), label: tr('Choisir un mode de paiement'), done: s.offlineMethods.length > 0 || stripe.configured || paypal.configured || square.configured },
    { to: settings('taxes'), label: tr('Vérifier les taxes (facultatif)'), done: s.taxes.length > 0, optional: true },
    { to: settings('general'), label: tr('Indiquer le courriel avisé des commandes'), done: Boolean(s.notifyEmail) },
    // Seule une personne qui administre le site peut régler les courriels.
    { to: admin ? '/reglages#connexions' : settings('general'), label: tr('Configurer l’envoi de courriels et l’adresse publique du site'), done: mail.data.configured && mail.data.links },
  ];
  // La liste masquée au tableau de bord reste dans « Produits ».
  const missing = (always || !hidden) && steps.some((x) => !x.done && !x.optional);
  if (!missing && !waiting) return null;
  return (
    <section className="card">
      {waiting > 0 && <p role="status"><Link to="/boutique/commandes">{tr('{n} commande(s) à traiter', { n: waiting })}</Link></p>}
      {missing && (
        <>
          <div className="row spread">
            <h2>{tr('Mise en route de la boutique')}</h2>
            {!always && <Button variant="ghost" onClick={() => { local.set(HIDDEN, '1'); setHidden(true); }}>{tr('Masquer cette liste')}</Button>}
          </div>
          <ul className="list">
            {steps.map((x) => (
              <li key={x.label}>
                <Link className="step" to={x.to} data-done={x.done || undefined}>
                  {x.done ? <CheckCircle2 size={18} aria-label={tr('Terminé')} /> : <Circle size={18} aria-label={tr('À faire')} />}
                  {x.label}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Loaded({ always }: { always: boolean }) {
  const products = useApi<Product[]>('products');
  return products.data ? <Status products={products.data} always={always} /> : null;
}

/** `always` : montrer la mise en route même sans produit (pages de la boutique). */
export function ShopSetup({ always = false }: { always?: boolean }) {
  return useCan('boutique') ? <Loaded always={always} /> : null;
}
