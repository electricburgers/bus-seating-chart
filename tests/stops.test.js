const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/stops.js');

const students = [
  { id: 'a', name: 'Ann', stop: '1' },
  { id: 'b', name: 'Bob', stop: '2' },
  { id: 'c', name: 'Cy', stop: '2' },
  { id: 'd', name: 'Di', stop: '10' },
  { id: 'e', name: 'Ed' },
  { id: 'f', name: 'Flo', stop: '3', removed: true }
];
const stopOf = (list, id) => list.find((s) => s.id === id).stop;

test('groups sorts numerically, groups shared stops, skips unassigned and removed', () => {
  assert.deepStrictEqual(S.groups(students), [
    { stop: '1', ids: ['a'] }, { stop: '2', ids: ['b', 'c'] }, { stop: '10', ids: ['d'] }
  ]);
});

test('move hands the same labels out in the new order, for every student in a group', () => {
  const next = S.move(students, 2, 0); // stop 10 to the front
  assert.strictEqual(stopOf(next, 'd'), '1');
  assert.strictEqual(stopOf(next, 'a'), '2');
  assert.strictEqual(stopOf(next, 'b'), '10');
  assert.strictEqual(stopOf(next, 'c'), '10');
  assert.strictEqual(stopOf(next, 'e'), undefined);
});

test('move does not touch the input and returns it unchanged for a no-op', () => {
  const copy = JSON.parse(JSON.stringify(students));
  S.move(students, 0, 1);
  assert.deepStrictEqual(students, copy);
  assert.strictEqual(S.move(students, 1, 1), students);
});

test('move keeps non-numeric labels in the set', () => {
  const list = [{ id: 'a', name: 'A', stop: '1' }, { id: 'b', name: 'B', stop: '4A' }];
  const next = S.move(list, 1, 0);
  assert.deepStrictEqual(next.map((s) => s.stop), ['4A', '1']);
});

test('move rejects positions that do not exist', () => {
  assert.throws(() => S.move(students, 0, 3));
  assert.throws(() => S.move(students, -1, 0));
});

test('split gives the student the next number and shifts later stops up', () => {
  const list = [
    { id: 'a', name: 'A', stop: '3' }, { id: 'b', name: 'B', stop: '3' },
    { id: 'c', name: 'C', stop: '4' }, { id: 'd', name: 'D', stop: '4' }, { id: 'e', name: 'E', stop: '5' }
  ];
  const next = S.split(list, 'b');
  assert.deepStrictEqual(next.map((s) => s.stop), ['3', '4', '5', '5', '6']);
  assert.strictEqual(list[1].stop, '3');
});

test('split stops shifting at the first gap and leaves labels like 4A alone', () => {
  const list = [
    { id: 'a', name: 'A', stop: '3' }, { id: 'b', name: 'B', stop: '3' },
    { id: 'c', name: 'C', stop: '4' }, { id: 'd', name: 'D', stop: '4A' }, { id: 'e', name: 'E', stop: '9' }
  ];
  assert.deepStrictEqual(S.split(list, 'a').map((s) => s.stop), ['4', '3', '5', '4A', '9']);
});

test('split rejects a student who is alone, unknown or has no stop', () => {
  assert.throws(() => S.split(students, 'a'));
  assert.throws(() => S.split(students, 'e'));
  assert.throws(() => S.split(students, 'zzz'));
});

test('join moves a student into an existing stop and closes the gap they leave behind', () => {
  const list = [
    { id: 'a', name: 'A', stop: '3' }, { id: 'b', name: 'B', stop: '3' },
    { id: 'c', name: 'C', stop: '4' }, { id: 'd', name: 'D', stop: '5' }, { id: 'e', name: 'E', stop: '6' }
  ];
  const next = S.join(list, 'c', '6');
  assert.deepStrictEqual(next.map((s) => s.stop), ['3', '3', '5', '4', '5']);
  assert.strictEqual(list[2].stop, '4');
});

test('join keeps the old stop when others still ride from it, and ignores the same stop', () => {
  const list = [{ id: 'a', name: 'A', stop: '3' }, { id: 'b', name: 'B', stop: '3' }, { id: 'c', name: 'C', stop: '4' }];
  assert.deepStrictEqual(S.join(list, 'a', '4').map((s) => s.stop), ['4', '3', '4']);
  assert.strictEqual(S.join(list, 'a', '3'), list);
});

test('join stops closing at the first gap and rejects unknown stops', () => {
  const list = [{ id: 'a', name: 'A', stop: '1' }, { id: 'b', name: 'B', stop: '3' }, { id: 'c', name: 'C', stop: '5' }];
  assert.deepStrictEqual(S.join(list, 'a', '5').map((s) => s.stop), ['5', '3', '5']);
  assert.throws(() => S.join(list, 'a', '9'));
  assert.throws(() => S.join(list, 'zzz', '3'));
});
