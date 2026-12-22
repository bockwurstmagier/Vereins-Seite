# HUJA Sicherheits-Updater

## Ablauf

Dependabot sucht npm-Sicherheitslücken auch in indirekten Abhängigkeiten (z. B. Nanoid).
Er aktualisiert Manifest und/oder Lockfile in einem eigenen Pull Request. Normale
Versions-PRs (Routineupdates) sind deaktiviert. Sicherheitsupdates müssen in den
GitHub-Einstellungen aktiviert sein. Die bestehende CI prüft die Änderung mit
`npm ci`, Next.js-Typgenerierung, TypeScript, einem vollständigen Build und Tests
(ohne produktive Datenbank). Der neue Workflow bewertet anschließend ausschließlich
erfolgreiche Dependabot-PRs aus demselben Repository mit Präfix `huja-security:`.

**Standard: Prüfmodus.** Keine automatische Übernahme in main, solange die
Repository-Variable `HUJA_AUTO_MERGE_SECURITY` nicht exakt `true` ist. Sicherheits-PRs
bleiben normal überprüfbar. Der Updater prüft sämtliche aufgelösten Paketversionen:
nur stabile, aufwärtsgerichtete Patch-Updates ohne neue/entfernte Lockfile-Einträge
und ohne Änderungen an Skripten, Code, SQL usw. können übernommen werden.
Auch kleine Änderungen der Abhängigkeitsstruktur bleiben zur manuellen Prüfung.
Änderungen an Minor-/Major-Versionen, Pre-Releases, unklarer CI-Status,
veraltete Branches oder fehlende Schutzregeln blockieren die automatische Übernahme.
Ein grüner Build garantiert nicht, dass alle fachlichen Funktionen in Produktion funktionieren.

## Einrichtung (einmalig)

1. Diesen Einrichtungs-PR prüfen und erst nach erfolgreicher CI und Preview zusammenführen.
2. [Repository-Sicherheit](https://github.com/bockwurstmagier/Vereins-Seite/settings/security_analysis):
   Dependency graph, Dependabot alerts und Dependabot security updates aktivieren.
   Offene Alerts unter [Security](https://github.com/bockwurstmagier/Vereins-Seite/security/dependabot) prüfen.
3. Zunächst einen Sicherheits-PR erzeugen lassen, die CI und den Ergebnisbericht
   im Actions-Workflow „HUJA Sicherheitsupdates“ prüfen und manuell zusammenführen.
4. Vor automatischer Übernahme unter Settings → Rules → Rulesets einen aktiven
   Branch-Regelsatz für `main` einrichten: Pull Requests und erfolgreichen
   GitHub-Actions-Check `Prüfen und bauen` verlangen; „Require branches to be up
   to date before merging“ einschalten. Keine Automations-/App-Bypässe zulassen.
   Der Updater prüft die aktive strikte Status-Check-Regel über die Ruleset-API.
   Weitere Freigabepflichten sind zulässig; sie blockieren ggf. eine automatische Übernahme.
5. [Actions-Variablen](https://github.com/bockwurstmagier/Vereins-Seite/settings/variables/actions):
   Repository-Variable `HUJA_AUTO_MERGE_SECURITY` auf `true` setzen, **erst wenn**
   der Deployment-Ablauf und der Rückweg geprüft wurden. Andernfalls Prüfmodus beibehalten.
   Zum Pausieren die Variable löschen oder auf `false` setzen.
   Ein neuer bzw. erneut ausgeführter CI-Lauf löst die Bewertung aus.

## Deployment und Grenzen

Das Repository dokumentiert in DEPLOYMENT.md ein Vercel-Deployment von main.
Ob die Live-Seite tatsächlich automatisch von main bereitgestellt wird, ist anhand
des Repositorys nicht nachgewiesen. Vor Aktivierung des Auto-Merges eine Vorschau,
Login, Rollen, RLS mit Testkonten, LiveCenter und den Rückweg auf eine bekannte
funktionierende Bereitstellung prüfen. Keine echten Server- oder Datenbankschlüssel
an Dependabot/PR-Workflows weitergeben. Der Merge nutzt nur den eingebauten
GitHub-Token: dadurch ausgelöste Pushes starten normalerweise keine weiteren
GitHub-Actions-Push-Workflows; eine externe Deployment-Integration muss separat geprüft werden.
Auto-Merge ist kein bestätigtes Live-Deployment. Bei einer Störung CI/Deployment
prüfen, den Merge ggf. per Revert zurücknehmen und eine bekannte funktionsfähige,
sichere Bereitstellung herstellen. Das Programm führt keine automatischen
Produktions-Rollbacks aus.

Supabase-Cloud-Serverupdates (Auth, Postgres, Storage, Realtime) werden von Supabase
verwaltet. RLS, Schlüsselrotation, Konfigurationsänderungen, SQL-Migrationen und
Breaking Changes bleiben Betreiberaufgaben. Der HUJA-Sicherheitsmonitor bleibt
für Hinweise zuständig, die nicht als npm-Sicherheitsupdate erfasst werden.

## Prüfung und Quellen

`node --test tests/security-auto-update.test.cjs` testet die lokalen Schutzregeln.
Die Prüfung läuft auch über das vorhandene `npm test`.
Der privilegierte Workflow checkt nur die vertrauenswürdige Default-Branch-Version
aus und verarbeitet PR-Dateien als JSON-Daten; er führt weder PR-Code noch
npm-Skripte aus und lädt keine PR-Artefakte/Caches. Der GITHUB_TOKEN wird nicht
als Checkout-Credential gespeichert und kein zusätzlicher PAT benötigt.

- [Dependabot-Sicherheitsupdates konfigurieren](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/configure-security-updates)
- [Sicherheits-PRs konfigurieren](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/manage-your-dependency-security/customizing-dependabot-security-prs)
- [Events, die Actions auslösen (workflow_run)](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)
- [Ruleset-API](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch)
- [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)
