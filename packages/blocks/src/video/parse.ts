export type VideoSource = { kind: 'embed'; page: string; embed: string; provider: 'YouTube' | 'Vimeo' } | { kind: 'file'; src: string };

/** Reconnaît une adresse de vidéo. Seuls les lecteurs autorisés par la politique de sécurité sont produits. */
export function parseVideo(value: string): VideoSource | null {
  let url: URL;
  try {
    url = new URL(value, 'https://site.invalid');
  } catch {
    return null;
  }
  // Une page http bloquerait un fichier http sous https : seuls https et les chemins du site sont lus.
  if (/\.(mp4|webm)$/i.test(url.pathname)) return url.protocol === 'https:' ? { kind: 'file', src: value } : null;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^(www\.|m\.)/, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id = host === 'youtu.be' ? parts[0] : parts[0] === 'watch' ? url.searchParams.get('v') : ['embed', 'shorts', 'live'].includes(parts[0]) ? parts[1] : null;
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    const t = url.searchParams.get('t') ?? url.searchParams.get('start') ?? '';
    const from = /^\d+s?$/.test(t) ? Number.parseInt(t, 10) : 0;
    return { kind: 'embed', provider: 'YouTube', page: `https://www.youtube.com/watch?v=${id}${from ? `&t=${from}` : ''}`, embed: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1${from ? `&start=${from}` : ''}` };
  }

  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const at = parts.findIndex((p) => /^\d+$/.test(p));
    if (at < 0) return null;
    const id = parts[at];
    // Les vidéos non répertoriées portent un code, dans le chemin ou le paramètre h.
    const code = [parts[at + 1], url.searchParams.get('h')].find((c) => c && /^[0-9a-f]+$/i.test(c));
    return { kind: 'embed', provider: 'Vimeo', page: `https://vimeo.com/${id}${code ? `/${code}` : ''}`, embed: `https://player.vimeo.com/video/${id}?autoplay=1&dnt=1${code ? `&h=${code}` : ''}` };
  }
  return null;
}
