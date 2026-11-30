(function (root) {
  'use strict';

  // Narrows the student list by typed text and by seated or not. Pure, so it is easy to test.
  // The text matches name, preferred name, school and stop number, ignoring case and extra spaces; every word must match.
  // seatIdx is roster.seatIndex(): { studentId: seatId }.
  function matches(student, words) {
    var hay = [student.name, student.nickname, student.school, student.stop].filter(Boolean).join(' ').toLowerCase();
    return words.every(function (w) { return hay.indexOf(w) !== -1; });
  }

  function filter(students, seatIdx, opts) {
    var o = opts || {};
    var words = String(o.query || '').toLowerCase().split(/\s+/).filter(Boolean);
    return students.filter(function (s) {
      if (o.unseatedOnly && seatIdx[s.id] !== undefined) return false;
      return !words.length || matches(s, words);
    });
  }

  function isActive(opts) { return !!(opts && (opts.unseatedOnly || String(opts.query || '').trim())); }

  var api = { filter: filter, isActive: isActive };
  root.BusApp = root.BusApp || {};
  root.BusApp.studentFilter = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
