const test = require('node:test');
const assert = require('node:assert/strict');
const { patchUpgrade, safeManifest, safeLock, safeFiles, safePr, safeRun, strictRule, successfulJobs } =
  require('../tools/security-auto-update.cjs');

const manifest = { name: 'vereins-seite', scripts: { build: 'next build' }, dependencies: { next: '16.4.5' } };
const pkg = version => ({
  version, resolved: 'https://registry.npmjs.org/nanoid/-/nanoid-' + version + '.tgz',
  integrity: 'sha512-example',
});
const lock = { name: 'vereins-seite', lockfileVersion: 3, packages: {
  '': { name: 'vereins-seite', dependencies: { next: '16.4.5' } },
  'node_modules/nanoid': pkg('3.3.18'),
}};
const patched = () => {
  const update = structuredClone(lock);
  update.packages['node_modules/nanoid'] = pkg('3.3.20');
  return update;
};

test('stable patch upgrade only, never prerelease, downgrade, minor or major', () => {
  assert.equal(patchUpgrade('3.3.18', '3.3.20'), true);
  for (const version of ['3.3.18', '3.3.17', '3.4.0', '4.0.0', '3.3.20-rc.1', undefined])
    assert.equal(patchUpgrade('3.3.18', version), false);
});
test('manifest patch cannot change scripts, ranges, or package names', () => {
  const update = structuredClone(manifest);
  update.dependencies.next = '16.4.6';
  assert.equal(safeManifest(manifest, update), true);
  update.scripts.build = 'echo skipped';
  assert.equal(safeManifest(manifest, update), false);
  assert.equal(safeManifest(manifest, { ...manifest, dependencies: { next: '16.5.2' } }), false);
  assert.equal(safeManifest(manifest, { ...manifest, dependencies: { next: '^16.4.6' } }), false);
  assert.equal(safeManifest(manifest, { ...manifest, dependencies: { ...manifest.dependencies, x: '1.0.0' } }), false);
});
test('transitive patch accepted; dependency graph changes fail closed', () => {
  assert.equal(safeLock(lock, patched()), true);
  assert.equal(safeLock(lock, lock), false);
  for (const mutate of [
    u => { u.packages['node_modules/nanoid'] = pkg('3.4.0'); },
    u => { u.packages['node_modules/x'] = pkg('1.0.0'); },
    u => { delete u.packages['node_modules/nanoid']; },
    u => { u.packages['node_modules/nanoid'].resolved = 'https://evil.invalid/package.tgz'; },
    u => { delete u.packages['node_modules/nanoid'].integrity; },
    u => { u.packages['node_modules/nanoid'].link = true; },
  ]) {
    const update = patched();
    mutate(update);
    assert.equal(safeLock(lock, update), false);
  }
});
test('only modified package manifest and lockfile may be merged', () => {
  const files = [{ filename: 'package-lock.json', status: 'modified' }];
  assert.equal(safeFiles(files), true);
  assert.equal(safeFiles([...files, { filename: 'package.json', status: 'modified' }]), true);
  assert.equal(safeFiles([...files, { filename: '.github/workflows/ci.yml', status: 'modified' }]), false);
  assert.equal(safeFiles([{ filename: 'package-lock.json', status: 'added' }]), false);
});
const repo = 'bockwurstmagier/Vereins-Seite';
const actor = { login: 'dependabot[bot]', type: 'Bot' };
const repository = { full_name: repo };
const base = { ref: 'main', sha: 'base-sha', repo: repository };
const head = { ref: 'dependabot/npm_and_yarn/nanoid-3.3.20', sha: 'head-sha', repo: repository };
const run = { event: 'pull_request', path: '.github/workflows/ci.yml', conclusion: 'success',
  actor, repository, head_repository: repository, head_sha: head.sha,
  pull_requests: [{ number: 12, base, head }] };
const pr = { number: 12, state: 'open', draft: false, user: actor,
  title: 'huja-security: Bump nanoid', base, head };
test('accept only the successful CI and unchanged same-repo Dependabot PR', () => {
  assert.equal(safeRun(run, repo), true);
  assert.equal(safePr(pr, run, repo), true);
  for (const changed of [
    { ...run, conclusion: 'failure' },
    { ...run, path: '.github/workflows/other.yml' },
    { ...run, pull_requests: [] },
    { ...run, head_repository: { full_name: 'someone/fork' } },
    { ...run, actor: { login: 'someone' } },
  ]) assert.equal(safeRun(changed, repo), false);
  for (const changed of [
    { ...pr, title: 'routine update' }, { ...pr, draft: true },
    { ...pr, user: { login: 'someone', type: 'User' } },
    { ...pr, head: { ...head, sha: 'changed' } },
    { ...pr, base: { ...base, sha: 'changed' } },
    { ...pr, head: { ...head, repo: { full_name: 'someone/fork' } } },
  ]) assert.equal(safePr(changed, run, repo), false);
});
test('all build steps must succeed; missing strict required rule blocks automerge', () => {
  const check = { type: 'required_status_checks', parameters: {
    strict_required_status_checks_policy: true,
    required_status_checks: [{ context: 'Prüfen und bauen' }],
  }};
  assert.equal(strictRule([check]), true);
  assert.equal(strictRule([]), false);
  assert.equal(strictRule([{ ...check, parameters: { ...check.parameters, strict_required_status_checks_policy: false } }]), false);
  const job = { name: 'Prüfen und bauen', conclusion: 'success', steps: [
    'Abhängigkeiten installieren', 'Next.js-Typen erzeugen', 'TypeScript prüfen',
    'Anwendung bauen', 'LiveCenter und Aufstellung testen',
  ].map(name => ({ name, conclusion: 'success' })) };
  assert.equal(successfulJobs([job]), true);
  job.steps[4].conclusion = 'skipped';
  assert.equal(successfulJobs([job]), false);
});
