// Security-only Dependabot auto-merge. The privileged job never installs or executes PR code.
const { readFileSync, appendFileSync } = require('node:fs');
const { isDeepStrictEqual: equal } = require('node:util');

const bot = 'dependabot[bot]';
const jobName = 'Prüfen und bauen';
const requiredSteps = [
  'Abhängigkeiten installieren', 'Next.js-Typen erzeugen',
  'TypeScript prüfen', 'Anwendung bauen', 'LiveCenter und Aufstellung testen',
];

function patchUpgrade(before, after) {
  const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  const a = pattern.exec(before);
  const b = pattern.exec(after);
  return Boolean(a && b && a[1] === b[1] && a[2] === b[2] &&
    BigInt(b[3]) > BigInt(a[3]));
}
function omit(object, keys) {
  return Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));
}
function dependencySpecPatch(before, after) {
  if (before === after) return true;
  if (typeof before !== 'string' || typeof after !== 'string') return false;
  const a = /^([~^]?)(\d+\.\d+\.\d+)$/.exec(before);
  const b = /^([~^]?)(\d+\.\d+\.\d+)$/.exec(after);
  return Boolean(a && b && a[1] === b[1] && patchUpgrade(a[2], b[2]));
}
function safeManifest(before, after) {
  const fields = ['dependencies', 'devDependencies', 'optionalDependencies'];
  if (!equal(omit(before, fields), omit(after, fields))) return false;
  return fields.every(field => {
    const a = before[field] || {};
    const b = after[field] || {};
    return equal(Object.keys(a).sort(), Object.keys(b).sort()) &&
      Object.keys(a).every(name => dependencySpecPatch(a[name], b[name]));
  });
}
function safeLock(before, after) {
  if (before.lockfileVersion !== 3 || after.lockfileVersion !== 3 ||
      !equal(omit(before, ['packages']), omit(after, ['packages']))) return false;
  const a = before.packages;
  const b = after.packages;
  if (!a || !b || !a[''] || !b[''] ||
      !equal(Object.keys(a).sort(), Object.keys(b).sort()) ||
      !safeManifest(a[''], b[''])) return false;
  let changed = 0;
  for (const path of Object.keys(a)) {
    if (!path || equal(a[path], b[path])) continue;
    const old = a[path], next = b[path];
    if (!patchUpgrade(old.version, next.version) || old.link || next.link ||
        typeof next.resolved !== 'string' ||
        !next.resolved.startsWith('https://registry.npmjs.org/') ||
        typeof next.integrity !== 'string' || !next.integrity.startsWith('sha512-')) return false;
    changed++;
  }
  return changed > 0;
}
function safeFiles(files) {
  const paths = files.map(f => f.filename);
  return files.length >= 1 && files.length <= 2 &&
    paths.includes('package-lock.json') && new Set(paths).size === paths.length &&
    files.every(f => f.status === 'modified' &&
      ['package.json', 'package-lock.json'].includes(f.filename));
}
function safeRun(run, repo) {
  return run.event === 'pull_request' && run.conclusion === 'success' &&
    run.path === '.github/workflows/ci.yml' && run.actor?.login === bot &&
    run.repository?.full_name === repo && run.head_repository?.full_name === repo &&
    run.pull_requests?.length === 1;
}
function safePr(pr, run, repo) {
  const snapshot = run.pull_requests[0];
  return pr.number === snapshot.number && pr.state === 'open' && !pr.draft &&
    pr.user?.login === bot && pr.user?.type === 'Bot' &&
    pr.title?.startsWith('huja-security:') &&
    pr.head?.repo?.full_name === repo && pr.base?.repo?.full_name === repo &&
    pr.base.ref === 'main' && snapshot.base.ref === 'main' &&
    pr.head.ref.startsWith('dependabot/npm_and_yarn/') &&
    pr.head.sha === run.head_sha && pr.head.sha === snapshot.head.sha &&
    pr.base.sha === snapshot.base.sha;
}
function successfulJobs(jobs) {
  const job = jobs.find(j => j.name === jobName);
  return job?.conclusion === 'success' &&
    requiredSteps.every(name => job.steps?.some(step =>
      step.name === name && step.conclusion === 'success'));
}
function strictRule(rules) {
  return Array.isArray(rules) && rules.some(rule =>
    rule.type === 'required_status_checks' &&
    rule.parameters?.strict_required_status_checks_policy === true &&
    rule.parameters.required_status_checks?.some(check => check.context === jobName));
}
function report(message) {
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n');
}

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const repo = process.env.GITHUB_REPOSITORY;
  const run = event.workflow_run;
  if (!run || !safeRun(run, repo)) return report('Keine eindeutige erfolgreiche Dependabot-CI.');
  const prefix = '/repos/' + repo;
  async function api(path, method = 'GET', body) {
    const response = await fetch(process.env.GITHUB_API_URL + prefix + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + process.env.GH_TOKEN,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      ...(body && { body: JSON.stringify(body), headers: {
        Authorization: 'Bearer ' + process.env.GH_TOKEN,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      }}),
    });
    if (!response.ok) throw new Error('GitHub API: HTTP ' + response.status);
    return response.json();
  }
  const prPath = '/pulls/' + Number(run.pull_requests[0].number);
  const pr = await api(prPath);
  if (!safePr(pr, run, repo)) return report('Keine aktuelle, eindeutige Sicherheits-PR; manuelle Prüfung.');
  const { jobs } = await api('/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
  if (!successfulJobs(jobs)) return report('Nicht alle vorgeschriebenen CI-Schritte erfolgreich.');
  const files = await api(prPath + '/files?per_page=100');
  if (pr.changed_files !== files.length || !safeFiles(files))
    return report('Weitere Dateien geändert; manuelle Prüfung.');
  async function jsonAt(file, sha) {
    const data = await api('/contents/' + file + '?ref=' + encodeURIComponent(sha));
    if (data.encoding !== 'base64') throw new Error('Unerwartetes Dateiformat.');
    return JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
  }
  const [baseManifest, headManifest, baseLock, headLock] = await Promise.all([
    jsonAt('package.json', pr.base.sha), jsonAt('package.json', pr.head.sha),
    jsonAt('package-lock.json', pr.base.sha), jsonAt('package-lock.json', pr.head.sha),
  ]);
  if (!safeManifest(baseManifest, headManifest) || !safeLock(baseLock, headLock))
    return report('Kein reines Patch-Update (oder Lockfile-Struktur geändert); manuelle Prüfung.');
  if (process.env.HUJA_AUTO_MERGE_SECURITY !== 'true')
    return report('Patch und CI geprüft. Automatische Übernahme ist noch ausgeschaltet.');
  if (!strictRule(await api('/rules/branches/main')))
    return report('Keine aktive strikte CI-Regel für main; automatisches Zusammenführen gesperrt.');
  const current = await api(prPath);
  const branch = await api('/branches/main');
  if (!safePr(current, run, repo) || branch.commit.sha !== pr.base.sha ||
      current.mergeable_state !== 'clean' || current.mergeable !== true)
    return report('PR oder Zielbranch verändert bzw. Merge blockiert; erneute CI/Prüfung nötig.');
  const result = await api(prPath + '/merge', 'PUT', {
    sha: pr.head.sha, merge_method: 'squash',
  });
  if (!result.merged) throw new Error('GitHub hat das Zusammenführen nicht bestätigt.');
  report('Sicherheits-Patch in main übernommen. Live-Deployment separat prüfen.');
}

module.exports = { patchUpgrade, safeManifest, safeLock, safeFiles, safePr, safeRun, strictRule, successfulJobs };
if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
