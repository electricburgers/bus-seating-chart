const test = require('node:test');
const assert = require('node:assert');
const Z = require('../js/chartZoom.js');

test('clamp keeps zoom between the limits', () => {
  assert.strictEqual(Z.clamp(0.1), Z.MIN);
  assert.strictEqual(Z.clamp(9), Z.MAX);
  assert.strictEqual(Z.clamp(1.3), 1.3);
});

test('step lands on quarter steps in both directions', () => {
  assert.strictEqual(Z.step(1, 1), 1.25);
  assert.strictEqual(Z.step(1, -1), 0.75);
  assert.strictEqual(Z.step(1.1, 1), 1.25);
  assert.strictEqual(Z.step(1.1, -1), 1);
  assert.strictEqual(Z.step(Z.MAX, 1), Z.MAX);
  assert.strictEqual(Z.step(Z.MIN, -1), Z.MIN);
});

test('pinch scales by the change in finger distance and ignores a zero start', () => {
  assert.strictEqual(Z.pinch(1, 100, 200), 2);
  assert.strictEqual(Z.pinch(1, 100, 50), 0.5);
  assert.strictEqual(Z.pinch(2, 100, 400), Z.MAX);
  assert.strictEqual(Z.pinch(1.5, 0, 80), 1.5);
});

test('scrollAfter keeps the point under the fingers still', () => {
  // Content point at scroll+point = 300 moves to 600 when doubled, so scroll rises by 300.
  assert.strictEqual(Z.scrollAfter(200, 100, 2), 500);
  assert.strictEqual(Z.scrollAfter(0, 50, 1), 0);
  assert.strictEqual(Z.scrollAfter(500, 100, 0.5), 200);
});

test('fitZoom shrinks wide content, never enlarges, and respects the minimum', () => {
  assert.strictEqual(Z.fitZoom(400, 800), 0.5);
  assert.strictEqual(Z.fitZoom(900, 800), 1);
  assert.strictEqual(Z.fitZoom(100, 1000), Z.MIN);
  assert.strictEqual(Z.fitZoom(400, 0), 1);
});
