# Updating production

## Activation du module Connexion

Déployez le commit qui contient [Connexion](connexion.md), puis ajoutez `connexion` à `ENABLED_MODULES` dans le `.env` privé en gardant les autres modules. Redémarrez l’app. Les autorisations existantes suffisent. Aucune autre variable et aucune migration manuelle ne sont nécessaires.

Après le redémarrage, envoyez `connexion` en DM. Vérifiez les états pour votre compte et ouvrez Gmail ou ClickUp avec **Ouvrir**. Le module propriétaire doit afficher son écran de gestion et demander sa confirmation habituelle avant une déconnexion.

## Activation des tableaux interactifs

Déployez le commit sur `main`. Dans les réglages de l’app Slack Mayassistant, activez **Work Object Previews** pour le type **Item**, ajoutez le domaine HTTPS de `PUBLIC_URL` à la liste des domaines intégrables et abonnez l’app à l’événement bot `entity_details_requested`. Si Connexion a déjà été configuré, ces réglages couvrent tous les tableaux. Le manifeste contient cet événement. [Documentation Slack](https://docs.slack.dev/messaging/work-objects-embeds/)

Les tableaux réutilisent l’origine HTTPS, le jeton du bot, le secret de signature Slack et le stockage de navigation existants. Aucune nouvelle variable d’environnement, permission Slack ou migration manuelle n’est nécessaire. En cas de déploiement manuel, utilisez le script serveur qui sauvegarde la base et vérifie le démarrage.

```sh
cd /opt/slack-mail-agent
bash scripts/deploy.sh
```

Rouvrez une liste et vérifiez que la carte **Tableau interactif** s’affiche automatiquement. Choisissez **Ouvrir dans le panneau latéral** sur la carte, puis vérifiez une valeur longue, la recherche et une action par ligne. **Voir la liste dans Slack** affiche les lignes et leurs boutons dans le message d’origine. Une action de sélection des statuts ClickUp doit afficher cette liste avant que le clic Slack enregistre la sélection. Dans un canal Développement autorisé, vérifiez que la carte reste dans le fil d’origine et qu’un autre utilisateur doit ouvrir son propre tableau. Vérifiez aussi le raccourci `connexion tableau` en DM si le module Connexion est actif.

## Activation du module Factures

Déployez la version qui contient le module avant d’ajouter `factures` à `ENABLED_MODULES`. Pour activer le pilote, configurez l’accès Gmail en lecture seule, le libellé et les utilisateurs autorisés dans le `.env` privé. Le [guide Factures](factures.md#configuration) décrit les variables et les contrôles de démarrage. Les tables sont créées automatiquement au démarrage. Les permissions Slack existantes couvrent les messages privés.

```sh
cd /opt/slack-mail-agent
git pull --ff-only origin main &&
docker compose up -d --build app &&
curl -fsS --retry 10 --retry-all-errors http://127.0.0.1:3001/ready
```

Commencez par la [vérification en DM](factures.md#vérification-après-activation) avant d’activer le récapitulatif mensuel.

La sélection d’un libellé dans une boîte connectée à Courrier utilise les réglages et permissions existants. Activez `mail` et `factures`. Au démarrage, l’app crée la table de sélection personnelle. Vérifiez **Factures → Utiliser ma boîte Courrier** et le retrait du libellé dans un DM. Voir [le parcours Courrier](factures.md#utiliser-ma-boîte-courrier).

### Activation de la collecte Google Cloud

Déployez la version qui contient le collecteur sur `main`. Dans le `.env` du VPS, ajoutez `FACTURES_CLOUD_BILLING_ACCOUNT` et `FACTURES_CLOUD_INGEST_TOKEN` en conservant la configuration de production qui autorise les destinataires Slack. L’app crée sa table au démarrage. Le proxy doit accepter les PDF destinés à `POST /factures/google-cloud/AAAA-MM/NUMERO` jusqu’à 10 Mio et garder l’en-tête `Authorization` hors de ses journaux.

```sh
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh
```

En présence du déploiement automatique, appliquez ces deux variables par une recréation du seul conteneur `app` après le passage du commit. Lancez l’import ponctuel depuis le poste de collecte, demandez le relevé du mois en DM et ouvrez le PDF. Vérifiez aussi que le même import ne crée qu’une ligne. [Configuration du poste](factures.md#collecter-les-pdf-google-cloud)

## Mention replies

Use the existing message.im, message.channels and message.groups subscriptions in the [Slack manifest](../slack-manifest.json). In a channel, invite the bot and select its Slack mention from autocomplete. No new scopes, database migration or environment variables are required. General AI questions use the existing OpenAI configuration. Private Documentation answers also need the workbook setup below.

After rebuilding the app, send `@Mayassistant Tell me which time is it` in a channel and check for the Paris time in its thread. In a DM, mention the bot and ask for a known project description. Verify the prose and its Sheets link, then send the same question without a mention and check that it produces no conversational answer. Check `menu` and `documentation classeur` separately.

## Documentation workbook

Deploying the code leaves the workbook disabled until you configure both values. Enable the Google Sheets API in the service account’s Google Cloud project and share the specific workbook with its `client_email` as **Editor**. Keep general access restricted. Use a dedicated service account and ensure the workbook contains only data intended for Documentation users.

In the private `/opt/slack-mail-agent/.env`, set `DOCUMENTATION_SPREADSHEET_ID` to the part between `/d/` and `/edit` in the workbook URL. Set `DOCUMENTATION_GOOGLE_SERVICE_ACCOUNT_JSON` to the account’s complete single-line JSON enclosed in single quotes. Preserve JSON’s literal `\n` escapes in `private_key`. Keep the identifier and credentials off GitHub and out of Slack. Keep the four connected tab names and put column headings in row 1. The module discovers named columns when it reads the tab. See the [workbook contract](documentation.md#live-google-sheets-workbook). Keep `documentation` in `ENABLED_MODULES`.

From the server, deploy the reviewed `main` release or reload the private environment after the automatic deployment:

```sh
cd /opt/slack-mail-agent
git pull --ff-only origin main &&
docker compose up -d --build app &&
curl -fsS --retry 10 --retry-all-errors http://127.0.0.1:3001/ready
```

Startup creates the module's write-coordination index. The full CRUD update uses the same Editor share, credentials and schema. In a private DM, send `documentation classeur` and open each tab. For a live check, append an agreed test row with **Ajouter une ligne** and confirm it appears in Sheets. Edit its field in Sheets and refresh Slack, then edit it in Slack and verify the cell in Sheets. Finally, review and confirm **Supprimer la ligne** for that same test row. To disable workbook access, remove both private values and recreate the app container. The structured inventory remains available.

To enable the optional HyperDX digest on an existing deployment, follow [HyperDX activation and cutover](hyperdx.md#activation-and-cutover).

Production uses Docker Compose. The confirmed server checkout is `/opt/slack-mail-agent`, running this repository's `compose.yaml` with `app` and `db` services. Keep the same Compose project name, environment file, and any override files used for the original deployment.

For automatic app and VPS worker deployment on pushes to GitHub `main`, use [the GitHub Actions workflow](automatic-updates.md). It runs checks before deploying the exact commit over SSH and creates no backups. Configure its two repository secrets once; the manual deployment script below retains its existing backup behavior.

The confirmed production host port is **3001**. Compose maps `127.0.0.1:3001` to container port `3000` and explicitly sets the app's internal `PORT=3000`. The reverse proxy and host readiness check use port `3001`; no `.env` port change is required for this Compose setup.

For a documentation-only change, pulling the commit is sufficient if the running app already includes the latest code release. The full procedure below is needed to deploy the module refactor or another runtime change.

## Module retirement and UI standardization — 05/11/2026

Target branch: `main`. Use the reviewed release commit for deployment; local verification does not establish production success. Unrelated mail-error and worker-configuration work is excluded from this release. Pushes to `main` trigger the configured deployment workflow.

Slack Unanswered is removed. The retired `slack` entry in `ENABLED_MODULES` is ignored, so no required environment change or manual database migration is needed. Remove that entry when maintaining `.env`, preserving other IDs and all credentials. Existing module tables, pending jobs and historical spending remain untouched, and retired jobs are never selected. Retired module cleanup no longer runs; see [retained data](slack-unanswered.md#upgrade-and-retained-data). Do not drop tables or reset the database volume.

The manifest drops the now-unused `users:read` scope. Applying the manifest to the installed Slack app is a separate operator step; the code release works with the existing grant. Preserve channel read/history scopes and events needed by Development, and channel discovery/posting for Yousign.

After review, commit and push, replace the placeholder below with the reviewed commit SHA. On the confirmed server:

```bash
cd /opt/slack-mail-agent &&
TARGET_COMMIT='<reviewed-main-commit-sha>' &&
git fetch origin main &&
git pull --ff-only origin main &&
test "$(git rev-parse HEAD)" = "$TARGET_COMMIT" &&
bash scripts/deploy.sh &&
curl --fail http://127.0.0.1:3001/ready
```

The script rebuilds and restarts the app with the existing environment and database volume. Post-deploy, verify `/ready`, `menu` and `aide` list only the five current modules; old `slack` commands/buttons must not start work. Check six-row Mail rules/approvals, the Development project table, Documentation Add/Edit opening preparation directly, and Previous/Next/Back/Menu/Close ordering with Help last. Check pagination and form confirmation update the same message in DMs and the original Development thread. External OAuth pages and native forms remain platform exceptions. Open ClickUp tasks and verify denied tasks are hidden. Use a consented test record to confirm another User cannot act on someone else’s proposal, and verify no mutation occurs before approval.

A fake-provider regression measures a 40-task access-check page at 1 second instead of 4 seconds with 100 ms per request, using at most four concurrent reads. This does not measure production response time, provider rate limits, Slack rendering or paid-model quality. Test those separately before reporting a live deployment as successful. Older release sections below are historical where superseded, particularly Unanswered instructions; do not re-enable the retired module.

## Development release candidate

Target branch: existing `main`. This implementation is a locally verified release candidate; no production update has been performed. Deploy only a reviewed, pushed commit and record its SHA as `TARGET_COMMIT` on the server. Preserve `.env`, the encryption key, Compose project and database volume.

Append `development` to `ENABLED_MODULES` only after configuring `DEVELOPMENT_CLICKUP_TOKEN` and a strong `DEVELOPMENT_WORKER_TOKEN` (32+ characters). The same worker token belongs on the trusted local machine, never in Slack or prompts. Startup creates `development_*` tables automatically; no manual migration command. Apply the updated Slack manifest's `message.channels` and `message.groups` subscriptions; the existing channel/history/read/write scopes remain applicable. Invite the bot to the pilot channel. [Development setup](development.md) owns project and local worker configuration; Cursor usage is billed separately.

After the reviewed candidate is committed and pushed, run on the confirmed server, replacing the placeholder with its actual SHA:

```bash
cd /opt/slack-mail-agent &&
TARGET_COMMIT='<reviewed-main-commit-sha>' &&
git fetch origin main &&
git pull --ff-only origin main &&
test "$(git rev-parse HEAD)" = "$TARGET_COMMIT" &&
bash scripts/deploy.sh &&
curl --fail http://127.0.0.1:3001/ready
```

Stop old app workers before the new image starts (the existing deployment script does so). The local development worker runs separately on the developer's computer, not in the app container. Start it only after the selected project and checks are configured. Its checkout/journal directory must remain persistent and private. Do not expose PostgreSQL or a local inbound port for it.

Post-deploy: verify `/ready`, other Modules' menus and private ownership, Development help, project membership checks and the worker's authentication. With a consented pilot ticket, verify a posted link gets a threaded analysis, a clarification becomes a ClickUp comment, Ready for AI creates one tested maintenance commit, and the status becomes `to build`. Confirm no PR/MR, merge, deployment or base-branch change occurs. Test missing information and failed checks without a push, then a worker restart without duplicate commits. Real PostgreSQL races require `TEST_DATABASE_URL`; fake-provider and local-Git tests do not establish live provider behavior. A successful production release must be observed separately.

The 04/10/2026 local follow-up adds English commit titles, configurable maintenance branches and browser MCP verification. Deploy the reviewed, pushed release SHA; production deployment remains unverified. Rebuild/restart the server with the reviewed release before starting the updated worker: the server must accept the new `branch` result field and use it in notifications. No additional server environment variables, Slack scopes or database migrations are required. On the worker, run `npm ci` (including development dependencies), `node node_modules/playwright/cli.js install chromium`, and `npm run build`. Configure the approved MCP and local `branch`/`browser` settings using [Development setup](development.md#browser-mcp-and-replay-configuration); preserve the worker token, identity and journals. Existing pending runs keep their original branch. Local base and maintenance refs do not create GitLab branches: verify the configured remote base (`preprod` for EOA) and non-interactive Git authentication before enabling the worker. Browser smoke checks on synthetic pages do not establish a successful EOA ticket run or production deployment.

### Automatic repository selection — 19/10/2026

Target branch: `main`; deploy only the reviewed, pushed commit using the fetch, SHA check, rebuild/restart and readiness commands above. This change needs **both the server and local worker updated, server first**. Startup automatically creates `development_repository_detection`; no manual migration, new environment variable, Slack scope or credential is required. Existing projects default to manual selection. Preserve the database, worker identity and journals.

After active local work finishes, stop the local worker gracefully, update its checkout to the same reviewed commit, run `npm ci` and `npm run build` with Node 24+, then restart with its existing configuration/token/state directory. Old workers can still run reviews/builds but cannot claim detection; the updated worker's capability field requires the updated server. Configure one matching worker entry per repository before enabling **Choix des dépôts → Automatique** through the confirmed Slack form.

Post-deploy: check `/ready`, open Development configuration and verify the saved mode and in-place confirmation. With a consented pilot ticket, verify every candidate gets a read-only detection, one or both repositories are selected with explanations, no build starts before Ready for AI, and `to build` waits for all selected pushes. Check uncertain detection offers manual selection and repeated polling does not create another inspection. Local fake-provider/Git verification does not establish live Cursor judgment, Slack rendering or deployment success.

### Shared button rows — 13/10/2026

Deploy the reviewed, pushed `main` commit with the fetch and rebuild/restart commands above. This presentation change adds no environment variables, migrations, Slack settings/scopes or local-worker changes. Preserve the existing environment and database volume.

After `/ready` succeeds, open a fresh `menu` and visit each enabled Module, plus `development menu` in a project channel. Verify actions first, navigation on separate following rows and Help last with a compact `?` prefix. Empty groups are omitted and groups above five buttons wrap onto more rows. Check a table, a paged result and a consented confirmation: the response should update the same eligible Card. Previously posted Cards acquire the layout when refreshed; they are not bulk edited. Native forms and authorization links keep their existing behavior. Local tests do not establish live Slack rendering or deployment success.

### Guided workflows across Modules — 15/10/2026

Target branch: `main`; use the reviewed commit SHA from the release handoff. Deploy with the server fetch, SHA check, `bash scripts/deploy.sh` and readiness commands above. Startup idempotently creates `mail_guided_forms` and `documentation_guided_forms`; no manual migration or new environment variables/scopes. Preserve `.env` and the database volume. The installed Slack app's Options Load URL must point to the existing `/slack/actions` endpoint (already needed for Development selectors). This workflow change requires no local-worker update. Local verification does not establish a successful production deployment.

After `/ready`, open every enabled Module from a fresh menu. Verify Documentation Add/Edit for all six kinds and Mail Add/Edit open prefilled forms, selectors load, invalid input stays inline, submission updates the source Card, and data changes only after separate confirmation. Verify Details → Retour à l’aperçu, Slack result date/Search again/Choose channels, ClickUp Fermer → Voir mes tâches, Yousign À examiner with row-local recovery, and Development ticket → treatment → ticket navigation. Use consented test data; Search again may spend AI budget. Verify another User cannot reuse the controls. Automated fake-provider checks do not establish live Slack behavior or a production deployment.

### In-place button replies — 13/10/2026

Deploy the reviewed, pushed `main` commit using the existing fetch and rebuild/restart procedure. No environment variables, Slack scopes/settings or local-worker changes are required. Startup idempotently adds a nullable `timestamp` column to `development_configuration_forms` so modal validation can return to its originating Card; no manual migration command is needed. Preserve the environment and database volume. Older forms without this field can complete through a fresh confirmation Card.

After `/ready` succeeds, send `menu` in a DM and `development menu` in a project channel. Verify menus, workflow starts, saved approvals, confirmation outcomes and Menu buttons update the clicked Card; verify a Development form's validation returns to that same Card. Use consented test data for mutations. Check a second User cannot overwrite another User's controls, and public launchers still create personal controls. Legacy unrecorded or expired Cards may create a fresh screen once; newly opened screens follow the [in-place contract](product-spec.md#in-place-button-interactions). Live Slack behavior and production deployment must be observed separately from automated fake-provider checks.

The 15/10/2026 follow-up binds Development's channel **Retour au menu** control to its originating Card. Deploy the reviewed, pushed `main` commit with the same fetch/rebuild/restart commands above; this fix adds no environment variables, migrations, Slack settings or local-worker changes. Open a fresh `development menu`, choose **Projets et traitements**, then **Retour au menu**: both clicks must update that same message. A second menu must remain unchanged, and another member's click must open their own controls. Older unbound Return buttons may open a fresh screen once; newly rendered Return buttons carry the binding. Local regression tests do not establish production deployment.

### Development guided state actions — 13/10/2026

Deploy the reviewed, pushed `main` commit with the existing server update/rebuild procedure. No environment changes, Slack scopes/settings or local-worker update are required. Startup idempotently adds `revision` to `development_ticket_routes`, and `base_selection` / `base_revision` to `development_route_proposals`; no manual migration command is needed. Preserve projects, runs, confirmations, worker journals, effect checkpoints and the database volume.

After local and public `/ready` return success, open fresh `development menu` screens in a project channel and a DM. Verify **Tickets et dépôts → État / actions** and **Traitements → État** open the appropriate controls, with fallback buttons below the tables. On consented test work, verify separately confirmed repository changes cancel only removed queued analyses, unchanged selections start nothing, cancellation preserves siblings and cannot interrupt a claimed run, cancelled corrections remain cancelled across polls, and explicit retries preserve their batch. Confirm stale or another user’s controls cannot apply a change. Repository changes must refuse active execution, uncertain publication and corrections already started; they must not mark a run successful manually. Changes/retries can start separately billed work. Local fake-provider tests and skipped real PostgreSQL race tests do not establish live deployment success.

### Development project collections — 12/10/2026

Deploy the reviewed `main` commit using the server commands above, rebuilding/restarting the app. No environment variables, Slack scopes/settings or database migrations are added; collection fields use the existing project JSON storage. Preserve all existing projects, selections, runs, credentials and the database volume. Existing single-repository projects remain supported.

Stop the local worker gracefully and let active work finish before updating it. Deploy the server **before** restarting the updated worker: claim requests now advertise project/repository/skill destinations. An old server rejects that new request field. The new server accepts old workers for single-repository projects, but holds multi-repository work until an updated worker advertises its repositories. Keep the same worker identity and journals. For a grouped project, configure one local entry per repository, sharing the project ID and skill; preserve each repository's own branch, setup and checks. Restart with `scripts/start-development-worker.ps1`. Do not roll back to an older server while collection configurations are active.

After `/ready` succeeds, open the project form in both a DM and its channel. Verify multiple named Folder selections, repository URLs on separate lines, prefilling, full confirmation, and access loss on any selected Folder. With consented test tickets from each Folder, verify no paid work before repository selection, selecting one or both repositories, distinct runs in the same project history, workers claiming only advertised destinations, and `to build` only after all selected pushes. Pause/resume applies to the whole project. Existing separate projects require the [documented consolidation procedure](development.md#configure-several-folders-and-repositories); updating code alone does not merge them. Live integrations and production deployment remain unverified.

### Development in channels and DMs — 12/10/2026

The User clarified that both surfaces must work. This supersedes the earlier channel-only restriction. Deploy the reviewed, pushed `main` commit with the server commands above and rebuild/restart the app. This follow-up adds no environment variables, migrations, Slack settings/scopes or worker changes. Keep the Folder selector’s existing Options Load URL setting below. Preserve the environment and database volume.

Post-deploy, check `/ready`, then open both `development menu` in the project channel and **menu → Développement** in a DM. Verify DM project lists show only channels shared with the bot, channel lists remain local to that channel, and forms offer a channel selector only in DMs. Use a consented test project to check Folder search, private save confirmation and pause/retry controls. Test loss of access to current/proposed channels before saving and rejection of another User or conversation’s confirmation. Select repositories privately for a consented ticket and check that worker reports stay in the project channel. These are required live checks, not observed deployment results.

### Development ClickUp Folder selector — 12/10/2026

Deploy the reviewed, pushed `main` commit with the server commands above and rebuild/restart the app. No new environment variables, credentials, Slack scopes or local-worker restart are required. Startup idempotently adds nullable `folders` JSONB to `development_configuration_forms`; no manual migration. Preserve the environment, database volume and worker state. Old unsubmitted forms must be reopened; existing projects and pending validated save confirmations remain intact.

**Required Slack app setting:** apply the updated [manifest](../slack-manifest.json), preserving the installed app’s existing settings, or set **Interactivity & Shortcuts → Options Load URL** to `https://mail.tyrstats.com/slack/actions` (the same URL as Request URL). The [manifest field](https://docs.slack.dev/reference/app-manifest/) is `settings.interactivity.message_menu_options_url`. Editing the repository alone does not apply this setting to Slack.

After `/ready` succeeds, open `development menu` → Configurer un projet → Remplir le formulaire in the project channel. Verify named Folder choices, Workspace/Space context, search and refresh, and editing with the current Folder preselected. Confirm another User cannot query the draft, unknown selections are rejected, and a consented save retains the correct numeric Folder ID. Test empty/failed discovery and access loss before confirmation without changing a production project. Fake-provider tests do not establish live catalogue completeness, installed Options Load URL behavior or successful deployment.

### Development channel interface — 12/10/2026

Deploy the reviewed, pushed `main` commit using the server commands above and rebuild/restart the app. No new environment variables, Slack scopes or manifest changes are needed beyond the existing Development setup. Startup idempotently adds nullable `thread` to `development_configuration_forms`; no manual migration. Preserve existing data, environment and local worker journals. No worker protocol or configuration changes, and no local worker restart is required for this interface change. Historical behavior of that release blocked DM controls; the later dual-interface update above restores private operations.

After `/ready` succeeds, send `development menu` in a public or private project channel shared with the bot. Verify configuration, paging/help, status and modal confirmations stay in the initiating thread. In an approved test project, inspect a form’s fixed channel and separately confirm a change. Post a consented shared-folder ticket: the notice must offer Choisir les dépôts; another member can open their own picker but cannot approve someone else’s confirmation. Check only current-channel projects are shown, DMs support the same operations with private confirmations (as clarified in the later dual-interface update), and other Modules remain private. Selecting repositories can authorize paid analysis; use a consented ticket. These are required live checks, not observed deployment results.

### Shared Development tickets and repositories — 12/10/2026

Deploy the reviewed `main` commit with the server commands above and rebuild/restart the app. No new environment variables, Slack scopes, manifest changes or manual migration commands. Startup automatically creates `development_ticket_routes`, `development_route_proposals` and `development_route_runs`. Existing project/run data is preserved. The worker protocol is unchanged; adding a backend project to the local worker configuration requires a graceful worker restart after active work finishes, preserving its identity and journals.

Configure distinct Frontend/Backend projects with the same channel and ClickUp Folder; keep the same List. Before enabling shared-folder routing on an existing project, inspect historical queued/running work. Unassigned queued work is held when a Folder becomes shared; already-running work can finish. A ticket with historical runs cannot acquire a new selection automatically and requires operator reconciliation. Do not clear journals, claim identities or effect checkpoints to bypass this hold.

Post-deploy, verify `/ready` and the existing menus, then use an approved test ticket to check **Tickets et dépôts**: no work before selection, Frontend only, Backend only, both, cancellation, stale confirmations and inaccessible projects. Verify that the first successful repository leaves status unchanged, the final successful repository sets `to build`, and retrying a blocked repository retains its successful sibling. Test a Ready for AI ticket with no posted link, duplicate events, and same-channel tickets belonging to different Folders without misleading mismatch messages. Live Slack/ClickUp/worker behavior and deployment remain unverified.

### Development configuration forms — 12/10/2026

The follow-up replaces configuration command templates with native Slack forms. Deploy the reviewed `main` commit using the server commands above; rebuild/restart the app. No new environment variables, Slack scopes, manifest changes or local-worker restart are required. Startup automatically adds `development_configuration_forms`; existing projects, credentials, journals and database volume are preserved. Slack interactivity continues to use the existing `/slack/actions` URL.

Post-deploy, send `development menu` in the project channel and open **Configurer un projet → Remplir le formulaire**, verify that a native modal appears with the originating channel fixed and activation unchecked, and cancel it. On an approved test project, submit valid fields and verify that nothing is saved until **Enregistrer la configuration** in the channel thread. Check prefilled editing, inline field errors, access errors/correction, cancellation, duplicate clicks and conflict handling. If a trigger expires, click **Remplir le formulaire** again; do not restart jobs to replay an uncertain modal open. Reading forms is free; confirming an active project can release separately billed worker activity. These checks and live deployment have not been observed locally.

### Development clickable interface — 12/10/2026

Deploy a reviewed, pushed `main` commit with the server commands above. This update requires rebuilding/restarting the server; the local Cursor worker needs no restart or configuration change. No new environment variables, Slack scopes or manual migration commands are required. Startup adds `development_confirmations` automatically, preserving existing projects, runs, environment and database volume.

After `/ready` succeeds, send `development menu` in the project channel and open **Projets et traitements**, choose a project and inspect **Voir les traitements → Ouvrir**, paging, refresh, ticket/commit links and module help. Verify another User cannot operate your controls. Prepare and cancel a pause or retry confirmation to check navigation without changing project state or starting paid work. Exercise actual pause/resume/retry only on an approved pilot: reactivation may release queued work and already-ready tickets; a confirmed retry can start separately billed Cursor work. Verify changed configuration, lost access and expired controls fail closed. These are required live checks; local fake-provider tests do not establish deployment success.

### Development configuration fix — 04/10/2026

The production diagnostic showed Slack rejecting JSON POST lookups with `invalid_arguments`, leaving the configuration job failed after five attempts and no saved project. This fix sends channel-info and membership lookups as GET requests with query parameters. Failed Slack/ClickUp configuration access checks now return a French DM explanation before saving anything.

Deploy the reviewed, pushed `main` commit with the Development commands above. No environment, Slack scope, local worker configuration or database migration changes are needed. After `/ready` succeeds, send the original `development configure` command as a **new private DM**, wait for **Projet … enregistré**, then send `development projects` and verify the project appears. The failed historical job does not restart automatically; do not modify its database state. Local fake-provider tests cover the production rejection, membership pagination, successful configuration/listing and access-error replies; a successful live reconfiguration must still be observed.

### Development worker base branch — 04/10/2026

EOA uses `preprod` as its base and `maintenance/ai` as its destination. The local worker now accepts `baseBranch`, defaulting to `test` for older configurations. This change requires restarting the local worker with the updated code and configuration; no server app rebuild/restart, environment change, Slack permission or database migration is required. The server checkout may simply pull the reviewed commit. Preserve the local token, worker identity and journals.

On the worker PC, stop the existing worker normally, pull the reviewed `main` commit if it is not already present, and set `"baseBranch":"preprod"` in the existing project entry. Restart with `npm run development:worker -- development-worker.local.json`; compiled installations must first run `npm run build`. Use `development status pilot` to identify the current blocked run, then `development retry <run-id>` once. Existing finished journals preserve their old result, so restarting alone does not retry them. Runs already in progress retain their original branch settings; do not edit or delete their journals. Confirm the new investigation progresses and the remote `preprod` tip remains unchanged. No `test` branch needs creating or publishing for EOA.

### Development local environment and browser recovery — 05/10/2026

This update changes only the local Development worker: ordered backend/tunnel/preview startup, configurable readiness deadlines, Cursor report parsing, grouped test-account lookup and login-completion assertions. It requires no server app rebuild/restart, server environment changes, Slack manifest changes or database migration. The server may pull the reviewed `main` commit to keep its checkout/documentation current:

```bash
cd /opt/slack-mail-agent &&
git fetch origin main &&
git pull --ff-only origin main &&
git rev-parse HEAD
```

Compare the printed SHA with the release handoff. Preserve the existing environment and database volume. This worker-only procedure assumes the server already has the preceding Development fixes; it does not replace deployment of an older server release.

On the workstation, stop the existing worker with Ctrl+C and wait for its prompt. Pull the reviewed `main` commit if it is not already present. Apply the [EOA profile](development-eoa.md#worker-configuration), including `services`, `browser.startupTimeoutMs` and `browser.accountsGroup: "local"`. Existing local config, `.env`, credentials, Cursor MCP/permissions and the project-specific skill are intentionally not versioned; the runbook records the setup needed to reproduce them. This change adds no package dependency. Restart `npm run development:worker -- development-worker.local.json`; compiled installations must run `npm run build` first. Preserve the worker token, identity and journals.

Post-update: check the [worker process](development-eoa.md#check-whether-the-worker-is-running), then `development status pilot`. Explicitly retry only the latest blocked run once with `development retry <run-id>`. Verify backend → ngrok → frontend readiness, the configured tunnel hostname, browser replay success and cleanup of services started by the worker. A finished blocked journal is not retried just by restarting. Observe the eventual maintenance commit and `to build` transition separately; the successful eleven-step local replay did not publish a commit or prove the complete workflow.

The Windows runtime-separation follow-up adds `scripts/start-development-worker.ps1`. Stop the existing local worker normally, run `.\scripts\start-development-worker.ps1 -Check`, verify the installed Node 25 executable, then run `.\scripts\start-development-worker.ps1`. Pin the local browser MCP to the same physical Node 25 executable while EOA child commands retain Node 16. Follow the [runtime separation procedure](development-eoa.md#keep-the-worker-and-project-node-versions-separate); do not run `nvm use` globally. No server environment, schema, manifest or restart changes are required. The direct worker entry point now rejects Node below 24 before taking a lock. A fresh Cursor run with the updated prompt remains a separate live check.

### Development retry onto the current branch — 12/10/2026

An explicit `development retry <run-id>` of a `reporting_error` build that already has a commit queues a new build from the current ticket. The worker publishes it to the branch in its local configuration. Ready for AI still does not. The saved commit stays on its original branch. Deploy this server change before sending that command. No environment variable, Slack permission or database migration changes. Restart the local worker afterward so it prints claim, branch, Cursor attempt, check and publication lines.

Deploy the reviewed, pushed `main` commit with the Development commands above. On the workstation, stop the worker normally, pull the same commit, keep the intended `"branch"` in `development-worker.local.json`, then restart with `.\scripts\start-development-worker.ps1`. For ticket `1245apux992`, send `development retry retry:slack:Ev0C6W2UBXK6` in a private DM only after this server is running the new code. Confirm the worker log names `stage/maintenance-ia` and that `288b8177e312139827b0e5d6d33d05c845fce628` remains on `maintenance/ai`.

### Development destination branch — 11/10/2026

The local `branch` field now accepts the same names as `baseBranch`, including `stage/maintenance-ia`. The server result check uses that same grammar, so deploy this server change before a worker reports a destination outside the old `maintenance` or `maintenance/<name>` pattern. No environment variable, Slack permission or database migration changes. Preserve the local token, worker identity and journals. An in-flight run keeps the branch pinned in its journal.

Deploy the reviewed, pushed `main` commit with the Development commands above. On the workstation, stop the worker normally, pull the same commit, keep `"branch":"stage/maintenance-ia"` and `"baseBranch":"preprod"` in `development-worker.local.json`, then restart with `.\scripts\start-development-worker.ps1`. Confirm the next published commit is on `stage/maintenance-ia` and that `preprod` is unchanged.

### Development Cursor rules — 06/10/2026

The local worker now prepares the approved Ponytail rule in each run's `.cursor/rules/` folder before starting Cursor. Follow the [rule contract](development.md#cursor-cli-coding-rules). Stop the existing worker normally, update the local checkout, keep the versioned rule asset alongside the source/compiled worker, and restart with `.\scripts\start-development-worker.ps1`. No dependencies, server rebuild/restart, environment variables, migrations or Slack manifest changes are required. The server checkout may pull the reviewed commit using the worker-only commands above. Post-update, verify the rule in the next run's checkout and its absence from the maintenance commit; model adherence and a complete live ticket run need separate observation.

### Development repository URL validation fix — 04/10/2026

The follow-up production failure points to `new URL` in the repository validation refinement. Malformed URLs, including Slack-formatted repository links, reproduced the same uncaught `TypeError` locally even through `safeParse`. The fix accepts Slack link wrappers only in the configuration DM's repository field and uses non-throwing URL validation. Invalid values produce a French error without saving; credential-free HTTPS restrictions remain enforced.

Deploy the reviewed, pushed `main` commit using the Development procedure above. No environment, permissions, local worker or database migration changes are required. After readiness passes, send the configuration command once as a new private DM, verify **Projet … enregistré**, then verify the project in `development projects`. Previous failed jobs remain historical. Automated signed-DM regression tests cover both Slack link forms and malformed/forbidden URLs; successful live configuration remains to be observed after deployment.

### Diagnosing a failed background command

Worker failure logs include the job/Module identity, a fixed error type, recognized Slack/network or PostgreSQL SQLSTATE codes, and the first available application-relative code location. Error messages, raw stacks, SQL details, command contents and credentials are not logged. Retry and delivery behavior is unchanged. This diagnostic update requires an app rebuild/restart through the procedure above, with no environment, scope or migration changes.

After readiness succeeds, reproduce the failing command once as a new DM and run `docker compose logs --since 5m --tail 60 app`. Inspect the new `job_failed` entry's `error_code` and `error_location`; use the deployed commit's source for line numbers. The diagnostic release does not itself establish that the command's underlying failure is fixed. Do not reset historical failed jobs or repeatedly resend a command while its retries are active.

## Yousign release candidate

The opt-in [Yousign Module](yousign.md) receives the existing company subscription at `/webhooks/yousign`. Pull the reviewed release containing `src/modules/yousign/index.ts` before enabling it: older releases reject `ENABLED_MODULES` containing `yousign` and fail startup. Preserve `.env`, the existing encryption key, database volume and Compose project. Add `YOUSIGN_WEBHOOK_SECRET`, `YOUSIGN_SUBSCRIPTION_ID`, `YOUSIGN_SANDBOX` (`false` for production, `true` for sandbox), and the existing operational recipient `SLACK_ADMIN_USER_ID`; append `yousign` to `ENABLED_MODULES`. No Yousign API key, new subscription, Gmail or AI credentials are needed. Invite the bot into approved destinations; verify `channels:read`, `groups:read` and `chat:write` on the installed token.

Enabled startup creates `yousign_*` tables idempotently; no manual migration command is required. New background jobs use an explicit integration identity. Stop old workers through the deployment script before the new image starts; do not run mixed old/new app versions. Existing User jobs keep their ownership and ordering.

After the reviewed `main` change is committed and pushed, run on the confirmed server:

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
git rev-parse HEAD &&
bash scripts/deploy.sh &&
curl --fail http://127.0.0.1:3001/ready
```

Check the printed revision against the handoff's target commit. Update the existing Yousign webhook URL to the configured HTTPS public origin plus `/webhooks/yousign`, with its original secret/subscription/environment. Preserve the raw body and signature header through the proxy and omit sensitive body logging. Observe acknowledgement latency against the provider's one-second initial deadline; local tests do not establish production latency.

Post-deploy, open **Yousign** in a private DM. Confirm the initial empty list, then explicitly activate a consented test channel. Send an approved test event through the existing provider subscription; check the French notification and `yousign statut`. Check actual private/Slack Connect access and hidden-channel privacy with eligible test Users. Verify duplicate suppression, queued removal and restart recovery; inspect an uncertain delivery through its separately saved confirmation before authorizing any resend. Check generic private operational alerts and continued operation of other enabled Modules. Disabled Yousign should expose no webhook route and preserve pending work. Live provider compatibility, actual PostgreSQL concurrency and successful production deployment require separate observation.

### Yousign channel table — 08/10/2026

The [Yousign destination picker](yousign.md#approved-behavior) uses native ten-row Slack tables with channel visibility, notification state and checkbox-style Activer/Retirer controls. Navigation remains visible below the table. Deploy the reviewed, pushed `main` commit using the [update-and-restart procedure](#update-and-restart) and verify the handoff's target SHA. No environment variables, Slack scopes, schema or manual migration changes are required. Preserve the existing environment, Compose project and database volume. This is a local release candidate until deployment and live rendering are observed.

After `/ready` succeeds, open `yousign canaux` and Menu → Yousign → Choisir les canaux on desktop and a narrow client. Check the same table, ten-channel pagination, visible navigation and privacy for inaccessible channels. In a consented test channel, activate/remove a destination, verify the same message updates and reopening preserves the shared selection. Activation authorizes future automatic notifications for everyone; removal cancels waiting deliveries and an old Remove control cannot remove a later activation. Check empty/unavailable lists and row recovery text on unsupported clients. Live Slack/Yousign delivery and real PostgreSQL locking remain separate checks.

## ClickUp release candidate

The `clickup` Module is implemented locally and opt-in. Before enabling it, preserve the existing `.env` and `ENCRYPTION_KEY`; add `CLICKUP_CLIENT_ID`, `CLICKUP_CLIENT_SECRET` and the confirmed numeric `CLICKUP_WORKSPACE_ID` for Mayasquad, then append `clickup` to the existing `ENABLED_MODULES`. ClickUp-only deployments still need the shared Slack/database/public-origin configuration and encryption key, but no Gmail or AI credentials. Disabled ClickUp requires no ClickUp secrets and exposes no OAuth routes.

Create/configure the OAuth application with its exact registered callback at the existing `PUBLIC_URL` plus `/auth/clickup/callback`. The reverse proxy must preserve HTTPS and omit/redact URL logs for `/auth/clickup*`. No new Slack scopes or installation are required. See [README setup](../README.md#clickup-setup); OAuth app configuration and credentials remain operator setup work, not observed results.

Enabled-module startup idempotently creates `clickup_connections`, `clickup_authorizations`, `clickup_oauth_states`, `clickup_confirmations`, `clickup_scans` and `clickup_limits`. There is no manual migration command. Existing Gmail, Slack, Documentation and shared budget data remain; preserve the Compose project, environment and database volume. Use the normal deployment script to stop old workers before starting the new image.

The [personal status-filter extension](clickup.md#personal-status-filters) adds `clickup_status_preferences`, `clickup_status_editors` and `clickup_status_events` through the same idempotent enabled startup. An already configured ClickUp installation requires no environment changes, secrets, Slack scopes or manual migration. Preferences persist across disconnect/replacement/disablement; pre-extension task snapshots retain their original default filter. Stop old workers before deploying the new image because they do not apply personal preferences. This is a locally verified release candidate; live status discovery and production deployment require separate observation.

The picker performance and automatic-saving fixes follow the same runtime rebuild/restart procedure, with no additional environment or schema migration. Discovery uses at most four concurrent reads, an eight-second attempt budget, immediate rate-limit deferral and preserved Retry progress. Reopening reuses a complete catalogue for up to five minutes within the original User/DM/Workspace/connection; old editors without a verification timestamp simply miss the cache. Add/Remove/reset save locally without provider calls; opening and catalogue refresh verify current account/Workspace access. Partial discovery can store default-mode name exceptions in the existing JSON preference/snapshot fields, so stop old workers before starting this version. Stale-editor, expiry and replay safeguards remain. Preserve the environment, encryption key and database volume.

After the reviewed `main` commit is pushed and the environment is prepared, run these commands on the confirmed server:

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
git rev-parse HEAD &&
bash scripts/deploy.sh &&
curl --fail http://127.0.0.1:3001/ready
```

Compare the printed revision with the handoff's target commit. After readiness succeeds, DM `menu`, open ClickUp and connect a consented test account. Check the external browser authorization and final private Slack identity confirmation, with only Mayasquad used despite extra OAuth grants. Confirm `clickup tâches` and `clickup tasks` produce the linked table with up to 40 tasks per page, date-only Paris deadlines, original task names/statuses and visible snapshot time. Include assigned subtasks/multiple assignees, Done/Closed exclusions, individually archived tasks and active tasks in archived locations. Verify complete provider pagination and the availability/fallback of the task's own archive flag; fake tests do not establish these live API properties.

Check Previous/Next, Refresh, Retry, repeated starts, private User/DM/message ownership and missing/revoked access. Disconnect or replace the test connection only with its own separately approved controls, then verify old result controls are unavailable. Confirm disabled-module startup without ClickUp secrets and continued operation of other enabled Modules. These paths incur no AI calls or task mutations. No production deployment or live OAuth/API/Slack result has been observed. Actual PostgreSQL concurrency tests, including external-account uniqueness, require disposable `TEST_DATABASE_URL` and are skipped when absent.

For status filters, DM `clickup statuts` and check **Choisir les statuts** from the connected Module menu. Inspect unused/custom/inherited/completed names, shared locations and reachable archived Spaces/Folders/Subfolders/Lists; Personal List-specific discovery is labelled deferred. Confirm all pages are reachable and identical names appear once. With a consented test User, Add/Remove a status, Fermer, then reopen: each change must persist without Enregistrer. Include Done/Closed and check immediate reset. A new task request and Refresh must apply it while an earlier result retains its original filter. Check that another User keeps an independent selection; old editors conflict after a change/reset in another editor and cannot act from another DM/message/connection or after 30 minutes. Rename a consented test status to check unavailable-name retention without fallback. Incomplete discovery must remain visible and offer Retry while explicit changes save without silently dropping undiscovered unfinished statuses or other custom selections. Verify account replacement and disable/re-enable retain preferences. Do not claim live catalogue completeness until actual archive/inheritance/shared-access behavior is observed. The disposable PostgreSQL suite also checks concurrent preference-save conflicts.

For the picker fixes, use the reported twelve-page account to check initial loading, immediate local Retirer/Add/reset saving and page/close response, and faster reopening with the original catalogue timestamp. Actualiser les statuts must force rediscovery. A timeout/cooldown must show incomplete coverage, preserve undiscovered statuses when editing default mode, and resume through Retry after the reset; discovery itself must never replace preferences. Check persistence after leaving/reopening and after an app restart, frozen task filters, rejected last-custom-choice removal, and rejection of an old editor after reconnect/replacement. Local fake-provider timing does not establish production latency; observe these behaviors after deployment.

## ClickUp status table — 07/10/2026

The [ClickUp status picker](clickup.md#preferences-and-selection) now uses ten-row native tables with checkbox-style Add/Remove buttons, retaining automatic saving. Catalogue navigation, refresh/Retry, Reset, Close and Menu remain visible below the table without Actions paging. This is a local release candidate on `main`; deployment and live Slack rendering remain unverified. Deploy the reviewed, pushed commit with the [existing update-and-restart procedure](#update-and-restart), checking the handoff's target SHA. No environment variables, Slack scopes, database schema or manual migration changes are required. Preserve `.env`, encryption key, Compose project and database volume.

After `/ready` succeeds, open a fresh `clickup statuts` picker on desktop and a narrow client. Verify each visible status has its name, inclusion, availability and toggle; click Add/Remove and check the same message updates and survives Close/reopen. Check Previous/Next with more than ten statuses, Reset, refresh/Retry and Menu without Actions paging. Confirm another User/DM cannot use the row controls, unavailable selected names can be removed, and the final custom selection cannot be removed. Confirm older Documentation tables still open records and unsupported clients display the recovery text. Fake-provider tests do not establish live status-catalogue completeness or successful production deployment.

## Full-width Slack panels

The French interface and horizontal action groups follow the same runtime rebuild/restart procedure after their reviewed `main` changes are committed and pushed. No environment variables, scopes, secrets or database migrations are added. Existing saved values, old controls, approvals, expiry times and AI checkpoints remain compatible. This is locally verified work; successful production deployment and live Slack layout still require observation.

After updating and checking `/ready`, send `aide` and open each enabled Module. Check French menus/help, side-by-side buttons and visible Documentation row actions on desktop and a narrow client. Open an existing record to verify clickable URLs and French dates/numbers; reopening old generated text should show a French notice while retaining its original content. Check `courrier aide`, `clickup aide` and `documentation aide`; English shortcuts should continue to work. Use approved synthetic data for mutation checks, and do not make paid model requests solely to verify translation. Slack may wrap buttons when space is limited.

The shared Slack renderer requests `width: "full"` for every grouped panel, including continuation panels, as specified in [interactive message presentation](product-spec.md#interactive-message-presentation). This runtime change requires the existing [update-and-restart procedure](#update-and-restart) after its `main` commit is pushed. There are no environment, permission, or database migration changes.

After `/ready` succeeds, send `menu` and open a Module to check both newly posted and updated panels fill Slack's available message space. Check a long result or Help Card at different window sizes; Slack controls the actual client layout. Existing messages acquire the new width only when updated or posted again. Live Slack rendering and production deployment require separate verification.

## Documentation review corrections

Components now accept up to 50 existing Technology references, allowing a Project's combined stack to remain on one Component during import. The same limit applies to structured creation/editing, conversational mutations and reviewed import. This requires a runtime rebuild/restart using the existing update procedure, with no additional environment or database migration changes. After deployment, check that Documentation Component help says 50 and that the reviewed import validates its complete Technology selection before approval/apply. This change does not authorize importing real data.

The review fixes on `main` add saved edit before-values, private **Review values** pages, eligibility checks for saved inventory query selectors, and explicit actor/workspace/DM predicates on question checkpoints. Follow the existing [runtime update procedure](#update-and-restart) after the reviewed changes are committed and pushed. Preserve the existing environment, Compose project and database volume. There are no new environment variables or permissions; startup idempotently adds nullable `before_values` to `documentation_confirmations`, with no manual migration command. Old pending confirmations remain valid within their original expiry and label unavailable before-values.

After deployment, check `/ready`, then propose an edit and inspect its before/after comparison without confirming unintended changes. Verify **Review values** opens a separate private Card and large comparisons paginate. In an approved test inventory, open a relationship query, archive its referenced record with separate confirmation, and reopen the saved query: expect guidance instead of a zero count; explicit `includeArchived` should remain usable. Use existing confirmation/history checks to verify intervening edits still overwrite selected fields and record actual replaced values. These checks do not authorize real import or paid model evaluation. Local automated verification does not establish successful production deployment or live Slack behavior.

## Documentation presentation release candidate

The presentation redesign on `main` uses native Slack data tables, private row buttons, clickable displayed web URLs and human-readable relationship values. See the [presentation contract](product-spec.md#interactive-message-presentation). This is a local release candidate until a deployment and live Slack rendering are observed. Deploy only after the reviewed changes are committed and pushed; use the handoff's target commit to check the server revision.

No environment changes, new secrets, Slack scopes or manual database migrations are required. Startup adds the nullable `core_navigation_menus.content` column idempotently for in-place paging. Preserve the existing `.env`, Compose project and database volume. Old navigation buttons and confirmations remain supported; the redesign does not change inventory authority or authorize a real import.

Use the confirmed server checkout and existing update procedure:

```bash
cd /opt/slack-mail-agent &&
git fetch origin main &&
git pull --ff-only origin main &&
bash scripts/deploy.sh &&
git rev-parse HEAD &&
curl --fail http://127.0.0.1:3001/ready
```

Compare the printed revision with the handoff's target commit. After readiness succeeds, privately browse Projects, Technologies, Hosts/services, Tools, Archived and History. Confirm tables render on desktop and mobile, up-to-40-record pagination works, and each visible **Ouvrir** row button updates the clicked message. Inspect Components and **Hosting entries** from a Project, click saved repository/documentation/hosting links, and check that ordinary screens show names/context rather than record identifiers. In a consented test record, propose a selected-field edit and inspect the complete before/after review without applying unintended changes. Confirm unavailable historical before-values and current reference names are labeled, value pages stay complete, and a different User/DM cannot use private row buttons or review controls. Verify existing Mail Sorter and ClickUp navigation remains usable when enabled. These browsing checks use no AI or Gmail. Also check a long answer changes pages within one Slack message, generated HTTP(S) links are clickable, paging/Back/Menu/Close labels show the compass cue, page-specific choices and **Ouvrir** have no compass, and action-cell fallback text appears on clients that lack row-action support. On desktop and a narrow Slack client, check that `menu`, a module menu, a workflow Card, a Reply and a table screen show all ordinary controls in visible button rows without **+N autres** or **Actions ▶**; check that the larger ClickUp status picker still reaches every choice through **◀ Actions** and **Actions ▶**.

## Documentation import release candidate

Ticket 10 on `main` adds the [offline operator import workflow](documentation-import.md). Keep the existing `ENABLED_MODULES` with `documentation` enabled for inventory access/import. No new environment variables, credentials, Slack/Google scopes or manual migrations are required. Startup idempotently adds `documentation_import_batches` and `documentation_import_effects`; existing records/history, environment and database volume remain. Deploying the code does not review/apply real source data or change inventory authority. Real source review, User approval, import and rollout remain separately authorized operator actions.

After the reviewed commit is pushed, use the confirmed server checkout and existing deployment script:

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh &&
curl --fail http://127.0.0.1:3001/ready &&
docker compose exec -T app node dist/modules/documentation/import-cli.js --help
```

Check the checkout revision against the handoff's target commit with `git rev-parse HEAD`. The script backs up the database and recreates only the app, preserving `.env`, the Compose project and its existing volume. Post-deploy, confirm `/ready`, normal Documentation lists/details/history and CLI help. These checks do not apply inventory data or use AI/Gmail. Synthetic operator import testing belongs in a disposable test database; do not run fixtures against the production workspace as a deployment smoke test.

For a separately authorized real import, follow the [operator procedure](documentation-import.md), take a new protected database backup immediately before apply, and check workspace, snapshot completeness, mapping evidence/ambiguities, existing-record identities and actual User approval. Container paths below are **operator-selected placeholders**; copy the frozen files into a protected directory readable by the app's `node` user before using them:

```bash
docker compose exec -T app node dist/modules/documentation/import-cli.js apply /operator-selected/snapshot.json /operator-selected/review.json /operator-selected/approval.json
docker compose exec -T app node dist/modules/documentation/import-cli.js reconcile /operator-selected/snapshot.json /operator-selected/review.json /operator-selected/approval.json
docker compose exec -T app node dist/modules/documentation/import-cli.js status
```

Inspect the report and Slack inventory/history against approved counts and relationships. Only a successfully applied and reconciled batch establishes database authority; an incomplete/failed batch retains recoverable checkpoints. Subsequent spreadsheet edits do not synchronize. A local release candidate is distinct from observed deployment/import success. Real PostgreSQL recovery/concurrency checks require disposable `TEST_DATABASE_URL`; live Slack and actual source-data validation remain separate checks.

## Documentation natural-language changes release candidate

Ticket 09 on `main` adds conversational individual-record changes through existing confirmation/commit/history paths. Keep the existing `ENABLED_MODULES` value with `documentation` enabled. No new required environment variables, secrets, Slack/Google permissions or manual migration commands are needed. Natural-language interpretation uses existing optional `OPENAI_API_KEY` and the reviewed pinned `OPENAI_MODEL`; structured alternatives remain free. Startup idempotently adds `resolved_command` to `documentation_questions` and `source` to `documentation_confirmations` (old rows retain `Slack structured` attribution). Stop old workers through the existing deployment script before starting this version; preserve `.env`, the Compose project and database volume.

Deploy the reviewed `main` commit after it is pushed:

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh &&
curl --fail http://127.0.0.1:3001/ready
```

After readiness returns `{"ok":true}`, use the [consented/synthetic evaluation cases](testing/documentation-natural-language-changes.md) under the existing shared allowance. Inspect each proposal's exact target, selected values and resolved relationship identifiers before separately confirming one synthetic record. Check all six kinds across create/edit/archive/restore, Record details/History controls, cross-User/DM rejection, missing/ambiguous references and explicit context expiry. Verify Alice's selected field overwrites Bob's intervening selected-field edit, preserves unrelated fields, logs actual prior values and cannot reapply after a later edit. Archived edits require separate restoration within the original window. Confirm navigation and replay do not pay again, unavailable interpretation offers free alternatives, and history accurately distinguishes natural-language sources. Do not use real production mutations to measure interpretation quality.

This is a local release candidate, not an observed production deployment. Live Slack/OpenAI quality and disposable real PostgreSQL locking tests remain release checks; fake-provider tests do not establish model accuracy. Import and authority transition remain separate work.

## Documentation inventory queries release candidate

Ticket 08 adds constrained inventory questions, exact free `search`/`count` commands and current-data pagination. Keep the existing `ENABLED_MODULES` value with `documentation` enabled. No new required environment variables, secrets, permissions or manual migrations are needed. There are no schema changes; validated queries use the existing question table and inventory fingerprints travel in actor-bound page controls. Natural-language interpretation uses existing optional OpenAI credentials and shared spending safeguards. Preserve `.env`, the Compose project and the database volume; stop old workers through the existing deployment procedure.

Deploy the reviewed `main` commit after it is pushed:

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh &&
curl --fail http://127.0.0.1:3001/ready
```

After readiness returns `{"ok":true}`, use consented synthetic Projects with multiple Components/environments and shared Technologies/Hosts/Tools. Compare `documentation search {"target":"project","filters":[{"kind":"technology","selector":"React"},{"kind":"host","selector":"Compute"}],"scope":"project"}` with `scope:"same-component"` and `documentation count` using the same JSON. Check exact component/environment qualifiers, total distinct counts beyond eight results, reverse relationships, saved links and Unknown values. Compare company-wide Tool fields with explicit Project filters. Page forward, edit or archive a record from another User, then page again: coverage must restart visibly at page one. Another User/DM must not use those controls. Missing/ambiguous selectors must request clarification. With AI unavailable, structured reads and paging must work. Evaluate live natural-language phrasing separately under the shared allowance; fake-provider tests do not establish model accuracy.

This is a locally verified release candidate, not an observed production deployment. Real PostgreSQL locking checks require a disposable `TEST_DATABASE_URL`; live Slack/model evaluation, import and authority transition remain separate work.

## Update and restart

Run this in Bash on the production server, as the account that owns the checkout and can run Docker. PostgreSQL must already be running. The host needs Git, Docker Compose, and curl **7.71.0 or newer** (check with `curl --version`). The readiness check uses [`--retry-all-errors`](https://curl.se/docs/manpage.html#--retry-all-errors) to retry connection resets as well as refused connections while Node starts behind Docker's published port. The checkout must be clean and on `main`; the checks stop the procedure if local changes need attention. Preserve the existing `.env`, particularly `ENCRYPTION_KEY` and database credentials.

The deployment procedure is implemented in [`scripts/deploy.sh`](../scripts/deploy.sh). On your first update, pull to obtain the script, then run it:

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh
```

The script finds the checkout relative to its own location, so no server path is hardcoded in it. It checks the branch and working tree, pulls `origin/main`, confirms the local revision matches it, and verifies that the existing database is reachable. It builds before stopping the old app, backs up the database while application writes are stopped, recreates only the app, and verifies the readiness response. The database service and its volume remain in place. Errors stop deployment with the failed step identified; there is no automatic rollback.

Backups default to `$HOME/slack-mail-agent-backups`. Each has a unique name; failed or unfinished dumps retain a `.partial` suffix and must not be treated as completed backups. Optional settings are `DEPLOY_BACKUP_DIR` for your protected backup location and `DEPLOY_READY_URL` if your readiness address differs from `http://127.0.0.1:3001/ready`. Use `bash scripts/deploy.sh --help` for usage.

The dump contains application data; keep it out of the Git checkout and handle it under the existing backup retention policy. A database dump does not back up `.env` or the encryption key; preserve those separately through your existing secret-backup process.

`git pull` updates the checkout to `origin/main`; the displayed commit identifies that revision. The running app changes only after its image is rebuilt and its container recreated. `docker compose up` recreates the app when its image or configuration changes. A plain `docker compose restart` would not rebuild the image or apply changed configuration. `--no-deps` keeps the already-running database out of the app restart. See the Docker references for [up](https://docs.docker.com/reference/cli/docker/compose/up/), [stop](https://docs.docker.com/reference/cli/docker/compose/stop/), and [exec](https://docs.docker.com/reference/cli/docker/compose/exec/).

## Confirm the deployment

The script requires a successful readiness request with `{"ok":true}`, then shows container status and recent app logs. This checks the application and its database connection; it does not verify Slack delivery or Gmail authorization. Confirm the app stays running, then DM `help`, `mail help`, and `budget` to the bot. The retired Unanswered module must not appear in menus or execute old commands. These shared browsing checks do not modify the mailbox. Use the deployed public origin's `/ready` endpoint as well to check the HTTPS proxy path.

If the readiness check fails, inspect the logs and keep the release marked unverified. If failure occurred after stopping the old app but before `docker compose up`, `docker compose start app` can restart the still-existing old container. Once the new app has started, database migrations may already have run: assess schema and queued-work compatibility before reverting code or restoring a backup. Do not remove the database volume to retry an update.

## Documentation Project questions release candidate

Ticket 07 on `main` adds Project hosting/Technology questions with private 30-minute context. Keep the existing `ENABLED_MODULES` with `documentation` enabled. No new required environment variables, secrets or permissions are introduced. Natural-language interpretation uses the existing optional `OPENAI_API_KEY` and pinned `OPENAI_MODEL`; structured operations work without them. Startup idempotently creates `documentation_questions` and `documentation_project_context`; no manual migration is required. Existing records/history and pending confirmations are retained. Stop old workers before starting the new image and preserve `.env`, the Compose project and database volume.

Deploy the reviewed commit with the existing procedure:

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh
```

After readiness succeeds, use a consented synthetic Project and DM `documentation where is <Project> hosted?`, then `documentation which technologies does this project use?`. Check production-first Components/environments, Unknown fields, archived references, stable detail controls, saved links and pagination. Rename/edit through separately confirmed structured controls and verify a follow-up uses current values. A second User must not inherit context or use the first User's choices. After 30 minutes, a follow-up must ask which Project. Check free lookup/editing/history without a key or remaining budget and inspect `budget` for Documentation attribution. Use the [synthetic cases](testing/documentation-project-questions.md) for separate model-quality evaluation; these checks can spend from the shared allowance.

This is a locally verified release candidate until production readiness, live Slack and model evaluation are observed. Real PostgreSQL locking tests require `TEST_DATABASE_URL`; report skips separately. Spreadsheet import and inventory authority transition remain separate work.

## Documentation Projects release candidate

Documentation tickets 01 and 02 add opt-in shared Projects, lifetime history, private structured creation/edit confirmations, exact lookup and paginated navigation. To expose it, append `documentation` to the server's existing `ENABLED_MODULES` value while preserving other module identifiers. Keeping the current value leaves Documentation disabled. There are no new secrets, Slack permissions, Google permissions or AI credentials. Startup idempotently creates five Module-owned `documentation_*` tables; ticket 02 adds `operation` (existing rows default to creation) and `outcome` columns to confirmations. No manual migration command is required. Existing creation controls remain valid. Existing inventory/history and private state remain when disabled. Lifetime inventory/history are excluded from interaction cleanup.

Deploy the reviewed `main` commit with the [update-and-restart commands](#update-and-restart), preserving `.env`, the Compose project and database volume. Stop the old app before starting the new version as the script does; older workers do not understand edit confirmations. The feature remains a locally verified release candidate until deployment/readiness and live Slack checks are observed. With no `TEST_DATABASE_URL`, the real PostgreSQL confirmation, cross-User overwrite and rollback tests are skipped; run them against a disposable test database before relying on cross-connection concurrency guarantees.

After `/ready` succeeds, DM `menu` and open Documentation → Projects. Check Help, Add Project, Back/Menu and pagination; existing Mail Sorter/ClickUp menus should remain usable. With a consented synthetic test record, send `documentation create project {"name":"Deployment smoke test"}`, review all fields and confirm. Repeat the click and verify exactly one Project/history entry. A second User should see the Project and actor/source-attributed history, while the first User's navigation controls and pending confirmations remain private. Check saved HTTP(S) links on details with a synthetic linked record. These Documentation checks need no AI or Gmail. Do not import the real spreadsheet or switch inventory authority as part of this deployment; import is a later separately approved operator task.

For ticket 02, open the test Project's Edit instructions. Alice proposes `documentation edit project <test-identifier> {"description":"A"}`; Bob proposes and confirms `documentation edit project <test-identifier> {"description":"B","notes":"Bob notes"}`. Confirm Alice's original Card and check description A, notes Bob notes and Alice's B → A history. Save a later description from Bob, click Alice's old confirmation again, and verify it reports the saved outcome while preserving Bob's later value. Inspect both Project History and the Module's shared History list, including pagination. Confirm another User cannot approve Alice's pending Card. These are manual post-deployment checks, not results observed during local implementation.

## Documentation Technologies and Components release candidate

Ticket 03 extends Documentation with Technology catalog maintenance and Project Components linked to existing Technologies. Keep the existing `ENABLED_MODULES` value if Documentation is already enabled; otherwise append `documentation` while preserving other module identifiers. There are no new required environment variables, secrets, Slack scopes, Google permissions or AI credentials. Startup adds `record_kind` to confirmations (existing rows default to Project) and creates `documentation_records` and `documentation_record_history`, including the Component parent foreign key. No manual migration command is required. Existing Projects, history and pending creation/edit controls remain valid. New record/history tables have lifetime retention.

Deploy the reviewed `main` commit with the [update-and-restart procedure](#update-and-restart). Preserve `.env`, the Compose project name and database volume. Stop old workers before new workers start; old versions do not understand the new record confirmations. This is a locally verified release candidate until production readiness and live Slack checks are observed. Real PostgreSQL catalog/Component cross-User locking tests are skipped when `TEST_DATABASE_URL` is unavailable; use a disposable test database for them.

After `/ready` succeeds, DM `documentation help` and open Documentation → Technologies → Add Technology. With a consented synthetic test record, create and separately confirm `documentation create technology {"name":"Deployment test technology","category":"Test"}`. Create a test Project through the existing workflow, copy its identifier, open its Components → Add Component instructions, and create `documentation create component {"name":"Deployment test frontend","projectId":"<test Project identifier>","type":"frontend","technologies":["Deployment test technology"]}`. Confirm it separately. Verify the Component navigates to its Project and Technology, and the Technology's Components list navigates back. A Component in a second test Project may reference the same Technology; the catalog must still contain one test Technology. Rename the test Project, Component and Technology via separately confirmed edits and verify identifiers/relationships are preserved.

Check Technology, Component and shared History, Add/Edit instructions, Back/Menu and pagination where there are enough records. Check another User can read the shared records but cannot approve the first User's pending Card or operate their private navigation. Apply Bob's edit between Alice's proposal and confirmation, verify actual overwrite history and preservation of unrelated fields, then replay Alice's Card after a later edit and verify that later values remain. A Component request referencing a missing or ambiguous Technology must require explicit resolution or separately confirmed Technology creation, without saving a Component. These paths use no AI or Gmail. These are post-deployment checks, not live results observed during local implementation; hosting, import and authority transition remain later work.

## Documentation Hosts/services and Hosting entries release candidate

Ticket 04 extends Documentation's existing typed records/history tables with Hosts/services and Hosting entries. Keep `documentation` in the existing `ENABLED_MODULES`, or append it to enable this opt-in Module. No new required environment variables, secrets, Slack/Google scopes, or AI credentials are needed. Startup idempotently extends the record-kind/parent constraints and adds `component_id` with a workspace-composite self foreign key. No manual migration command is required. Existing inventory/history and pending controls remain compatible. Stop old workers before starting the new version; they do not understand Host/service or Hosting entry confirmations. Preserve `.env`, the Compose project and database volume.

Deploy the reviewed `main` commit using the [update-and-restart procedure](#update-and-restart):

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh
```

After `/ready` returns `{"ok":true}`, check Documentation → Hosts/services → Add Host/service and a consented synthetic Component → Hosting entries → Add Hosting entry. Separately create/confirm `documentation create host {"name":"Hosting smoke test"}`, then `documentation create hosting {"componentId":"<test Component identifier>","serviceId":"Hosting smoke test","environment":"production","urls":["https://example.com"],"accessInstructions":"See password manager"}`. Add a separately confirmed staging entry and another Component using the same service. Project details must show distinct Components/environments, production first, saved links and Unknown missing values; costs appear only on the Host/service record. Check navigation, history, Add/Edit instructions, and private ownership. Rename the service and Component and confirm links still identify the original records. With two Users, apply an intervening selected-field edit plus unrelated notes, confirm the first edit, and inspect actual overwrite history and retained notes. Replay the first confirmation after a later edit and verify that later values remain.

These are manual post-deployment checks, not observed live results. This remains a locally verified release candidate until production readiness and live Slack verification are observed. Without `TEST_DATABASE_URL`, real PostgreSQL locking tests are skipped; use a disposable PostgreSQL database before relying on cross-connection concurrency verification. These structured checks use no AI, Gmail or infrastructure-provider calls. Real data import and authority transition remain separate work.

## Documentation Tools release candidate

Ticket 05 adds shared Tools and Project relationships using the existing typed records/history/confirmation tables. Keep `documentation` in the existing `ENABLED_MODULES`, or append it while preserving other enabled Modules to expose Documentation. No new required environment variables, secrets, Slack/Google scopes or AI credentials are needed. Startup idempotently extends the record-kind/parent constraints for Tools; there are no new tables or manual migration commands. Existing inventory/history and pending controls remain compatible. Stop old workers before starting this version; they do not understand Tool confirmations. Preserve `.env`, the Compose project and database volume.

Deploy the reviewed `main` commit with the [update-and-restart procedure](#update-and-restart):

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh
```

After `/ready` returns `{"ok":true}`, open Documentation → Tools → Add Tool and check Help, pagination and Back/Menu. With consented synthetic records, separately create/confirm two test Projects, then `documentation create tool {"name":"Tool smoke test","companyWide":true,"projects":["<first Project identifier>","<second Project identifier>"],"referent":"Test contact"}`. Check Unknown usage/notes, Tool → each Project and Project → Tools navigation. Rename a Project and the Tool using separately confirmed edits and verify stable links. A second User must see/edit the shared Tool through their own confirmation, but cannot approve the first User's Card or use their private navigation. Propose usage A, let another User confirm usage B and unrelated notes, then confirm A and inspect B → A history with notes retained. Replay A after a later edit and verify the later value remains. Missing/ambiguous Project references must ask for separate creation or explicit resolution without creating a Tool. Browse Tool and shared History. These checks use no AI or Gmail and referents cause no notifications.

These are manual post-deployment checks, not observed live results. This remains a locally verified release candidate until production readiness and live Slack verification are observed. Real PostgreSQL Tool cross-User locking tests require a disposable `TEST_DATABASE_URL`; without it they are skipped. Import, authority transition and production deployment remain separate work.

## Documentation Archive/Restore release candidate

Ticket 06 adds confirmed lifecycle changes across all six inventory kinds and the paginated Archived view. Keep the existing `ENABLED_MODULES` value with `documentation` enabled. There are no new required environment variables, secrets, Slack/Google scopes or AI credentials. Startup idempotently adds `archived boolean NOT NULL DEFAULT false` to `documentation_projects` and `documentation_records`; no manual migration command is required. Existing inventory, history, relationships and pending confirmations are retained. Stop old workers before starting the new image; they do not enforce the archived-target edit guard or understand lifecycle confirmations. Preserve `.env`, the Compose project and database volume.

Deploy the reviewed `main` commit with the [update-and-restart procedure](#update-and-restart):

```bash
cd /opt/slack-mail-agent &&
git pull --ff-only origin main &&
bash scripts/deploy.sh
```

After `/ready` returns `{"ok":true}`, open Documentation → Archived and verify pagination/private ownership with consented synthetic records. Create a test Project, Component and Host/service with a Hosting entry, plus a Technology and Tool. For each kind, open Archive, inspect the separate confirmation, confirm as its initiating User, and verify ordinary lists omit it while exact details/history show Archived and offer Restore. An archived Host/service must leave its Project active and remain visibly labeled in current Project hosting details. Restore as another User through that User's own controls and verify the stable identifier, fields and relationships remain. Replay the old Archive and verify it cannot rearchive; then test the equivalent old Restore replay after a fresh Archive.

Propose an edit, archive its target from another User, and click the edit: it must require restoration without changing fields. Separately restore and retry within the original window, verifying overwrite history and unrelated-field preservation. Confirm expired edits remain expired after restoration or disable/re-enable. Inspect lifecycle actor/time/source and actual before/after history. These are manual post-deployment checks, not observed results. This is a locally verified release candidate until production readiness and live Slack are observed; real PostgreSQL lifecycle races are skipped without a disposable `TEST_DATABASE_URL`. These flows require no AI or Gmail. Import and inventory authority transition remain separate work.

## Safe work-launch release candidate

> Historical release instructions. Superseded by the current in-place interface and the 05/11/2026 Unanswered retirement above.

Ticket 04 adds Sort inbox and Find unanswered to the Module menus. It also creates `core_operation_slots` and the module-owned `slack_unanswered_results` display cache automatically, and changes the worker advisory-lock scope. No manual database migration, new secret, Slack scope, or Google permission is required. Keep `WORKER_CONCURRENCY` at 2–4; the default and existing `.env.example` use 2. Stop the old app before starting this version, as the deployment script does, so old workers cannot process new operation jobs. Result pagination buttons from the old version ask for a fresh search; new result pages reuse the original calculation without another paid AI call and recheck current channel access.

Deploy the reviewed `main` commit with the update-and-restart commands above, preserving the existing `.env`, Compose project and database volume. After `/ready` succeeds, DM `menu` and open each enabled Module. Confirm that Sort inbox reports missing Gmail or starts a separate Preview Card when a valid account and rules are present; no mailbox changes occur until that Preview is approved. Confirm Find unanswered reports missing channel selections or posts a separate private result Card with source links and an incomplete-results notice when contextual AI is unavailable. Open Back/Menu while a test provider call is running and confirm navigation and the other Module respond. Two rapid starts of the same operation should produce one work result and a status Card naming the original request. A later deliberate start should work. These live checks can use paid AI and should be done with the existing shared allowance and a consented test account.

This is a local release candidate until real Slack/Gmail/OpenAI behavior and production readiness are observed. Without `TEST_DATABASE_URL`, embedded-database tests do not prove PostgreSQL's cross-worker admission and advisory-lock behavior; run the real database suite against a disposable PostgreSQL database before relying on those concurrency guarantees.

## Slack channel management release candidate

> Historical release instructions. Superseded by the current in-place interface and the 05/11/2026 Unanswered retirement above.

Ticket 03 adds Slack Unanswered → Choose channels and makes `slack channels` a private list that updates in place for pagination and Add/Remove. It adds no environment variables, Slack scopes, or manual database migration; it uses ticket 01's idempotent navigation tables. Deploy with the update-and-restart procedure above. After readiness succeeds, DM `menu`, open Slack Unanswered → Choose channels, page through eligible shared channels, Add one and Remove it. Verify the same Agent message changes, the selection status changes, and Back returns to the module menu. If you have an inaccessible saved selection, verify it appears by ID with a Remove button and no channel content. Browsing must not start `slack unanswered` or use AI. Slack Unanswered must be enabled in the existing `ENABLED_MODULES` value for this smoke test.

Ticket 03 local verification on 2026-09-25: 124 automated tests passed; TypeScript check and build passed. Two real PostgreSQL tests were skipped without `TEST_DATABASE_URL`. Live Slack, AI, and production deployment remain unverified.

## DM navigation and Gmail connection release candidate

> Historical release instructions. Superseded by the current in-place interface and the 05/11/2026 Unanswered retirement above.

Ticket 02 extends these menus with Manage rules, Latest report and Pending approvals. It adds no environment variables, permissions or schema changes beyond ticket 01's automatic navigation tables. After deploying both slices with the procedure above, open Manage rules and page through the list, open Latest report, and reopen a pending item if one exists. Verify that reopening posts a separate Card without changing the saved item or approving it. Add/Edit instructions must retain the `mail` prefix; opening rule management must not save, delete or apply anything. Starter rules and removal require a subsequent approval, so do not approve them merely for a navigation smoke test.

Ticket 02 local verification on 2026-09-25: 120 tests passed; TypeScript check and build passed. Two PostgreSQL tests were skipped without `TEST_DATABASE_URL`. Standards and Spec reviews each reported zero findings. Live integration and production deployment remain unverified.

Ticket 01 adds DM menus and Gmail connection controls. There are no new environment variables, secrets or Slack/Google scopes. Startup idempotently creates shared navigation-menu and delivery-marker tables; no manual migration command is required. Existing mail state and queued work remain intact. Stop the old app before starting the new image using the update procedure above, preserving `.env` and the database volume.

After readiness succeeds, DM `menu`. Check that Budget, Help, each enabled Module and Back update the clicked menu. Open Mail Sorter → Gmail connection and verify current status; opening the page must not connect or disconnect anything. Confirm a Menu button on a newly posted mail workflow Card opens a separate menu and preserves the Card. Send `menu` again and verify both recent menus navigate independently. If Slack Unanswered is enabled, its menu should explain the channel/search commands without requiring Gmail. Work-launch buttons remain future work.

Local verification on 2026-09-25: 114 automated tests passed; TypeScript check and build passed. Two real PostgreSQL locking tests were skipped because `TEST_DATABASE_URL` was not configured. Both Standards and Spec reviews have no outstanding findings. This candidate has not been deployed or verified against live Slack/Google; runtime tests use fake providers.

## Module refactor release: `510c05f`

> Historical release instructions. Superseded by the current in-place interface and the 05/11/2026 Unanswered retirement above.

- No new required secrets or Slack/Google permissions. `ENABLED_MODULES` defaults to `mail`; existing configurations keep Mail Sorter enabled. An explicitly empty value disables all modules.
- Startup automatically adds module identifiers to jobs and AI accounting records. Existing mail state, credentials, and spending remain in place. There is no separate migration command.
- Stop the old worker before the new one starts; do not run old and new versions together during this upgrade. The Compose sequence above does this.
- Users now send `mail sort`, `mail rules`, and other prefixed requests. Natural-language requests also need `mail`. Shared `help` and `budget` stay unprefixed. Previously posted mail buttons and already-queued mail work remain supported.
- Local verification after review: 75 automated tests passed, TypeScript checks and build passed. The two real PostgreSQL concurrency tests were skipped without `TEST_DATABASE_URL`; live production integrations remain to be checked on the server.

## Slack Unanswered channel picker fix

> Historical release instructions. Superseded by the current in-place interface and the 05/11/2026 Unanswered retirement above.

When Slack Unanswered is enabled, `ENABLED_MODULES` must include `slack` (for example, `mail,slack`). This fix changes only how channel-selection buttons are arranged in outgoing Slack messages. It requires no new environment variables, Slack permissions, or manual database migration. Rebuild and restart the app using the procedure above, then verify that `slack channels` displays selectable channels and that a selection is retained. See [Slack Unanswered](slack-unanswered.md) for the feature contract and [README](../README.md) for the required Slack scopes and module configuration.

## Slack Unanswered follow-up fixes: `93c000a` and `dea466d`

> Historical release instructions. Superseded by the current in-place interface and the 05/11/2026 Unanswered retirement above.

These commits detect new requests after a user's reply in a selected channel thread, filter obvious follow-up acknowledgements, guide contextual matching to recognize indirect confirmation requests in any language, and accept a valid AI citation to the asker's intervening explanation. They add no required environment variables, Slack permissions, or manual database migration. Deploy the runtime change with the update-and-restart procedure above.

After deployment, confirm `/ready`, then run `slack unanswered` for a selected channel containing a recent multi-turn exchange. Check that a new request after the user's reply links to that new message, while the earlier request remains cleared. Each candidate message must be within the command's rolling 48-hour window; an older thread root can still provide context. A private notice about incomplete contextual matching means this check did not establish a negative result. The command may use the shared AI budget.

Local verification for `dea466d`: 106 automated tests passed, including a signed-DM replay of an indirect French confirmation request; `npm run check` and `npm run build` passed. Two PostgreSQL tests were skipped because `TEST_DATABASE_URL` was not set. The live model's decision for the reported thread and a successful production deployment of this fix have not been observed.
