// Rapport de présence : calcul, puis les mêmes tableaux pour le CSV et le PDF.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createT, dayIn, zShopSettings, type AttendanceCounts, type AttendancePerson, type AttendanceReport, type Activity, type Lang, type T } from '@ologic/shared';
import { attendancePerson } from './activities';
import { toCsv } from './csv';
import { HttpError } from './errors';
import { headerLang } from './i18n';
import { getSettings } from './render/context';
import { company, createPdf, type Column, type Company } from './shop/pdf';
import type { RegistrationDoc, Store } from './store';

const zDay = z.union([z.literal(''), z.iso.date('Date invalide')]).default('');
const zQuery = z.object({ from: zDay, to: zDay, activity: z.string().max(64).default('') });
const zView = z.object({ lang: z.enum(['fr', 'en']).optional(), inline: z.string().optional() });

const counts = (): AttendanceCounts => ({ registered: 0, present: 0, absent: 0, walkIns: 0 });

/** Les inscriptions en attente jamais venues ne comptent pas. */
function count(list: RegistrationDoc[]): AttendanceCounts {
  const total = counts();
  for (const r of list) {
    if (r.status !== 'confirmed') continue;
    if (r.walkIn) total.walkIns += r.attended ?? 0;
    else {
      total.registered += r.persons ?? 1;
      total.present += r.attended ?? 0;
    }
  }
  total.absent = total.registered - total.present;
  return total;
}

/** Activités commencées entre `from` et `to` inclus qui ont des inscrits; `single` : une seule, avec sa liste. */
export function attendanceReport(activities: Activity[], registrations: RegistrationDoc[], { from, to, single = '' }: { from: string; to: string; single?: string }): AttendanceReport {
  const byActivity = Map.groupBy(registrations, (r) => r.activityId);
  const kept = activities
    .filter((a) => (single ? a._id === single : a.date >= from && a.date <= to && byActivity.has(a._id)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const rows = kept.map((a) => ({ _id: a._id, title: a.title, date: a.date, ...count(byActivity.get(a._id) ?? []) }));
  const totals = counts();
  for (const row of rows) for (const key of Object.keys(totals) as (keyof AttendanceCounts)[]) totals[key] += row[key];
  const people: AttendancePerson[] | undefined = single
    ? (byActivity.get(single) ?? []).filter((r) => r.status === 'confirmed').map(attendancePerson).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    : undefined;
  return { from, to, rows, totals, ...(people && { people }) };
}

const rate = (c: AttendanceCounts) => (c.registered ? `${Math.round((100 * c.present) / c.registered)} %` : '—');

function tables({ rows, totals, people }: AttendanceReport, t: T) {
  const numbers = (c: AttendanceCounts) => [String(c.registered), String(c.present), String(c.absent), String(c.walkIns), rate(c)];
  return [
    {
      title: t('Par activité'), widths: [2, 4, 1.4, 1.4, 1.4, 1.4, 1.2],
      head: [t('Date'), t('Activité'), t('Inscrits'), t('Présents'), t('Absents'), t('Sur place'), t('Taux')],
      rows: [...rows.map((r) => [r.date, r.title, ...numbers(r)]), ['', t('Total'), ...numbers(totals)]],
    },
    ...(people
      ? [{
        title: t('Liste des personnes'), widths: [3, 4, 1.4, 1.4, 1.4],
        head: [t('Nom'), t('Courriel'), t('Personnes'), t('Présents'), t('Sur place')],
        rows: people.map((p) => [p.name, p.email, String(p.persons), String(p.attended), p.walkIn ? t('Oui') : '']),
      }]
      : []),
  ];
}

function attendancePdf(report: AttendanceReport, from: Company, lang: Lang, t: T): Promise<Buffer> {
  const title = t('Rapport de présence');
  const pdf = createPdf(title, lang);
  pdf.header(from, title, [t('Du {from} au {to}', { from: report.from, to: report.to })]);
  if (!report.rows.length) pdf.text(t('Aucune activité sur cette période.'));
  else {
    for (const table of tables(report, t)) {
      // Un titre ne reste pas seul au bas d'une page.
      pdf.room(80);
      pdf.space();
      pdf.text(table.title, { bold: true, size: 12 });
      pdf.space(4);
      const total = table.widths.reduce((a, b) => a + b);
      const columns: Column[] = table.head.map((label, i) => ({ label, width: (pdf.width * table.widths[i]!) / total }));
      pdf.table(columns, table.rows);
    }
  }
  return pdf.end();
}

export function registerAttendanceReport(app: FastifyInstance, store: Store) {
  const staff = { config: { access: 'activites' as const, feature: 'activities-pro' as const } };

  /** Sans dates : du début de l'année à aujourd'hui. Une activité à venir n'a pas encore d'absents. */
  const report = async (query: unknown) => {
    const { from, to, activity } = zQuery.parse(query);
    const { timeZone } = await getSettings(store);
    const today = dayIn(timeZone);
    const period = { from: from || `${today.slice(0, 4)}-01-01`, to: to && to < today ? to : today };
    if (period.from > period.to && !activity) throw new HttpError(400, 'La fin doit suivre le début');
    const [activities, registrations] = await Promise.all([store.activities.find().toArray(), store.registrations.find().toArray()]);
    return attendanceReport(activities.filter((a) => !a.google?.removed), registrations, { ...period, single: activity });
  };
  const name = (data: AttendanceReport, ext: string) => `attachment; filename="presences-${data.from}-${data.to}.${ext}"`;

  app.get('/api/attendance-report', staff, (req) => report(req.query));
  app.get('/api/attendance-report.csv', staff, async (req, reply) => {
    const t = createT(headerLang(req));
    const data = await report(req.query);
    const rows = tables(data, t).flatMap((table) => [[], [table.title], table.head, ...table.rows]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', name(data, 'csv')).send(toCsv([[t('Rapport de présence'), data.from, data.to], ...rows], t));
  });
  app.get('/api/attendance-report.pdf', staff, async (req, reply) => {
    const view = zView.parse(req.query);
    const lang = view.lang ?? headerLang(req);
    const data = await report(req.query);
    const shop = zShopSettings.parse((await store.shopSettings.findOne({ _id: 'shop' })) ?? {});
    const content = await attendancePdf(data, await company(store, shop.business, lang), lang, createT(lang));
    return reply.type('application/pdf').header('content-disposition', view.inline ? 'inline' : name(data, 'pdf')).send(content);
  });
}
