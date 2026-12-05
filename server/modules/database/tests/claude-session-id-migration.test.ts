import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { closeConnection, getConnection } from '@/modules/database/connection.js';
import { initializeDatabase } from '@/modules/database/init-db.js';
import { runMigrations } from '@/modules/database/migrations.js';
import { sessionsDb } from '@/modules/database/repositories/sessions.db.js';

/**
 * Claude sessions started before CloudCLI gave new sessions Claude's id are
 * renamed to Claude's id once, with everything that refers to them.
 */

const APP_ID = 'app-id-1';
const CLAUDE_ID = 'claude-id-1';
const FLAG = 'claude_session_ids_match_provider';

async function withIsolatedDatabase(runTest: () => void | Promise<void>): Promise<void> {
  const previousDatabasePath = process.env.DATABASE_PATH;
  const tempDirectory = await mkdtemp(path.join(tmpdir(), 'claude-id-migration-'));

  closeConnection();
  process.env.DATABASE_PATH = path.join(tempDirectory, 'auth.db');
  await initializeDatabase();

  try {
    await runTest();
  } finally {
    closeConnection();
    if (previousDatabasePath === undefined) {
      delete process.env.DATABASE_PATH;
    } else {
      process.env.DATABASE_PATH = previousDatabasePath;
    }
    await rm(tempDirectory, { recursive: true, force: true });
  }
}

/** Re-runs the migrations as if this database predated the rename. */
function rerunRenameMigration(): void {
  const db = getConnection();
  db.prepare('DELETE FROM app_config WHERE key = ?').run(FLAG);
  runMigrations(db);
}

function seedAppSession(appId: string, claudeId: string, provider = 'claude'): void {
  sessionsDb.createAppSession(appId, provider, '/workspace/demo', 'My chat');
  sessionsDb.assignProviderSessionId(appId, claudeId);
}

test('a Claude session takes Claude\'s id, with its drafts, schedules and forks', async () => {
  await withIsolatedDatabase(() => {
    const db = getConnection();
    seedAppSession(APP_ID, CLAUDE_ID);
    sessionsDb.createAppSession('fork-1', 'claude', '/workspace/demo', 'Fork');
    db.prepare('UPDATE sessions SET forked_from_session_id = ? WHERE session_id = ?').run(APP_ID, 'fork-1');
    const userId = Number(db.prepare("INSERT INTO users (username, password_hash) VALUES ('u', 'h')").run().lastInsertRowid);
    db.prepare("INSERT INTO session_drafts (user_id, draft_scope, draft_text) VALUES (?, ?, 'half typed')").run(userId, APP_ID);
    db.prepare(
      `INSERT INTO scheduled_messages (id, user_id, session_id, content, scheduled_for)
       VALUES ('sched-1', ?, ?, 'later', '2030-01-01 00:00:00')`
    ).run(userId, APP_ID);

    rerunRenameMigration();

    assert.equal(sessionsDb.getSessionById(APP_ID), null);
    const renamed = sessionsDb.getSessionById(CLAUDE_ID);
    assert.equal(renamed?.provider_session_id, CLAUDE_ID);
    assert.equal(renamed?.custom_name, 'My chat');
    assert.equal(sessionsDb.getSessionById('fork-1')?.forked_from_session_id, CLAUDE_ID);
    assert.equal(
      (db.prepare('SELECT draft_scope FROM session_drafts WHERE user_id = ?').get(userId) as { draft_scope: string }).draft_scope,
      CLAUDE_ID,
    );
    assert.equal(
      (db.prepare("SELECT session_id FROM scheduled_messages WHERE id = 'sched-1'").get() as { session_id: string }).session_id,
      CLAUDE_ID,
    );
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
});

test('the rename runs once, so a later mismatch is left alone', async () => {
  await withIsolatedDatabase(() => {
    rerunRenameMigration();
    seedAppSession(APP_ID, CLAUDE_ID);

    runMigrations(getConnection());

    assert.equal(sessionsDb.getSessionById(APP_ID)?.provider_session_id, CLAUDE_ID);
  });
});

test('a session whose context was cleared keeps its id', async () => {
  await withIsolatedDatabase(() => {
    seedAppSession(APP_ID, 'claude-before-clear');
    sessionsDb.clearProviderSessionContext(APP_ID);
    sessionsDb.assignProviderSessionId(APP_ID, CLAUDE_ID);

    rerunRenameMigration();

    assert.equal(sessionsDb.getSessionById(APP_ID)?.provider_session_id, CLAUDE_ID);
  });
});

test('two rows mapped to one Claude session: one takes its id, and startup still succeeds', async () => {
  await withIsolatedDatabase(() => {
    const db = getConnection();
    seedAppSession(APP_ID, CLAUDE_ID);
    sessionsDb.createAppSession('app-id-2', 'claude', '/workspace/demo', 'Second');
    db.prepare('UPDATE sessions SET provider_session_id = ? WHERE session_id = ?').run(CLAUDE_ID, 'app-id-2');

    rerunRenameMigration();

    const ids = (db.prepare('SELECT session_id FROM sessions WHERE provider_session_id = ? ORDER BY session_id').all(CLAUDE_ID) as Array<{ session_id: string }>)
      .map((row) => row.session_id);
    assert.equal(ids.length, 2);
    assert.ok(ids.includes(CLAUDE_ID));
  });
});

test('other providers, and ids already taken by another row, are left alone', async () => {
  await withIsolatedDatabase(() => {
    seedAppSession('codex-app', 'codex-thread', 'codex');
    seedAppSession(APP_ID, CLAUDE_ID);
    // A row already holds Claude's id as its app id.
    getConnection()
      .prepare("INSERT INTO sessions (session_id, provider, provider_session_id) VALUES (?, 'claude', 'something-else')")
      .run(CLAUDE_ID);

    rerunRenameMigration();

    assert.equal(sessionsDb.getSessionById('codex-app')?.provider_session_id, 'codex-thread');
    assert.equal(sessionsDb.getSessionById(APP_ID)?.provider_session_id, CLAUDE_ID);
  });
});
