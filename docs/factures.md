# Module Factures

Le pilote utilise `production@mayasquad.com` et les e-mails de facturation Anthropic portant le libellé Gmail `Factures outils`. Les fournisseurs continuent d’utiliser leurs adresses habituelles. Le module recherche les e-mails de la période définie en heure de Paris et vérifie leurs expéditeurs et objets. Les opérations de collecte et de synthèse sont déterministes.

## Consulter les factures

Dans un DM avec Mayassistant, ouvrez **Menu → Factures** pour voir l’historique de production si vous y êtes autorisé. La carte **Tableau interactif** affiche les factures de la source choisie, des plus récentes aux plus anciennes, avec une recherche et des filtres **Année** et **Mois**. Choisissez **Tout afficher** dans un filtre pour le réinitialiser. **Voir la liste dans Slack** permet aussi de parcourir les résultats dans le DM.

Envoyez `factures toutes`, `factures 2026`, `factures 2026-11`, `factures mois dernier` ou `factures ce mois` pour consulter directement une période. Ces commandes restent disponibles si le libellé est trop volumineux pour charger l’historique complet. En DM, une mention comme `@Mayassistant factures Quels reçus as-tu trouvés pour 2026-11 ?` donne un récapitulatif en texte. Les résultats restent réservés aux utilisateurs autorisés et un lien Gmail conserve les permissions de la boîte d’origine.

Le résultat identifie les e-mails qui contiennent un PDF, les liens Stripe reconnus et les documents à vérifier. Il indique aussi pour quels fournisseurs configurés aucun mail n’a été trouvé. Le rapprochement avec les prélèvements et la collecte depuis les espaces clients restent manuels.

## Utiliser ma boîte Courrier

Lorsque Courrier et Factures sont activés, ouvrez **Menu → Factures → Utiliser ma boîte Courrier → Choisir un libellé** dans votre DM. Choisissez un libellé de votre boîte Gmail déjà connectée à Courrier. Seuls les messages de ce libellé alimentent votre relevé Courrier, avec leur date, leur expéditeur et un lien au message d’origine. Placez uniquement les factures que vous voulez consulter dans ce libellé.

Vous pouvez ouvrir **Toutes mes factures**, le mois en cours ou le mois dernier, changer de libellé ou choisir **Retirer ma boîte** depuis le même écran. Si votre accès concerne uniquement Courrier, **Menu → Factures** ouvre directement votre historique dès qu’un libellé est sélectionné. Un renommage conserve la sélection. Après suppression du libellé, déconnexion de Courrier ou remplacement de la connexion, choisissez à nouveau un libellé. Les commandes de période et les mentions telles que `@Mayassistant factures pour 2026-11 ?` privilégient votre boîte Courrier après la sélection d’un libellé.

Courrier renouvelle son accès avec le client OAuth déjà configuré. La sélection se fait entièrement dans Slack. La lecture des factures personnelles reste en DM et utilise des appels Gmail de lecture. Les récapitulatifs planifiés et l’archivage Drive concernent la boîte de production. Voir [la décision sur l’autorisation Courrier](adr/0014-factures-courrier.md).

## Configuration

Pour utiliser uniquement les boîtes Courrier, activez `factures` et `mail` et gardez la configuration Courrier existante. Les variables OAuth Factures, les expéditeurs et les destinataires Slack du pilote ci-dessous servent à la boîte de production.

1. Créez le libellé `Factures outils` dans la boîte existante. Filtrez les expéditeurs Anthropic vérifiés et les objets de facturation. Pour tester un mois passé, appliquez aussi le libellé aux messages existants qui correspondent.
2. Autorisez un client Google OAuth à accéder à cette boîte avec la portée `https://www.googleapis.com/auth/gmail.readonly` et un jeton de renouvellement obtenu avec un consentement hors connexion (`access_type=offline`). Conservez les informations client et le jeton dans l’environnement privé du serveur. Le module compare l’identité renvoyée par Gmail à la boîte configurée avant de lister les messages. Le jeton permet la lecture de la boîte et le code limite chaque recherche au libellé. Les autorisations du module Courrier sont indépendantes. [Consentement OAuth hors connexion](https://developers.google.com/identity/protocols/oauth2/web-server#offline)
3. Ajoutez `factures` à `ENABLED_MODULES` en conservant les autres modules. Renseignez `FACTURES_GOOGLE_CLIENT_ID`, `FACTURES_GOOGLE_CLIENT_SECRET`, `FACTURES_GOOGLE_REFRESH_TOKEN`, `FACTURES_ANTHROPIC_SENDERS` (adresses exactes, séparées par des virgules) et `FACTURES_SLACK_USER_IDS` (identifiants Slack autorisés, séparés par des virgules). Les valeurs par défaut de `FACTURES_GMAIL_ADDRESS` et `FACTURES_GMAIL_LABEL` correspondent au pilote. Utilisez un client interne approuvé dans Google Workspace et connectez le compte choisi par le titulaire.
4. Le premier essai se fait à la demande. Une fois les destinations confirmées, `FACTURES_MONTHLY_ENABLED=true` programme un récap du mois précédent le 5 à 9 h, heure de Paris. Si l’activation intervient après le 5, le planificateur amorce le récap du mois précédent au démarrage. Slack envoie un message individuel à chaque destinataire configuré. Une reprise après une réponse Slack incertaine ne renvoie pas le même récapitulatif.

Pour ajouter des fournisseurs, remplacez le réglage du pilote par `FACTURES_PROVIDERS`, un tableau JSON. Chaque entrée donne le nom de suivi, les adresses exactes vérifiées et des fragments distinctifs de l’objet. Ajoutez aussi ces mails au filtre Gmail. Un même expéditeur peut servir plusieurs fournisseurs si chaque objet identifie une seule règle.

La valeur facultative `"requirePdf": true` limite une règle aux messages contenant un PDF en pièce jointe. Pour Hyperping, un expéditeur autorisé peut transmettre le justificatif original à la boîte Production avec l’objet **Facture Hyperping**. Le message doit porter le libellé **Factures outils**. Le relevé rattache le message au mois où il est arrivé dans Gmail.

```json
[
  {"name":"Anthropic","senders":["anthropic-receipts@example.com"],"subjectMatches":["Your receipt from Anthropic"]},
  {"name":"Autre fournisseur","senders":["comptabilite@example.com"],"subjectMatches":["Votre facture fournisseur"]}
]
```

### Archivage Drive facultatif

Renseignez ensemble `FACTURES_DRIVE_FOLDER_ID` et `FACTURES_DRIVE_SERVICE_ACCOUNT_JSON`. Activez l’API Drive pour ce compte de service et limitez son accès au dossier autorisé dans un Drive partagé. Vérifiez avant activation que les destinataires Slack disposent des droits nécessaires sur le dossier. Le module ne change pas le partage. Le récapitulatif planifié copie les PDF joints admissibles de 10 Mio maximum et fournit leurs liens Drive. La consultation à la demande n’écrit aucun fichier. Les documents derrière un portail restent accessibles depuis le mail source. Les copies se dédupliquent sur le contenu dans le dossier configuré et les reprises conservent le même identifiant Drive.

## Collecter les PDF Google Cloud

Le relevé de production peut inclure les factures PDF de la console Google Cloud. Les filtres utilisent le mois et l’année de consommation pour Google Cloud et la date de réception pour Gmail. La colonne **Date** affiche la date d’émission du PDF Google Cloud. Le lien de téléchargement dure 30 minutes. Rouvrez le relevé en DM pour obtenir un nouveau lien. Les PDF restent dans la base de Mayassistant et le parcours Courrier personnel utilise ses propres relevés.

Le collecteur s’exécute sur un poste avec Chrome et Node 24 ou ultérieur. Utilisez un profil Chrome dédié au compte Google autorisé à consulter les documents de facturation. Pour l’accès au compte, le rôle **Lecteur de compte de facturation** permet la consultation des documents. Le collecteur attend une intervention lorsque Google demande une nouvelle authentification. [Autorisations Google Cloud Billing](https://docs.cloud.google.com/billing/docs/how-to/get-invoice#permissions-required-to-access-billing-and-payments-documents)

1. Configurez `FACTURES_CLOUD_BILLING_ACCOUNT` et `FACTURES_CLOUD_INGEST_TOKEN` dans le `.env` privé de Mayassistant. Utilisez un jeton Base64url aléatoire de 32 octets et gardez les destinataires Slack de production configurés. [Déploiement](deployment.md#activation-de-la-collecte-google-cloud)
2. Sur le poste, installez les dépendances du dépôt avec `npm ci`. Préparez un fichier d’environnement privé, hors du dépôt. Renseignez les deux mêmes variables, `FACTURES_CLOUD_APP_URL` avec l’origine HTTPS de Mayassistant et, si nécessaire, `FACTURES_CLOUD_GOOGLE_USER` avec l’adresse du compte Google. Le profil Chrome est stocké dans `.mayassistant-google-cloud` sous le répertoire utilisateur, ou dans `FACTURES_CLOUD_PROFILE_DIR` si défini.
3. Depuis le dépôt, lancez le mode `--login`, connectez-vous dans le profil dédié puis fermez Chrome. Lancez ensuite une collecte ponctuelle d’un mois disponible dans les transactions récentes. Pour le pilote, la facture d’octobre 2026 doit figurer dans **Factures → Production · Mois dernier** ou dans `factures 2026-10` lorsque la source active est Production.

```powershell
node --env-file="$env:USERPROFILE/.mayassistant-google-cloud.env" scripts/factures-google-cloud.mjs --login
node --env-file="$env:USERPROFILE/.mayassistant-google-cloud.env" scripts/factures-google-cloud.mjs --month 2026-10
node --env-file="$env:USERPROFILE/.mayassistant-google-cloud.env" scripts/factures-google-cloud.mjs --watch
```

Le mode `--watch` vérifie les deux derniers mois clos à son démarrage puis toutes les 12 heures tant que le poste et le collecteur fonctionnent. Gardez ce processus actif sur un poste de confiance ou installez-le comme tâche au démarrage. Une nouvelle lecture du même numéro avec les mêmes octets ne crée pas de doublon. Un PDF modifié sous un numéro déjà importé demande une vérification. La taille maximale d’un PDF est de 10 Mio. [Décision de collecte](adr/0016-factures-google-cloud.md)

## Vérification après activation

Ouvrez le module avec un utilisateur autorisé et demandez un mois avec un reçu connu. Comparez le résultat au libellé Gmail. Testez le même accès avec un autre utilisateur pour vérifier le refus. Activez ensuite le récapitulatif si souhaité et vérifiez la réception du DM privé et, si configuré, l’ouverture du PDF archivé. Le démarrage crée les tables nécessaires automatiquement. [Déploiement de Mayassistant](deployment.md#activation-du-module-factures)
