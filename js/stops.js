(function (root) {
  'use strict';

  // Stops are not records of their own: a stop is the label several students share (student.stop).
  // Reordering works on those groups. The set of labels stays the same, they are just handed out in the new order,
  // so labels like "4A" survive and nobody has to retype a student's number.

  function compareLabels(a, b) {
    var na = parseInt(a, 10), nb = parseInt(b, 10);
    var aNum = !isNaN(na), bNum = !isNaN(nb);
    if (aNum && bNum && na !== nb) return na - nb;
    if (aNum !== bNum) return aNum ? -1 : 1;
    return String(a).localeCompare(String(b), undefined, { numeric: true });
  }

  // [{ stop: '1', ids: [studentId, ...] }, ...] in route order. Removed students and students with no stop are left out.
  function groups(students) {
    var byLabel = {}, labels = [];
    students.forEach(function (s) {
      if (s.removed || !s.stop) return;
      if (!byLabel[s.stop]) { byLabel[s.stop] = []; labels.push(s.stop); }
      byLabel[s.stop].push(s);
    });
    labels.sort(compareLabels);
    return labels.map(function (label) {
      return { stop: label, ids: byLabel[label].slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (s) { return s.id; }) };
    });
  }

  // Move the group at position `from` to position `to` (both 0-based). Returns a new students array;
  // the same array when nothing changes. Throws when a position does not exist.
  function move(students, from, to) {
    var g = groups(students);
    if (from < 0 || from >= g.length || to < 0 || to >= g.length || from !== Math.floor(from) || to !== Math.floor(to)) {
      throw new Error('stops: no such position');
    }
    if (from === to) return students;
    var labels = g.map(function (x) { return x.stop; });
    var order = g.slice();
    order.splice(to, 0, order.splice(from, 1)[0]);
    var newLabel = {};
    order.forEach(function (grp, i) { grp.ids.forEach(function (id) { newLabel[id] = labels[i]; }); });
    return students.map(function (s) {
      return newLabel[s.id] !== undefined && newLabel[s.id] !== s.stop ? Object.assign({}, s, { stop: newLabel[s.id] }) : s;
    });
  }

  var api = { groups: groups, move: move, compareLabels: compareLabels };
  root.BusApp = root.BusApp || {};
  root.BusApp.stops = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
