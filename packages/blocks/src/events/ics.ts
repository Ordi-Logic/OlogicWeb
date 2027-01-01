export interface CalendarEvent { title: string; date: string; endDate: string; time: string; endTime?: string; place: string; description: string }

const escape = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
const compact = (day: string) => day.replace(/-/g, '');
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const stampOf = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;

/** Heure d'un fuseau en heure universelle. */
function toUtc(day: string, time: string, timeZone: string): string {
  const format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const offset = (at: number) => {
    const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute) - at;
  };
  const wall = Date.parse(`${day}T${time}:00Z`);
  // Deux passes : le décalage peut changer entre les deux (heure d'été).
  return stampOf(wall - offset(wall - offset(wall)));
}

/** Les lignes d'un fichier iCalendar tiennent en 75 octets; la suite commence par une espace. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = '';
  let size = 0;
  for (const c of line) {
    const bytes = encoder.encode(c).length;
    if (size + bytes > 75) {
      out += '\r\n ';
      size = 1;
    }
    out += c;
    size += bytes;
  }
  return out;
}

export interface EventOptions {
  uid: string;
  /** Moment de la dernière modification, en ISO. */
  stamp: string;
  /** Fuseau des heures : elles sont alors écrites en heure universelle. Absent : heures locales, sans fuseau. */
  timeZone?: string;
  url?: string;
}

/** Lignes d'un événement. Sans heure, il dure la journée entière. */
export function vevent(e: CalendarEvent, { uid, stamp, timeZone, url }: EventOptions): string[] {
  const valid = (value = '') => (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : '');
  const time = valid(e.time);
  const endTime = time && valid(e.endTime);
  const last = e.endDate || e.date;
  const at = (day: string, hour = time) => (timeZone === undefined ? `${compact(day)}T${hour.replace(':', '')}00` : toUtc(day, hour, timeZone));
  // Minuit termine le dernier jour : c'est le début du lendemain.
  const end = endTime ? at(endTime === '00:00' ? nextDay(last) : last, endTime) : last > e.date ? at(last) : '';
  return [
    'BEGIN:VEVENT',
    `UID:${uid}@ologicweb`,
    `DTSTAMP:${stampOf(Date.parse(stamp))}`,
    time ? `DTSTART:${at(e.date)}` : `DTSTART;VALUE=DATE:${compact(e.date)}`,
    // La fin d'une journée entière est exclue : c'est le lendemain.
    !time ? `DTEND;VALUE=DATE:${compact(nextDay(last))}` : end ? `DTEND:${end}` : '',
    `SUMMARY:${escape(e.title)}`,
    e.place ? `LOCATION:${escape(e.place)}` : '',
    e.description ? `DESCRIPTION:${escape(e.description)}` : '',
    url ? `URL:${url}` : '',
    'END:VEVENT',
  ];
}

/** Fichier complet. `name` : nom proposé à la personne qui s'y abonne. */
export function calendar(events: string[], name?: string): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OlogicWeb//Agenda//FR',
    ...(name ? [`X-WR-CALNAME:${escape(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'] : []),
    ...events,
    'END:VCALENDAR',
  ];
  return `${lines.filter(Boolean).map(fold).join('\r\n')}\r\n`;
}

/** Fichier iCalendar d'un seul événement. */
export const toIcs = (e: CalendarEvent, uid: string, today: string): string => calendar(vevent(e, { uid, stamp: `${today}T00:00:00Z` }));
