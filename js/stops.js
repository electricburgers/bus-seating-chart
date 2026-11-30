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

  // Give one student a stop of their own, right after the stop they ride from now. Plain numbered stops after it
  // shift up by one, but only as far as needed: 4 becomes 5, 5 becomes 6, and the cascade ends at the first gap.
  // Labels like "4A" are left alone. Returns a new students array; throws when the student cannot be split off.
  function split(students, studentId) {
    var student = students.filter(function (s) { return s.id === studentId; })[0];
    if (!student || student.removed || !student.stop) throw new Error('stops: student has no stop');
    var g = groups(students);
    var at = -1;
    g.forEach(function (grp, i) { if (grp.stop === student.stop) at = i; });
    if (g[at].ids.length < 2) throw new Error('stops: student is already alone at their stop');
    var base = parseInt(student.stop, 10);
    if (isNaN(base)) throw new Error('stops: stop is not numbered');
    var taken = base + 1, bumps = {};
    for (var i = at + 1; i < g.length; i++) {
      if (!/^\d+$/.test(g[i].stop)) continue;
      var n = parseInt(g[i].stop, 10);
      if (n < taken) continue;
      if (n > taken) break;
      taken = n + 1;
      bumps[g[i].stop] = String(taken);
    }
    if (taken > 999) throw new Error('stops: no room for another stop number');
    return students.map(function (s) {
      if (s.id === studentId) return Object.assign({}, s, { stop: String(base + 1) });
      if (!s.removed && s.stop && bumps[s.stop] !== undefined) return Object.assign({}, s, { stop: bumps[s.stop] });
      return s;
    });
  }

  // Move one student into another existing stop. When that empties their old stop, the plain numbered stops after it
  // close the gap by one (5 becomes 4, 6 becomes 5), stopping at the first gap. Returns a new students array;
  // the same array when the student is already at that stop. Throws when the student or the target stop does not exist.
  function join(students, studentId, targetLabel) {
    var student = students.filter(function (s) { return s.id === studentId; })[0];
    if (!student || student.removed || !student.stop) throw new Error('stops: student has no stop');
    var g = groups(students);
    var from = -1, to = -1;
    g.forEach(function (grp, i) { if (grp.stop === student.stop) from = i; if (grp.stop === targetLabel) to = i; });
    if (to < 0) throw new Error('stops: no such stop');
    if (from === to) return students;
    var shift = {};
    if (g[from].ids.length === 1 && /^\d+$/.test(g[from].stop)) {
      var expected = parseInt(g[from].stop, 10) + 1;
      for (var i = from + 1; i < g.length; i++) {
        if (!/^\d+$/.test(g[i].stop)) continue;
        if (parseInt(g[i].stop, 10) !== expected) break;
        shift[g[i].stop] = String(expected - 1);
        expected++;
      }
    }
    var dest = shift[targetLabel] !== undefined ? shift[targetLabel] : targetLabel;
    return students.map(function (s) {
      if (s.id === studentId) return Object.assign({}, s, { stop: dest });
      if (!s.removed && s.stop && shift[s.stop] !== undefined) return Object.assign({}, s, { stop: shift[s.stop] });
      return s;
    });
  }

  var api = { groups: groups, move: move, split: split, join: join, compareLabels: compareLabels };
  root.BusApp = root.BusApp || {};
  root.BusApp.stops = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
