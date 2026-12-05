import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { closeConnection, initializeDatabase, sessionsDb } from '@/modules/database/index.js';
import { CLAUDE_PREDEFINED_MODELS } from '@/modules/providers/list/claude/claude-models.provider.js';
import { queryClaudeSDK } from '@/modules/providers/list/claude/claude-runtime.provider.js';
import { ClaudeSessionsProvider } from '@/modules/providers/list/claude/claude-sessions.provider.js';
import { sessionsService } from '@/modules/providers/services/sessions.service.js';
import type { AnyRecord, ProviderRuntimeContext } from '@/shared/types.js';

/**
 * A new Claude session is started under the app session id, so the id in
 * CloudCLI's address bar and the id Claude names its transcript by are the
 * same. Only a session with no Claude session yet, whose id never was one,
 * qualifies: Claude refuses to start a second session under an id in use.
 */

const APP_ID = '3f1c9a52-7d4e-4b8a-9c6f-0e2d5a7b8c91';
const OTHER_ID = 'a8e4d2c1-5b6f-4a3e-8d7c-1f2e3d4c5b6a';

/** Runs one scripted Claude turn and returns the options the SDK was given. */
async function sdkOptionsForRun(context: Partial<ProviderRuntimeContext>): Promise<AnyRecord> {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'claude-session-id-'));
  const sessions = new ClaudeSessionsProvider({ getLiveRunStartTime: () => null });
  let captured: AnyRecord | null = null;
  const fullContext: ProviderRuntimeContext = {
    resolveProviderSessionId: () => null,
    resolveResumeModel: async () => undefined,
    getProviderModels: async () => CLAUDE_PREDEFINED_MODELS as never,
    normalizeMessage: (raw, sessionId) => sessions.normalizeMessage(raw, sessionId),
    isProviderInstalled: async () => true,
    createQuery: ({ prompt, options }) => {
      captured = options;
      void (async () => { for await (const _message of prompt) { /* read */ } })();
      const iterator = (async function* () {
        yield { type: 'result', subtype: 'success', session_id: APP_ID, result: 'ok', duration_ms: 1, num_turns: 1 };
      })();
      return Object.assign(iterator, { interrupt: async () => {} }) as never;
    },
    ...context,
  };
  const writer = { send: () => {}, userId: null };

  try {
    await queryClaudeSDK('hello', { sessionId: APP_ID, cwd }, writer as never, fullContext);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
  assert.ok(captured, 'the SDK query was never built');
  return captured;
}

test('a new Claude session is started under the app session id', async () => {
  const options = await sdkOptionsForRun({ resolveNewProviderSessionId: (sessionId) => sessionId ?? null });

  assert.equal(options.sessionId, APP_ID);
  assert.equal(options.resume, undefined);
});

test('a session that already has a Claude session resumes it and picks no new id', async () => {
  let asked = false;
  const options = await sdkOptionsForRun({
    resolveProviderSessionId: () => OTHER_ID,
    resolveNewProviderSessionId: () => {
      asked = true;
      return APP_ID;
    },
  });

  assert.equal(options.resume, OTHER_ID);
  assert.equal(options.sessionId, undefined);
  assert.equal(asked, false);
});

test('Claude picks its own id when the app id cannot be used', async () => {
  const refused = await sdkOptionsForRun({ resolveNewProviderSessionId: () => null });
  const notOffered = await sdkOptionsForRun({});

  assert.equal(refused.sessionId, undefined);
  assert.equal(notOffered.sessionId, undefined);
});

async function withDatabase(runTest: (directory: string) => Promise<void>): Promise<void> {
  const previousDatabasePath = process.env.DATABASE_PATH;
  const directory = await mkdtemp(path.join(os.tmpdir(), 'claude-session-id-db-'));
  closeConnection();
  process.env.DATABASE_PATH = path.join(directory, 'auth.db');
  await initializeDatabase();

  try {
    await runTest(directory);
  } finally {
    closeConnection();
    if (previousDatabasePath === undefined) {
      delete process.env.DATABASE_PATH;
    } else {
      process.env.DATABASE_PATH = previousDatabasePath;
    }
    await rm(directory, { recursive: true, force: true });
  }
}

test('a fresh app session offers its own id for the new Claude session', async () => {
  await withDatabase(async (directory) => {
    sessionsDb.createAppSession(APP_ID, 'claude', directory, 'New chat');

    assert.equal(sessionsService.resolveNewProviderSessionId(APP_ID), APP_ID);
  });
});

test('no id is offered once the session has a Claude session', async () => {
  await withDatabase(async (directory) => {
    sessionsDb.createAppSession(APP_ID, 'claude', directory, 'New chat');
    sessionsDb.assignProviderSessionId(APP_ID, APP_ID);

    assert.equal(sessionsService.resolveNewProviderSessionId(APP_ID), null);
  });
});

test('after a context clear the app id is not offered again', async () => {
  await withDatabase(async (directory) => {
    sessionsDb.createAppSession(APP_ID, 'claude', directory, 'New chat');
    sessionsDb.assignProviderSessionId(APP_ID, APP_ID);
    assert.equal(sessionsDb.clearProviderSessionContext(APP_ID), true);

    // The transcript named by the app id is still on disk as the earlier part
    // of the conversation, so Claude would refuse it.
    assert.equal(sessionsService.resolveNewProviderSessionId(APP_ID), null);
  });
});

test('no id is offered when another row already holds it as its Claude session', async () => {
  await withDatabase(async (directory) => {
    sessionsDb.createAppSession(APP_ID, 'claude', directory, 'New chat');
    sessionsDb.createAppSession(OTHER_ID, 'claude', directory, 'Other chat');
    sessionsDb.assignProviderSessionId(OTHER_ID, APP_ID);

    assert.equal(sessionsService.resolveNewProviderSessionId(APP_ID), null);
  });
});

test('ids Claude cannot take, and sessions that do not exist, are not offered', async () => {
  await withDatabase(async (directory) => {
    sessionsDb.createAppSession('not-a-uuid', 'claude', directory, 'Odd id');

    assert.equal(sessionsService.resolveNewProviderSessionId('not-a-uuid'), null);
    assert.equal(sessionsService.resolveNewProviderSessionId(OTHER_ID), null);
    assert.equal(sessionsService.resolveNewProviderSessionId(null), null);
  });
});
