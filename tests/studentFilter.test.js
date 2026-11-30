const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/studentFilter.js');

const students = [
  { id: 'a', name: 'Ava Nguyen', school: 'Oak Elementary', stop: '3' },
  { id: 'b', name: 'Liam Garcia', nickname: 'Lee', school: 'Maple Middle' },
  { id: 'c', name: 'Mia Smith', school: 'Oak Elementary' }
];
const seats = { a: '1-driver-1' };
const ids = (list) => list.map((s) => s.id);

test('no filter returns everyone', () => {
  assert.deepStrictEqual(ids(F.filter(students, seats, {})), ['a', 'b', 'c']);
  assert.deepStrictEqual(ids(F.filter(students, seats)), ['a', 'b', 'c']);
});

test('text matches name, nickname, school and stop, ignoring case', () => {
  assert.deepStrictEqual(ids(F.filter(students, seats, { query: 'GARCIA' })), ['b']);
  assert.deepStrictEqual(ids(F.filter(students, seats, { query: 'lee' })), ['b']);
  assert.deepStrictEqual(ids(F.filter(students, seats, { query: 'oak' })), ['a', 'c']);
  assert.deepStrictEqual(ids(F.filter(students, seats, { query: '3' })), ['a']);
});

test('every word must match, in any order', () => {
  assert.deepStrictEqual(ids(F.filter(students, seats, { query: 'oak  smith' })), ['c']);
  assert.deepStrictEqual(ids(F.filter(students, seats, { query: 'smith ava' })), []);
});

test('unseatedOnly drops seated students and combines with text', () => {
  assert.deepStrictEqual(ids(F.filter(students, seats, { unseatedOnly: true })), ['b', 'c']);
  assert.deepStrictEqual(ids(F.filter(students, seats, { unseatedOnly: true, query: 'oak' })), ['c']);
});

test('isActive is false for blank text and no chip', () => {
  assert.strictEqual(F.isActive({ query: '   ', unseatedOnly: false }), false);
  assert.strictEqual(F.isActive({ query: 'a' }), true);
  assert.strictEqual(F.isActive({ unseatedOnly: true }), true);
  assert.strictEqual(F.isActive(), false);
});
