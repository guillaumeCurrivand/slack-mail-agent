import { createHmac, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { expect, it, vi } from 'vitest';
import { readConfig } from '../src/app/config.js';
import { frenchCommand } from '../src/app/commands.js';
import { digest } from '../src/core/crypto.js';
import { dispatchJob } from '../src/core/dispatch.js';
import { ModuleRegistry, type AssistantModule } from '../src/core/modules.js';
import { Navigation } from '../src/core/navigation.js';
import { createServer } from '../src/core/server.js';
import { Slack } from '../src/core/slack.js';
import { coreSchema, JobStore } from '../src/core/store.js';
import { createConnexionModule } from '../src/modules/connexion/index.js';
import { createTablePanels } from '../src/core/table-panels.js';
import { savedRowsBlock } from './slack-blocks.js';

it('publishes the Connexion Work Object by default and restores the text fallback on request or rejection', async () => {
  const db = new PGlite();
  const sql = { query: (text: string, values?: unknown[]) => db.query(text, values) };
  await db.exec(coreSchema);
  const config = readConfig({ SLACK_TEAM_ID: 'TTEAM', SLACK_SIGNING_SECRET: 'test-secret', SLACK_BOT_TOKEN: 'fake',
    DATABASE_URL: 'unused', PUBLIC_URL: 'https://panel.example.test' });
  const alice = { team: 'TTEAM', user: 'UALICE', channel: 'DALICE' };
  const bob = { ...alice, user: 'UBOB', channel: 'DBOB' };
  const posts: Array<{ channel: string; text: string; ts: string; blocks?: any[]; metadata?: any }> = [];
  const updates: any[] = [];
  const previews: any[] = [];
  let rejectCard = false;
  const fetcher: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body));
    if (String(input).endsWith('/entity.presentDetails')) { previews.push(body); return Response.json({ ok: true }); }
    if (String(input).endsWith('/chat.update')) { updates.push(body); return Response.json({ ok: true }); }
    expect(String(input)).toBe('https://slack.com/api/chat.postMessage');
    if (rejectCard && body.metadata) return Response.json({ ok: false, error: 'missing_scope' });
    const ts = `123.${posts.length + 1}`;
    posts.push({ ...body, ts });
    return Response.json({ ok: true, ts });
  };
  const owner: AssistantModule = { id: 'source', description: 'Test authority',
    async connections(actor) {
      return [{ name: 'Compte de test', scope: 'personal', status: 'Intégration configurée', account: `${actor.user}@example.test`, page: 'accounts' }];
    },
    async menu(actor, page) { return { kind: 'Gestion', text: `Gestion de ${actor.user} · ${page}` }; },
    handle: vi.fn(),
  };
  const panel = createTablePanels(config, sql, id => id === 'connexion' ? connexion : id === 'source' ? owner : undefined, fetcher);
  const connexion = { ...createConnexionModule(config.SLACK_TEAM_ID, () => [owner]), normalizeText: (text: string) => frenchCommand('connexion', text) };
  const registry = new ModuleRegistry([connexion, owner], undefined, panel);
  const app = createServer(config, new JobStore(sql), registry), slack = new Slack(config.SLACK_BOT_TOKEN, fetcher, true);
  async function signed(path: string, raw: string, contentType = 'application/json', valid = true) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', config.SLACK_SIGNING_SECRET).update(`v0:${timestamp}:${raw}`).digest('hex');
    return app.inject({ method: 'POST', url: path, payload: raw, headers: { 'content-type': contentType,
      'x-slack-request-timestamp': timestamp, 'x-slack-signature': valid ? `v0=${signature}` : 'invalid' } });
  }
  async function drain() {
    const rows = (await sql.query("SELECT * FROM jobs WHERE status='queued' ORDER BY created_at")).rows;
    for (const job of rows) {
      await dispatchJob(sql, config, registry, slack, job);
      await new JobStore(sql).complete(job.id);
    }
  }

  try {
    const dm = { type: 'event_callback', event_id: 'EvMenu', team_id: alice.team,
      event: { type: 'message', channel: alice.channel, channel_type: 'im', user: alice.user, text: 'connexion', ts: '123.01' } };
    expect((await signed('/slack/events', JSON.stringify(dm))).statusCode).toBe(200);
    await drain();
    const menu = posts[0]!;
    expect(posts).toHaveLength(2);
    expect(savedRowsBlock(menu.blocks!)).toBeUndefined();
    const buttons = menu.blocks!.flatMap(block => block.child_blocks ?? []).flatMap(block => block.elements ?? []);
    const native = buttons.find(item => item.text?.text.includes('Voir la liste dans Slack'));
    expect(native?.action_id).toMatch(/^core:controls~/);
    expect(buttons.some(item => item.action_id?.startsWith('core:table_panel~'))).toBe(false);
    const card = posts[1]!, entity = card.metadata.entities[0];
    expect(card.ts).not.toBe(menu.ts);
    expect(card.blocks).toBeUndefined();
    expect(JSON.stringify(card)).not.toContain('@example.test');
    expect(entity.entity_type).toBe('slack#/entities/item');
    expect(entity.external_ref.type).toBe('mayassistant-table');
    expect(entity.entity_payload).not.toHaveProperty('fields');
    expect(entity.entity_payload.attributes.full_size_preview).toEqual({ is_supported: true, mime_type: 'application/vnd.slack-embed' });
    const details = { type: 'event_callback', event_id: 'EvDetails', team_id: alice.team,
      event: { type: 'entity_details_requested', user: alice.user, channel: alice.channel, message_ts: card.ts,
        external_ref: entity.external_ref, entity_url: entity.url, trigger_id: '123.456.trigger' } };
    const otherUser = { ...details, event: { ...details.event, user: bob.user, channel: bob.channel } };
    const otherMessage = { ...details, event: { ...details.event, message_ts: menu.ts } };
    expect((await signed('/slack/events', JSON.stringify(details), 'application/json', false)).statusCode).toBe(401);
    expect((await signed('/slack/events', JSON.stringify(otherUser))).statusCode).toBe(200);
    expect((await signed('/slack/events', JSON.stringify(otherMessage))).statusCode).toBe(200);
    expect(previews).toEqual([]);
    expect((await signed('/slack/events', JSON.stringify(details))).statusCode).toBe(200);
    expect(previews[0].metadata.entity_payload).not.toHaveProperty('fields');
    const preview = new URL(previews[0].metadata.entity_payload.attributes.full_size_preview.preview_url);
    expect(preview.search).toBe('');
    expect(preview.hash).not.toBe('');
    const shell = await app.inject({ url: preview.pathname });
    expect(shell.headers['content-security-policy']).toContain('frame-ancestors https://*.slack.com');
    expect(shell.body).not.toContain('UALICE@example.test');
    expect((await app.inject('/tableaux/donnees')).statusCode).toBe(401);
    const headers = { authorization: `Bearer ${preview.hash.slice(1)}`, origin: 'null' };
    const data = await app.inject({ url: '/tableaux/donnees', headers });
    expect(data.headers['access-control-allow-origin']).toBe('null');
    expect(data.headers['cache-control']).toBe('no-store');
    expect(data.json()).toEqual({ title: 'Connexion', columns: ['Application', 'Accès', 'État enregistré', 'Compte'],
      rows: [['Compte de test', 'Personnel', 'Intégration configurée', 'UALICE@example.test']], actions: [[{ label: 'Ouvrir', direct: true }]] });
    expect((await app.inject({ url: '/tableaux/donnees', headers: { ...headers, origin: 'https://other.example.test' } })).statusCode).toBe(403);
    expect((await app.inject({ url: '/tableaux/donnees', headers: { ...headers, authorization: headers.authorization + randomUUID() } })).statusCode).toBe(401);
    const preflight = await app.inject({ method: 'OPTIONS', url: '/tableaux/ouvrir', headers: { origin: 'null' } });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-headers']).toContain('Authorization');
    const openRow = (row: number) => app.inject({ method: 'POST', url: '/tableaux/ouvrir', headers, payload: { row } });
    expect((await openRow(12)).statusCode).toBe(404);
    expect((await openRow(0)).statusCode).toBe(202);
    expect((await openRow(0)).statusCode).toBe(202);
    await drain();
    expect(posts).toHaveLength(3);
    expect(posts[2]).toMatchObject({ channel: 'DALICE', text: 'Gestion de UALICE · accounts' });
    expect((await app.inject({ url: '/tableaux/donnees', headers })).statusCode).toBe(200);

    async function click(button: { action_id: string; value: string }, message: typeof menu) {
      const raw = new URLSearchParams({ payload: JSON.stringify({ type: 'block_actions', team: { id: alice.team }, user: { id: alice.user },
        channel: { id: alice.channel }, message: { ts: message.ts }, actions: [{ action_id: button.action_id, value: button.value }] }) }).toString();
      expect((await signed('/slack/actions', raw, 'application/x-www-form-urlencoded')).statusCode).toBe(200);
      expect((await sql.query('SELECT id FROM jobs WHERE id=$1', [`action:${digest(raw)}`])).rows).toHaveLength(1);
      await drain();
    }
    await click(native, menu);
    expect(posts).toHaveLength(3);
    expect(updates.at(-1).ts).toBe(menu.ts);
    expect(savedRowsBlock(updates.at(-1).blocks)).toBeDefined();
    const nativeControls = updates.at(-1).blocks.flatMap((block: any) => block.child_blocks ?? []).flatMap((block: any) => block.elements ?? []);
    await click(nativeControls.find((item: any) => item.text?.text === 'Actualiser'), menu);
    expect(updates.at(-1).ts).toBe(menu.ts);
    expect(savedRowsBlock(updates.at(-1).blocks)).toBeUndefined();
    expect(posts).toHaveLength(4);
    expect(posts[3]!.metadata.entities[0].external_ref.type).toBe('mayassistant-table');
    await sql.query('DELETE FROM core_navigation_menus WHERE id=$1', [entity.external_ref.id]);
    expect((await openRow(0)).statusCode).toBe(401);

    expect((await signed('/slack/events', JSON.stringify({ ...dm, event_id: 'EvLegacy', event: { ...dm.event, text: 'connexion tableau', ts: '123.05' } }))).statusCode).toBe(200);
    await drain();
    const legacy = posts.at(-1)!;
    const legacyEntity = legacy.metadata.entities[0];
    expect(legacyEntity.external_ref.type).toBe('mayassistant-table');
    expect((await signed('/slack/events', JSON.stringify({ ...details, event_id: 'EvLegacyDetails', event: {
      ...details.event, message_ts: legacy.ts, external_ref: legacyEntity.external_ref, entity_url: legacyEntity.url,
    } }))).statusCode).toBe(200);
    const legacyPreview = new URL(previews.at(-1).metadata.entity_payload.attributes.full_size_preview.preview_url);
    expect((await app.inject({ url: '/tableaux/donnees', headers: { authorization: `Bearer ${legacyPreview.hash.slice(1)}` } })).statusCode).toBe(200);
    expect((await app.inject('/connexion/tableau/donnees')).statusCode).toBe(404);

    rejectCard = true;
    expect((await signed('/slack/events', JSON.stringify({ ...dm, event_id: 'EvFallback', event: { ...dm.event, ts: '123.09' } }))).statusCode).toBe(200);
    await drain();
    expect(updates.at(-1).ts).toBe(posts.at(-1)!.ts);
    expect(savedRowsBlock(updates.at(-1).blocks)).toBeDefined();
  } finally { await app.close(); await db.close(); }
});

it('opens a channel list without Connexion and reveals the original Slack page for native-only row actions', async () => {
  const db = new PGlite();
  const sql = { query: (text: string, values?: unknown[]) => db.query(text, values) };
  await db.exec(coreSchema);
  const config = readConfig({ SLACK_TEAM_ID: 'TTEAM', SLACK_SIGNING_SECRET: 'test-secret', SLACK_BOT_TOKEN: 'fake',
    DATABASE_URL: 'unused', PUBLIC_URL: 'https://panel.example.test' });
  const actor = { team: 'TTEAM', user: 'UALICE', channel: 'CPROJECT', thread: '321.001' };
  const posts: any[] = [], updates: any[] = [], previews: any[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body));
    if (String(input).endsWith('/entity.presentDetails')) previews.push(body);
    else if (String(input).endsWith('/chat.update')) updates.push(body);
    else posts.push({ ...body, ts: `321.${posts.length + 10}` });
    return Response.json({ ok: true, ts: posts.at(-1)?.ts });
  };
  const openRow = vi.fn(), changeRow = vi.fn();
  let access = true;
  const project: AssistantModule = { id: 'project', description: 'Listes du projet',
    channelAccess: async target => access && target.channel === actor.channel,
    menuActions: ['controls', 'open', 'change'], channelActions: ['controls', 'open', 'change'], readOnlyTableActions: ['open'],
    async handle(target, payload, eventId, context) {
      if (payload.action === 'controls') return new Navigation(context.sql, context.messenger, 'project').controls(target, eventId, payload.value, payload.timestamp);
      if (payload.action === 'open') { openRow(payload); return; }
      if (payload.action === 'change') { changeRow(payload); return; }
      await context.messenger.send(target, { kind: 'Tickets', text: 'Tickets du projet', table: { columns: ['Ticket', 'Statut'],
        rows: Array.from({ length: 25 }, (_, index) => [`Ticket ${index + 1} · https://example.test/ticket/${index + 1}`, index % 2 ? 'Actif' : 'En attente']),
        rowButtons: Array.from({ length: 25 }, (_, index) => ({ label: index === 0 ? 'Ouvrir' : 'Changer',
          action: index === 0 ? 'open' : 'change', value: `ticket_${index + 1}`, bound: true })),
      } });
    },
  };
  const panel = createTablePanels(config, sql, id => id === project.id ? project : undefined, fetcher);
  const registry = new ModuleRegistry([project], undefined, panel), jobs = new JobStore(sql);
  const app = createServer(config, jobs, registry), slack = new Slack(config.SLACK_BOT_TOKEN, fetcher, true);
  function signed(path: string, payload: unknown) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const json = JSON.stringify(payload);
    const raw = path.endsWith('/actions') ? new URLSearchParams({ payload: json }).toString() : json;
    const signature = createHmac('sha256', config.SLACK_SIGNING_SECRET).update(`v0:${timestamp}:${raw}`).digest('hex');
    return app.inject({ method: 'POST', url: path, payload: raw, headers: {
      'content-type': path.endsWith('/actions') ? 'application/x-www-form-urlencoded' : 'application/json',
      'x-slack-request-timestamp': timestamp, 'x-slack-signature': `v0=${signature}` } });
  }
  async function drain() {
    for (const job of (await sql.query("SELECT * FROM jobs WHERE status='queued' ORDER BY created_at")).rows) {
      await dispatchJob(sql, config, registry, slack, job);
      await jobs.complete(job.id);
    }
  }

  try {
    const event = { type: 'event_callback', event_id: 'EvChannel', team_id: actor.team,
      event: { type: 'message', channel: actor.channel, channel_type: 'channel', user: actor.user, text: 'project menu', ts: actor.thread } };
    expect((await signed('/slack/events', event)).statusCode).toBe(200);
    await drain();
    const menu = posts[0];
    const launcher = menu.blocks.flatMap((block: any) => block.child_blocks ?? [])
      .flatMap((block: any) => block.elements ?? []).find((item: any) => item.text?.text.includes('Voir la liste dans Slack'));
    expect(launcher.action_id).toMatch(/^project:controls~/);
    expect(savedRowsBlock(menu.blocks)).toBeUndefined();
    const click = (user: string) => signed('/slack/actions', { type: 'block_actions', team: { id: actor.team }, user: { id: user },
      channel: { id: actor.channel }, message: { ts: menu.ts, thread_ts: actor.thread }, actions: [launcher] });
    expect((await click('UBOB')).statusCode).toBe(200);
    await drain();
    expect(posts).toHaveLength(2);
    expect(updates).toHaveLength(0);
    const card = posts[1], entity = card.metadata.entities[0];
    expect(card).toMatchObject({ channel: actor.channel, thread_ts: actor.thread });
    expect(JSON.stringify(card)).not.toContain('example.test/ticket');
    const view = (user: string) => signed('/slack/events', { ...event, event_id: 'EvCard', event: { type: 'entity_details_requested',
      user, channel: actor.channel, message_ts: card.ts, external_ref: entity.external_ref, entity_url: entity.url, trigger_id: 'test-trigger' } });
    expect((await view('UBOB')).statusCode).toBe(200);
    expect(previews).toHaveLength(0);
    expect((await view(actor.user)).statusCode).toBe(200);
    const preview = new URL(previews[0].metadata.entity_payload.attributes.full_size_preview.preview_url);
    const headers = { authorization: `Bearer ${preview.hash.slice(1)}` };
    const data = () => app.inject({ url: '/tableaux/donnees', headers });
    const action = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/tableaux/ouvrir', headers, payload });
    const table = (await data()).json();
    expect(table.rows).toHaveLength(25);
    expect(table.rows[24][0]).toEqual([{ text: 'Ticket 25 · ' }, { text: 'https://example.test/ticket/25', url: 'https://example.test/ticket/25' }]);
    expect(table.filterColumn).toBe(1);
    expect(table.actions[0]).toEqual([{ label: 'Ouvrir', direct: true }]);
    expect(table.actions[24]).toEqual([{ label: 'Changer', direct: false }]);
    expect((await action({ row: 24, action: 1 })).statusCode).toBe(404);
    expect((await action({ row: 24, action: 0, value: 'forged' })).statusCode).toBe(400);
    expect((await action({ row: 24, action: 0 })).statusCode).toBe(202);
    await drain();
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ channel: actor.channel, ts: menu.ts });
    expect(updates[0].text).toContain('Ticket 25');
    expect(updates[0].text).not.toContain('Ticket 1 ·');
    expect(changeRow).not.toHaveBeenCalled();
    expect((await action({ row: 0, action: 0 })).statusCode).toBe(202);
    await drain();
    expect(openRow).toHaveBeenCalledWith(expect.objectContaining({ action: 'open', timestamp: menu.ts }));
    access = false;
    expect((await data()).statusCode).toBe(401);
    expect((await action({ row: 1, action: 0 })).statusCode).toBe(401);
    access = true;
    await sql.query("UPDATE core_navigation_menus SET content=content || '{\"text\":\"Changed\"}'::jsonb WHERE timestamp=$1", [menu.ts]);
    expect((await data()).statusCode).toBe(401);
  } finally { await app.close(); await db.close(); }
});
