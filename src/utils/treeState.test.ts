import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addNotificationOrnament,
  clampWidgetPosition,
  clampWidgetScaleSize,
  createOutgoingGift,
  clearPendingOutgoingGifts,
  dismissNotificationOrnament,
  enqueueGiftForDelivery,
  formatFileSize,
  getPendingQueueCount,
  isValidShareableUrl,
  markGiftDelivered,
  markGiftQueuedRetry,
  markGiftSending,
  normalizeShareableUrl,
  receiveIncomingGift,
  removePendingOutgoingGift,
  requeueInterruptedGifts,
  unwrapGiftFromPile,
} from './treeState';

test('ornament notifications add, deduplicate, and dismiss cleanly', () => {
  let list = addNotificationOrnament([], {
    id: 'n1',
    appName: 'Mail',
    title: 'Holiday dinner',
    body: 'Tonight at 7 PM',
    timestamp: 1000,
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].slotIndex, 0);

  // Deduplicate same id
  list = addNotificationOrnament(list, {
    id: 'n1',
    appName: 'Mail',
    title: 'Holiday dinner',
    body: 'Tonight at 7 PM',
  });
  assert.equal(list.length, 1);

  list = addNotificationOrnament(list, {
    id: 'n2',
    appName: 'Slack',
    title: 'Build passed',
    body: 'Ready to ship',
    timestamp: 2000,
  });
  assert.equal(list.length, 2);
  assert.notEqual(list[0].slotIndex, list[1].slotIndex);

  list = dismissNotificationOrnament(list, 'n1');
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'n2');
});

test('incoming gifts place on non-overlapping slots and unwrap cleanly', () => {
  let pile = receiveIncomingGift([], {
    id: 'g1',
    kind: 'link',
    name: 'Holiday Playlist',
    url: 'https://example.com',
    createdAt: 1000,
    colorIndex: 0,
  });
  pile = receiveIncomingGift(pile, {
    id: 'g2',
    kind: 'file',
    name: 'photo.png',
    mimeType: 'image/png',
    size: 2048,
    createdAt: 2000,
    colorIndex: 1,
  });
  assert.equal(pile.length, 2);
  assert.notEqual(pile[0].slotIndex, pile[1].slotIndex);

  const { unwrapped, nextPile } = unwrapGiftFromPile(pile, 'g1');
  assert.equal(unwrapped?.id, 'g1');
  assert.equal(nextPile.length, 1);
  assert.equal(nextPile[0].id, 'g2');
});

test('offline delivery queue transitions through queued -> sending -> retry -> delivered', () => {
  const gift = createOutgoingGift({
    id: 'out-1',
    kind: 'link',
    name: 'Recipe',
    url: 'https://example.com/cookies',
  });
  let queue = enqueueGiftForDelivery([], gift);
  assert.equal(getPendingQueueCount(queue), 1);

  queue = markGiftSending(queue, 'out-1', 5000);
  assert.equal(queue[0].status, 'sending');
  assert.equal(queue[0].attempts, 1);

  queue = markGiftQueuedRetry(queue, 'out-1', 'Friend offline');
  assert.equal(queue[0].status, 'queued');
  assert.equal(getPendingQueueCount(queue), 1);

  queue = markGiftDelivered(queue, 'out-1');
  assert.equal(queue[0].status, 'delivered');
  assert.equal(getPendingQueueCount(queue), 0);
});

test('interrupted transfers are requeued and pending items can be cleared', () => {
  const first = createOutgoingGift({ id: 'out-a', kind: 'link', name: 'A', url: 'https://a.example' });
  const second = createOutgoingGift({ id: 'out-b', kind: 'link', name: 'B', url: 'https://b.example' });
  let queue = enqueueGiftForDelivery([], first);
  queue = enqueueGiftForDelivery(queue, second);
  queue = markGiftSending(queue, 'out-a', 1000);
  queue = requeueInterruptedGifts(queue);
  assert.equal(queue.find((item) => item.id === 'out-a')?.status, 'queued');
  queue = removePendingOutgoingGift(queue, 'out-b');
  assert.equal(queue.some((item) => item.id === 'out-b'), false);
  queue = clearPendingOutgoingGifts(queue);
  assert.equal(queue.length, 0);
});

test('URL validation and widget bounds clamping work accurately', () => {
  assert.equal(isValidShareableUrl('https://google.com/maps'), true);
  assert.equal(isValidShareableUrl('github.com/openai'), true);
  assert.equal(isValidShareableUrl('not a url'), false);
  assert.equal(normalizeShareableUrl('github.com'), 'https://github.com');

  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(3 * 1024 * 1024), '3.0 MB');

  assert.equal(clampWidgetScaleSize(100), 220);
  assert.equal(clampWidgetScaleSize(900), 620);
  const pos = clampWidgetPosition(2000, -50, 360, 1440, 900);
  assert.equal(pos.x, 1440 - 360 - 12);
  assert.equal(pos.y, 12);
});
