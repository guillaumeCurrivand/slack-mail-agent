import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { budgetReport, type Budget } from './budget.js';
import type { Actor, IntegrationActor } from './identity.js';
import { mapRowActions, type Button, type Messenger } from './slack.js';
import { Navigation, type MenuPage } from './navigation.js';
import type { Sql } from './store.js';
import { logicalAction } from './presentation.js';
import type { createTablePanels } from './table-panels.js';

export type JobPayload = Record<string, unknown>;
export type RoutedJob = { module: string; payload: JobPayload };
export type WorkObjectRequest = { id: string; url: string; trigger: string; timestamp: string; eventId: string };
export type ModuleContext = { sql: Sql; budget: Budget; messenger: Messenger; requestedAt: Date };
export type IntegrationContext = Pick<ModuleContext, 'sql' | 'messenger' | 'requestedAt'>;
/** Private connection summary and an existing module page that manages it. */
export type ConnectionItem = { name: string; scope: 'personal' | 'workspace'; status: string; account?: string; page: string };
const namespaceMessage = (message: MenuPage, moduleId: string): MenuPage => {
  const button = (control: Button): Button => ({ ...control,
    action: control.action.includes(':') ? control.action : `${control.scope === 'core' ? 'core' : moduleId}:${control.action}`,
  });
  return { ...message,
    ...(message.buttons ? { buttons: message.buttons.map(button) } : {}),
    ...(message.table?.rowButtons ? { table: { ...message.table, rowButtons: message.table.rowButtons.map(row => mapRowActions(row, button)) } } : {}),
  };
};
export interface AssistantModule {
  id: string;
  description: string;
  name?: string;
  /** Static, module-owned user guide. Reading it never invokes the handler or providers. */
  help?: { text: string; topics?: readonly { label: string; text: string }[] };
  aliases?: readonly string[];
  normalizeText?(text: string): string;
  menu?(actor: Actor, page: string, context: Pick<ModuleContext, 'sql'>): Promise<MenuPage>;
  connections?(actor: Actor, sql: Sql): Promise<ConnectionItem[]>;
  menuActions?: readonly string[];
  /** Explicit opt-in to signed channel commands/actions; access is checked again at dispatch. */
  channelActions?: readonly string[];
  channelAccess?(actor: Actor): Promise<boolean>;
  /** A static handoff shown instead of running this Module in a DM. */
  channelOnly?: string;
  /** Read-only knowledge available in a private mention. */
  answerQuestion?(actor: Actor, question: string, eventId: string, context: ModuleContext): Promise<string>;
  /** Slack's short-lived form triggers must be exchanged before queued work. */
  forms?: {
    openActions: readonly string[];
    callbacks: readonly string[];
    open(actor: Actor, input: { value: string; trigger: string; timestamp?: string }, eventId: string): Promise<void>;
    submit(actor: Pick<Actor, 'team' | 'user'>, view: { callback_id: string; private_metadata: string; state?: { values?: unknown } }): Promise<Record<string, unknown>>;
    suggest?(actor: Pick<Actor, 'team' | 'user'>, input: { form: string; block: string; action: string; query: string }): Promise<Record<string, unknown>>;
  };
  workOperations?: readonly { key: string; label: string; commands: readonly string[]; action: string }[];
  legacyActions?: readonly string[];
  initialize?(sql: Sql): Promise<void>;
  registerRoutes?(app: FastifyInstance): void;
  /** Bound menu actions that only read and display an existing screen. */
  readOnlyTableActions?: readonly string[];
  /** Opt-in signed channel receipt. Only durable enqueue belongs on this path. */
  receiveChannel?(actor: Actor, payload: JobPayload, eventId: string): Promise<void>;
  cleanup?(pool: Pool): Promise<void>;
  handle(actor: Actor, payload: JobPayload, eventId: string, context: ModuleContext): Promise<void>;
  handleIntegration?(actor: IntegrationActor, payload: JobPayload, eventId: string, context: IntegrationContext): Promise<Date | void>;
}

/** Built-in trusted modules. Only enabled modules are constructed and registered. */
export class ModuleRegistry {
  private modules = new Map<string, AssistantModule>();
  private prefixes = new Map<string, AssistantModule>();
  private legacyActions = new Map<string, string>();
  constructor(modules: AssistantModule[], private readonly mention?: (actor: Actor, question: string, eventId: string, context: ModuleContext, modules: AssistantModule[]) => Promise<void>,
    readonly tablePanels?: ReturnType<typeof createTablePanels>) {
    for (const module of modules) {
      if (!/^[a-z][a-z0-9_-]*$/.test(module.id) || ['core', 'help', 'budget', 'menu', 'hello', 'hi', 'aide', 'bonjour', 'salut'].includes(module.id) || this.modules.has(module.id)) throw new Error('Invalid or duplicate module identifier.');
      this.modules.set(module.id, module);
      for (const prefix of [module.id, ...module.aliases ?? []]) {
        if (!/^[a-z][a-z0-9_-]*$/.test(prefix) || ['core', 'help', 'budget', 'menu', 'hello', 'hi', 'aide', 'bonjour', 'salut'].includes(prefix) || this.prefixes.has(prefix)) throw new Error('Invalid or duplicate module prefix.');
        this.prefixes.set(prefix, module);
      }
      for (const action of module.legacyActions ?? []) {
        if (action.includes(':') || this.legacyActions.has(action)) throw new Error('Duplicate or invalid legacy action.');
        this.legacyActions.set(action, module.id);
      }
    }
  }
  all() { return [...this.modules.values()]; }
  enabledIds() { return ['core', ...this.modules.keys()]; }
  acceptsChannel(job: RoutedJob) {
    if (job.module === 'core' && job.payload.type === 'table_panel') return !!this.tablePanels;
    const module = this.modules.get(job.module);
    return !!module?.channelAccess && (job.payload.type === 'text' || module.channelActions?.includes(String(job.payload.action)) === true);
  }
  formAction(job: RoutedJob) {
    const forms = this.modules.get(job.module)?.forms;
    return job.payload.type === 'menu_action' && forms?.openActions.includes(String(job.payload.action)) ? forms : undefined;
  }
  formSubmission(callback: string) {
    if (!/^[a-z][a-z0-9_-]*:[a-z][a-z0-9_-]*$/.test(callback)) return;
    const [id, name] = callback.split(':');
    const forms = this.modules.get(id!)?.forms;
    return forms?.callbacks.includes(name!) ? forms : undefined;
  }
  async dispatchIntegration(job: RoutedJob, actor: IntegrationActor, eventId: string, context: IntegrationContext) {
    const module = this.modules.get(job.module);
    if (!module?.handleIntegration) throw new Error('Integration module is not enabled.');
    return module.handleIntegration(actor, job.payload, eventId, context);
  }
  operation(job: RoutedJob): NonNullable<AssistantModule['workOperations']>[number] | undefined {
    const module = this.modules.get(job.module);
    return module?.workOperations?.find(operation => job.payload.type === 'text'
      ? operation.commands.includes(String(job.payload.text ?? '').trim().toLowerCase())
      : job.payload.type === 'menu_action' && job.payload.action === operation.action);
  }
  text(text: string): RoutedJob {
    const [prefix = '', rest = ''] = text.trim().split(/\s+([\s\S]*)/, 2);
    const id = prefix.toLowerCase(), module = this.prefixes.get(id);
    if (module) return { module: module.id, payload: { type: 'text', text: module.normalizeText?.(rest.trim()) || rest.trim() || 'help' } };
    if (['aide', 'bonjour', 'salut'].includes(id) && !rest) text = ({ aide: 'help', bonjour: 'hello', salut: 'hi' } as Record<string, string>)[id]!;
    return { module: 'core', payload: { type: 'text', text: text.trim() } };
  }
  action(action: string, value: string): RoutedJob {
    const normalized = logicalAction(action);
    if (!normalized) return { module: 'core', payload: { type: 'unavailable' } };
    action = normalized;
    if (action === 'core:menu') return { module: 'core', payload: { type: 'text', text: 'menu' } };
    if (action === 'core:navigate') return { module: 'core', payload: { type: 'navigation', value } };
    if (action === 'core:controls') return { module: 'core', payload: { type: 'control_navigation', value } };
    if (action === 'core:table_panel') return { module: 'core', payload: { type: 'table_panel', value } };
    const separator = action.indexOf(':');
    const id = separator > 0 ? action.slice(0, separator) : this.legacyActions.get(action);
    const name = separator > 0 ? action.slice(separator + 1) : action;
    if (id && name && this.modules.has(id)) return { module: id, payload: { type: this.modules.get(id)!.menuActions?.includes(name) ? 'menu_action' : 'action', action: name, value } };
    return { module: 'core', payload: { type: 'unavailable' } };
  }
  async dispatch(job: RoutedJob, actor: Actor, eventId: string, context: ModuleContext) {
    const channel = /^[CG]/.test(actor.channel);
    if (job.module === 'core' && job.payload.type === 'table_panel') {
      return this.tablePanels?.launch(actor, eventId, context.sql, context.messenger, job.payload.value, job.payload.timestamp);
    }
    if (job.module === 'core' && job.payload.type === 'mention') {
      return this.mention?.(actor, String(job.payload.text), eventId, context, channel ? [] : this.all().filter(m => m.answerQuestion));
    }
    if (channel) {
      const module = this.modules.get(job.module);
      if (!module?.channelAccess || !await module.channelAccess(actor)) return;
    }
    if (job.module === 'core') {
      const navigation = new Navigation(context.sql, context.messenger);
      if (job.payload.type === 'operation_busy') return navigation.show(actor, eventId, {
        kind: "Traitement en cours", text: `Un traitement était déjà en cours à la réception de cette demande. Demande existante : ${job.payload.original}. Ouvrez le menu pour continuer.`,
        buttons: [{ label: 'Menu', action: 'core:menu', value: '' }],
      });
      if (job.payload.type === 'navigation') {
        const destination = await navigation.target(actor, job.payload.value, job.payload.timestamp);
        if (!destination) return navigation.show(actor, eventId, { kind: "Menu indisponible", text: "Ce menu est indisponible. Envoyez menu pour en ouvrir un nouveau.", buttons: [{ label: 'Menu', action: 'core:menu', value: '' }] });
        return navigation.show(actor, eventId, await this.page(destination.page, actor, context), job.payload.newMessage === true ? null : destination.target);
      }
      if (job.payload.type === 'control_navigation') return navigation.controls(actor, eventId, job.payload.value, job.payload.timestamp);
      if (job.payload.type === 'text' && String(job.payload.text).toLowerCase() === 'budget') {
        return context.messenger.send(actor, { text: await budgetReport(context.budget) });
      }
      if (job.payload.type === 'text' && ['menu', 'help', 'hello', 'hi'].includes(String(job.payload.text).toLowerCase())) {
        return navigation.show(actor, eventId, await this.page(String(job.payload.text).toLowerCase() === 'help' ? 'help' : 'main', actor, context));
      }
      return navigation.show(actor, eventId, { kind: "Aide", text: `Commencez chaque demande par le préfixe d’un module activé. Cette demande n’a été transmise à aucun module.\n${this.all().map(m => `${m.id} — ${m.description}. Envoyez ${m.aliases?.[0] ?? m.id} aide.`).join('\n') || "Aucun module n’est actuellement activé."}\nCommandes communes : menu, aide, budget. Envoyez menu si un bouton ne fonctionne plus.`, buttons: [{ label: 'Menu', action: 'core:menu', value: '' }] });
    }
    const module = this.modules.get(job.module);
    if (!module) throw new Error('Module is not enabled.');
    if (!channel && module.help && job.payload.type === 'text' && String(job.payload.text).trim().toLowerCase() === 'help') {
      return new Navigation(context.sql, context.messenger).show(actor, eventId, await this.page(`help:module_${module.id}`, actor, context));
    }
    if (!channel && module.channelOnly) return context.messenger.send(actor, { kind: module.name, text: module.channelOnly });
    const namespace = (message: MenuPage) => namespaceMessage(message, module.id);
    let pagedMessageIndex = 0;
    const messenger: Messenger = { prepare: namespace, tablePanels: context.messenger.tablePanels,
      publishTablePanel: context.messenger.publishTablePanel, replyTarget: context.messenger.replyTarget?.bind(context.messenger), send: (recipient, message) => {
      const prepared = namespace(message);
      if (context.messenger.post && context.messenger.update)
        return new Navigation(context.sql, context.messenger, channel ? module.id : 'core').show(recipient, `${eventId}:answer:${pagedMessageIndex++}`, prepared);
      return context.messenger.send(recipient, prepared);
    },
      ...(context.messenger.post ? { post: (recipient: Actor, message: MenuPage) => context.messenger.post!(recipient, namespace(message)) } : {}),
      ...(context.messenger.update ? { update: (recipient: Actor, timestamp: string, message: MenuPage) => context.messenger.update!(recipient, timestamp, namespace(message)) } : {}),
    };
    await module.handle(actor, job.payload, eventId, { ...context, messenger });
  }

  private async page(destination: string, actor: Actor, context: ModuleContext): Promise<MenuPage> {
    const back = [{ label: "Retour au menu", page: 'main' }];
    if (destination === 'main') return { kind: 'Menu', text: `${this.all().length ? "Choisissez un module ou une commande commune." : "Aucun module n’est actuellement activé."}\nEnvoyez menu pour ouvrir un nouveau menu si un bouton ne fonctionne plus.`, links: [
      ...this.all().map(module => ({ label: module.name ?? module.id, page: `${module.id}:main` })),
      { label: 'Budget', page: 'budget' }, { label: "Aide", page: 'help' },
    ] };
    if (destination === 'budget') return { kind: 'Budget', text: await budgetReport(context.budget), links: back };
    if (destination === 'help') return { kind: "Aide — guide de l’assistant", text: [
      'L’assistant réunit les modules ci-dessous. Choisissez leur aide pour connaître toutes leurs capacités, commandes et exemples.',
      '*Commandes communes*\n• menu : ouvrir un nouveau menu avec les modules activés.\n• aide (ou help) : ouvrir ce guide.\n• budget : consulter les dépenses d’IA enregistrées et les montants réservés, au total et par module, pour le mois civil UTC.\n• bonjour / salut (hello / hi) : ouvrir le menu.',
      '*Choisir un module*\nMentionnez @Mayassistant pour poser une question. Pour les commandes, commencez par le préfixe du module. <préfixe> aide ouvre son guide ; un préfixe seul ouvre également son aide. Ouvrir un menu ne change pas le routage des messages suivants. Les commandes anglaises restent compatibles.',
      '*Modules activés*\n' + (this.all().map(module => `${module.name ?? module.id} — ${module.description}.\nPréfixe : ${module.aliases?.[0] ?? module.id}. Guide : ${module.aliases?.[0] ?? module.id} aide.`).join('\n\n') || 'Aucun module n’est actuellement activé.'),
      '*Données et confirmations*\nLes modules personnels restent privés en DM. Certains modules proposent une interface dans les canaux, gèrent des données partagées ou publient des notifications : leur guide précise qui peut voir les données et les changements. Une confirmation porte sur la proposition affichée ; un message en langage naturel ne la remplace pas.',
      '*Coûts et démarrage*\nLire l’aide et parcourir les menus n’utilise pas d’IA. Les boutons de lancement peuvent démarrer une analyse payante. Les modules qui utilisent OpenAI partagent le plafond mensuel configuré ; budget affiche l’usage. Les demandes incertaines conservent leur réservation. Les guides identifient les parcours gratuits et les éventuelles facturations externes séparées.',
      '*Reprendre une consultation*\nPrécédent/Suivant parcourent les contenus longs dans le même message. Les boutons sont réservés à leur utilisateur et à leur conversation. Envoyez menu ou aide si un bouton est expiré ou indisponible. Relire une proposition ne renouvelle pas son délai de confirmation.',
    ].join('\n\n'), links: [...this.all().map(module => ({ label: `Aide : ${module.name ?? module.id}`, page: `help:module_${module.id}` })), ...back] };
    if (destination.startsWith('help:')) {
      const guide = /^help:module_(.+)$/.exec(destination);
      const detail = /^help:topic_(\d+)_(.+)$/.exec(destination);
      const id = guide?.[1] ?? detail?.[2], topic = detail?.[1];
      const module = this.modules.get(id!);
      if (!module) return { kind: 'Aide indisponible', text: 'Ce module n’est pas activé. Revenez au guide pour consulter les modules disponibles.', links: [{ label: 'Retour à l’aide', page: 'help' }, ...back] };
      const section = topic !== undefined && /^\d+$/.test(topic) ? module.help?.topics?.[Number(topic)] : undefined;
      if (topic !== undefined && !section) return { kind: 'Aide indisponible', text: 'Cette rubrique est indisponible. Ouvrez à nouveau l’aide du module.', links: [{ label: 'Retour à l’aide du module', page: `help:module_${module.id}` }, ...back] };
      return { kind: `Aide — ${section?.label ?? module.name ?? module.id}`,
        text: section?.text ?? module.help?.text ?? `${module.description}. Envoyez ${module.aliases?.[0] ?? module.id} aide.`,
        links: [
          ...(section ? [{ label: 'Retour à l’aide du module', page: `help:module_${module.id}` }] : (module.help?.topics ?? []).map((entry, index) => ({ label: entry.label, page: `help:topic_${index}_${module.id}` }))),
          { label: 'Ouvrir le module', page: `${module.id}:main` }, { label: 'Retour à l’aide', page: 'help' }, ...back,
        ],
      };
    }
    const [id, section = 'main'] = destination.split(':');
    const module = this.modules.get(id!);
    if (!module) return { kind: "Module indisponible", text: "Ce module n’est pas activé. Aucun traitement n’a été lancé.", links: back };
    if (module.channelOnly && /^D/.test(actor.channel)) return { kind: module.name, text: module.channelOnly, links: [{ label: 'Aide du module', page: `help:module_${module.id}` }, ...back] };
    if (section === 'help' && module.help) return this.page(`help:module_${module.id}`, actor, context);
    const page = module.menu ? await module.menu(actor, section, context) : { kind: module.name ?? module.id, text: `${module.description}. Envoyez ${module.aliases?.[0] ?? module.id} aide.` };
    return { ...namespaceMessage(page, module.id),
      recordChoices: page.recordChoices?.map(link => ({ ...link, page: `${module.id}:${link.page}` })),
      links: [...(page.links ?? []).map(link => ({ ...link, page: `${module.id}:${link.page}` })),
        ...(module.help && !page.links?.some(link => link.page === 'help') ? [{ label: 'Aide du module', page: `help:module_${module.id}` }] : []), ...back] };
  }
}
