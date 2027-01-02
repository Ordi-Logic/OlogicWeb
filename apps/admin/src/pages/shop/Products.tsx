import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { LANG_NAMES, newId, priceRange, stockKey, type FileRequest, type Lang, type Product, type ProductVariant } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../../api';
import { Button, confirmAction, Empty, Loader, moveItem, PageHead, Section, SelectField, showError, TextArea, TextField, toast, Toggle } from '../../ui';
import { FieldList, FieldTranslations, nameFields } from '../../components/FormFields';
import { ImageInput } from '../../components/MediaPicker';
import { useSecondLang } from '../../components/Translations';
import { saveFailed, useDraft, useUnsaved } from '../../components/Unsaved';
import { ProNotice, useLocked } from '../../components/ProNotice';
import { tr } from '../../i18n';
import { MoneyField, useMoney } from './common';
import { ShopSetup } from './Setup';

type Stock = Record<string, number>;

export function Products() {
  const list = useApi<Product[]>('products');
  const stock = useApi<Stock>('shop/stock');
  const canEdit = useCan('boutique');
  const locked = useLocked('shop');
  const money = useMoney();
  const navigate = useNavigate();
  const create = useAction(() => api.post<Product>('/api/products', { name: tr('Nouveau produit') }), 'products');
  const remove = useAction((id: string) => api.del(`/api/products/${id}`), 'products');
  const summary = (p: Product) => {
    if (p.kind === 'don') return [tr('Don'), p.category].filter(Boolean).join(' · ');
    const { from, varies } = priceRange(p);
    const ids = p.variants.length ? p.variants.filter((v) => v.trackStock).map((v) => v.id) : p.trackStock ? [''] : [];
    const left = ids.reduce((n, id) => n + (stock.data?.[stockKey(p._id, id)] ?? 0), 0);
    return [varies ? tr('À partir de {price}', { price: money(from) }) : money(from), p.category, ids.length > 0 && tr('En stock : {n}', { n: left })].filter(Boolean).join(' · ');
  };
  return (
    <>
      <PageHead title={tr('Produits')} intro={tr('La boutique est à l’adresse /boutique; le bloc « Produits » les affiche aussi dans une page.')}>
        <a className="btn" href="/boutique" target="_blank" rel="noreferrer">{tr('Voir la boutique')} <ExternalLink size={14} /></a>
        {canEdit && <Button variant="primary" icon={<Plus size={16} />} busy={create.isPending} disabled={locked} onClick={() => create.mutate(undefined, { onSuccess: (p) => navigate(`/boutique/produits/${p._id}`), onError: showError })}>{tr('Nouveau produit')}</Button>}
      </PageHead>
      <ProNotice feature="shop" />
      <ShopSetup always />
      <Loader query={list}>
        {() => list.data!.length ? (
          <ul className="list">
            {list.data!.map((p) => (
              <li key={p._id}>
                <span><Link to={`/boutique/produits/${p._id}`}>{p.name}</Link> <small>{summary(p)}</small>{p.status === 'draft' && <span className="tag">{tr('Brouillon')}</span>}</span>
                {canEdit && <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {name}', { name: p.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: p.name }), text: tr('Le produit sera supprimé définitivement. Les commandes déjà passées ne changent pas.'), action: tr('Supprimer'), danger: true })) remove.mutate(p._id, { onError: showError }); }} />}
              </li>
            ))}
          </ul>
        ) : <Empty>{tr('Aucun produit.')}</Empty>}
      </Loader>
    </>
  );
}

function Translation({ product, lang, onChange }: { product: Product; lang: Lang; onChange: (translations: Product['translations']) => void }) {
  const own = product.translations?.[lang] ?? { name: '', description: '', category: '', variants: {}, fields: {}, files: {} };
  const set = (patch: Partial<typeof own>) => onChange({ ...product.translations, [lang]: { ...own, ...patch } });
  return (
    <Section title={tr('Version : {lang}', { lang: LANG_NAMES[lang] })} defaultOpen={Boolean(own.name || own.description)}>
      <TextField label={tr('Nom')} value={own.name} placeholder={product.name} onChange={(name) => set({ name })} />
      <TextArea label={tr('Description')} rows={5} value={own.description} onChange={(description) => set({ description })} />
      {product.category && <TextField label={tr('Catégorie')} value={own.category} placeholder={product.category} onChange={(category) => set({ category })} />}
      {product.variants.map((v) => <TextField key={v.id} label={tr('Variante « {name} »', { name: v.name })} value={own.variants[v.id] ?? ''} placeholder={v.name} onChange={(name) => set({ variants: { ...own.variants, [v.id]: name } })} />)}
      <FieldTranslations fields={product.fields} texts={own.fields} onChange={(fields) => set({ fields })} />
      {product.fileRequests.map((f) => <TextField key={f.id} label={tr('Fichier « {name} »', { name: f.label })} value={own.files[f.id]?.label ?? ''} placeholder={f.label} onChange={(label) => set({ files: { ...own.files, [f.id]: { help: own.files[f.id]?.help ?? '', label } } })} />)}
    </Section>
  );
}

function ProductForm({ product, stock }: { product: Product; stock: Stock }) {
  const { d, setD, dirty, rev, saved, reload } = useDraft(product);
  const canEdit = useCan('boutique');
  const second = useSecondLang();
  const save = useAction((p: Product) => api.put<Product>(`/api/products/${p._id}`, p), 'products');
  const saveStock = useAction(async (list: { variantId: string; quantity: number }[]) => {
    for (const s of list) await api.put('/api/shop/stock', { productId: product._id, ...s });
  }, 'shop');
  // Seules les quantités saisies sont envoyées : une commande peut avoir changé les autres entre-temps.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const changed = Object.entries(typed).filter(([, v]) => v !== '');
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending) return;
    // Une case de montant laissée à zéro n'est pas un montant proposé.
    save.mutate({ ...d, donation: { ...donation, amounts: donation.amounts.filter((a) => a > 0) }, fields: nameFields(d.fields), updatedAt }, {
      onSuccess: (p) => {
        saved(p, d);
        const quantities = changed
          .filter(([variantId]) => (p.variants.length ? p.variants.some((v) => v.id === variantId) : variantId === ''))
          .map(([variantId, v]) => ({ variantId, quantity: Number(v) }));
        saveStock.mutate(quantities, { onSuccess: () => { setTyped({}); toast(tr('Produit enregistré')); }, onError: showError });
      },
      onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Product>(`/api/products/${product._id}`))),
    });
  };
  useUnsaved(dirty || changed.length > 0, () => submit());
  const isDonation = d.kind === 'don';
  // Les produits enregistrés avant les dons n'ont pas ces réglages.
  const donation = d.donation ?? { amounts: [], min: 100 };
  const setDonation = (patch: Partial<Product['donation']>) => setD({ ...d, donation: { ...donation, ...patch } });
  const variant = (id: string, patch: Partial<ProductVariant>) => setD({ ...d, variants: d.variants.map((v) => (v.id === id ? { ...v, ...patch } : v)) });
  const request = (id: string, patch: Partial<FileRequest>) => setD({ ...d, fileRequests: d.fileRequests.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const quantity = (variantId: string) => (
    <TextField label={tr('Quantité en stock')} type="number" min={0} value={typed[variantId] ?? String(stock[stockKey(d._id, variantId)] ?? 0)} onChange={(v) => setTyped({ ...typed, [variantId]: v.replace(/\D/g, '') })} />
  );
  return (
    <>
      <PageHead title={d.name || tr('Produit')}>
        {product.status === 'published' && <a className="btn" href={`/boutique/produit/${product.slug}`} target="_blank" rel="noreferrer">{tr('Voir')} <ExternalLink size={14} /></a>}
        {canEdit && <Button variant="primary" busy={save.isPending || saveStock.isPending} onClick={() => submit()}>{tr('Enregistrer')}</Button>}
      </PageHead>
      <ProNotice feature="shop" />
      <fieldset key={rev} className="plain split" disabled={!canEdit}>
        <div>
          <Section title={tr('Général|produit')} defaultOpen>
            <TextField label={tr('Nom')} value={d.name} onChange={(name) => setD({ ...d, name })} />
            <TextArea label={tr('Description')} rows={6} value={d.description} onChange={(description) => setD({ ...d, description })} />
          </Section>

          <Section title={tr('Images')} defaultOpen={d.images.length > 0}>
          {d.images.map((src, i) => (
            <fieldset key={i} className="item">
              <ImageInput label={i ? tr('Image {n}', { n: i + 1 }) : tr('Image principale')} value={src} onChange={(url) => setD({ ...d, images: d.images.map((x, n) => (n === i ? url : x)) })} />
              <div className="row">
                <Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={tr('Monter')} onClick={() => setD({ ...d, images: moveItem(d.images, i, -1) })} />
                <Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={tr('Descendre')} onClick={() => setD({ ...d, images: moveItem(d.images, i, 1) })} />
                <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer l\'image')} onClick={() => setD({ ...d, images: d.images.filter((_, n) => n !== i) })} />
              </div>
            </fieldset>
          ))}
          {d.images.length < 12 && <Button icon={<Plus size={14} />} onClick={() => setD({ ...d, images: [...d.images, ''] })}>{tr('Ajouter une image')}</Button>}
          </Section>

          {isDonation ? (
          <Section key="don" title={tr('Montants du don')} defaultOpen>
            <p className="hint">{tr('La personne choisit un montant proposé ou en saisit un autre. Un don n’a ni taxes ni livraison, et les codes promo ne s’y appliquent pas.')}</p>
            {donation.amounts.map((cents, i) => (
              <div className="row" key={`${i}-${donation.amounts.length}`}>
                <MoneyField label={tr('Montant proposé {n}', { n: i + 1 })} value={cents} onChange={(value) => setDonation({ amounts: donation.amounts.map((a, n) => (n === i ? value : a)) })} />
                <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer le montant {n}', { n: i + 1 })} onClick={() => setDonation({ amounts: donation.amounts.filter((_, n) => n !== i) })} />
              </div>
            ))}
            {donation.amounts.length < 6 && <Button icon={<Plus size={14} />} onClick={() => setDonation({ amounts: [...donation.amounts, 0] })}>{tr('Ajouter un montant')}</Button>}
            <MoneyField label={tr('Montant minimum')} value={donation.min} onChange={(min) => setDonation({ min })} />
          </Section>
          ) : (
          <Section key="variantes" title={tr('Variantes')} defaultOpen={d.variants.length > 0}>
          <p className="hint">{tr('Tailles, couleurs, formats : chacune a son prix et son stock. Sans variante, le prix du produit s’applique.')}</p>
          {d.variants.map((v, i) => (
            <fieldset key={v.id} className="item">
              <legend>{v.name || tr('Nouvelle variante')}</legend>
              <div className="two">
                <TextField label={tr('Nom')} value={v.name} onChange={(name) => variant(v.id, { name })} />
                <MoneyField label={tr('Prix')} value={v.price} onChange={(price) => variant(v.id, { price })} />
                <MoneyField label={tr('Coûtant')} value={v.cost ?? 0} onChange={(cost) => variant(v.id, { cost })} />
                <TextField label={tr('Code (SKU)')} value={v.sku} onChange={(sku) => variant(v.id, { sku })} />
                {v.trackStock && quantity(v.id)}
              </div>
              <div className="row spread">
                <Toggle label={tr('Suivre le stock')} checked={v.trackStock} onChange={(trackStock) => variant(v.id, { trackStock })} />
                <div className="row">
                  <Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={tr('Monter {label}', { label: v.name })} onClick={() => setD({ ...d, variants: moveItem(d.variants, i, -1) })} />
                  <Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={tr('Descendre {label}', { label: v.name })} onClick={() => setD({ ...d, variants: moveItem(d.variants, i, 1) })} />
                  <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {label}', { label: v.name })} onClick={() => setD({ ...d, variants: d.variants.filter((x) => x.id !== v.id) })} />
                </div>
              </div>
            </fieldset>
          ))}
          <Button icon={<Plus size={14} />} onClick={() => setD({ ...d, variants: [...d.variants, { id: newId(), name: tr('Variante'), price: d.price, cost: d.cost ?? 0, sku: '', trackStock: false }] })}>{tr('Ajouter une variante')}</Button>
          </Section>
          )}

          <Section title={tr('Personnalisation')} defaultOpen={d.fields.length > 0}>
          <p className="hint">{tr('Questions posées au client quand il ajoute l’article au panier : texte à graver, couleur, date…')}</p>
          <FieldList fields={d.fields} onChange={(fields) => setD({ ...d, fields })} />
          </Section>

          <Section title={tr('Fichiers demandés au client')} defaultOpen={d.fileRequests.length > 0}>
          <p className="hint">{tr('Image ou PDF (logo à imprimer, photo à graver), 15 Mo au maximum. Seul le personnel peut les télécharger.')}</p>
          {d.fileRequests.map((f) => (
            <fieldset key={f.id} className="item">
              <legend>{f.label || tr('Fichier')}</legend>
              <div className="two">
                <TextField label={tr('Libellé')} value={f.label} onChange={(label) => request(f.id, { label })} />
                <TextField label={tr('Aide sous le champ')} value={f.help} onChange={(help) => request(f.id, { help })} />
              </div>
              <div className="row spread">
                <Toggle label={tr('Obligatoire')} checked={f.required} onChange={(required) => request(f.id, { required })} />
                <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {label}', { label: f.label })} onClick={() => setD({ ...d, fileRequests: d.fileRequests.filter((x) => x.id !== f.id) })} />
              </div>
            </fieldset>
          ))}
          {d.fileRequests.length < 5 && <Button icon={<Plus size={14} />} onClick={() => setD({ ...d, fileRequests: [...d.fileRequests, { id: newId(), label: tr('Votre fichier'), required: false, help: '' }] })}>{tr('Demander un fichier')}</Button>}
          </Section>

          {second && <Translation product={d} lang={second} onChange={(translations) => setD({ ...d, translations })} />}
        </div>
        <div>
          <SelectField label={tr('Type')} value={d.kind ?? 'article'} options={[{ value: 'article', label: tr('Article') }, { value: 'don', label: tr('Don (montant libre)') }]} onChange={(kind) => setD({ ...d, kind: kind as Product['kind'] })} />
          <SelectField label={tr('Statut')} value={d.status} options={[{ value: 'draft', label: tr('Brouillon') }, { value: 'published', label: tr('En vente') }]} onChange={(status) => setD({ ...d, status: status as Product['status'] })} />
          {!isDonation && (
            <>
              {!d.variants.length && <MoneyField label={tr('Prix')} value={d.price} onChange={(price) => setD({ ...d, price })} />}
              {!d.variants.length && <MoneyField label={tr('Coûtant')} help={tr('Sert au calcul du profit; jamais montré aux clients. 0 : non saisi.')} value={d.cost ?? 0} onChange={(cost) => setD({ ...d, cost })} />}
              {!d.variants.length && <Toggle label={tr('Suivre le stock')} checked={d.trackStock} onChange={(trackStock) => setD({ ...d, trackStock })} />}
              {!d.variants.length && d.trackStock && quantity('')}
              <Toggle label={tr('Taxable')} checked={d.taxable} onChange={(taxable) => setD({ ...d, taxable })} />
              <Toggle label={tr('À livrer ou à ramasser')} checked={d.shippable} onChange={(shippable) => setD({ ...d, shippable })} />
              <Toggle label={tr('Suivre la remise (billets, ramassage)')} checked={d.handout} onChange={(handout) => setD({ ...d, handout })} />
            </>
          )}
          <TextField label={tr('Catégorie')} value={d.category} onChange={(category) => setD({ ...d, category })} />
          <TextField label={tr('Adresse')} value={d.slug} help={`/boutique/produit/${d.slug}`} onChange={(slug) => setD({ ...d, slug })} />
        </div>
      </fieldset>
    </>
  );
}

export function ProductEditor() {
  const { id } = useParams();
  const product = useApi<Product>(`products/${id}`);
  const stock = useApi<Stock>('shop/stock');
  return <Loader query={product}>{() => <Loader query={stock}>{() => <ProductForm key={id} product={product.data!} stock={stock.data!} />}</Loader>}</Loader>;
}
