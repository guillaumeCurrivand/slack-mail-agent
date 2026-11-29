import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { digest, opaque } from './crypto.js';
import { embeddedTablePage } from './embedded-table.js';
import { uid, type Actor } from './identity.js';
import type { AssistantModule, WorkObjectRequest } from './modules.js';
import { Navigation, savedMenuContent, tablePageForRow, type MenuPage, type MenuTarget } from './navigation.js';
import { cellText, embeddedTableCell, SlackDeliveryRejected, workObjectMetadata, type AgentMessage, type Button, type Messenger } from './slack.js';
import { JobStore, type Sql } from './store.js';

type PanelConfig = { PUBLIC_URL: string; SLACK_TEAM_ID: string; SLACK_SIGNING_SECRET: string; SLACK_BOT_TOKEN: string };
const tableType = 'mayassistant-table';
const connexionType = 'connexion-table';
const paths = { [tableType]: '/tableaux', [connexionType]: '/connexion/tableau' };
type PanelType = keyof typeof paths;
const uuid = z.uuid();
const userId = /^[UW][A-Z0-9]+$/, channelId = /^[DCG][A-Z0-9]+$/, timestampPattern = /^\d+\.\d+$/;
const claims = z.object({ sub: z.string().regex(userId), channel: z.string().regex(channelId), timestamp: z.string().regex(timestampPattern),
  table: uuid, jti: z.string().regex(/^[a-z0-9_-]{1,120}$/i), exp: z.number() });
const rowIndex = z.number().int().nonnegative();
const rowRequest = z.strictObject({ row: rowIndex, action: rowIndex.default(0) });
const revision = (content: AgentMessage) => digest(JSON.stringify(content));
const unavailable = 'Ce tableau est indisponible. Rouvrez la liste dans Slack, puis demandez son tableau interactif.';

export function createTablePanels(config: PanelConfig, database: Sql, findModule: (id: string) => AssistantModule | undefined, fetcher: typeof fetch = fetch) {
  const key = createHmac('sha256', config.SLACK_SIGNING_SECRET).update('mayassistant:connexion-table:v1').digest();
  const url = (type: PanelType, id: string) => `${config.PUBLIC_URL}${paths[type]}/${id}`;
  const supports = (type: unknown): type is PanelType => type === tableType || (type === connexionType && !!findModule('connexion'));
  const canRead = async (actor: Actor, content: AgentMessage) => actor.channel.startsWith('D') ||
    !!(content.tableChannelModule && await findModule(content.tableChannelModule)?.channelAccess?.(actor));

  async function savedTable(actor: Actor, type: PanelType, card: MenuTarget) {
    const saved = await savedMenuContent(database, actor, card);
    const object = saved?.workObject;
    if (!object || object.id !== card.id || object.type !== type || object.url !== url(type, card.id)) return;
    const source = saved.tableSource;
    const content = source ? await savedMenuContent(database, actor, source) : saved;
    if (!content?.table || (source && source.revision !== revision(content)) || !await canRead(actor, content)) return;
    return { object, content, table: content.table, source: source ?? card, thread: source?.thread };
  }

  async function open(actor: Actor, type: PanelType, request: WorkObjectRequest) {
    if (actor.team !== config.SLACK_TEAM_ID || !uuid.safeParse(request.id).success || request.url !== url(type, request.id)) return;
    const saved = await savedTable(actor, type, { id: request.id, timestamp: request.timestamp });
    if (!saved) return;
    const token = await new SignJWT({ channel: actor.channel, timestamp: request.timestamp, table: request.id })
      .setProtectedHeader({ alg: 'HS256' }).setIssuer(config.PUBLIC_URL).setAudience(type)
      .setSubject(actor.user).setJti(request.eventId).setExpirationTime('5m').sign(key);
    // The URL fragment avoids passing the bearer token through HTTP proxy logs.
    const response = await fetcher('https://slack.com/api/entity.presentDetails', {
      method: 'POST', headers: { Authorization: `Bearer ${config.SLACK_BOT_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ trigger_id: request.trigger, metadata: workObjectMetadata(saved.object, `${request.url}#${token}`) }),
      signal: AbortSignal.timeout(2200),
    });
    if (!response.ok || (await response.json() as { ok?: boolean }).ok !== true) throw new Error('Slack did not open the table panel.');
  }

  async function session(request: FastifyRequest, type: PanelType) {
    if (!supports(type)) return;
    const token = /^Bearer ([\w.-]{1,2048})$/.exec(request.headers.authorization ?? '')?.[1];
    if (!token) return;
    const verified = await jwtVerify(token, key, { issuer: config.PUBLIC_URL, audience: type, algorithms: ['HS256'] }).catch(() => undefined);
    const result = claims.safeParse(verified?.payload);
    if (!result.success) return;
    const { sub, table, channel, timestamp, jti } = result.data;
    const actor = { team: config.SLACK_TEAM_ID, user: sub, channel };
    const saved = await savedTable(actor, type, { id: table, timestamp });
    if (saved) return { ...saved, actor: { ...actor, ...(saved.thread ? { thread: saved.thread } : {}) }, jti };
  }

  function readOnlyAction(button: Button, source: MenuTarget, actor: Actor, content: AgentMessage) {
    if (!button.value.startsWith(`${source.id}|`)) return;
    const [module, action] = button.action.split(':');
    const value = button.value.slice(source.id.length + 1);
    if (button.action === 'core:navigate' && actor.channel.startsWith('D') && /^[a-z][a-z0-9_-]*(?::[a-z][a-z0-9_-]*)?$/.test(value)) {
      return { module: 'core', payload: { type: 'navigation', value: button.value, newMessage: true } };
    }
    if (!module || !action || button.action !== `${module}:${action}` ||
        (!actor.channel.startsWith('D') && module !== content.tableChannelModule)) return;
    const owner = findModule(module);
    if (owner?.readOnlyTableActions?.includes(action) && owner.menuActions?.includes(action) &&
        (actor.channel.startsWith('D') || owner.channelActions?.includes(action))) return { module, payload: { type: 'menu_action', action, value: button.value } };
  }

  function allowEmbed(request: FastifyRequest, reply: FastifyReply) {
    const origin = request.headers.origin;
    reply.header('Cache-Control', 'no-store').header('Vary', 'Origin');
    if (origin === 'null') reply.header('Access-Control-Allow-Origin', 'null');
    return origin === undefined || origin === 'null' || origin === config.PUBLIC_URL;
  }

  function registerRoutes(app: FastifyInstance) {
    for (const type of [tableType, connexionType] as const) {
      const path = paths[type];
      app.get<{ Params: { id: string } }>(`${path}/:id`, async (request, reply) => {
        if (!supports(type) || !uuid.safeParse(request.params.id).success) return reply.code(404).send();
        const nonce = opaque();
        return reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer')
          .header('X-Content-Type-Options', 'nosniff')
          .header('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src ${config.PUBLIC_URL}; base-uri 'none'; form-action 'none'; frame-ancestors https://*.slack.com https://*.slack-gov.com https://*.slack-mcps.com https://slack-mcps-host.com`)
          .send(embeddedTablePage(nonce, path));
      });
      for (const [route, method] of [['donnees', 'GET'], ['ouvrir', 'POST']] as const) {
        app.options(`${path}/${route}`, async (request, reply) => {
          if (!allowEmbed(request, reply)) return reply.code(403).send();
          return reply.header('Access-Control-Allow-Methods', method).header('Access-Control-Allow-Headers', 'Authorization, Content-Type').code(204).send();
        });
      }
      app.get(`${path}/donnees`, async (request, reply) => {
        if (!allowEmbed(request, reply)) return reply.code(403).send();
        const current = await session(request, type);
        if (!current) return reply.code(401).send();
        const { columns, rows, literalText, rowButtons } = current.table;
        const filterColumn = columns.findIndex((heading, index) => {
          if (!/^(?:Accès|Statut|État(?: enregistré)?|Type|Visibilité|Priorité)$/.test(heading)) return false;
          const values = new Set(rows.map(row => cellText(row[index] ?? '')).filter(value => value && value.length <= 100));
          return values.size >= 2 && values.size <= 30;
        });
        return { title: current.content.kind ?? 'Tableau', columns, rows: rows.map(row => row.map(cell => embeddedTableCell(cell, literalText))),
          ...(type === connexionType ? { filterColumn: columns.indexOf('Accès') } : filterColumn < 0 ? {} : { filterColumn }),
          ...(rowButtons ? { actions: rowButtons.map(row => row ? [row].flat().map(button => ({ label: button.label,
            direct: !!readOnlyAction(button, current.source, current.actor, current.content) })) : []) } : {}),
        };
      });
      app.post(`${path}/ouvrir`, async (request, reply) => {
        if (!allowEmbed(request, reply)) return reply.code(403).send();
        const current = await session(request, type);
        if (!current) return reply.code(401).send();
        const input = rowRequest.safeParse(JSON.parse(String(request.body ?? 'null')));
        if (!input.success) return reply.code(400).send();
        const { row, action } = input.data;
        const actions = current.table.rowButtons?.[row];
        const button = actions && [actions].flat()[action];
        if (!button) return reply.code(404).send();
        const { actor, content, source } = current;
        const target = readOnlyAction(button, source, actor, content);
        if (!target && current.content.workObject) return reply.code(404).send();
        const namespace = content.tableChannelModule ?? 'core';
        const fallback = { module: namespace, payload: { type: namespace === 'core' ? 'control_navigation' : 'menu_action',
          action: 'controls', value: `${source.id}|0|${tablePageForRow(content, row)}|wrapped` } };
        const { module, payload } = target ?? fallback;
        await new JobStore(database).enqueue(`tableau:${current.object.id}:${current.jti}:${row}:${action}`, actor,
          { ...payload, timestamp: source.timestamp }, module);
        return reply.code(202).send({ ok: true });
      });
    }
  }

  async function publish(actor: Actor, eventId: string, sql: Sql, messenger: Messenger, target: MenuTarget) {
    const content = await savedMenuContent(sql, actor, target);
    if (!content?.table?.rows.length || content.workObject || !await canRead(actor, content)) return;
    const id = uid(), channel = /^[CG]/.test(actor.channel);
    const source = { ...target, revision: revision(content), ...(channel && actor.thread ? { thread: actor.thread } : {}) };
    await new Navigation(sql, messenger).show(channel ? actor : { ...actor, thread: undefined }, eventId, {
      text: 'Ouvrez la carte pour consulter le tableau interactif.',
      tableSource: source, workObject: { id, type: tableType, url: url(tableType, id), title: 'Tableau interactif' },
    }, null);
  }

  return { supports, open, registerRoutes, publish,
    async launch(actor: Actor, eventId: string, sql: Sql, messenger: Messenger, value: unknown, timestamp: unknown) {
      const bound = await new Navigation(sql, messenger).boundTarget(actor, value, timestamp);
      if (bound?.value !== 'table') return;
      try {
        await publish(actor, eventId, sql, messenger, bound.target);
      } catch (error) {
        if (!(error instanceof SlackDeliveryRejected) || !['invalid_metadata_format', 'invalid_metadata_schema', 'missing_scope'].includes(error.code ?? '')) throw error;
        await messenger.send(actor, { text: unavailable });
      }
    },
    launchConnexion(actor: Actor, eventId: string, page: MenuPage, sql: Sql, messenger: Messenger) {
      const id = uid();
      return new Navigation(sql, messenger).show(actor, eventId, { ...page, buttons: [],
        text: 'Ouvrez la carte pour consulter le tableau interactif. Le tableau classique est disponible avec connexion.',
        workObject: { id, type: connexionType, url: url(connexionType, id), title: 'Connexion · Tableau interactif' },
      }, null);
    },
  };
}
