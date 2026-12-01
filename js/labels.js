(function (root) {
  'use strict';

  // Free-floating text labels (like "High School") that the user places and sizes on the bus chart.
  // A label is { id, text, x, y, w, h }: x and y are the top-left corner and w and h the size, all as fractions (0 to 1)
  // of the chart's width and height, so a label keeps its place when the chart is zoomed, exported or drawn at another size.
  var MIN_W = 0.12, MIN_H = 0.03, MAX_TEXT = 40;
  var PRESETS = ['High School', 'Middle', 'Elementary'];

  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  function num(v, fallback) { return typeof v === 'number' && isFinite(v) ? v : fallback; }

  // Keeps a label's size within limits and fully inside the chart.
  function fit(l) {
    var w = clamp(num(l.w, 0.4), MIN_W, 1), h = clamp(num(l.h, 0.06), MIN_H, 1);
    return { id: l.id, text: l.text, w: w, h: h, x: clamp(num(l.x, 0), 0, 1 - w), y: clamp(num(l.y, 0), 0, 1 - h) };
  }

  function nextId(labels) {
    var n = 0;
    labels.forEach(function (l) { var m = /^label-(\d+)$/.exec(l.id); if (m) n = Math.max(n, +m[1]); });
    return 'label-' + (n + 1);
  }

  function cleanText(text) { return String(text === undefined || text === null ? '' : text).trim().slice(0, MAX_TEXT); }

  // New labels start near the middle, each a little lower than the last so they do not hide one another.
  function add(labels, text) {
    var t = cleanText(text);
    if (!t) throw new Error('Type the label text first.');
    var offset = (labels.length % 6) * 0.05;
    return labels.concat([fit({ id: nextId(labels), text: t, x: 0.3, y: 0.1 + offset, w: 0.4, h: 0.06 })]);
  }
  function update(labels, id, change) {
    return labels.map(function (l) { return l.id === id ? fit(Object.assign({}, l, change)) : l; });
  }
  function rename(labels, id, text) {
    var t = cleanText(text);
    if (!t) throw new Error('A label needs some text. Use the x to delete it.');
    return labels.map(function (l) { return l.id === id ? Object.assign({}, l, { text: t }) : l; });
  }
  function remove(labels, id) { return labels.filter(function (l) { return l.id !== id; }); }

  // For loading saved data: drops anything that is not a usable label.
  function clean(list) {
    if (!Array.isArray(list)) return [];
    var seen = {};
    return list.filter(function (l) {
      return l && typeof l === 'object' && typeof l.id === 'string' && l.id && !seen[l.id] && (seen[l.id] = true) && cleanText(l.text);
    }).map(function (l) { return fit({ id: l.id, text: cleanText(l.text), x: l.x, y: l.y, w: l.w, h: l.h }); });
  }

  var api = { PRESETS: PRESETS, MIN_W: MIN_W, MIN_H: MIN_H, add: add, update: update, rename: rename, remove: remove, clean: clean, fit: fit };
  root.BusApp = root.BusApp || {};
  root.BusApp.labels = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
