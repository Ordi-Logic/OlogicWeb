export interface Position { lat: number; lon: number }

const NUMBER = /^-?\d+(\.\d+)?$/;

function position(lat: string | null | undefined, lon: string | null | undefined): Position | null {
  if (!lat || !lon || !NUMBER.test(lat) || !NUMBER.test(lon)) return null;
  const p = { lat: Number(lat), lon: Number(lon) };
  return Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? p : null;
}

/** Lit « latitude, longitude » ou une adresse openstreetmap.org. Aucun géocodage : rien n'est demandé à un service externe. */
export function parsePosition(value: string): Position | null {
  const text = value.trim();
  if (!/^https?:\/\//i.test(text)) {
    const [lat, lon, ...rest] = text.split(/\s*[,;]\s*/);
    return rest.length ? null : position(lat, lon);
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.hostname.replace(/^www\./, '') !== 'openstreetmap.org') return null;
  // Le marqueur désigne le lieu ; le fragment, seulement le centre de la vue.
  const [, lat, lon] = /(?:^#|&)map=\d+\/([^/&]+)\/([^/&]+)/.exec(url.hash) ?? [];
  return position(url.searchParams.get('mlat'), url.searchParams.get('mlon')) ?? position(lat, lon);
}

/** Adresses OpenStreetMap d'un lieu : page, lecteur à placer dans un cadre et itinéraire. */
export function mapLinks({ lat, lon }: Position, zoom: number) {
  // Étendue visible dans un cadre d'environ 600 px de large, en proportions 16/9.
  const width = (360 / 2 ** zoom) * 2.4;
  const height = width * Math.cos((lat * Math.PI) / 180) * (9 / 16);
  const bbox = [lon - width / 2, lat - height / 2, lon + width / 2, lat + height / 2].map((n) => n.toFixed(6)).join(',');
  return {
    page: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${zoom}/${lat}/${lon}`,
    embed: `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`,
    directions: `https://www.openstreetmap.org/directions?to=${lat},${lon}`,
  };
}
