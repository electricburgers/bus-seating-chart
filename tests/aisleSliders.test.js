const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const css = read('css/styles.css'), html = read('index.html'), app = read('js/app.js');

test('the aisle column has no fixed minimum width, so the size and spacing sliders can narrow it', () => {
  const bus = /\.bus \{[^}]*\}/.exec(css)[0];
  assert.match(bus, /grid-template-columns: max-content max-content max-content;/);
  assert.doesNotMatch(bus, /minmax\(/);
  const aisle = /\n\.aisle \{[^}]*\}/.exec(css)[0];
  assert.doesNotMatch(aisle, /min-width/);
});

test('the aisle number follows the Aisle row number slider and the spacing slider', () => {
  const aisle = /\n\.aisle \{[^}]*\}/.exec(css)[0];
  assert.match(aisle, /font-size: var\(--aisle-num-size, 26px\)/);
  assert.match(aisle, /padding: 0 var\(--aisle-pad, 4px\)/);
});

test('both aisle sliders are in the page and wired to their CSS variables', () => {
  assert.match(html, /id="aisle-num-size"[^>]*min="14"[^>]*max="40"/);
  assert.match(html, /id="aisle-pad"[^>]*min="0"[^>]*max="60"/);
  assert.match(app, /setupSizePick\('aisle-num-size', '--aisle-num-size', 'busAisleNumSize', \[14, 40\], 26\)/);
  assert.match(app, /setupSizePick\('aisle-pad', '--aisle-pad', 'busAislePad2', \[0, 60\], 4\)/);
});

test('a saved size is read with Store.readSize, so a saved 0 is kept', () => {
  assert.match(app, /Store\.readSize\(storage\(\)\.getItem\(key\), fallback\)/);
  assert.doesNotMatch(app, /parseInt\(storage\(\)\.getItem\(key\), 10\) \|\| fallback/);
});

test('the Front marker is a small arrow, so it cannot hold the aisle strip wide', () => {
  const ui = read('js/ui.js');
  assert.doesNotMatch(ui, /text: 'Front'/);
  assert.match(ui, /bench front-row.*\\u25B2/);
});
