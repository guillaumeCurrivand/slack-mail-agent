import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import type { Sql } from '../../core/store.js';
import { monthPattern, reportMonths, shiftMonth } from './calendar.js';

const accountId = z.string().regex(/^[A-Z0-9]{6}(?:-[A-Z0-9]{6}){2}$/);
const token = z.string().regex(/^[\w-]{43,86}$/);
const invoiceNumber = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/);
const issueDate = z.iso.date();
const documentId = z.uuid();
const pdfLimit = 10 * 1024 * 1024;
const audience = 'factures-google-cloud-pdf';
const urlPath = '/factures/google-cloud';
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest();

export function readCloudInvoicesConfig(env: NodeJS.ProcessEnv) {
  const account = env.FACTURES_CLOUD_BILLING_ACCOUNT?.trim(), secret = env.FACTURES_CLOUD_INGEST_TOKEN?.trim();
  if (!account && !secret) return;
  return { account: accountId.parse(account), secret: token.parse(secret) };
}

const schema = `CREATE TABLE IF NOT EXISTS factures_cloud_invoices (
  team text NOT NULL, account text NOT NULL, invoice text NOT NULL, id uuid NOT NULL UNIQUE,
  period text NOT NULL, issued_on text NOT NULL, digest text NOT NULL, pdf bytea NOT NULL,
  PRIMARY KEY(team,account,invoice));`;

export type CloudInvoice = { period: string; date: Date; download: string };

export function createCloudInvoices(config: NonNullable<ReturnType<typeof readCloudInvoicesConfig>>,
  sql: Sql, options: { team: string; publicUrl: string; signingSecret: string; recipients: string[] }) {
  const { team, publicUrl, signingSecret, recipients } = options;
  const { account, secret } = config;
  const key = createHmac('sha256', signingSecret).update(audience).digest();
  const expected = hash(`Bearer ${secret}`);
  const storedDocument = (id: string) => [team, account, id];

  async function list(period: string, recipient: string): Promise<CloudInvoice[]> {
    if (!recipients.includes(recipient)) return [];
    const bounds = reportMonths(period);
    const { rows } = await sql.query(`SELECT id,period,issued_on FROM factures_cloud_invoices
      WHERE team=$1 AND account=$2 AND ($3::text IS NULL OR (period >= $3 AND period < $4))
      ORDER BY period DESC,issued_on DESC,invoice`, [team, account, bounds?.start ?? null, bounds?.end ?? null]);
    return Promise.all(rows.map(async row => {
      const ticket = await new SignJWT({ document: row.id, account, team }).setProtectedHeader({ alg: 'HS256' })
        .setIssuer(publicUrl).setAudience(audience).setSubject(recipient).setExpirationTime('30m').sign(key);
      return { period: row.period, date: new Date(`${row.issued_on}T12:00:00Z`), download: `${publicUrl}${urlPath}/pdf/${row.id}#${ticket}` };
    }));
  }

  function registerRoutes(app: FastifyInstance) {
    app.register(async routes => {
      routes.addContentTypeParser('application/pdf', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
      routes.post<{ Params: { period: string; invoice: string } }>('/:period/:invoice', {
        bodyLimit: pdfLimit,
        async onRequest(request, reply) {
          if (!timingSafeEqual(hash(request.headers.authorization ?? ''), expected)) return reply.code(401).send();
        },
      }, async (request, reply) => {
        const { period, invoice } = request.params;
        const issued = issueDate.safeParse(request.headers['x-invoice-issued-on']);
        const pdf = request.body;
        if (!monthPattern.test(period) || !invoiceNumber.safeParse(invoice).success || !issued.success ||
          ![period, shiftMonth(period, 1)].includes(issued.data.slice(0, 7)) || !Buffer.isBuffer(pdf) ||
          pdf.subarray(0, 5).toString('ascii') !== '%PDF-' || !pdf.subarray(-1024).includes('%%EOF')) {
          return reply.code(400).send({ error: 'Invalid Google Cloud invoice.' });
        }
        const digest = hash(pdf).toString('hex');
        const result = await sql.query(`INSERT INTO factures_cloud_invoices(team,account,invoice,id,period,issued_on,digest,pdf)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(team,account,invoice) DO NOTHING RETURNING id`,
        [team, account, invoice, randomUUID(), period, issued.data, digest, pdf]);
        if (result.rows.length) return reply.code(201).send({ imported: true });
        const existing = (await sql.query(`SELECT period,issued_on,digest FROM factures_cloud_invoices
          WHERE team=$1 AND account=$2 AND invoice=$3`, [team, account, invoice])).rows[0];
        if (existing?.period !== period || existing.issued_on !== issued.data || existing.digest !== digest) {
          return reply.code(409).send({ error: 'A different document already uses this invoice reference.' });
        }
        return { imported: false };
      });
      routes.get<{ Params: { id: string } }>('/pdf/:id', async (request, reply) => {
        if (!documentId.safeParse(request.params.id).success) return reply.code(404).send();
        const nonce = randomUUID();
        return reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer')
          .header('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`)
          .send(pdfPage(nonce));
      });
      routes.get<{ Params: { id: string } }>('/pdf/:id/contenu', async (request, reply) => {
        reply.header('Cache-Control', 'no-store');
        const id = request.params.id;
        if (!documentId.safeParse(id).success) return reply.code(404).send();
        const bearer = /^Bearer ([\w.-]{1,2048})$/.exec(request.headers.authorization ?? '')?.[1];
        if (!bearer) return reply.code(401).send();
        const verified = await jwtVerify(bearer, key, { issuer: publicUrl, audience, algorithms: ['HS256'] }).catch(() => undefined);
        const claims = verified?.payload;
        if (!claims?.sub || !recipients.includes(claims.sub) || claims.document !== id || claims.team !== team || claims.account !== account) {
          return reply.code(401).send();
        }
        const row = (await sql.query(`SELECT invoice,period,pdf FROM factures_cloud_invoices WHERE team=$1 AND account=$2 AND id=$3`,
          storedDocument(id))).rows[0];
        if (!row) return reply.code(404).send();
        return reply.type('application/pdf').header('X-Content-Type-Options', 'nosniff')
          .header('Content-Disposition', `attachment; filename="Google-Cloud-${row.period}-${row.invoice}.pdf"`).send(row.pdf);
      });
    }, { prefix: urlPath });
  }

  return { list, registerRoutes, async initialize() {
    await sql.query(schema);
    await sql.query('CREATE INDEX IF NOT EXISTS factures_cloud_invoices_period ON factures_cloud_invoices(team,account,period)');
  } };
}

function pdfPage(nonce: string) {
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Facture Google Cloud</title><main><h1>Facture Google Cloud</h1><p id="status" role="status">Préparation du PDF…</p></main>
<script nonce="${nonce}">
const status = document.getElementById('status');
const ticket = location.hash.slice(1);
if (ticket) history.replaceState(null, '', location.pathname);
async function download() {
  if (!ticket) throw new Error();
  const response = await fetch(location.pathname + '/contenu', {headers:{Authorization:'Bearer ' + ticket}});
  if (!response.ok) throw new Error();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await response.blob());
  link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'facture-google-cloud.pdf';
  link.textContent = 'Télécharger le PDF';
  document.querySelector('main').append(link);
  status.textContent = 'Le PDF est prêt.';
  link.click();
}
download().catch(() => { status.textContent = 'Lien indisponible. Demandez un nouveau relevé Factures dans Slack.'; });
</script></html>`;
}
