import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPairingConfig,
  derivePeerIds,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from './pairing';

test('generateRoomCode formats XMAS-XXXX codes consistently', () => {
  const code = generateRoomCode(() => 0.1);
  assert.match(code, /^XMAS-[A-Z0-9]{4}$/);
});

test('normalizeRoomCode uppercases and auto-prefixes 4-char codes', () => {
  assert.equal(normalizeRoomCode(' xmas-4829 '), 'XMAS-4829');
  assert.equal(normalizeRoomCode('4829'), 'XMAS-4829');
  assert.equal(normalizeRoomCode('cozy-tree'), 'COZY-TREE');
});

test('isValidRoomCode validates standard and custom paired codes', () => {
  assert.equal(isValidRoomCode('XMAS-4829'), true);
  assert.equal(isValidRoomCode('4829'), true);
  assert.equal(isValidRoomCode('bad'), false);
  assert.equal(isValidRoomCode(''), false);
});

test('derivePeerIds pairs host and guest symmetrically', () => {
  const host = derivePeerIds('XMAS-4829', 'host');
  const guest = derivePeerIds('xmas-4829', 'guest');
  assert.equal(host.selfId, guest.remoteId);
  assert.equal(host.remoteId, guest.selfId);
  assert.notEqual(host.selfId, host.remoteId);
});

test('createPairingConfig throws on invalid code and returns full config on valid code', () => {
  assert.throws(() => createPairingConfig('!', 'host'));
  const cfg = createPairingConfig('XMAS-4829', 'guest', 12345);
  assert.equal(cfg.roomCode, 'XMAS-4829');
  assert.equal(cfg.role, 'guest');
  assert.equal(cfg.createdAt, 12345);
  assert.equal(cfg.selfId, 'vxtree-v1-xmas4829-guest');
  assert.equal(cfg.remoteId, 'vxtree-v1-xmas4829-host');
});
