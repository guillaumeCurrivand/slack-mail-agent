# Collecte des PDF Google Cloud dans Factures

La référence publique Cloud Billing ne fournit pas de méthode de téléchargement des factures PDF. Pour les comptes dont le PDF est disponible dans la console, la collecte utilise un profil Chrome dédié et autorisé par son titulaire. Le navigateur tourne sur le poste de collecte. Une demande de réauthentification Google suspend la collecte jusqu’à la reconnexion du titulaire. [Référence Cloud Billing](https://docs.cloud.google.com/billing/docs/reference/rest)

Le poste transmet uniquement les PDF du compte configuré à Mayassistant. La route d’import a son propre jeton et n’accorde aucun accès en lecture. La période facturée vient du groupe de transactions Google Cloud, et la date d’émission reste distincte. Une seule version est acceptée pour un compte et un numéro de facture. Un rejeu identique est un succès sans deuxième insertion. Une autre version est signalée pour examen.

Factures conserve les PDF dans sa table PostgreSQL et les présente dans les relevés de production des destinataires autorisés. Un lien temporaire signé permet de télécharger un seul PDF. Le jeton transite dans le fragment du lien puis dans l’en-tête d’autorisation. La collecte et l’accès Gmail restent indépendants du profil Chrome. [Contrat et configuration](../factures.md#collecter-les-pdf-google-cloud)
