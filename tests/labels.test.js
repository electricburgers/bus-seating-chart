const test = require('node:test');
const assert = require('node:assert');
const Lb = require('../js/labels.js');
const Store = require('../js/storage.js');

test('add makes a labelled box inside the chart, each one a little lower', () => {
  let l = Lb.add([], '  High School ');
  assert.strictEqual(l[0].text, 'High School');
  l = Lb.add(l, 'Middle');
  assert.notStrictEqual(l[0].id, l[1].id);
  assert.ok(l[1].y > l[0].y);
  assert.throws(() => Lb.add(l, '   '), /label text/);
});

test('update keeps a label inside the chart and above the minimum size', () => {
  let l = Lb.add([], 'Elementary');
  l = Lb.update(l, l[0].id, { x: 5, y: -2, w: 0.001, h: 9 });
  assert.deepStrictEqual([l[0].x, l[0].y, l[0].w, l[0].h], [1 - Lb.MIN_W, 0, Lb.MIN_W, 1]);
});

test('rename and remove', () => {
  let l = Lb.add([], 'A');
  l = Lb.rename(l, l[0].id, 'B');
  assert.strictEqual(l[0].text, 'B');
  assert.throws(() => Lb.rename(l, l[0].id, ''), /needs some text/);
  assert.deepStrictEqual(Lb.remove(l, l[0].id), []);
});

test('ids are not reused after a delete', () => {
  let l = Lb.add(Lb.add([], 'A'), 'B');
  l = Lb.remove(l, 'label-1');
  assert.strictEqual(Lb.add(l, 'C')[1].id, 'label-3');
});

test('clean drops junk and duplicates', () => {
  const out = Lb.clean([null, { id: 'a', text: 'ok', x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, { id: 'a', text: 'dup' }, { id: 'b', text: '' }, { text: 'no id' }, 7]);
  assert.deepStrictEqual(out.map((l) => l.id), ['a']);
  assert.deepStrictEqual(Lb.clean('nope'), []);
});

test('labels survive save and load', () => {
  const base = JSON.parse(Store.serialize({ routeName: '', layout: undefined, students: [], roster: {}, features: {}, labels: Lb.add([], 'Middle') }));
  assert.strictEqual(base.labels[0].text, 'Middle');
  const back = Store.deserialize(JSON.stringify(base));
  assert.strictEqual(back.labels[0].text, 'Middle');
  delete base.labels;
  assert.deepStrictEqual(Store.deserialize(JSON.stringify(base)).labels, []);
});
