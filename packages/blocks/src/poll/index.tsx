import { createT, isChoice, msg, pollOpen, type FormField, type Poll, type PollState, type PollTally } from '@ologic/shared';
import { z } from 'zod';
import { Field } from '../form';
import { defineBlock, type RenderContext } from '../types';
import { localHref, Placeholder } from '../util';

function Results({ poll, tally, ctx }: { poll: Poll; tally: PollTally; ctx: RenderContext }) {
  const t = createT(ctx.lang);
  return (
    <div className="ol-poll-results">
      {poll.fields.filter(isChoice).map((f: FormField) => (
        <section key={f.id}>
          <h3>{f.label}</h3>
          <ul>
            {f.options.map((o, i) => {
              const count = tally.counts[f.name]?.[i] ?? 0;
              // Part des personnes ayant répondu : à choix multiples, le total dépasse 100 %.
              const percent = tally.answered[f.name] ? Math.round((count / tally.answered[f.name]) * 100) : 0;
              return (
                <li key={o}>
                  <span className="ol-poll-label"><span>{f.optionLabels?.[i] ?? o}</span><span>{percent} % ({count})</span></span>
                  <span className="ol-poll-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p>{t('Nombre de votes : {n}', { n: tally.total })}</p>
    </div>
  );
}

/** Le sondage tel que la personne courante le voit : questions, invitation à se connecter ou résultats. Sert aussi à sa page. */
export function PollView({ poll, ctx, blockId }: { poll: Poll; ctx: RenderContext; blockId: string }) {
  const t = createT(ctx.lang);
  const { voted, results }: PollState = ctx.pollStates?.[poll._id] ?? { voted: false, results: null };
  const open = pollOpen(poll, ctx.today);
  const visitor = ctx.mode === 'public' && !ctx.viewer;
  const action = localHref(ctx, `/sondages/${poll._id}`);
  const failed = ctx.formError === poll._id;
  const tally = results && <Results poll={poll} tally={results} ctx={ctx} />;
  if (voted || !open)
    return (
      <>
        <p className="ol-form-status" role="status" data-state={voted ? 'ok' : undefined}>{voted ? t("Merci d'avoir voté.") : t('Ce sondage est terminé.')}</p>
        {tally}
      </>
    );
  if (visitor && poll.access === 'members')
    return <p><a href={localHref(ctx, `/espace-membre/connexion?suite=${encodeURIComponent(ctx.path)}`)}>{t('Connectez-vous pour voter.')}</a></p>;
  return (
    <form className="ol-form" method="post" action={action} data-captcha={visitor ? `${action}/captcha` : undefined}>
      <input type="hidden" name="_page" value={ctx.path} />
      <div className="ol-hp" aria-hidden="true"><label>{t('Ne pas remplir')} <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
      {poll.fields.map((f) => <Field t={t} key={f.id} f={f} id={`${blockId}-${f.name}`} />)}
      {visitor && <p className="ol-field ol-nojs">{t('Ce formulaire nécessite JavaScript.')}</p>}
      <p className="ol-form-status" role="status" data-state={failed ? 'error' : undefined}>{failed ? t("Le vote n'a pas été enregistré. Vérifiez vos réponses et réessayez.") : ''}</p>
      <button type="submit" className="ol-button ol-button-solid">{t('Voter')}</button>
    </form>
  );
}

export const poll = defineBlock({
  type: 'poll',
  label: 'Sondage',
  icon: 'Vote',
  description: 'Sondage créé dans la page Sondages, avec ses résultats',
  schema: z.object({ pollId: z.string().max(64).default(''), showTitle: z.boolean().default(true) }),
  defaults: { pollId: '', showTitle: true },
  defaultSpan: 6,
  fields: [
    { key: 'pollId', label: 'Sondage à afficher', kind: 'poll' },
    { key: 'showTitle', label: 'Afficher le titre et la description', kind: 'toggle' },
  ],
  render: ({ props, ctx, blockId }) => {
    const def = ctx.polls?.find((p) => p._id === props.pollId);
    if (!def) return <Placeholder ctx={ctx} text={msg('Choisissez un sondage dans le panneau Contenu')} />;
    if (!def.fields.length) return <Placeholder ctx={ctx} text={msg('Ce sondage n’a pas encore de question')} />;
    return (
      <div className="ol-poll" id={`sondage-${def._id}`}>
        {props.showTitle && <h2>{def.name}</h2>}
        {props.showTitle && def.description && <p>{def.description}</p>}
        <PollView poll={def} ctx={ctx} blockId={blockId} />
      </div>
    );
  },
});
