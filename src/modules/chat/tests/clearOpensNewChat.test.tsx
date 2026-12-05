import assert from 'node:assert/strict';

import { render } from '@testing-library/react';
import { beforeEach, test, vi } from 'vitest';

import '@/modules/i18n';
import type { Project, ProjectSession } from '@/shared/types';

/**
 * `/clear` and the clear-context button open a new chat in the project, the
 * way the terminal's `/clear` starts a new session, instead of starting a new
 * Claude session inside the open chat. The new chat's first message then
 * starts Claude under that chat's own id, so CloudCLI's id and Claude's match.
 */

const harness = vi.hoisted(() => ({
  currentSessionId: 'session-a' as string | null,
  supportsContextClearing: true,
  onClearContext: null as null | (() => void),
  composerOnClearContext: null as null | (() => void),
  addMessage: vi.fn(),
  clearSessionContext: vi.fn(),
}));

vi.mock('@/shared/api', () => ({ api: { clearSessionContext: harness.clearSessionContext } }));
vi.mock('@/modules/chat/composer/useScheduledMessages', () => ({
  useScheduledMessages: () => ({ scheduledMessages: [], schedule: async () => null, cancel: async () => false }),
}));
vi.mock('@/shared/context/WebSocketContext', () => ({
  useWebSocket: () => ({ subscribe: () => () => {} }),
}));
vi.mock('@/shared/context/SessionProtectionContext', () => ({
  useProcessingSessions: () => new Map(),
  useSessionProtectionActions: () => ({
    markSessionProcessing: () => {},
    markSessionIdle: () => {},
    markSessionBackground: () => {},
    getSessionActivity: () => null,
  }),
}));
vi.mock('@/modules/task-master', () => ({
  useTasksSettings: () => ({ tasksEnabled: false, isTaskMasterInstalled: false }),
}));
vi.mock('@/modules/command-palette', () => ({ usePaletteOpsRegister: () => {} }));
vi.mock('@/modules/chat/hooks/useChatProviderState', () => ({
  useChatProviderState: () => ({
    provider: 'claude',
    pendingPermissionRequests: [],
    supportsContextClearing: harness.supportsContextClearing,
  }),
}));
vi.mock('@/modules/chat/hooks/useChatSessionState', () => ({
  useChatSessionState: () => ({
    chatMessages: [],
    currentSessionId: harness.currentSessionId,
    setCurrentSessionId: () => {},
    requestLatestMessages: async () => {},
    addMessage: harness.addMessage,
  }),
}));
vi.mock('@/modules/chat/hooks/useChatRealtimeHandlers', () => ({ useChatRealtimeHandlers: () => {} }));
vi.mock('@/modules/chat/hooks/useChatComposerState', () => ({
  useChatComposerState: (args: { onClearContext?: () => void }) => {
    harness.onClearContext = args.onClearContext ?? null;
    return { input: '', setInput: () => {}, textareaRef: { current: null } };
  },
}));
vi.mock('@/modules/chat/hooks/useSessionStore', () => ({ useSessionStore: () => ({}) }));
vi.mock('@/modules/chat/transcript/ChatMessagesPane', () => ({ default: () => null }));
vi.mock('@/modules/chat/composer/ChatComposer', () => ({
  default: (props: { onClearContext?: () => void }) => {
    harness.composerOnClearContext = props.onClearContext ?? null;
    return null;
  },
}));
vi.mock('@/modules/chat/modals/CommandResultModal', () => ({ default: () => null }));

const { default: ChatInterface } = await import('@/modules/chat/ChatInterface');

const project: Project = { projectId: 'p1', displayName: 'repo', fullPath: '/work/repo', path: '/work/repo' };
const session: ProjectSession = { id: 'session-a', provider: 'claude' };

function renderChat(selectedSession: ProjectSession | null, onStartNewChat: () => void) {
  render(
    <ChatInterface
      isActive
      selectedProject={project}
      selectedSession={selectedSession}
      ws={null}
      sendMessage={() => {}}
      onStartNewChat={onStartNewChat}
    />,
  );
}

beforeEach(() => {
  harness.currentSessionId = 'session-a';
  harness.supportsContextClearing = true;
  harness.onClearContext = null;
  harness.composerOnClearContext = null;
  harness.addMessage.mockReset();
  harness.clearSessionContext.mockReset();
});

test('/clear opens a new chat and leaves the open one as it is', () => {
  const onStartNewChat = vi.fn();
  renderChat(session, onStartNewChat);

  assert.ok(harness.onClearContext, '/clear is not wired to the composer');
  harness.onClearContext();

  assert.equal(onStartNewChat.mock.calls.length, 1);
  assert.equal(harness.clearSessionContext.mock.calls.length, 0, 'the open chat must not be cleared in place');
});

test('the clear button opens a new chat once confirmed, and nothing when cancelled', () => {
  const onStartNewChat = vi.fn();
  renderChat(session, onStartNewChat);
  assert.ok(harness.composerOnClearContext, 'the clear button is not shown');

  const confirm = vi.spyOn(window, 'confirm');
  confirm.mockReturnValueOnce(false);
  harness.composerOnClearContext();
  assert.equal(onStartNewChat.mock.calls.length, 0);

  confirm.mockReturnValueOnce(true);
  harness.composerOnClearContext();
  assert.equal(onStartNewChat.mock.calls.length, 1);
  confirm.mockRestore();
});

test('a chat that has not sent anything is already new, so /clear only says so', () => {
  harness.currentSessionId = null;
  const onStartNewChat = vi.fn();
  renderChat(null, onStartNewChat);

  harness.onClearContext?.();

  assert.equal(onStartNewChat.mock.calls.length, 0);
  assert.equal(harness.addMessage.mock.calls.length, 1);
});

test('a provider without context clearing still refuses /clear', () => {
  harness.supportsContextClearing = false;
  const onStartNewChat = vi.fn();
  renderChat(session, onStartNewChat);

  harness.onClearContext?.();

  assert.equal(onStartNewChat.mock.calls.length, 0);
  assert.equal(harness.addMessage.mock.calls.length, 1);
});
