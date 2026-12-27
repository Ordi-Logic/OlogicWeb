export interface CalendarEvent { title: string; date: string; endDate: string; time: string; place: string; description: string }

const escape = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const compact = (day: string) => day.replace(/-/g, '');
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Fichier iCalendar d'un événement. Heures locales, sans fuseau; sans heure, l'événement dure la journée entière. */
export function toIcs(e: CalendarEvent, uid: string, today: string): string {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(e.time) ? `T${e.time.replace(':', '')}00` : '';
  const last = e.endDate || e.date;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OlogicWeb//Agenda//FR', 'BEGIN:VEVENT',
    `UID:${uid}@ologicweb`,
    `DTSTAMP:${compact(today)}T000000Z`,
    time ? `DTSTART:${compact(e.date)}${time}` : `DTSTART;VALUE=DATE:${compact(e.date)}`,
    // La fin d'une journée entière est exclue : c'est le lendemain.
    !time ? `DTEND;VALUE=DATE:${compact(nextDay(last))}` : last > e.date ? `DTEND:${compact(last)}${time}` : '',
    `SUMMARY:${escape(e.title)}`,
    e.place ? `LOCATION:${escape(e.place)}` : '',
    e.description ? `DESCRIPTION:${escape(e.description)}` : '',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return `${lines.filter(Boolean).join('\r\n')}\r\n`;
}
