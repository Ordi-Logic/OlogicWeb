import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import { zHref, zImage } from '@ologic/shared';
import { defineBlock } from '../types';
import { Placeholder } from '../util';
import { parseVideo } from './parse';

export const video = defineBlock({
  type: 'video',
  label: 'Vidéo',
  icon: 'Video',
  description: 'YouTube, Vimeo ou fichier MP4/WebM',
  schema: z.object({
    url: zHref.default(''),
    title: z.string().max(200).default(''),
    poster: zImage.default(''),
    ratio: z.enum(['16/9', '4/3', '1/1', '9/16']).default('16/9'),
    caption: z.string().max(500).default(''),
  }),
  defaults: { url: '', title: '', poster: '', ratio: '16/9', caption: '' },
  defaultSpan: 6,
  fields: [
    { key: 'url', label: 'Adresse de la vidéo', kind: 'text', help: "YouTube, Vimeo, ou adresse https d'un fichier MP4 ou WebM." },
    { key: 'title', label: 'Titre de la vidéo', kind: 'text', help: "Décrit la vidéo aux personnes qui utilisent un lecteur d'écran." },
    { key: 'poster', label: "Image d'aperçu", kind: 'image' },
    { key: 'ratio', label: 'Proportions', kind: 'select', options: ['16/9', '4/3', '1/1', '9/16'].map((v) => ({ value: v, label: v.replace('/', ':') })) },
    { key: 'caption', label: 'Légende', kind: 'text' },
  ],
  bindable: [
    { key: 'url', label: 'Adresse de la vidéo', kind: 'link' },
    { key: 'title', label: 'Titre de la vidéo', kind: 'text' },
    { key: 'poster', label: "Image d'aperçu", kind: 'image' },
  ],
  render: ({ props, ctx }) => {
    const t = createT(ctx.lang);
    const source = parseVideo(props.url);
    if (!source) return <Placeholder ctx={ctx} text={props.url ? msg('Adresse de vidéo non reconnue') : msg("Indiquez l'adresse de la vidéo dans le panneau Contenu")} />;
    const title = props.title || t('Vidéo');
    // Une vidéo verticale est limitée en largeur pour tenir à l'écran.
    const style = { aspectRatio: props.ratio, maxWidth: props.ratio === '9/16' ? 360 : undefined };
    return (
      <figure className="ol-video">
        <div className="ol-video-frame" style={style}>
          {source.kind === 'file' ? (
            <video controls preload="none" playsInline src={source.src} poster={props.poster || undefined} aria-label={title} />
          ) : (
            <a className="ol-video-play" href={source.page} data-embed={source.embed} data-title={title}>
              {props.poster && <img src={props.poster} alt="" loading="lazy" />}
              <span className="ol-video-button">{t('Lire')}<span className="ol-skip">{t(' : {title} ({provider})', { title, provider: source.provider })}</span></span>
            </a>
          )}
        </div>
        {props.caption && <figcaption>{props.caption}</figcaption>}
      </figure>
    );
  },
});
