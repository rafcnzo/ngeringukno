'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const platform = require('../src/shared/platform');
const { migrateDir, mapLegacyDataDir } = platform;

const roots = [];
function tmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ngeringukno-mig-')); roots.push(d); return d; }
test.after(() => { for (const d of roots) fs.rmSync(d, { recursive: true, force: true }); });

test('old dir exists and new is missing: moved with content intact', () => {
  const root = tmp();
  const from = path.join(root, 'devsize');
  const to = path.join(root, 'share', 'Ngeringukno');
  fs.mkdirSync(path.join(from, 'tracks'), { recursive: true });
  fs.writeFileSync(path.join(from, 'tracks', 'a.opus'), 'audio');
  assert.strictEqual(migrateDir(from, to), 'moved');
  assert.strictEqual(fs.readFileSync(path.join(to, 'tracks', 'a.opus'), 'utf8'), 'audio');
  assert.ok(!fs.existsSync(from));
});

test('both exist: nothing touched', () => {
  const root = tmp();
  const from = path.join(root, 'old');
  const to = path.join(root, 'new');
  fs.mkdirSync(from); fs.mkdirSync(to);
  fs.writeFileSync(path.join(from, 'x'), 'old');
  fs.writeFileSync(path.join(to, 'x'), 'new');
  assert.strictEqual(migrateDir(from, to), 'exists');
  assert.strictEqual(fs.readFileSync(path.join(from, 'x'), 'utf8'), 'old');
  assert.strictEqual(fs.readFileSync(path.join(to, 'x'), 'utf8'), 'new');
});

test('a leftover temp copy from another process is not touched and the move still works', () => {
  const root = tmp();
  const from = path.join(root, 'old');
  const to = path.join(root, 'new');
  fs.mkdirSync(from); fs.writeFileSync(path.join(from, 'x'), 'data');
  fs.mkdirSync(`${to}.migrating-999999`);
  assert.strictEqual(migrateDir(from, to), 'moved');
  assert.ok(fs.existsSync(`${to}.migrating-999999`));
  assert.strictEqual(fs.readFileSync(path.join(to, 'x'), 'utf8'), 'data');
});

test('old missing: no-op', () => {
  const root = tmp();
  assert.strictEqual(migrateDir(path.join(root, 'nope'), path.join(root, 'new')), 'missing');
  assert.ok(!fs.existsSync(path.join(root, 'new')));
});

test('a config dataDir equal to the old default maps to the new default', () => {
  const legacy = path.join(os.homedir(), '.cache', 'devsize');
  assert.strictEqual(mapLegacyDataDir(legacy, legacy), platform.DEFAULT_DATA_DIR);
  assert.strictEqual(mapLegacyDataDir('/srv/music', legacy), '/srv/music');
});

test('under node --test the data and config dirs are temp folders', () => {
  assert.ok(platform.DEFAULT_DATA_DIR.startsWith(os.tmpdir()));
  assert.ok(platform.CONFIG_PATH.startsWith(os.tmpdir()));
});
