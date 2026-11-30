import { mentionAssistant } from './mention.js';
import { ModuleRegistry } from '../core/modules.js';
import { createHyperdxModule, readHyperdxConfig } from '../modules/hyperdx/index.js';
import type { Sql } from '../core/store.js';
import { readMailConfig } from '../modules/mail/config.js';
import { createMailModule } from '../modules/mail/index.js';
import { createMailFacturesSource } from '../modules/mail/factures.js';
import { createDocumentationModule } from '../modules/documentation/index.js';
import { configuredWorkbook } from '../modules/documentation/sheets.js';
import { readQuestionConfig } from '../core/question-ai.js';
import type { Config } from './config.js';
import { frenchCommand } from './commands.js';
import { readClickupConfig } from '../modules/clickup/config.js';
import { createClickupModule } from '../modules/clickup/index.js';
import { readYousignConfig } from '../modules/yousign/config.js';
import { createYousignModule } from '../modules/yousign/index.js';
import { readDevelopmentConfig } from '../modules/development/config.js';
import { createDevelopmentModule } from '../modules/development/index.js';
import { createFacturesModule, readArchiveConfig, readFacturesConfig } from '../modules/factures/index.js';
import { createCloudInvoices, readCloudInvoicesConfig } from '../modules/factures/google-cloud.js';
import { createConnexionModule } from '../modules/connexion/index.js';
import { createTablePanels } from '../core/table-panels.js';
import type { AssistantModule } from '../core/modules.js';

export function createModules(config: Config, sql: Sql, env: NodeJS.ProcessEnv = process.env) {
  const enabled: AssistantModule[] = [];
  const tablePanels = createTablePanels(config, sql, id => enabled.find(module => module.id === id));
  const factories = {
    connexion: () => createConnexionModule(config.SLACK_TEAM_ID, () => enabled),
    hyperdx: () => createHyperdxModule(readHyperdxConfig(env), config.SLACK_TEAM_ID, config.SLACK_BOT_TOKEN),
    factures: () => {
      const courrier = config.enabledModules.includes('mail') ? createMailFacturesSource(readMailConfig(env)) : undefined;
      const pilot = !courrier || ['FACTURES_GOOGLE_CLIENT_ID', 'FACTURES_GOOGLE_CLIENT_SECRET', 'FACTURES_GOOGLE_REFRESH_TOKEN',
        'FACTURES_SLACK_USER_IDS'].some(key => env[key]?.trim()) || env.FACTURES_MONTHLY_ENABLED === 'true';
      const billing = pilot ? readFacturesConfig(env) : undefined;
      const cloudConfig = readCloudInvoicesConfig(env);
      if (cloudConfig && !billing) throw new Error('Google Cloud invoices require the Factures production recipients.');
      const cloud = cloudConfig && billing ? createCloudInvoices(cloudConfig, sql, { team: config.SLACK_TEAM_ID,
        publicUrl: config.PUBLIC_URL, signingSecret: config.SLACK_SIGNING_SECRET, recipients: billing.recipients }) : undefined;
      return createFacturesModule(billing, readArchiveConfig(env), config.SLACK_TEAM_ID, fetch, Date.now, courrier, cloud);
    },
    mail: () => createMailModule({ ...readMailConfig(env), PUBLIC_URL: config.PUBLIC_URL }, sql, config.SLACK_BOT_TOKEN),
    documentation: () => createDocumentationModule(sql, readQuestionConfig(env), config.SLACK_BOT_TOKEN, configuredWorkbook(env, config.SLACK_TEAM_ID)),
    clickup: () => createClickupModule({ ...readClickupConfig(env), PUBLIC_URL: config.PUBLIC_URL }, sql),
    yousign: () => createYousignModule({ ...readYousignConfig(env), SLACK_TEAM_ID: config.SLACK_TEAM_ID, SLACK_BOT_TOKEN: config.SLACK_BOT_TOKEN }, sql),
    development: () => createDevelopmentModule({ ...readDevelopmentConfig(env), SLACK_TEAM_ID: config.SLACK_TEAM_ID, SLACK_BOT_TOKEN: config.SLACK_BOT_TOKEN }, sql),
  };
  for (const id of config.enabledModules) {
    if (!Object.hasOwn(factories, id)) throw new Error(`Unknown enabled module: ${id}`);
    enabled.push({ ...factories[id as keyof typeof factories](), ...(id === 'mail' ? { aliases: ['courrier'] } : {}),
      normalizeText: (text: string) => frenchCommand(id, text) });
  }
  return new ModuleRegistry(enabled, mentionAssistant(readQuestionConfig(env)), tablePanels);
}
