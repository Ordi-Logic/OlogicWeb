import { Plus, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { CURRENCIES, LANG_NAMES, msg, newId, SHOP_LAYOUTS, type Lang, type PaySettings, type ShopLayout, type ShopSettings as Shop } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../../api';
import { Button, confirmAction, Loader, NumberField, PageHead, SelectField, showError, TextArea, TextField, toast, Toggle } from '../../ui';
import { useSecondLang } from '../../components/Translations';
import { saveFailed, useDraft, useUnsaved } from '../../components/Unsaved';
import { ImageInput } from '../../components/MediaPicker';
import { ProNotice } from '../../components/ProNotice';
import { tr } from '../../i18n';
import { MoneyField } from './common';

type Own = NonNullable<NonNullable<Shop['translations']>[Lang]>;

/** Champs de la seconde langue, répartis dans les onglets. */
function Translation({ d, lang, onChange, children }: { d: Shop; lang: Lang; onChange: (d: Shop) => void; children: (own: Own, set: (patch: Partial<Own>) => void) => ReactNode }) {
  const own: Own = d.translations?.[lang] ?? { title: '', message: '', shipping: {}, offline: {} };
  return (
    <section className="card">
      <h2>{tr('Version : {lang}', { lang: LANG_NAMES[lang] })}</h2>
      {children(own, (patch) => onChange({ ...d, translations: { ...d.translations, [lang]: { ...own, ...patch } } }))}
    </section>
  );
}

/** Présentation du catalogue, choisie sur une miniature. */
function LayoutPicker({ value, columns, onChange }: { value: ShopLayout; columns: number; onChange: (v: ShopLayout) => void }) {
  return (
    <fieldset className="layout-picker">
      <legend>{tr('Présentation')}</legend>
      {(Object.keys(SHOP_LAYOUTS) as ShopLayout[]).map((v) => (
        <label key={v}>
          <span className="layout-sample" data-layout={v} style={v === 'grid' ? { gridTemplateColumns: `repeat(${columns}, 1fr)` } : undefined} aria-hidden="true">
            {Array.from({ length: v === 'grid' ? columns * 2 : 3 }, (_, i) => <i key={i} />)}
          </span>
          <span className="layout-name"><input type="radio" name="layout" checked={value === v} onChange={() => onChange(v)} /> {tr(SHOP_LAYOUTS[v])}</span>
        </label>
      ))}
    </fieldset>
  );
}

const TABS = { general: msg('Général'), facturation: msg('Facturation'), catalogue: msg('Catalogue'), livraison: msg('Livraison'), taxes: msg('Taxes'), paiements: msg('Paiements') };
type Tab = keyof typeof TABS;

/** Tous les panneaux restent montés : la saisie n'est pas perdue en changeant d'onglet. */
function Panel({ id, tab, children }: { id: Tab; tab: Tab; children: ReactNode }) {
  return <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={id !== tab}>{children}</div>;
}

function Settings({ settings, providers }: { settings: Shop; providers: ReactNode }) {
  const { d, setD, dirty, saved, reload } = useDraft(settings);
  const canEdit = useCan('boutique');
  const second = useSecondLang();
  const save = useAction((s: Shop) => api.put<Shop>('/api/shop/settings', s), 'shop');
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending) return;
    const sent = d;
    save.mutate({ ...sent, updatedAt }, { onSuccess: (s) => { saved(s, sent); toast(tr('Réglages enregistrés')); }, onError: (e) => void saveFailed(e, submit, () => api.get<Shop>('/api/shop/settings').then(reload)) });
  };
  useUnsaved(dirty, () => submit());
  const patch = <K extends 'shippingMethods' | 'taxes' | 'offlineMethods'>(key: K, id: string, value: Partial<Shop[K][number]>) => setD({ ...d, [key]: d[key].map((x) => (x.id === id ? { ...x, ...value } : x)) });
  const drop = (key: 'shippingMethods' | 'taxes' | 'offlineMethods', id: string, label: string) => (
    <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {label}', { label })} onClick={() => setD({ ...d, [key]: d[key].filter((x) => x.id !== id) })} />
  );
  const company = (value: Partial<Shop['business']>) => setD({ ...d, business: { ...d.business, ...value } });
  const tax = (name: string, rate: number) => ({ id: newId(), name, rate, number: '', onShipping: true });
  const [params, setParams] = useSearchParams();
  const asked = params.get('onglet') ?? '';
  const tab: Tab = Object.hasOwn(TABS, asked) ? (asked as Tab) : 'general';
  return (
    <>
      <div className="tabs page-tabs" role="tablist">
        {(Object.keys(TABS) as Tab[]).map((t) => <button key={t} type="button" role="tab" id={`tab-${t}`} aria-controls={`panel-${t}`} aria-selected={t === tab} onClick={() => setParams({ onglet: t }, { replace: true })}>{tr(TABS[t])}</button>)}
      </div>
      <Panel id="general" tab={tab}>
        <fieldset className="plain" disabled={!canEdit}>
          <section className="card">
            <h2>{tr('Général')}</h2>
            <SelectField label={tr('Devise')} value={d.currency} options={CURRENCIES.map((c) => ({ value: c, label: c }))} onChange={(currency) => setD({ ...d, currency: currency as Shop['currency'] })} />
            <TextField label={tr('Courriel avisé des commandes')} type="email" value={d.notifyEmail} onChange={(notifyEmail) => setD({ ...d, notifyEmail })} />
            <TextField label={tr('Conditions de vente et de retour (adresse)')} help={tr('Une page du site, par exemple /conditions. La personne devra l’accepter avant de commander. Vide : aucune case à cocher.')} maxLength={500} value={d.termsUrl} onChange={(termsUrl) => setD({ ...d, termsUrl })} />
            <TextField label={tr('Politique de confidentialité (adresse)')} maxLength={500} value={d.privacyUrl} onChange={(privacyUrl) => setD({ ...d, privacyUrl })} />
          </section>
        </fieldset>
      </Panel>
      <Panel id="facturation" tab={tab}>
        <fieldset className="plain" disabled={!canEdit}>
          <section className="card">
            <h2>{tr('Entreprise')}</h2>
            <p className="hint">{tr('Imprimée sur les factures et les rapports de vente. Les numéros de taxes se saisissent dans l’onglet Taxes.')}</p>
            <TextField label={tr('Nom de l’entreprise')} help={tr('Vide : le nom du site.')} maxLength={200} value={d.business.name} onChange={(name) => company({ name })} />
            <TextArea label={tr('Adresse postale')} value={d.business.address} onChange={(address) => company({ address })} />
            <div className="two">
              <TextField label={tr('Téléphone')} type="tel" value={d.business.phone} onChange={(phone) => company({ phone })} />
              <TextField label={tr('Courriel')} type="email" value={d.business.email} onChange={(email) => company({ email })} />
              <TextField label={tr('Site web')} value={d.business.website} onChange={(website) => company({ website })} />
              <TextField label={tr('Numéro d’entreprise')} value={d.business.registration} onChange={(registration) => company({ registration })} />
            </div>
            <ImageInput label={tr('Logo')} help={tr('Une image de la médiathèque.')} value={d.business.logo} onChange={(logo) => company({ logo })} />
            <TextArea label={tr('Note au bas de la facture')} value={d.business.note} onChange={(note) => company({ note })} />
          </section>
        </fieldset>
      </Panel>
      <Panel id="catalogue" tab={tab}>
        <fieldset className="plain" disabled={!canEdit}>
          <section className="card">
            <h2>{tr('Page de la boutique')}</h2>
            <p className="hint">{tr('Une page publiée à l’adresse « boutique » remplace le catalogue : ce titre et ce message ne s’y appliquent pas.')}</p>
            <TextField label={tr('Titre de la page')} maxLength={120} value={d.title} placeholder={tr('Boutique')} onChange={(title) => setD({ ...d, title })} />
            <TextArea label={tr('Message')} help={tr('Affiché sous le titre. Vide : aucun message.')} value={d.message} onChange={(message) => setD({ ...d, message })} />
          </section>
          {second && (
            <Translation d={d} lang={second} onChange={setD}>
              {(own, set) => (
                <>
                  <TextField label={tr('Titre de la page')} maxLength={120} value={own.title} placeholder={d.title} onChange={(title) => set({ title })} />
                  <TextArea label={tr('Message')} value={own.message} onChange={(message) => set({ message })} />
                </>
              )}
            </Translation>
          )}
          <section className="card">
            <h2>{tr('Affichage du catalogue')}</h2>
            <p className="hint">{tr('S’applique à l’adresse /boutique. Le bloc « Produits » a ses propres réglages.')}</p>
            <LayoutPicker value={d.layout} columns={d.columns} onChange={(layout) => setD({ ...d, layout })} />
            {d.layout === 'grid' && (
              <div className="field">
                <span className="field-label">{tr('Colonnes')}</span>
                <div className="segmented columns-picker" role="group" aria-label={tr('Colonnes')}>
                  {[1, 2, 3, 4, 5, 6].map((n) => <button key={n} type="button" aria-pressed={d.columns === n} onClick={() => setD({ ...d, columns: n })}>{n}</button>)}
                </div>
              </div>
            )}
            <NumberField label={tr('Produits par page')} min={1} max={100} value={d.perPage} onChange={(perPage) => setD({ ...d, perPage })} />
            <Toggle label={tr('Les visiteurs peuvent changer la présentation et le nombre par page')} checked={d.visitorChoice} onChange={(visitorChoice) => setD({ ...d, visitorChoice })} />
          </section>
        </fieldset>
      </Panel>
      <Panel id="livraison" tab={tab}>
        <fieldset className="plain" disabled={!canEdit}>
        <section className="card">
          <h2>{tr('Livraison')}</h2>
          <p className="hint">{tr('Le client choisit un mode. Un ramassage n’exige aucune adresse. Il en faut au moins un pour vendre un article à livrer ou à ramasser.')}</p>
          {d.shippingMethods.map((m) => (
            <fieldset key={m.id} className="item">
              <legend>{m.label || tr('Mode de livraison')}</legend>
              <div className="two">
                <TextField label={tr('Nom')} value={m.label} onChange={(label) => patch('shippingMethods', m.id, { label })} />
                <MoneyField label={tr('Frais')} value={m.price} onChange={(price) => patch('shippingMethods', m.id, { price })} />
              </div>
              <div className="row spread">
                <Toggle label={tr('Adresse demandée')} checked={m.needsAddress} onChange={(needsAddress) => patch('shippingMethods', m.id, { needsAddress })} />
                {drop('shippingMethods', m.id, m.label)}
              </div>
            </fieldset>
          ))}
          <div className="row">
            <Button icon={<Plus size={14} />} onClick={() => setD({ ...d, shippingMethods: [...d.shippingMethods, { id: newId(), label: tr('Poste'), price: 0, needsAddress: true }] })}>{tr('Livraison')}</Button>
            <Button icon={<Plus size={14} />} onClick={() => setD({ ...d, shippingMethods: [...d.shippingMethods, { id: newId(), label: tr('Ramassage'), price: 0, needsAddress: false }] })}>{tr('Ramassage')}</Button>
          </div>
          <MoneyField label={tr('Livraison gratuite à partir de')} value={d.freeShippingFrom} help={tr('0 : jamais gratuite.')} onChange={(freeShippingFrom) => setD({ ...d, freeShippingFrom })} />
        </section>
          {second && d.shippingMethods.length > 0 && (
            <Translation d={d} lang={second} onChange={setD}>
              {(own, set) => d.shippingMethods.map((m) => <TextField key={m.id} label={m.label} value={own.shipping[m.id] ?? ''} placeholder={m.label} onChange={(v) => set({ shipping: { ...own.shipping, [m.id]: v } })} />)}
            </Translation>
          )}
        </fieldset>
      </Panel>
      <Panel id="taxes" tab={tab}>
        <fieldset className="plain" disabled={!canEdit}>
        <section className="card">
          <h2>{tr('Taxes')}</h2>
          <p className="hint">{tr('Ajoutées au prix des articles taxables et détaillées sur la commande. Aucune taxe si vous n’êtes pas inscrit.')}</p>
          {d.taxes.map((t) => (
            <fieldset key={t.id} className="item">
              <legend>{t.name || tr('Taxe')}</legend>
              <div className="two">
                <TextField label={tr('Nom')} value={t.name} onChange={(name) => patch('taxes', t.id, { name })} />
                <TextField label={tr('Taux (%)')} type="number" min={0} max={100} step="0.001" value={String(t.rate)} onChange={(v) => patch('taxes', t.id, { rate: Number(v) })} />
                <TextField label={tr('Numéro d’inscription')} value={t.number} onChange={(number) => patch('taxes', t.id, { number })} />
              </div>
              <div className="row spread">
                <Toggle label={tr('S’applique à la livraison')} checked={t.onShipping} onChange={(onShipping) => patch('taxes', t.id, { onShipping })} />
                {drop('taxes', t.id, t.name)}
              </div>
            </fieldset>
          ))}
          <div className="row">
            {d.taxes.length < 5 && <Button icon={<Plus size={14} />} onClick={() => setD({ ...d, taxes: [...d.taxes, tax(tr('Taxe'), 0)] })}>{tr('Ajouter une taxe')}</Button>}
            {!d.taxes.length && <Button onClick={() => setD({ ...d, taxes: [tax('TPS', 5), tax('TVQ', 9.975)] })}>{tr('TPS et TVQ (Québec)')}</Button>}
          </div>
        </section>
        </fieldset>
      </Panel>
      <Panel id="paiements" tab={tab}>
        {providers}
        <fieldset className="plain" disabled={!canEdit}>
        <section className="card">
          <h2>{tr('Paiement hors ligne')}</h2>
          <p className="hint">{tr('Virement Interac, paiement au ramassage… La commande reste en attente jusqu’à ce que vous la marquiez payée.')}</p>
          {d.offlineMethods.map((m) => (
            <fieldset key={m.id} className="item">
              <legend>{m.label || tr('Mode de paiement')}</legend>
              <TextField label={tr('Nom')} value={m.label} onChange={(label) => patch('offlineMethods', m.id, { label })} />
              <TextArea label={tr('Instructions')} value={m.instructions} onChange={(instructions) => patch('offlineMethods', m.id, { instructions })} />
              {drop('offlineMethods', m.id, m.label)}
            </fieldset>
          ))}
          {d.offlineMethods.length < 6 && <Button icon={<Plus size={14} />} onClick={() => setD({ ...d, offlineMethods: [...d.offlineMethods, { id: newId(), label: tr('Virement Interac'), instructions: '' }] })}>{tr('Ajouter un mode')}</Button>}
        </section>
          {second && d.offlineMethods.length > 0 && (
            <Translation d={d} lang={second} onChange={setD}>
              {(own, set) => d.offlineMethods.map((m) => {
                const t = own.offline[m.id] ?? { label: '', instructions: '' };
                const change = (p: Partial<typeof t>) => set({ offline: { ...own.offline, [m.id]: { ...t, ...p } } });
                return (
                  <fieldset key={m.id} className="item">
                    <legend>{m.label}</legend>
                    <TextField label={tr('Nom')} value={t.label} placeholder={m.label} onChange={(label) => change({ label })} />
                    <TextArea label={tr('Instructions')} value={t.instructions} onChange={(instructions) => change({ instructions })} />
                  </fieldset>
                );
              })}
            </Translation>
          )}
        </fieldset>
      </Panel>
      {canEdit && <Button variant="primary" busy={save.isPending} onClick={() => submit()}>{tr('Enregistrer')}</Button>}
    </>
  );
}

function Providers({ pay }: { pay: PaySettings }) {
  const [stripe, setStripe] = useState({ secretKey: '', webhookSecret: '' });
  const [paypal, setPaypal] = useState({ clientId: pay.paypal.clientId, secret: '', webhookId: pay.paypal.webhookId, sandbox: pay.paypal.sandbox });
  const [square, setSquare] = useState({ accessToken: '', signatureKey: '', locationId: pay.square.locationId, sandbox: pay.square.sandbox });
  const saveSquare = useAction((v: typeof square) => api.put<PaySettings>('/api/shop/pay/square', v), 'shop');
  const saveStripe = useAction((v: typeof stripe) => api.put('/api/shop/pay/stripe', v), 'shop');
  const savePaypal = useAction((v: typeof paypal) => api.put('/api/shop/pay/paypal', v), 'shop');
  const remove = useAction((name: string) => api.del(`/api/shop/pay/${name}`), 'shop');
  const forget = async (name: 'stripe' | 'paypal' | 'square', label: string) => {
    if (await confirmAction({ title: tr('Retirer {label}', { label }), text: tr('Les clés seront effacées et ce mode de paiement ne sera plus offert.'), action: tr('Retirer'), danger: true })) remove.mutate(name, { onSuccess: () => toast(tr('Clés effacées')), onError: showError });
  };
  const hook = (name: string) => `${pay.publicUrl || 'https://votre-site'}/boutique/webhook/${name}`;
  return (
    <>
      {!pay.publicUrl && <p className="hint" role="alert">{tr('Les paiements en ligne restent désactivés tant que l’adresse publique du site n’est pas indiquée dans « Réglages ».')}</p>}
      <section className="card">
        <h2>Stripe {pay.stripe.configured && <span className={pay.stripe.test ? 'tag tag-warn' : 'tag tag-ok'}>{pay.stripe.test ? tr('Mode essai') : tr('Mode réel')}</span>}</h2>
        <p>{tr('Webhook à créer chez Stripe : {url} (événements checkout.session.completed, async_payment_succeeded et async_payment_failed).', { url: hook('stripe') })}</p>
        <TextField label={tr('Clé secrète')} type="password" autoComplete="off" value={stripe.secretKey} placeholder={pay.stripe.configured ? tr('Enregistrée : laisser vide pour la garder') : 'sk_…'} onChange={(secretKey) => setStripe({ ...stripe, secretKey })} />
        <TextField label={tr('Secret de signature du webhook')} type="password" autoComplete="off" value={stripe.webhookSecret} placeholder={pay.stripe.webhook ? tr('Enregistrée : laisser vide pour la garder') : 'whsec_…'} onChange={(webhookSecret) => setStripe({ ...stripe, webhookSecret })} />
        <div className="row">
          <Button variant="primary" busy={saveStripe.isPending} onClick={() => saveStripe.mutate(stripe, { onSuccess: () => { setStripe({ secretKey: '', webhookSecret: '' }); toast(tr('Réglages enregistrés')); }, onError: showError })}>{tr('Enregistrer')}</Button>
          {pay.stripe.configured && <Button onClick={() => void forget('stripe', 'Stripe')}>{tr('Retirer')}</Button>}
        </div>
      </section>
      <section className="card">
        <h2>PayPal {pay.paypal.configured && <span className={pay.paypal.sandbox ? 'tag tag-warn' : 'tag tag-ok'}>{pay.paypal.sandbox ? tr('Mode essai') : tr('Mode réel')}</span>}</h2>
        <p>{tr('Webhook à créer chez PayPal : {url} (événements CHECKOUT.ORDER.APPROVED et PAYMENT.CAPTURE.COMPLETED).', { url: hook('paypal') })}</p>
        <TextField label={tr('Identifiant client (Client ID)')} autoComplete="off" value={paypal.clientId} onChange={(clientId) => setPaypal({ ...paypal, clientId })} />
        <TextField label={tr('Secret')} type="password" autoComplete="off" value={paypal.secret} placeholder={pay.paypal.configured ? tr('Enregistrée : laisser vide pour la garder') : ''} onChange={(secret) => setPaypal({ ...paypal, secret })} />
        <TextField label={tr('Identifiant du webhook')} autoComplete="off" value={paypal.webhookId} onChange={(webhookId) => setPaypal({ ...paypal, webhookId })} />
        <Toggle label={tr('Bac à sable (essais, sans argent réel)')} checked={paypal.sandbox} onChange={(sandbox) => setPaypal({ ...paypal, sandbox })} />
        <div className="row">
          <Button variant="primary" busy={savePaypal.isPending} onClick={() => savePaypal.mutate(paypal, { onSuccess: () => { setPaypal((p) => ({ ...p, secret: '' })); toast(tr('Réglages enregistrés')); }, onError: showError })}>{tr('Enregistrer')}</Button>
          {pay.paypal.configured && <Button onClick={() => void forget('paypal', 'PayPal')}>{tr('Retirer')}</Button>}
        </div>
      </section>
      <section className="card">
        <h2>Square {pay.square.configured && <span className={pay.square.sandbox ? 'tag tag-warn' : 'tag tag-ok'}>{pay.square.sandbox ? tr('Mode essai') : tr('Mode réel')}</span>}</h2>
        <p>{tr('Webhook à créer chez Square : {url} (événement payment.updated).', { url: hook('square') })}</p>
        <TextField label={tr('Jeton d’accès')} type="password" autoComplete="off" value={square.accessToken} placeholder={pay.square.configured ? tr('Enregistrée : laisser vide pour la garder') : ''} onChange={(accessToken) => setSquare({ ...square, accessToken })} />
        <TextField label={tr('Clé de signature du webhook')} type="password" autoComplete="off" value={square.signatureKey} placeholder={pay.square.webhook ? tr('Enregistrée : laisser vide pour la garder') : ''} onChange={(signatureKey) => setSquare({ ...square, signatureKey })} />
        <TextField label={tr('Identifiant de l’emplacement')} help={tr('Laisser vide pour l’emplacement principal.')} autoComplete="off" value={square.locationId} onChange={(locationId) => setSquare({ ...square, locationId })} />
        <Toggle label={tr('Bac à sable (essais, sans argent réel)')} checked={square.sandbox} onChange={(sandbox) => setSquare({ ...square, sandbox })} />
        <div className="row">
          <Button variant="primary" busy={saveSquare.isPending} onClick={() => saveSquare.mutate(square, { onSuccess: (saved) => { setSquare((q) => ({ ...q, accessToken: '', signatureKey: '', locationId: saved.square.locationId })); toast(tr('Réglages enregistrés')); }, onError: showError })}>{tr('Enregistrer')}</Button>
          {pay.square.configured && <Button onClick={() => void forget('square', 'Square')}>{tr('Retirer')}</Button>}
        </div>
      </section>
    </>
  );
}

export function ShopSettingsPage() {
  const settings = useApi<Shop>('shop/settings');
  const manager = useCan('boutique');
  const pay = useApi<PaySettings>('shop/pay', manager);
  return (
    <>
      <PageHead title={tr('Réglages de la boutique')} />
      <ProNotice feature="shop" />
      <Loader query={settings}>{() => <Settings settings={settings.data!} providers={manager && <Loader query={pay}>{() => <Providers pay={pay.data!} />}</Loader>} />}</Loader>
    </>
  );
}
