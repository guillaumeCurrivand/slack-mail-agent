import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const monthPattern = /^20\d{2}-(?:0[1-9]|1[0-2])$/;
const accountPattern = /^[A-Z0-9]{6}(?:-[A-Z0-9]{6}){2}$/;
const invoiceLabel = /^([A-Za-z0-9][A-Za-z0-9_-]{2,79})\s*\(Date de création\s*:\s*(\d{2})\/(\d{2})\/(\d{4})\)$/i;
const dayRange = /^\s*\d{1,2}\s*[–—-]\s*\d{1,2}\s+/.source;
const monthHeading = new RegExp(dayRange + /[\p{L}.]+\s+20\d{2}\b/.source, 'u');
const pdfLimit = 10 * 1024 * 1024;
const previousMonths = () => {
  const [year, month] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' })
    .format(new Date()).split('-').map(Number);
  return [1, 2].map(offset => new Date(Date.UTC(year, month - 1 - offset, 1)).toISOString().slice(0, 7));
};

function getConfig() {
  const account = process.env.FACTURES_CLOUD_BILLING_ACCOUNT;
  if (!accountPattern.test(account ?? '')) throw new Error('Renseignez le compte de facturation Google Cloud.');
  const profile = process.env.FACTURES_CLOUD_PROFILE_DIR ?? join(homedir(), '.mayassistant-google-cloud');
  const url = new URL(`https://console.cloud.google.com/billing/${account}/history`);
  url.searchParams.set('hl', 'fr');
  const googleAccount = process.env.FACTURES_CLOUD_GOOGLE_USER;
  if (googleAccount) url.searchParams.set('authuser', googleAccount);
  return { account, profile, url };
}

function getImportConfig() {
  const url = new URL(process.env.FACTURES_CLOUD_APP_URL ?? '');
  const token = process.env.FACTURES_CLOUD_INGEST_TOKEN ?? '';
  const loopback = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((!loopback && url.protocol !== 'https:') || url.pathname !== '/' || url.username || url.password || url.search || url.hash ||
    !/^[\w-]{43,86}$/.test(token)) throw new Error('Renseignez l’origine HTTPS de Mayassistant et le jeton d’import.');
  return { origin: url.origin, token };
}

function periodHeading(period) {
  const date = new Date(`${period}-15T12:00:00Z`);
  const names = ['long', 'short'].map(month => new Intl.DateTimeFormat('fr-FR', { month, timeZone: 'UTC' }).format(date)
    .replace(/\.$/, ''));
  return new RegExp(`${dayRange}(?:${names.join('|')})\\.?\\s+${period.slice(0, 4)}\\b`, 'iu');
}

async function findPeriod(frame, period) {
  const heading = frame.getByRole('heading', { name: periodHeading(period) });
  if (await heading.count() !== 1) throw new Error(`La période ${period} est indisponible dans les transactions Google Cloud.`);
  // Stop before the parent that also contains another monthly section.
  const depth = await heading.evaluate((element, pattern) => {
    const month = new RegExp(pattern, 'u');
    let section = element.parentElement;
    for (let depth = 1; section && depth <= 8; depth++, section = section.parentElement) {
      const monthHeadings = [...section.querySelectorAll('h2, [role="heading"]')].filter(item => month.test(item.textContent ?? ''));
      if (monthHeadings.length > 1) break;
      if (/Facture PDF|Aucune transaction pour cette période/i.test(section.innerText)) return depth;
    }
    return null;
  }, monthHeading.source);
  if (!depth) throw new Error(`Impossible d’identifier les documents Google Cloud de ${period}.`);
  return heading.locator(`xpath=${Array(depth).fill('..').join('/')}`);
}

async function downloadInvoice(page, frame, button) {
  const pending = page.waitForEvent('download', { timeout: 20_000 }).catch(() => undefined);
  await button.click();
  const action = frame.getByRole('menuitem', { name: /^Téléchargement$/i })
    .or(frame.getByText(/(?:télécharger|download).*PDF|^PDF$|^Télécharger la facture$/i))
    .filter({ visible: true }).first();
  const openMenu = action.waitFor({ state: 'visible', timeout: 5_000 }).then(() => action, () => undefined);
  const result = await Promise.race([pending, openMenu]);
  if (result === action) await action.click();
  const download = await pending;
  if (!download) throw new Error('Le téléchargement PDF Google Cloud est indisponible.');
  const parts = [];
  let size = 0;
  for await (const part of await download.createReadStream()) {
    size += part.length;
    if (size > pdfLimit) throw new Error('La facture Google Cloud dépasse la taille maximale.');
    parts.push(part);
  }
  return Buffer.concat(parts, size);
}

async function collect(page, config, destination, periods) {
  await page.goto(config.url.href, { waitUntil: 'domcontentloaded', timeout: 25_000 });
  const cloud = new URL(page.url());
  if (cloud.hostname !== config.url.hostname || cloud.pathname !== config.url.pathname) {
    throw new Error('Reconnectez le profil dédié à Google Cloud avec le mode --login.');
  }
  const frame = page.frameLocator('iframe[name="billing-iframeIframe"]');
  await frame.getByRole('heading', { name: monthHeading }).first().waitFor({ timeout: 25_000 })
    .catch(() => { throw new Error('Les transactions Google Cloud sont indisponibles. Vérifiez la connexion et les droits du compte.'); });
  let count = 0;
  for (const period of periods) {
    const section = await findPeriod(frame, period);
    const buttons = await section.locator('[role="button"][aria-haspopup="true"]').filter({ hasText: invoiceLabel }).all();
    for (const button of buttons) {
      const label = await button.getAttribute('aria-label') ?? await button.innerText();
      const [, number, day, month, year] = invoiceLabel.exec(label.trim()) ?? [];
      if (!number) throw new Error('Référence de facture Google Cloud illisible.');
      const pdf = await downloadInvoice(page, frame, button);
      const response = await fetch(`${destination.origin}/factures/google-cloud/${period}/${number}`, {
        method: 'POST', redirect: 'error', headers: { Authorization: `Bearer ${destination.token}`, 'Content-Type': 'application/pdf',
          'X-Invoice-Issued-On': `${year}-${month}-${day}` }, body: new Uint8Array(pdf), signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) throw new Error(`Mayassistant a refusé l’import de ${period} (HTTP ${response.status}).`);
      count++;
    }
  }
  return count;
}

async function main() {
  const { values } = parseArgs({ options: { login: { type: 'boolean' }, watch: { type: 'boolean' }, month: { type: 'string' } } });
  if (Number(!!values.login) + Number(!!values.watch) + Number(!!values.month) !== 1 ||
    (values.month && !monthPattern.test(values.month))) throw new Error('Utilisez --login, --watch ou --month AAAA-MM.');
  const config = getConfig();
  await mkdir(config.profile, { recursive: true, mode: 0o700 });
  const openBrowser = () => chromium.launchPersistentContext(config.profile, { channel: 'chrome', locale: 'fr-FR', headless: !values.login });
  if (values.login) {
    const context = await openBrowser();
    const page = context.pages()[0] ?? await context.newPage();
    try {
      await page.goto(config.url.href, { waitUntil: 'domcontentloaded' });
      console.log('Connectez le compte Google Cloud dans ce profil dédié, puis fermez le navigateur.');
      await context.waitForEvent('close', { timeout: 0 });
    } finally { await context.close(); }
    return;
  }
  const destination = getImportConfig();
  const run = async () => {
    const context = await openBrowser();
    try {
      const page = context.pages()[0] ?? await context.newPage();
      const count = await collect(page, config, destination, values.month ? [values.month] : previousMonths());
      if (values.month && !count) throw new Error(`Aucune facture PDF Google Cloud pour ${values.month}.`);
      console.log(`${count} facture(s) Google Cloud synchronisée(s).`);
    } finally { await context.close(); }
  };
  if (values.month) return run();
  for (;;) {
    try { await run(); }
    catch (error) { console.error(error instanceof Error ? error.message.split('\n')[0] : 'Collecte Google Cloud interrompue.'); }
    await setTimeout(12 * 60 * 60 * 1000);
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message.split('\n')[0] : 'Collecte Google Cloud interrompue.');
  process.exitCode = 1;
});
