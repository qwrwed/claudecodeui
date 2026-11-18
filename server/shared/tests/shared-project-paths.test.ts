import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { mapSharedProjectPath, resolveLocalProjectPath } from '@/shared/shared-project-paths.js';

function writeMapFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-paths-'));
  const mapFile = path.join(dir, 'project-paths.json');
  fs.writeFileSync(mapFile, JSON.stringify({
    winbox: [{ id: 'proj', path: 'D:\\Work' }, { id: 'root', path: 'D:' }],
    linuxbox: [{ id: 'proj', path: '/srv/work' }],
    here: [{ id: 'proj', path: '/home/user/work' }],
  }));
  return mapFile;
}

test('mapSharedProjectPath maps a Windows path inside a shared folder to this device, ignoring case', () => {
  const mapFile = writeMapFile();
  assert.equal(mapSharedProjectPath('d:\\work\\app\\', { mapFile, device: 'here' }), '/home/user/work/app');
});

test('mapSharedProjectPath maps a path from another Linux device', () => {
  const mapFile = writeMapFile();
  assert.equal(mapSharedProjectPath('/srv/work/app', { mapFile, device: 'here' }), '/home/user/work/app');
});

test('mapSharedProjectPath returns null for a folder this device has no copy of', () => {
  const mapFile = writeMapFile();
  assert.equal(mapSharedProjectPath('D:\\', { mapFile, device: 'here' }), null);
  assert.equal(mapSharedProjectPath('E:\\other', { mapFile, device: 'here' }), null);
});

test('resolveLocalProjectPath keeps a folder that exists here', () => {
  assert.equal(resolveLocalProjectPath('/srv/work/app', { mapFile: null, existsSync: () => true }), '/srv/work/app');
});

test('resolveLocalProjectPath uses the mapped copy when the recorded folder is missing', () => {
  const mapFile = writeMapFile();
  const resolved = resolveLocalProjectPath('D:\\Work\\app', {
    mapFile,
    device: 'here',
    existsSync: (p) => p === '/home/user/work/app',
  });
  assert.equal(resolved, '/home/user/work/app');
});

test('resolveLocalProjectPath runs in the home folder when no copy exists here', () => {
  const mapFile = writeMapFile();
  const resolved = resolveLocalProjectPath('D:\\', {
    mapFile,
    device: 'here',
    homeDir: '/home/user',
    existsSync: () => false,
  });
  assert.equal(resolved, '/home/user');
});
