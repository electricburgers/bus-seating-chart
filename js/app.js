(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;

  var B = root.BusApp;
  var Schools = B.schools, Layout = B.busLayout, Features = B.seatFeatures, Roster = B.roster, Needs = B.needs, Csv = B.csvParser;
  var Prompt = B.rosterPrompt, Log = B.changeLog, Store = B.storage, Exp = B.exporter, UI = B.ui, History = B.history, NameFit = B.nameFit;

  function $(id) { return document.getElementById(id); }
  function today() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function storage() { try { return root.localStorage; } catch (e) { return null; } }
  function newChart() {
    return { routeName: '', schoolLevel: '', routeNumber: '', shift: '', driver: '', aide: '', notes: '', preparedBy: '', layout: Layout.createLayout(), students: [], roster: {}, features: {}, labels: [], baseline: null, reasons: {}, logSnapshot: null };
  }

  var savedChart = Store.loadAutosave(storage());
  var chart = savedChart || newChart();
  var templates = Store.loadTemplates(storage());
  var view = 'after';
  var popover;
  var hist = History.create(Store.serialize(chart));
  var autosaveOk = true;
  var swapMode = false, swapFrom = null;
  var sheetSeat = null;
  var studentFilter = { query: '', unseatedOnly: false }; // list search and chip; not saved with the chart
  var chartZoom = 1; // zoom of the bus chart on the page (not saved, not used by exports)
  var tab = 'bus'; // narrow screens show one section at a time: bus, students or stops
  var routeOpen = !(chart.routeName || chart.routeNumber || chart.driver); // phone: start folded once a route is filled in
  var theme = Store.loadTheme(storage());
  // Look settings a bus template remembers: key -> function(value) that applies and saves it. Filled in below.
  var viewApply = {};
  var VIEW_CHECKS = ['export-seatnums', 'export-middle', 'export-stops', 'export-shrink', 'export-firstonly', 'export-initial', 'export-legend', 'export-frame'];
  function viewSnapshot() {
    var v = {};
    Object.keys(viewApply).forEach(function (k) {
      try { var x = storage().getItem(k); if (x !== null) v[k] = x; } catch (e) { /* storage unavailable */ }
    });
    VIEW_CHECKS.forEach(function (id) { if ($(id)) v['chk:' + id] = $(id).checked ? '1' : '0'; });
    if ($('opt-color')) v['sel:opt-color'] = $('opt-color').value;
    if ($('export-marks')) v['sel:export-marks'] = $('export-marks').value;
    return v;
  }
  function applyView(v) {
    Object.keys(v || {}).forEach(function (k) {
      if (viewApply[k]) viewApply[k](String(v[k]));
      else if (k.indexOf('chk:') === 0 && $(k.slice(4))) $(k.slice(4)).checked = v[k] === '1';
      else if (k === 'sel:opt-color' && $('opt-color')) $('opt-color').value = v[k];
      else if (k === 'sel:export-marks' && $('export-marks')) $('export-marks').value = v[k];
    });
  }

  // ---- theme ----

  function applyTheme() {
    var dark = theme === 'dark' || (theme === 'auto' && root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  }
  applyTheme();
  if (root.matchMedia) {
    var mq = root.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', applyTheme);
  }

  // ---- feedback and saving ----

  function notify(message, isError) {
    var el = $('status');
    el.textContent = message;
    el.className = 'status' + (isError ? ' error' : '');
  }
  function guard(fn) {
    try { fn(); } catch (e) { buzz([30, 40, 30]); notify(e.message.replace(/^\w+: /, ''), true); }
  }
  // Short vibration for pick up, put down, a warning or a refused move. Only Android browsers have it (iPhone Safari does not),
  // and it stays quiet for people who asked their device for reduced motion.
  function buzz(pattern) {
    try {
      if (!root.navigator || !root.navigator.vibrate) return;
      if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      root.navigator.vibrate(pattern);
    } catch (e) { /* vibration is a nicety, never an error */ }
  }
  function save() {
    var r = Store.saveAutosave(storage(), chart);
    autosaveOk = r.ok;
    if (!r.ok) notify('Auto-save failed (' + r.error + '). Use Save JSON to keep your work.', true);
  }
  // Every user-visible change goes through commit(): it records an undo step, auto-saves and redraws.
  function commit() { hist = History.push(hist, Store.serialize(chart)); save(); render(); }

  function syncHeaderInputs() {
    $('school-level').value = chart.schoolLevel;
    $('route-name').value = chart.routeName;
    $('route-number').value = chart.routeNumber;
    $('route-shift').value = chart.shift;
    $('driver-name').value = chart.driver;
    $('aide-name').value = chart.aide;
    $('route-notes').value = chart.notes;
    $('prepared-by').value = chart.preparedBy;
  }
  // Route name, preparer and change reasons are typed text, so they stay as they are when you undo or redo.
  function restoreSnapshot(text, message) {
    var keep = { schoolLevel: chart.schoolLevel, routeName: chart.routeName, routeNumber: chart.routeNumber, shift: chart.shift, driver: chart.driver, aide: chart.aide, notes: chart.notes, preparedBy: chart.preparedBy, reasons: chart.reasons };
    chart = Object.assign(Store.deserialize(text), keep);
    swapFrom = null;
    syncHeaderInputs();
    save();
    render();
    notify(message);
  }
  function undo() {
    if (!History.canUndo(hist)) { notify('Nothing to undo.'); return; }
    hist = History.undo(hist);
    restoreSnapshot(hist.present, 'Undid the last change.');
  }
  function redo() {
    if (!History.canRedo(hist)) { notify('Nothing to redo.'); return; }
    hist = History.redo(hist);
    restoreSnapshot(hist.present, 'Redid the change.');
  }

  // One-deep safety copy of the chart that is about to be replaced. Survives a reload, unlike undo.
  function backupBefore(reason) {
    var r = Store.saveBackup(storage(), chart, reason);
    if (!r.ok) notify('Could not keep a backup of the old chart (' + r.error + ').', true);
  }
  function hasWork() { return activeStudents().length > 0 || Object.keys(chart.roster).length > 0; }

  // ---- rendering ----

  function needsById() {
    var map = {};
    chart.students.forEach(function (s) { map[s.id] = s.needs; });
    return map;
  }
  function byId() {
    var map = {};
    chart.students.forEach(function (s) { map[s.id] = s; });
    return map;
  }
  function busContext(roster, features, interactive, changed, title) {
    return {
      chart: chart, roster: roster, features: features, interactive: interactive, changed: changed, title: title,
      byId: byId(), warnings: Needs.getWarnings(roster, needsById(), features)
    };
  }
  function changedSeats(changes, which) {
    var set = {};
    changes.forEach(function (c) {
      if (c.type === 'featureChanged') set[c.seat] = true;
      else if (which === 'before' && c.from) set[c.from] = true;
      else if (which === 'after' && c.to) set[c.to] = true;
    });
    return set;
  }

  // The change log is not built while the user is still moving students. They press "Finalize change log"
  // and get a frozen table; if seating changes afterwards the log says so and offers a refresh.
  function changeSig(list) { return JSON.stringify((list || []).map(function (c) { return Log.getRows([c], {})[0].key; }).sort()); }
  function renderLogSection(liveChanges) {
    if (!chart.baseline) return UI.h('p', { 'class': 'hint', text: 'Press "Set baseline" first, then move students. Come back here when you are done.' });
    var btn = UI.h('button', { type: 'button', id: 'finalize-log', text: chart.logSnapshot ? 'Refresh change log' : 'Finalize change log' });
    if (!chart.logSnapshot) {
      return UI.h('div', {}, [
        UI.h('p', { 'class': 'hint', text: 'Keep moving students as much as you like. The change log is only built when you press Finalize, so it does not shift while you work.' }),
        btn]);
    }
    var rows = Log.getRows(chart.logSnapshot, chart.reasons);
    var stale = changeSig(chart.logSnapshot) !== changeSig(liveChanges);
    return UI.h('div', {}, [
      stale ? UI.h('p', { 'class': 'warn-note', role: 'status', text: 'Seating has changed since this log was finalized. Press Refresh to update it.' })
        : UI.h('p', { 'class': 'hint', text: 'Finalized. Add a reason for each change.' }),
      UI.renderChangeLog(rows, Exp.changeTableRows(rows, chart.students, chart.layout)),
      btn]);
  }

  function render() {
    if (view !== 'after' && view !== 'pdf' && !chart.baseline) view = 'after';
    var changes = Log.diff(chart.baseline, { roster: chart.roster, features: chart.features });

    var views = $('views');
    views.textContent = '';
    views.className = 'views ' + view;
    if (view === 'pdf') {
      // Exactly what the PDF is built from, drawn on the page. Not editable; switch back to After to move students.
      var wantBefore = $('pdf-before').checked && chart.baseline;
      [wantBefore ? 'before' : null, 'after'].forEach(function (which) {
        if (!which) return;
        var sheet = buildSheet(which, !!wantBefore);
        sheet.classList.add('on-page');
        if ($('opt-color').value === 'gray') sheet.classList.add('gray');
        views.appendChild(sheet);
      });
    }
    if (view === 'before' || view === 'side') {
      views.appendChild(UI.renderBus(busContext(chart.baseline.roster, chart.baseline.features, false,
        changedSeats(changes, 'before'), 'Before (baseline)')));
    }
    if (view === 'after' || view === 'side') {
      views.appendChild(UI.renderBus(busContext(chart.roster, chart.features, true, changedSeats(changes, 'after'), 'After (current)')));
    }
    applyTones(views, $('opt-color').value);
    UI.fitSeatNames(views);

    var pool = $('pool');
    pool.textContent = '';
    UI.renderPool(chart, Needs.getWarnings(chart.roster, needsById(), chart.features), studentFilter).forEach(function (li) { pool.appendChild(li); });
    applyTones(pool, $('opt-color').value);
    var note = $('filter-note'), shown = pool.querySelectorAll('.pool-item').length;
    note.hidden = !B.studentFilter.isActive(studentFilter);
    note.textContent = 'Showing ' + shown + ' of ' + activeStudents().length + ' students.';
    $('filter-unseated').setAttribute('aria-pressed', studentFilter.unseatedOnly ? 'true' : 'false');

    var stopsEl = $('stops-list'), stopCards = UI.renderStops(chart.students);
    stopsEl.textContent = '';
    stopCards.forEach(function (li) { stopsEl.appendChild(li); });
    $('stops-empty').hidden = stopCards.length > 0;
    $('stop-count').textContent = stopCards.length ? '(' + stopCards.length + ')' : '';

    var fromSel = $('school-from'), picked = fromSel.value;
    fromSel.textContent = '';
    Schools.listSchools(chart.students).forEach(function (sc) {
      fromSel.appendChild(UI.h('option', { value: sc.name, text: sc.name + ' (' + sc.count + ')' }));
    });
    if (picked) fromSel.value = picked;
    $('student-count').textContent = '(' + activeStudents().length + ')';

    var rows = Log.getRows(changes, chart.reasons);
    var log = $('changelog');
    log.textContent = '';
    log.appendChild(renderLogSection(changes));

    Array.prototype.forEach.call(document.querySelectorAll('[data-view]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-view') === view ? 'true' : 'false');
      if (b.getAttribute('data-view') !== 'after' && b.getAttribute('data-view') !== 'pdf') b.disabled = !chart.baseline;
    });
    $('onboarding').hidden = hasWork() || !!chart.baseline;
    $('undo').disabled = !History.canUndo(hist);
    $('redo').disabled = !History.canRedo(hist);
    markSwap();
    $('baseline-note').textContent = chart.baseline ? changes.length + ' change' + (changes.length === 1 ? '' : 's') + ' since baseline' : 'No baseline set';
    // The Bus layout box lives on the page, so it follows undo, loads and every other chart change.
    if (popover) popover.render();
    updateRouteSummary();
    updateTabCounts();
    $('zoom-bar').hidden = view === 'pdf';
    $('label-bar').hidden = view === 'pdf' || view === 'before';
    updateSeatSummary();
    if (sheetSeat) renderSeatSheet();
  }

  // One line above the chart: how many are seated, still need a seat, or are not riding.
  function updateSeatSummary() {
    var riding = activeStudents().filter(function (s) { return !s.notRiding; });
    var seatIdx = Roster.seatIndex(chart.roster);
    var seated = riding.filter(function (s) { return seatIdx[s.id] !== undefined; }).length;
    var off = activeStudents().length - riding.length;
    var el = $('seat-summary');
    el.hidden = view === 'pdf' || !activeStudents().length;
    el.textContent = seated + ' seated \u00B7 ' + (riding.length - seated) + ' to seat' + (off ? ' \u00B7 ' + off + ' not riding' : '');
  }

  // ---- chart labels (High School, Middle, Elementary) ----

  function addLabel(text) { guard(function () { chart.labels = B.labels.add(chart.labels, text); commit(); }); }

  // Pointer events cover mouse, pen and touch. A label is moved by dragging its body and resized by dragging its corner.
  // The box is changed directly while dragging; the chart is saved and redrawn once, when the finger or button is released.
  function setupLabels() {
    var Lb = B.labels, views = $('views'), drag = null;
    document.querySelectorAll('[data-add-label]').forEach(function (b) {
      b.addEventListener('click', function () { addLabel(b.getAttribute('data-add-label')); });
    });
    $('label-add').addEventListener('click', function () {
      var input = $('label-text');
      guard(function () { chart.labels = Lb.add(chart.labels, input.value); input.value = ''; commit(); });
    });
    $('label-text').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('label-add').click(); });

    function find(id) { return chart.labels.filter(function (l) { return l.id === id; })[0]; }
    views.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('[data-label-del]')) return;
      var box = e.target.closest('.bus-label.editable');
      if (!box) return;
      var l = find(box.getAttribute('data-label-id'));
      if (!l) return;
      drag = { id: l.id, box: box, l: l, cur: l, resize: !!e.target.closest('[data-label-resize]'), pid: e.pointerId,
        sx: e.clientX, sy: e.clientY, rect: box.parentNode.getBoundingClientRect() };
      try { box.setPointerCapture(e.pointerId); } catch (err) { /* moves still reach the chart */ }
      box.classList.add('moving');
      e.preventDefault();
      e.stopPropagation();
    });
    views.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.pid) return;
      var dx = (e.clientX - drag.sx) / drag.rect.width, dy = (e.clientY - drag.sy) / drag.rect.height;
      var next = Lb.fit(Object.assign({}, drag.l, drag.resize ? { w: drag.l.w + dx, h: drag.l.h + dy } : { x: drag.l.x + dx, y: drag.l.y + dy }));
      drag.cur = next;
      var s = drag.box.style;
      s.left = next.x * 100 + '%'; s.top = next.y * 100 + '%'; s.width = next.w * 100 + '%'; s.height = next.h * 100 + '%';
      if (drag.resize) UI.fitLabels(drag.box.parentNode);
    });
    function finish(e, keep) {
      if (!drag || e.pointerId !== drag.pid) return;
      var d = drag;
      drag = null;
      try { d.box.releasePointerCapture(d.pid); } catch (err) { /* already released */ }
      d.box.classList.remove('moving');
      if (keep && JSON.stringify(d.cur) !== JSON.stringify(d.l)) {
        chart.labels = Lb.update(chart.labels, d.id, d.cur);
        commit();
      } else if (!keep) render();
    }
    views.addEventListener('pointerup', function (e) { finish(e, true); });
    views.addEventListener('pointercancel', function (e) { finish(e, false); });

    views.addEventListener('click', function (e) {
      var del = e.target.closest && e.target.closest('[data-label-del]');
      if (!del) return;
      chart.labels = Lb.remove(chart.labels, del.getAttribute('data-label-del'));
      commit();
    });
    views.addEventListener('dblclick', function (e) {
      var box = e.target.closest && e.target.closest('.bus-label.editable');
      if (!box || e.target.closest('[data-label-del], [data-label-resize]')) return;
      var l = find(box.getAttribute('data-label-id'));
      var text = l && root.prompt('Label text:', l.text);
      if (text === null || text === false || text === undefined) return;
      guard(function () { chart.labels = Lb.rename(chart.labels, l.id, text); commit(); });
    });
  }

  // ---- zoom and pan of the bus chart ----

  // Keeps the spot under the fingers (or the middle of the chart) in place while the zoom changes.
  function setChartZoom(z, clientX, clientY) {
    var Z = B.chartZoom, views = $('views');
    z = Math.round(Z.clamp(z) * 100) / 100;
    if (z === chartZoom) return;
    var ratio = z / chartZoom, rect = views.getBoundingClientRect();
    var px = clientX === undefined ? views.clientWidth / 2 : clientX - rect.left;
    var py = clientY === undefined ? 0 : Math.max(0, clientY - rect.top);
    chartZoom = z;
    views.style.setProperty('--bus-zoom', String(z));
    views.scrollLeft = Z.scrollAfter(views.scrollLeft, px, ratio);
    if (py > 0 && root.scrollBy) root.scrollBy(0, py * (ratio - 1));
    $('zoom-reset').textContent = Math.round(z * 100) + '%';
  }
  // Zoom that makes the whole chart row fit the width of the page. Measured at 100% so the answer does not depend on the current zoom.
  function fitChartZoom() {
    var views = $('views'), keep = chartZoom;
    views.style.setProperty('--bus-zoom', '1');
    var natural = views.scrollWidth, avail = views.clientWidth;
    views.style.setProperty('--bus-zoom', String(keep));
    return B.chartZoom.fitZoom(avail, natural);
  }
  function fitChart() { setChartZoom(fitChartZoom()); $('views').scrollLeft = 0; }
  function toggleChartFit(x, y) {
    var fit = fitChartZoom();
    if (Math.abs(chartZoom - fit) < 0.03) setChartZoom(1, x, y); else { setChartZoom(fit, x, y); $('views').scrollLeft = 0; }
  }

  // ---- narrow screens: Bus, Students and Stops are tabs instead of one long scroll ----

  function tabsActive() { return !!(root.matchMedia && root.matchMedia('(max-width: 800px)').matches); }
  function setTab(next, focus) {
    tab = next;
    document.body.setAttribute('data-tab', tab);
    Array.prototype.forEach.call(document.querySelectorAll('#tabbar [data-tab]'), function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    var bar = $('tabbar');
    if (tabsActive() && root.scrollY > bar.offsetTop) root.scrollTo(0, bar.offsetTop);
  }
  function updateTabCounts() {
    $('tab-students-count').textContent = '(' + activeStudents().length + ')';
    var stops = B.stops.groups(chart.students).length;
    $('tab-stops-count').textContent = stops ? '(' + stops + ')' : '';
  }

  // ---- phone header: route details fold into one line ----

  function updateRouteSummary() {
    var parts = [chart.routeName, chart.routeNumber ? '#' + chart.routeNumber : '', Exp.shiftLabel(chart.shift), chart.driver].filter(function (p) { return p && String(p).trim(); });
    var btn = $('route-toggle');
    btn.textContent = '';
    btn.appendChild(UI.h('span', { 'class': 'route-summary', text: parts.length ? parts.join(' \u00B7 ') : 'Route details (tap to add)' }));
    btn.appendChild(UI.h('span', { 'class': 'route-chevron', 'aria-hidden': 'true', text: routeOpen ? '\u25B4' : '\u25BE' }));
    btn.setAttribute('aria-expanded', routeOpen ? 'true' : 'false');
    $('route-fields').classList.toggle('open', routeOpen);
  }

  // ---- phone seat sheet: tap a seat on a phone to edit that seat and student in one place ----

  function isPhone() { return !!(root.matchMedia && root.matchMedia('(max-width: 600px)').matches); }
  function openSeatSheet(seatId) {
    sheetSeat = seatId;
    renderSeatSheet();
    var sheet = $('seat-sheet');
    var title = sheet.querySelector('.sheet-title');
    if (title) title.focus();
  }
  function closeSeatSheet(restoreFocus) {
    var seatId = sheetSeat;
    sheetSeat = null;
    $('seat-sheet').hidden = true;
    $('seat-sheet-backdrop').hidden = true;
    document.body.classList.remove('sheet-open');
    if (restoreFocus && seatId) {
      var seat = document.querySelector('.seat[data-seat-id="' + seatId + '"]');
      if (seat && seat.focus) seat.focus();
    }
  }
  // Short seat code for lists ("4B"), the same one printed on the seat in the chart.
  function seatCode(seatId) {
    var code = Exp.seatLabels(chart.layout)[seatId];
    return code || Exp.formatSeat(seatId, chart.layout);
  }
  function renderSeatSheet() {
    var sheet = $('seat-sheet');
    var spot = Layout.getSeats(chart.layout).concat(Layout.getWheelchairSpots(chart.layout)).some(function (x) { return x.id === sheetSeat; });
    if (!spot || view !== 'after') { closeSeatSheet(false); return; }
    var people = byId(), studentId = chart.roster[sheetSeat];
    var student = studentId !== undefined ? people[studentId] : null;
    var warn = student ? (Needs.getWarnings(chart.roster, needsById(), chart.features)[student.id] || []) : [];
    // Everyone who rides, except the person already in this seat. Unseated first, then seated ones tagged with their seat.
    var seatIdx = Roster.seatIndex(chart.roster);
    var pickList = activeStudents().filter(function (x) { return !x.notRiding && x.id !== studentId; }).map(function (x) {
      var o = { id: x.id, name: x.name, school: x.school, search: [x.name, x.nickname, x.school, x.stop].filter(Boolean).join(' ').toLowerCase() };
      if (seatIdx[x.id] !== undefined) o.seatLabel = seatCode(seatIdx[x.id]);
      return o;
    }).sort(function (a, b) {
      var sa = a.seatLabel !== undefined, sb = b.seatLabel !== undefined;
      return sa === sb ? a.name.localeCompare(b.name) : (sa ? 1 : -1);
    });
    // Keep what the person is typing in if a redraw lands while a field is focused.
    var focused = document.activeElement && sheet.contains(document.activeElement) ? document.activeElement : null;
    if (focused && /^(INPUT|TEXTAREA)$/.test(focused.tagName) && focused.type !== 'checkbox') return;
    var scroll = sheet.scrollTop;
    sheet.textContent = '';
    UI.renderSeatSheet({
      seatId: sheetSeat, seatLabel: Exp.formatSeat(sheetSeat, chart.layout), student: student, isWheelchair: Roster.isWheelchairSpot(sheetSeat),
      features: chart.features[sheetSeat] || {}, people: pickList, warning: warn.length ? warn.map(Needs.describe).join('; ') : ''
    }).forEach(function (n) { sheet.appendChild(n); });
    sheet.scrollTop = scroll;
    sheet.hidden = false;
    $('seat-sheet-backdrop').hidden = false;
    document.body.classList.add('sheet-open');
  }

  // ---- layout changes ----

  function seatIds(layout) { return Layout.getSeats(layout).map(function (s) { return s.id; }); }
  function applyLayout(layout, features) {
    chart.layout = layout;
    chart.roster = Roster.prune(chart.roster, layout);
    chart.features = Features.prune(features || chart.features, seatIds(layout));
    commit();
  }
  function rebuild(change) { return Layout.createLayout(Object.assign({}, chart.layout, change)); }
  function wholeNumber(n) {
    if (!Number.isInteger(n)) throw new Error('Enter a whole number.');
    return n;
  }

  var actions = {
    setRows: function (n) { guard(function () { applyLayout(rebuild({ rows: wholeNumber(n) })); }); },
    setSeats: function (side, n) { guard(function () { applyLayout(Layout.setSeatsPerSide(chart.layout, side, wholeNumber(n))); }); },
    flipDoor: function () { guard(function () { applyLayout(Layout.flipDoorSide(chart.layout)); }); },
    setWheelchair: function (change) { guard(function () { applyLayout(Layout.setWheelchair(chart.layout, change)); }); },
    setOverride: function (row, side, n) {
      guard(function () { applyLayout(Layout.setBenchOverride(chart.layout, wholeNumber(row), side, wholeNumber(n))); });
    },
    setWindow: function (row, side, on) { guard(function () { applyLayout(Layout.setEmergencyWindow(chart.layout, wholeNumber(row), side, !!on)); }); },
    clearOverride: function (row, side) { guard(function () { applyLayout(Layout.clearBenchOverride(chart.layout, wholeNumber(row), side)); }); },
    saveTemplate: function (name) {
      guard(function () {
        templates = Store.saveTemplate(templates, name, chart.layout, chart.features, viewSnapshot());
        var r = Store.saveTemplates(storage(), templates);
        notify(r.ok ? 'Template "' + name.trim() + '" saved with its fonts, text positions, orientation and export row options.' : 'Could not save template: ' + r.error, !r.ok);
      });
    },
    updateTemplate: function (name) {
      guard(function () {
        if (!Object.prototype.hasOwnProperty.call(templates, name)) throw new Error('Pick a saved template to update.');
        templates = Store.saveTemplate(templates, name, chart.layout, chart.features, viewSnapshot());
        var r = Store.saveTemplates(storage(), templates);
        notify(r.ok ? 'Updated template "' + name + '" with the current bus and look.' : 'Could not update template: ' + r.error, !r.ok);
      });
    },
    exportTemplate: function (name) {
      guard(function () {
        download(Exp.buildFilename('bus-template-' + name, today(), 'json'), Store.templateToJson(templates, name), 'application/json');
        notify('Saved template "' + name + '" as a JSON file.');
      });
    },
    importTemplate: function (file) {
      var reader = new FileReader();
      reader.onload = function () {
        guard(function () {
          var t = Store.templateFromJson(reader.result);
          if (Object.prototype.hasOwnProperty.call(templates, t.name) && !root.confirm('A template named "' + t.name + '" already exists. Replace it?')) return;
          templates = Object.assign({}, templates);
          templates[t.name] = t.template;
          var r = Store.saveTemplates(storage(), templates);
          notify(r.ok ? 'Imported template "' + t.name + '". Pick it under Bus templates and press Load.' : 'Could not save the template: ' + r.error, !r.ok);
          if (popover) popover.render();
        });
      };
      reader.onerror = function () { notify('Could not read that file.', true); };
      reader.readAsText(file);
    },
    setDefaultTemplate: function (name) {
      var r = Store.saveDefaultTemplate(storage(), name || '');
      notify(!r.ok ? 'Could not save the default: ' + r.error : name ? 'New charts will start from "' + name + '".' : 'No default template. New charts start blank.', !r.ok);
    },
    loadTemplate: function (name) {
      guard(function () {
        var t = Store.loadTemplate(templates, name);
        applyView(t.view);
        applyLayout(Layout.createLayout(t.layout), t.features);
        render();
        notify('Loaded template "' + name + '"' + (t.view ? ' with its look settings' : '') + '. Students no longer on a seat were moved back to the list.');
      });
    },
    loadSampleData: function (wheelchair) {
      if (hasWork() && !root.confirm('Replace the current chart with fake names and a fake layout? You can Undo this, and the old chart is also kept under Settings > Data safety.')) return;
      guard(function () {
        backupBefore('Before loading fake sample data');
        var d = B.sampleData.generate(null, { wheelchair: wheelchair !== false });
        chart = Object.assign(newChart(), {
          routeName: chart.routeName || 'Route 12 (sample)', preparedBy: chart.preparedBy || 'Sample Driver',
          layout: d.layout, students: d.students, features: d.features, roster: d.roster,
          baseline: Log.createBaseline(d.baselineRoster, d.features)
        });
        var rows = Log.getRows(Log.diff(chart.baseline, { roster: chart.roster, features: chart.features }), {});
        var examples = ['Sibling seated together', 'Behavior seat change', 'New student added to route', 'Closer to the door'];
        rows.forEach(function (r, i) { chart.reasons = Log.setReason(chart.reasons, r.key, examples[i % examples.length]); });
        chart.logSnapshot = Log.diff(chart.baseline, { roster: chart.roster, features: chart.features });
        syncHeaderInputs();
        view = 'after';
        commit();
        notify((wheelchair === false ? 'Loaded fake names and a layout without a wheelchair area. Try the exports below.' : 'Loaded fake names and layout. Try the exports below.'));
      });
    },
    setTheme: function (t) {
      theme = t === 'light' || t === 'dark' ? t : 'auto';
      Store.saveTheme(storage(), theme);
      applyTheme();
    },
    restoreBackup: function () {
      var b = Store.loadBackup(storage());
      if (!b) { notify('There is no backup to restore.', true); return; }
      if (hasWork() && !root.confirm('Replace the current chart with the backup? You can Undo this.')) return;
      guard(function () {
        chart = b.chart;
        syncHeaderInputs();
        view = 'after';
        commit();
        notify('Restored the backup.');
      });
    },
    deleteTemplate: function (name) {
      templates = Store.deleteTemplate(templates, name);
      Store.saveTemplates(storage(), templates);
      if (Store.loadDefaultTemplate(storage(), { [name]: 1 }) === name) Store.saveDefaultTemplate(storage(), '');
    }
  };

  // ---- students ----

  // Grayscale and Black and white tell schools apart by tone: first school (A to Z) light, second dark, third mid, then repeat.
  // Built from everyone on the roster, so a student keeps their tone when they move seats.
  function schoolTones() {
    var names = {}, out = {};
    activeStudents().forEach(function (s) { if (s.school) names[s.school] = true; });
    Object.keys(names).sort(function (a, b) { return a.localeCompare(b); }).forEach(function (n, i) { out[n] = i % 3; });
    return out;
  }
  // Sets data-tone on each student chip under `el` (the page's CSS draws it). In Color mode the tone is removed and the hues show.
  function applyTones(el, mode) {
    var tones = mode === 'color' ? null : schoolTones(), people = byId();
    Array.prototype.forEach.call(el.querySelectorAll('.chip[data-student-id]'), function (chip) {
      var st = people[chip.getAttribute('data-student-id')];
      if (tones && st && st.school) chip.setAttribute('data-tone', String(tones[st.school])); else chip.removeAttribute('data-tone');
    });
  }
  function activeStudents() { return chart.students.filter(function (s) { return !s.removed; }); }

  function nextStudentId() {
    var max = 0;
    chart.students.forEach(function (s) { var n = /^s(\d+)$/.exec(s.id); if (n) max = Math.max(max, +n[1]); });
    return 's' + (max + 1);
  }
  function importCsv(text) {
    var result = Csv.parse(text);
    var seen = {};
    activeStudents().forEach(function (s) { seen[s.name.toLowerCase() + '\u0000' + s.school.toLowerCase()] = true; });
    var added = 0, already = 0;
    result.students.forEach(function (rec) {
      var key = rec.name.toLowerCase() + '\u0000' + rec.school.toLowerCase();
      if (seen[key]) { already++; return; }
      seen[key] = true;
      chart.students.push({ id: nextStudentId(), name: rec.name, school: rec.school, needs: rec.needs });
      added++;
    });
    var parts = ['Imported ' + added + ' student' + (added === 1 ? '' : 's') + '.'];
    if (already) parts.push(already + ' already in the roster.');
    if (result.duplicates.length) parts.push(result.duplicates.length + ' duplicate row' + (result.duplicates.length === 1 ? '' : 's') + ' skipped.');
    if (result.errors.length) parts.push(result.errors.length + ' row' + (result.errors.length === 1 ? '' : 's') + ' skipped (line '
      + result.errors.map(function (e) { return e.line; }).join(', ') + ': missing name).');
    notify(parts.join(' '), !!result.errors.length);
    if (added) commit();
  }

  function copyFallback(text) {
    var ta = UI.h('textarea', { style: 'position:fixed;left:-9999px' });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  // ---- export ----

  function download(filename, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    var a = UI.h('a', { href: URL.createObjectURL(blob), download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function exportInfo() { return { schoolLevel: chart.schoolLevel, routeName: chart.routeName, routeNumber: chart.routeNumber, shift: chart.shift, driver: chart.driver, aide: chart.aide, notes: chart.notes, preparedBy: chart.preparedBy, exportDate: $('export-date').value || today() }; }
  function fileName(ext) { var i = exportInfo(); return Exp.buildFilename(i.routeName, i.exportDate, ext); }

  // "Route: X" becomes a bold "Route:" followed by the value.
  function headerField(text) {
    var i = text.indexOf(': ');
    return UI.h('span', {}, [UI.h('strong', { text: text.slice(0, i + 1) }), document.createTextNode(text.slice(i + 1))]);
  }

  // Legend for the exported chart. Lists only what shows up on this chart, so a plain chart gets a short legend.
  function exportLegend(roster, features, ctx, colorMode) {
    var seated = {}, schools = {}, anyStop = false, anyCar = false, anyHarness = false;
    Object.keys(roster).forEach(function (seatId) {
      var st = ctx.byId[roster[seatId]];
      if (!st) return;
      seated[seatId] = st;
      if (st.stop) anyStop = true;
      if (st.school) schools[st.school] = true;
      var f = features[seatId] || {};
      if (f.carSeat) anyCar = true;
      if (f.harnessAttachment) anyHarness = true;
    });
    Object.keys(features).forEach(function (seatId) {
      if (features[seatId] && features[seatId].carSeat) anyCar = true;
      if (features[seatId] && features[seatId].harnessAttachment) anyHarness = true;
    });
    var layout = chart.layout, h = UI.h, items = [];
    function item(icon, text) { items.push(h('li', {}, [icon, h('span', { text: text })])); }
    if (anyCar) item(h('span', { 'class': 'feature on', text: '\u2605' }), 'Car seat (5-star belt)');
    if (anyHarness) item(h('span', { 'class': 'feature on feature-harness', text: 'H' }), 'Harness attachment');
    if (anyStop && $('export-stops').checked) {
      var tri = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      var shape = UI.currentStopShape();
      tri.setAttribute('viewBox', root.BusApp.stopShape.VIEWBOX); tri.setAttribute('class', 'legend-tri');
      var p = UI.stopShapeEl(shape);
      p.setAttribute('class', 'stop-tri');
      tri.appendChild(p);
      item(tri, 'Number in ' + (shape === 'squircle' ? 'squircle' : shape) + ': bus stop');
    }
    if (Object.keys(ctx.warnings).length) item(h('span', { 'class': 'flag legend-flag', text: '\u2691' }), 'Warning: needs a seat feature this seat lacks');
    if (Layout.getWheelchairSpots(layout).length) item(h('span', { 'class': 'legend-swatch sw-wc' }), 'Wheelchair spot');
    if (Object.keys(layout.emergencyWindows || {}).length) item(h('span', { 'class': 'window-exit legend-exit', text: 'EXIT' }), 'Emergency window exit');
    if (colorMode !== 'color') {
      var tones = schoolTones();
      Object.keys(schools).sort().forEach(function (sc) {
        item(h('span', { 'class': 'legend-swatch tone-' + (tones[sc] || 0) }), sc);
      });
    }
    if (colorMode === 'color') {
      Object.keys(schools).sort().forEach(function (sc) {
        item(h('span', { 'class': 'legend-swatch', style: UI.schoolStyle(sc) + 'border-width:2px;border-style:solid;' }), sc);
      });
    }
    if (!items.length) return null;
    return h('div', { 'class': 'export-legend' }, [h('div', { 'class': 'export-legend-title', text: 'Legend' }), h('ul', {}, items)]);
  }

  // Draws one chart with the export header in an off-screen sheet and returns a canvas.
  // withLabel: show the "Before" / "After" caption. Only needed when both charts are in the same export.
  // The export sheet as a DOM element: the same one the Preview, JPEG and PDF capture, and the one "PDF view" shows on the page.
  function buildSheet(which, withLabel) {
    var info = Exp.headerLines(exportInfo());
    var isBefore = which === 'before';
    var roster = isBefore ? chart.baseline.roster : chart.roster, features = isBefore ? chart.baseline.features : chart.features;
    var ctx = busContext(roster, features, false, {}, !withLabel ? '' : isBefore ? 'Before (baseline)' : 'After (current)');
    var busFig = UI.renderBus(ctx);
    applyTones(busFig, $('opt-color').value);
    var seatedStudents = Object.keys(roster).map(function (k) { return ctx.byId[roster[k]]; }).filter(Boolean);
    var oneSchool = Object.keys(seatedStudents.reduce(function (o, st) { if (st.school) o[st.school] = 1; return o; }, {})).length <= 1;
    var allInitials = $('export-initial').checked;
    if (allInitials || $('export-firstonly').checked) {
      // Show just the first name, with the last initial only where two seated students share a first name.
      var chips = Array.prototype.slice.call(busFig.querySelectorAll('.seat .chip-name'));
      var labels = NameFit.firstOnlyLabels(chips.map(function (c) { return c.getAttribute('data-nickname') || c.getAttribute('data-full-name'); }), allInitials);
      chips.forEach(function (c, i) {
        c.setAttribute('data-first-only', '1'); c.setAttribute('data-full-name', labels[i].first);
        if (labels[i].initial) c.setAttribute('data-initial', labels[i].initial);
      });
    }
    // Stop number badges are left off the PDF and JPEG when "Show stop numbers" is unchecked (the legend drops its stop line too).
    var showStops = $('export-stops').checked;
    if (!showStops) Array.prototype.forEach.call(busFig.querySelectorAll('.chip-stop'), function (n) { n.remove(); });
    if (!$('export-seatnums').checked) Array.prototype.forEach.call(busFig.querySelectorAll('.seat-label'), function (n) { n.remove(); });
    if ($('export-middle').checked) Array.prototype.forEach.call(busFig.querySelectorAll('.seat .chip-name'), function (n) { n.setAttribute('data-show-middle', '1'); });
    var showLegend = $('export-legend').checked;
    var legend = showLegend ? exportLegend(roster, features, ctx, $('opt-color').value) : null;
    var sheet = UI.h('div', { 'class': 'export-sheet' }, [
      UI.h('div', { 'class': 'export-header' }, [
        UI.h('div', { 'class': 'export-header-fields' }, [
          info.level ? UI.h('div', { 'class': 'export-level', text: info.level }) : null,
          UI.h('div', { 'class': 'export-header-row' }, [headerField(info.route), headerField(info.driver)]),
          UI.h('div', { 'class': 'export-header-row' }, [headerField(info.aide), headerField(info.date)])]),
        legend]),
        info.notes ? UI.h('div', { 'class': 'export-notes', text: 'Notes: ' + info.notes }) : null,
      UI.h('div', { 'class': 'export-body' }, [busFig])
    ]);
    if ($('export-frame').checked) {
      // Optional fun frame: a yellow school-bus outline with wheels around the chart.
      sheet.classList.add('framed');
      sheet.appendChild(UI.h('div', { 'class': 'bus-frame-label', text: 'SCHOOL BUS' }));
      ['red left', 'yellow left', 'yellow right', 'red right'].forEach(function (c) {
        sheet.appendChild(UI.h('div', { 'class': 'bus-light ' + c }));
      });
    }
    if ($('opt-color').value === 'bw') sheet.classList.add('bw');
    // Every seated student goes to the same school, so the school line only repeats itself: leave it off.
    if (oneSchool) sheet.classList.add('one-school');
    if ($('opt-color').value !== 'color') sheet.classList.add('tight');
    if ($('export-shrink').checked) {
      // A row with no student shrinks to a strip that keeps its seat and row IDs. Car seat and harness marks stay visible in it.
      sheet.classList.add('marks-' + ($('export-marks') ? $('export-marks').value : '1'));
      Array.prototype.forEach.call(sheet.querySelectorAll('.bench[data-row]'), function (b) {
        if (b.classList.contains('wc-row') || b.querySelector('.seat.filled')) return;
        b.classList.add('empty-row');
        if (b.querySelector('.feature.on')) b.classList.add('has-marks');
      });
    }
    // The capture library copies the sheet into a fresh document that has none of the page's root settings (text sizes,
    // seat width, stop size). Carry them on the sheet itself so the export matches the page.
    var rs = document.documentElement.style;
    for (var i = 0; i < rs.length; i++) if (rs[i].indexOf('--') === 0) sheet.style.setProperty(rs[i], rs.getPropertyValue(rs[i]));
    return sheet;
  }

  // After empty rows shrink, a chart that is limited by the page width leaves blank space below it. Give that space
  // back to the rows that have students, by making their seats taller and their text bigger, so the PDF and Preview use the whole page.
  function stretchToPage(sheet) {
    var J = root.jspdf && root.jspdf.jsPDF;
    if (!J) return;
    var size = new J({ unit: 'pt', format: $('opt-paper').value, orientation: $('opt-orient').value }).internal.pageSize;
    var maxW = (size.getWidth ? size.getWidth() : size.width) - 36, maxH = (size.getHeight ? size.getHeight() : size.height) - 36;
    var box = sheet.getBoundingClientRect();
    if (!box.width || !box.height) return;
    if (maxW / box.width > maxH / box.height) return;
    var seats = [];
    Array.prototype.forEach.call(sheet.querySelectorAll('.bench[data-row]:not(.empty-row)'), function (b) {
      var row = Array.prototype.slice.call(b.querySelectorAll('.seat'));
      if (row.length) seats.push(row);
    });
    if (!seats.length) return;
    function spareNow() { var r = sheet.getBoundingClientRect(); return maxH * r.width / maxW - r.height; }
    var first = seats[0][0].getBoundingClientRect().height || 116;
    var per0 = Math.min(Math.max(spareNow(), 0) / seats.length, 60);
    if (per0 < 2) return;
    // Text grows with the seats, a bit less than the seat height does, so names, schools and stop marks use the room too.
    var k = 1 + 0.7 * per0 / first;
    var base = { '--name-size': 14, '--school-size': 14, '--stop-size': 34, '--row-size': 14, '--col-size': 13, '--rownum-size': 18, '--aisle-num-size': 26 };
    Object.keys(base).forEach(function (v) {
      var cur = parseFloat(getComputedStyle(sheet).getPropertyValue(v)) || base[v];
      sheet.style.setProperty(v, (cur * k).toFixed(1) + 'px');
    });
    var spare = spareNow();
    if (spare < 2) return;
    var per = Math.min(spare / seats.length, 60);
    seats.forEach(function (row) { row.forEach(function (el) { el.style.height = (el.getBoundingClientRect().height + per) + 'px'; }); });
  }

  function captureSheet(which, withLabel, toPage) {
    if (typeof root.html2canvas !== 'function') {
      return Promise.reject(new Error('PDF and JPEG export need the vendored html2canvas library, which is not installed yet.'));
    }
    var colorMode = $('opt-color').value;
    var sheet = buildSheet(which, withLabel);
    document.body.appendChild(sheet);
    if (toPage) stretchToPage(sheet);
    UI.fitSeatNames(sheet);
    inlineSvgStyles(sheet);
    var scale = parseFloat($('opt-quality').value) || 2;
    return root.html2canvas(sheet, { scale: scale, backgroundColor: '#ffffff' }).then(
      function (canvas) {
        sheet.remove();
        if (colorMode !== 'color') {
          var ctx = canvas.getContext('2d'), img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          Exp.toGrayscale(img.data);
          ctx.putImageData(img, 0, 0);
        }
        return canvas;
      },
      function (e) { sheet.remove(); throw e; });
  }

  // html2canvas draws an inline SVG as a separate image, which ignores the page's stylesheet. Copy the computed
  // look onto each SVG element as attributes, and give the SVG a fixed size, so the stop shapes show in exports and previews.
  function inlineSvgStyles(sheet) {
    var props = ['fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'font-size', 'font-weight', 'font-family'];
    Array.prototype.forEach.call(sheet.querySelectorAll('svg'), function (svg) {
      var box = svg.getBoundingClientRect();
      if (box.width) { svg.setAttribute('width', String(box.width)); svg.setAttribute('height', String(box.height)); }
      Array.prototype.forEach.call(svg.querySelectorAll('polygon, ellipse, rect, text'), function (el) {
        var cs = getComputedStyle(el);
        props.forEach(function (p) { var v = cs.getPropertyValue(p); if (v) el.setAttribute(p, v); });
      });
    });
  }

  function exportJpeg() {
    captureSheet('after', false).then(function (canvas) {
      canvas.toBlob(function (blob) { download(fileName('jpg'), blob); notify('JPEG saved.'); }, 'image/jpeg', 0.92);
    }).catch(function (e) { notify(e.message, true); });
  }

  function exportPdf() {
    var J = root.jspdf && root.jspdf.jsPDF;
    if (!J) { notify('PDF export needs the vendored jsPDF library, which is not installed yet.', true); return; }
    var wantBefore = $('pdf-before').checked && chart.baseline;
    var doc = new J({ unit: 'pt', format: $('opt-paper').value, orientation: $('opt-orient').value });
    var size = doc.internal.pageSize;
    var pw = size.getWidth ? size.getWidth() : size.width, ph = size.getHeight ? size.getHeight() : size.height;
    var MARGIN = 18;
    // Fits the chart on the page (portrait or landscape, as chosen in Export options) as large as possible. The chart is never turned sideways.
    function addImage(canvas, first) {
      if (!first) doc.addPage();
      var maxW = pw - 2 * MARGIN, maxH = ph - 2 * MARGIN;
      var k = Math.min(maxW / canvas.width, maxH / canvas.height), w = canvas.width * k, hgt = canvas.height * k;
      doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', MARGIN + (maxW - w) / 2, MARGIN + (maxH - hgt) / 2, w, hgt);
    }
    captureSheet('after', !!wantBefore, true).then(function (after) {
      addImage(after, true);
      return wantBefore ? captureSheet('before', true, true).then(function (before) { addImage(before, false); }) : null;
    }).then(function () {
      if ($('opt-summary').checked) drawChangeSummary(doc, pw, ph);
      doc.save(fileName('pdf'));
      notify('PDF saved.');
    }).catch(function (e) { notify(e.message, true); });
  }

  function previewExport() {
    var wantBefore = $('pdf-before').checked && chart.baseline;
    captureSheet('after', !!wantBefore, true).then(function (canvas) {
      $('preview-img').src = canvas.toDataURL('image/jpeg', 0.85);
      $('preview-box').hidden = false;
      if ($('preview-box').scrollIntoView) $('preview-box').scrollIntoView({ block: 'nearest' });
      notify('Preview ready. This is the "After" chart as it will be exported.');
    }).catch(function (e) { notify(e.message, true); });
  }

  function drawChangeSummary(doc, pw, ph) {
    var info = Exp.headerLines(exportInfo());
    var changes = chart.logSnapshot || Log.diff(chart.baseline, { roster: chart.roster, features: chart.features });
    var rows = Exp.changeTableRows(Log.getRows(changes, chart.reasons), chart.students, chart.layout);
    var total = pw - 72, fr = [0.2, 0.267, 0.267, 0.233], widths = fr.map(function (f) { return Math.floor(total * f) - 6; });
    var x = [36, 36 + total * fr[0], 36 + total * (fr[0] + fr[1]), 36 + total * (fr[0] + fr[1] + fr[2])], y = 36;
    doc.addPage();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
    doc.text('Change Summary', 36, y); y += 18;
    doc.setFontSize(10); doc.setFont('helvetica', 'normal');
    [[info.route, info.driver], [info.aide, info.date]].forEach(function (pair) {
      var x = 36;
      pair.forEach(function (t) {
        var i = t.indexOf(': '), label = t.slice(0, i + 1), value = t.slice(i + 1);
        doc.setFont('helvetica', 'bold'); doc.text(label, x, y);
        doc.setFont('helvetica', 'normal'); doc.text(value, x + doc.getTextWidth(label), y);
        x += pw / 2 - 36;
      });
      y += 14;
    });
    y += 8;
    if (!rows.length) { doc.text(chart.baseline ? 'No changes since the baseline.' : 'No baseline was set.', 36, y); return; }
    function line(cells, bold) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      var wrapped = cells.map(function (c, i) { return doc.splitTextToSize(String(c), widths[i]); });
      var height = Math.max.apply(null, wrapped.map(function (w) { return w.length; })) * 12 + 6;
      if (y + height > ph - 36) { doc.addPage(); y = 36; }
      wrapped.forEach(function (w, i) { doc.text(w, x[i], y + 9); });
      y += height;
    }
    line(['Student', 'From', 'To', 'Reason'], true);
    rows.forEach(function (r) { line([r.student, r.from, r.to, r.reason], false); });
  }

  // ---- swap mode and drag feedback ----

  function studentName(id) { var st = byId()[id]; return st ? st.name : 'student'; }
  function interactiveSeats() { return Array.prototype.slice.call(document.querySelectorAll('.seat[data-drop="true"]')); }
  function markSwap() {
    document.body.classList.toggle('swap-mode', swapMode);
    $('swap-mode').setAttribute('aria-pressed', swapMode ? 'true' : 'false');
    if (swapFrom !== null && chart.roster[swapFrom] === undefined) swapFrom = null;
    interactiveSeats().forEach(function (el) { el.classList.toggle('swap-from', el.getAttribute('data-seat-id') === swapFrom); });
  }
  function swapClick(seatId) {
    if (swapFrom === null) {
      if (chart.roster[seatId] === undefined) { notify('Swap mode: click a seat with a student first, then the seat to swap with.'); return; }
      swapFrom = seatId;
      markSwap();
      notify('Swap mode: ' + studentName(chart.roster[seatId]) + ' selected. Click another seat to swap or move. Click the same seat to cancel.');
      return;
    }
    if (swapFrom === seatId) { swapFrom = null; markSwap(); notify('Swap cancelled.'); return; }
    var a = chart.roster[swapFrom], b = chart.roster[seatId], from = swapFrom;
    guard(function () {
      chart.roster = Roster.moveOrSwap(chart.roster, chart.layout, from, seatId);
      swapFrom = null;
      commit();
      buzz(18);
      notify(b !== undefined ? 'Swapped ' + studentName(a) + ' and ' + studentName(b) + '.' : 'Moved ' + studentName(a) + ' to ' + Exp.formatSeat(seatId, chart.layout) + '.');
    });
  }
  function setSwapMode(on) {
    swapMode = on; swapFrom = null;
    markSwap();
    notify(on ? 'Swap mode on. Click a seat with a student, then another seat to swap them.' : 'Swap mode off.');
  }

  // While a student is being moved, outline each seat: green fits, amber would raise a warning, blue swaps with someone.
  function showFits(studentId) {
    var students = byId();
    var st = students[studentId];
    if (!st) return;
    var here = Roster.seatOf(chart.roster, studentId);
    document.body.classList.add('is-moving');
    interactiveSeats().forEach(function (el) {
      var seatId = el.getAttribute('data-seat-id'), occ = chart.roster[seatId];
      if (seatId === here) return;
      var bad = Needs.checkStudent(st.needs, seatId, chart.features).length > 0;
      if (occ !== undefined && here !== undefined && students[occ]) {
        bad = bad || Needs.checkStudent(students[occ].needs, here, chart.features).length > 0;
      }
      el.classList.add(bad ? 'drop-warn' : occ !== undefined ? 'drop-swap' : 'drop-ok');
    });
  }
  // Drop preview: while a student hovers a seat, show who ends up there. Empty seat: just the student. Occupied: the student
  // with a note on what happens to the person already there.
  // One tap for a clean placement, a double tap when the new seat raises a needs warning.
  function buzzPlaced(studentId) {
    var warn = Needs.getWarnings(chart.roster, needsById(), chart.features)[studentId];
    buzz(warn && warn.length ? [20, 50, 20] : 18);
  }
  function clearGhosts() {
    Array.prototype.forEach.call(document.querySelectorAll('.drop-ghost'), function (n) { n.remove(); });
  }
  function showGhost(studentId, target) {
    clearGhosts();
    if (!studentId || !target || !target.classList.contains('seat')) return;
    var seatId = target.getAttribute('data-seat-id'), people = byId(), st = people[studentId];
    if (!st || chart.roster[seatId] === studentId) return;
    var occ = chart.roster[seatId], here = Roster.seatOf(chart.roster, studentId), note = '';
    if (occ !== undefined && people[occ]) {
      note = here !== undefined ? 'Swaps with ' + people[occ].name : people[occ].name + ' goes back to the list';
    }
    target.appendChild(UI.h('div', { 'class': 'drop-ghost', 'aria-hidden': 'true' }, [
      UI.h('span', { 'class': 'ghost-name', text: st.name }),
      note ? UI.h('span', { 'class': 'ghost-note', text: note }) : null
    ]));
  }

  function clearFits() {
    clearGhosts();
    document.body.classList.remove('is-moving');
    Array.prototype.forEach.call(document.querySelectorAll('.drop-ok, .drop-warn, .drop-swap'), function (n) {
      n.classList.remove('drop-ok', 'drop-warn', 'drop-swap');
    });
  }

  // ---- loading a saved JSON file ----

  function loadJsonFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      guard(function () {
        var next = Store.deserialize(reader.result);
        if (hasWork() && !root.confirm('Replace the current chart with ' + file.name + '? You can Undo this, and the old chart is kept under Settings > Data safety.')) return;
        backupBefore('Before loading ' + file.name);
        chart = next;
        syncHeaderInputs();
        view = 'after';
        swapFrom = null;
        commit();
        notify('Loaded ' + file.name + '.');
      });
    };
    reader.onerror = function () { notify('Could not read that file.', true); };
    reader.readAsText(file);
  }

  // ---- wiring ----

  function wire() {
    syncHeaderInputs();
    $('export-date').value = today();
    $('school-level').addEventListener('input', function (e) { chart.schoolLevel = e.target.value; save(); });
    $('route-name').addEventListener('input', function (e) { chart.routeName = e.target.value; save(); updateRouteSummary(); });
    $('route-number').addEventListener('input', function (e) { chart.routeNumber = e.target.value; save(); updateRouteSummary(); });
    $('route-shift').addEventListener('change', function (e) { chart.shift = e.target.value; save(); updateRouteSummary(); });
    $('driver-name').addEventListener('input', function (e) { chart.driver = e.target.value; save(); updateRouteSummary(); });
    $('aide-name').addEventListener('input', function (e) { chart.aide = e.target.value; save(); });
    $('route-notes').addEventListener('input', function (e) { chart.notes = e.target.value; save(); });
    $('prepared-by').addEventListener('input', function (e) { chart.preparedBy = e.target.value; save(); });

    $('student-search').addEventListener('input', function (e) { studentFilter.query = e.target.value; render(); });
    $('student-search').addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && e.target.value) { e.target.value = ''; studentFilter.query = ''; render(); e.stopPropagation(); }
    });
    $('filter-unseated').addEventListener('click', function () { studentFilter.unseatedOnly = !studentFilter.unseatedOnly; render(); });

    B.chartZoom.attach($('views'), {
      getZoom: function () { return chartZoom; },
      setZoom: setChartZoom,
      onToggle: toggleChartFit
    });
    $('zoom-in').addEventListener('click', function () { setChartZoom(B.chartZoom.step(chartZoom, 1)); });
    $('zoom-out').addEventListener('click', function () { setChartZoom(B.chartZoom.step(chartZoom, -1)); });
    $('zoom-reset').addEventListener('click', function () { setChartZoom(1); });
    $('zoom-fit').addEventListener('click', fitChart);
    setupLabels();

    $('tabbar').addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-tab]');
      if (b) setTab(b.getAttribute('data-tab'));
    });
    $('tabbar').addEventListener('keydown', function (e) {
      var order = ['bus', 'students', 'stops'], i = order.indexOf(tab);
      if (e.key === 'ArrowRight') setTab(order[(i + 1) % 3], true);
      else if (e.key === 'ArrowLeft') setTab(order[(i + 2) % 3], true);
      else return;
      e.preventDefault();
    });
    setTab('bus');

    $('route-toggle').addEventListener('click', function () { routeOpen = !routeOpen; updateRouteSummary(); });

    // Small panel tools: collapse or expand every side panel, and grow or shrink the stops and students lists.
    var side = document.querySelector('.side-panel');
    var panelsBtn = $('panels-toggle'), growBtn = $('lists-grow');
    function topPanels() { return Array.prototype.slice.call(side.querySelectorAll('.students-box, .sub-box')); }
    function syncPanelsBtn() {
      var anyOpen = topPanels().some(function (d) { return d.open; });
      panelsBtn.innerHTML = anyOpen ? '&#9650; Collapse all' : '&#9660; Expand all';
      panelsBtn.setAttribute('aria-label', anyOpen ? 'Collapse all panels' : 'Expand all panels');
    }
    panelsBtn.addEventListener('click', function () {
      var open = !topPanels().some(function (d) { return d.open; });
      topPanels().forEach(function (d) { if (d.classList.contains('students-box') || !open) d.open = open; });
      syncPanelsBtn();
    });
    topPanels().forEach(function (d) { d.addEventListener('toggle', syncPanelsBtn); });
    growBtn.addEventListener('click', function () {
      var grown = side.classList.toggle('lists-grown');
      growBtn.setAttribute('aria-pressed', grown ? 'true' : 'false');
      growBtn.innerHTML = grown ? '&#8645; Shrink lists' : '&#8645; Grow lists';
      growBtn.setAttribute('aria-label', grown ? 'Shrink the stops and students lists' : 'Grow the stops and students lists');
    });
    syncPanelsBtn();

    var dd = B.dragdrop.attach(document, {
      onMessage: function (m) { notify(m); },
      onTapSeat: function (seatId) { if (!isPhone()) return false; openSeatSheet(seatId); return true; },
      onPick: function () { buzz(12); if (tabsActive() && tab !== 'bus') setTab('bus'); },
      onHover: showGhost,
      onLift: showFits, onRelease: clearFits, isPaused: function () { return swapMode; },
      onDropSeat: function (studentId, seatId) { guard(function () { if (byId()[studentId] && byId()[studentId].notRiding) throw new Error('That student is marked Not riding.'); chart.roster = Roster.place(chart.roster, chart.layout, studentId, seatId); commit(); buzzPlaced(studentId); }); },
      onDropPool: function (studentId) { chart.roster = Roster.unassign(chart.roster, studentId); commit(); buzz(12); }
    });

    $('seat-sheet-backdrop').addEventListener('click', function () { closeSeatSheet(true); });
    // Search box in the seat sheet: hide rows that do not match every typed word (no redraw, so the keyboard stays up).
    $('seat-sheet').addEventListener('input', function (e) {
      if (!e.target.hasAttribute || !e.target.hasAttribute('data-sheet-search')) return;
      var words = e.target.value.toLowerCase().split(/\s+/).filter(Boolean), shown = 0, sheet = $('seat-sheet');
      Array.prototype.forEach.call(sheet.querySelectorAll('[data-sheet-place]'), function (b) {
        var hay = b.getAttribute('data-search') || '';
        var ok = words.every(function (w) { return hay.indexOf(w) !== -1; });
        b.hidden = !ok;
        if (ok) shown++;
      });
      var none = sheet.querySelector('[data-sheet-nomatch]');
      if (none) none.hidden = shown > 0;
    });
    $('seat-sheet').addEventListener('click', function (e) {
      var place = e.target.closest && e.target.closest('button[data-sheet-place]');
      if (place) {
        var seatId = sheetSeat;
        closeSeatSheet(false);
        guard(function () { var who = place.getAttribute('data-sheet-place'); chart.roster = Roster.place(chart.roster, chart.layout, who, seatId); commit(); buzzPlaced(who); });
        return;
      }
      var act = e.target.closest && e.target.closest('button[data-sheet-action]');
      if (!act) return;
      var what = act.getAttribute('data-sheet-action'), studentId = chart.roster[sheetSeat];
      if (what === 'close') { closeSeatSheet(true); return; }
      closeSeatSheet(false);
      if (what === 'move' && studentId !== undefined) dd.pick(studentId);
      if (what === 'pool' && studentId !== undefined) { chart.roster = Roster.unassign(chart.roster, studentId); commit(); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sheetSeat) { e.preventDefault(); closeSeatSheet(true); }
    });

    // Reorder stops: everyone at the moved stop gets the label of its new position (see js/stops.js).
    function moveStop(from, to) {
      var count = B.stops.groups(chart.students).length;
      to = Math.max(0, Math.min(count - 1, to));
      if (isNaN(from) || isNaN(to) || from === to) { render(); return; }
      var label = B.stops.groups(chart.students)[from].stop;
      chart.students = B.stops.move(chart.students, from, to);
      commit();
      buzz(12);
      notify('Moved stop ' + label + ' to position ' + (to + 1) + ' of ' + count + '.');
    }
    B.stopList.attach($('stops-list'), moveStop);
    $('stops-list').addEventListener('click', function (e) {
      var sp = e.target.closest && e.target.closest('button[data-stop-split]');
      if (sp) {
        var id = sp.getAttribute('data-stop-split'), who = chart.students.filter(function (s) { return s.id === id; })[0];
        try {
          var before = who.stop;
          chart.students = B.stops.split(chart.students, id);
          commit();
          buzz(12);
          notify((who.nickname || who.name) + ' now has their own stop, ' + chart.students.filter(function (s) { return s.id === id; })[0].stop + '. Stops after stop ' + before + ' moved up as needed.');
        } catch (err) { notify(err.message.replace(/^stops: /, '')); }
        return;
      }
      var btn = e.target.closest && e.target.closest('button[data-stop-move]');
      if (!btn || btn.disabled) return;
      var from = parseInt(btn.getAttribute('data-stop-move'), 10), to = parseInt(btn.getAttribute('data-to'), 10);
      moveStop(from, to);
      // The list is redrawn, so put focus back on the same arrow of the moved stop.
      var again = document.querySelector('#stops-list button[data-stop-move="' + to + '"][data-to="' + (to + (to - from)) + '"]')
        || document.querySelector('#stops-list button[data-stop-move="' + to + '"]:not(:disabled)');
      if (again) again.focus();
    });
    $('stops-list').addEventListener('change', function (e) {
      var joinId = e.target.getAttribute && e.target.getAttribute('data-stop-join');
      if (joinId) {
        if (!e.target.value) return;
        var mover = chart.students.filter(function (s) { return s.id === joinId; })[0], was = mover.stop;
        try {
          chart.students = B.stops.join(chart.students, joinId, e.target.value);
          commit();
          buzz(12);
          var now = chart.students.filter(function (s) { return s.id === joinId; })[0].stop;
          notify((mover.nickname || mover.name) + ' moved from stop ' + was + ' to stop ' + now + '.');
        } catch (err) { notify(err.message.replace(/^stops: /, '')); render(); }
        return;
      }
      var pos = e.target.getAttribute && e.target.getAttribute('data-stop-pos');
      if (pos === null || pos === undefined) return;
      moveStop(parseInt(pos, 10), parseInt(e.target.value, 10) - 1);
    });

    document.addEventListener('click', function (e) {
      var f = e.target.closest && e.target.closest('button[data-feature]');
      if (f) { chart.features = Features.toggleFeature(chart.features, f.getAttribute('data-seat-id'), f.getAttribute('data-feature')); commit(); return; }
      var v = e.target.closest && e.target.closest('button[data-view]');
      if (v) { view = v.getAttribute('data-view'); render(); }
    });
    document.addEventListener('change', function (e) {
      var nickId = e.target.getAttribute && e.target.getAttribute('data-nickname');
      if (nickId) {
        var nick = e.target.value.trim();
        chart.students = chart.students.map(function (s) {
          if (s.id !== nickId) return s;
          var next = Object.assign({}, s);
          if (nick) next.nickname = nick; else delete next.nickname;
          return next;
        });
        commit();
        return;
      }
      var stopId = e.target.getAttribute && e.target.getAttribute('data-stop');
      if (stopId) {
        var stop = e.target.value.trim().slice(0, 3);
        chart.students = chart.students.map(function (s) {
          if (s.id !== stopId) return s;
          var next = Object.assign({}, s);
          if (stop) next.stop = stop; else delete next.stop;
          return next;
        });
        commit();
        return;
      }
      var nr = e.target.getAttribute && e.target.getAttribute('data-not-riding');
      if (nr) {
        var off = e.target.checked;
        chart.students = chart.students.map(function (s) {
          if (s.id !== nr) return s;
          var next = Object.assign({}, s);
          if (off) next.notRiding = true; else delete next.notRiding;
          return next;
        });
        if (off) chart.roster = Roster.unassign(chart.roster, nr);
        commit();
        return;
      }
      var n = e.target.getAttribute && e.target.getAttribute('data-need');
      if (!n) return;
      var id = e.target.getAttribute('data-student-id');
      chart.students = chart.students.map(function (s) {
        if (s.id !== id) return s;
        var needs = Object.assign({}, s.needs);
        if (e.target.checked) needs[n] = true; else delete needs[n];
        return Object.assign({}, s, { needs: needs });
      });
      commit();
    });
    $('changelog').addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('#finalize-log')) return;
      chart.logSnapshot = Log.diff(chart.baseline, { roster: chart.roster, features: chart.features });
      notify('Change log finalized with ' + chart.logSnapshot.length + ' change' + (chart.logSnapshot.length === 1 ? '' : 's') + '.');
      commit();
    });
    $('changelog').addEventListener('input', function (e) {
      var key = e.target.getAttribute('data-key');
      if (key) { chart.reasons = Log.setReason(chart.reasons, key, e.target.value); save(); }
    });

    $('csv-file').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { $('csv-text').value = reader.result; notify('Loaded ' + file.name + '. Press Import.'); };
      reader.onerror = function () { notify('Could not read that file.', true); };
      reader.readAsText(file);
    });
    $('pool').addEventListener('click', function (e) {
      var btn = e.target.closest && e.target.closest('[data-delete-student]');
      if (!btn) return;
      var id = btn.getAttribute('data-delete-student');
      var st = chart.students.filter(function (s) { return s.id === id; })[0];
      if (!st) return;
      var seated = Roster.seatOf(chart.roster, id) !== undefined;
      if (!root.confirm('Delete ' + st.name + '?' + (seated ? ' Their seat will be freed.' : '') + ' You can Undo this.')) return;
      chart.roster = Roster.unassign(chart.roster, id);
      var inBaseline = chart.baseline && Object.keys(chart.baseline.roster).some(function (seat) { return chart.baseline.roster[seat] === id; });
      if (inBaseline) chart.students = chart.students.map(function (s) { return s.id === id ? Object.assign({}, s, { removed: true }) : s; });
      else chart.students = chart.students.filter(function (s) { return s.id !== id; });
      notify('Deleted ' + st.name + '.');
      commit();
    });
    function applySchoolChange(result, message) {
      if (!result.changed) { notify('No school names matched.', true); return; }
      chart.students = result.students;
      notify(message(result.changed));
      commit();
    }
    $('school-rename-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var from = $('school-from').value, to = $('school-to').value.trim();
      if (!from) { notify('There are no schools to rename yet.', true); return; }
      if (!to) { notify('Enter the new school name.', true); return; }
      applySchoolChange(Schools.renameSchool(chart.students, from, to),
        function (n) { return 'Renamed ' + from + ' to ' + to + ' for ' + n + ' student' + (n === 1 ? '' : 's') + '.'; });
      $('school-to').value = '';
    });
    $('school-replace-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var find = $('school-find').value.trim(), rep = $('school-replace').value.trim();
      if (!find) { notify('Enter the text to find.', true); return; }
      applySchoolChange(Schools.replaceInSchools(chart.students, find, rep, true),
        function (n) { return 'Replaced "' + find + '" with "' + rep + '" for ' + n + ' student' + (n === 1 ? '' : 's') + '.'; });
    });
    $('add-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('add-name').value.trim(), school = $('add-school').value.trim();
      if (!name) { notify('Enter a student name.', true); return; }
      var dup = activeStudents().some(function (s) { return s.name.toLowerCase() === name.toLowerCase() && s.school.toLowerCase() === school.toLowerCase(); });
      if (dup) { notify(name + ' is already in the roster.', true); return; }
      var nick = $('add-nickname').value.trim();
      var rec = { id: nextStudentId(), name: name, school: school, needs: {} };
      if (nick) rec.nickname = nick;
      chart.students.push(rec);
      $('add-name').value = ''; $('add-school').value = ''; $('add-nickname').value = '';
      $('add-name').focus();
      notify('Added ' + name + '.');
      commit();
    });
    $('csv-import').addEventListener('click', function () {
      if (!$('csv-text').value.trim()) { notify('Paste CSV text or choose a file first.', true); return; }
      importCsv($('csv-text').value);
      $('csv-text').value = '';
    });
    $('copy-prompt').addEventListener('click', function () {
      Prompt.copyPrompt(root.navigator && root.navigator.clipboard).then(function (r) {
        var ok = r.ok || copyFallback(Prompt.getPrompt());
        notify(ok ? 'Prompt copied. Paste it into Claude Code with your roster.' : 'Could not copy the prompt.', !ok);
      });
    });
    $('clear-roster').addEventListener('click', function () {
      if (!chart.students.length) return;
      if (!root.confirm('Remove all students, the baseline and change reasons? Seat features and the bus layout are kept. You can Undo this.')) return;
      backupBefore('Before clearing the roster');
      chart.students = []; chart.roster = {}; chart.baseline = null; chart.reasons = {}; chart.logSnapshot = null;
      commit();
    });

    $('set-baseline').addEventListener('click', function () {
      chart.baseline = Log.createBaseline(chart.roster, chart.features);
      chart.students = activeStudents();
      chart.reasons = {};
      chart.logSnapshot = null;
      notify('Baseline set. Changes from here on are tracked.');
      commit();
    });

    $('export-csv').addEventListener('click', function () {
      download(fileName('csv'), '﻿' + Exp.toCsv(Exp.csvRows(chart, exportInfo().exportDate)), 'text/csv;charset=utf-8');
      notify('CSV saved.');
    });
    $('export-json').addEventListener('click', function () {
      download(fileName('json'), Store.serialize(chart), 'application/json');
      notify('JSON saved.');
    });
    $('export-jpeg').addEventListener('click', exportJpeg);
    $('export-pdf').addEventListener('click', exportPdf);
    $('load-json').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (file) loadJsonFile(file);
      e.target.value = '';
    });
    $('onb-json').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (file) loadJsonFile(file);
      e.target.value = '';
    });
    $('export-preview').addEventListener('click', previewExport);
    $('toolbar-preview').addEventListener('click', previewExport);
    $('preview-close').addEventListener('click', function () { $('preview-box').hidden = true; $('preview-img').removeAttribute('src'); });

    $('undo').addEventListener('click', undo);
    $('redo').addEventListener('click', redo);
    $('swap-mode').addEventListener('click', function () { setSwapMode(!swapMode); });
    // Capture phase so swap mode sees seat clicks before the tap-to-move handler does.
    document.addEventListener('click', function (e) {
      if (!swapMode || !e.target.closest || e.target.closest('button')) return;
      var seat = e.target.closest('.seat[data-drop="true"]');
      if (!seat) return;
      e.stopImmediatePropagation();
      swapClick(seat.getAttribute('data-seat-id'));
    }, true);
    document.addEventListener('keydown', function (e) {
      var t = e.target, typing = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !typing) {
        var k = e.key.toLowerCase();
        if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
        if (k === 'y') { e.preventDefault(); redo(); return; }
      }
      if (!swapMode || typing) return;
      if (e.key === 'Escape' && swapFrom !== null) { swapFrom = null; markSwap(); notify('Swap cancelled.'); return; }
      if ((e.key === 'Enter' || e.key === ' ') && t && t.classList && t.classList.contains('seat') && t.getAttribute('data-drop') === 'true') {
        e.preventDefault();
        e.stopImmediatePropagation();
        swapClick(t.getAttribute('data-seat-id'));
      }
    }, true);

    $('onb-setup').addEventListener('click', function () { var box = $('layout-box'); box.open = true; box.scrollIntoView({ block: 'start' }); });
    $('onb-import').addEventListener('click', function () {
      $('students-box').open = true;
      $('import-box').open = true;
      $('csv-text').focus();
    });
    $('onb-sample').addEventListener('click', function () { actions.loadSampleData(true); });
    root.addEventListener('beforeunload', function (e) {
      // Only when browser storage is failing: otherwise every change is already saved.
      if (autosaveOk) return;
      e.preventDefault();
      e.returnValue = '';
    });

    popover = B.settingsPopover.create({
      button: $('settings-button'), panel: $('settings-panel'), layoutPanel: $('layout-panel'), actions: actions,
      getState: function () {
        return { layout: chart.layout, templateNames: Store.listTemplates(templates), defaultTemplate: Store.loadDefaultTemplate(storage(), templates), theme: theme, backup: Store.loadBackup(storage()), autosaveOk: autosaveOk };
      }
    });
  }

  // Seat width is a view setting (not part of the chart). It applies to the web view and to exports.
  function setSeatWidth(px, save) {
    px = [96, 140, 180].indexOf(px) >= 0 ? px : 140;
    document.documentElement.style.setProperty('--seat-w', px + 'px');
    Array.prototype.forEach.call(document.querySelectorAll('[data-seat-width]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-seat-width') === String(px) ? 'true' : 'false');
    });
    if (save) { try { storage().setItem('busSeatWidth', String(px)); } catch (e) { /* storage unavailable */ } }
  }
  viewApply.busSeatWidth = function (v) { setSeatWidth(parseInt(v, 10), true); };
  var savedWidth = 140;
  try { savedWidth = parseInt(storage().getItem('busSeatWidth'), 10) || 140; } catch (e) { /* storage unavailable */ }
  setSeatWidth(savedWidth, false);
  Array.prototype.forEach.call(document.querySelectorAll('[data-seat-width]'), function (b) {
    b.addEventListener('click', function () { setSeatWidth(parseInt(b.getAttribute('data-seat-width'), 10), true); render(); });
  });

  // Orientation is a view setting too. "Rear at top" shows the bus as the aide and driver see the students.
  function setOrient(rear, save) {
    UI.setRearTop(rear);
    Array.prototype.forEach.call(document.querySelectorAll('[data-orient]'), function (b) {
      b.setAttribute('aria-pressed', (b.getAttribute('data-orient') === 'rear') === rear ? 'true' : 'false');
    });
    if (save) { try { storage().setItem('busRearTop', rear ? '1' : '0'); } catch (e) { /* storage unavailable */ } }
  }
  viewApply.busRearTop = function (v) { setOrient(v === '1', true); };
  var savedRear = false;
  try { savedRear = storage().getItem('busRearTop') === '1'; } catch (e) { /* storage unavailable */ }
  setOrient(savedRear, false);
  Array.prototype.forEach.call(document.querySelectorAll('[data-orient]'), function (b) {
    b.addEventListener('click', function () { setOrient(b.getAttribute('data-orient') === 'rear', true); render(); });
  });

  // Student name and school name font sizes are view settings too. They apply to the web view and to exports.
  function setupSizePick(id, cssVar, key, range, fallback) {
    var sel = $(id);
    if (!sel) return;
    var out = sel.parentNode.querySelector('output');
    function apply(px, save) {
      px = isFinite(px) ? Math.min(range[1], Math.max(range[0], px)) : fallback;
      document.documentElement.style.setProperty(cssVar, px + 'px');
      sel.value = String(px);
      if (out) out.textContent = px + ' px';
      if (save) { try { storage().setItem(key, String(px)); } catch (e) { /* storage unavailable */ } }
    }
    viewApply[key] = function (v) { apply(parseInt(v, 10), true); };
    var saved = fallback;
    try { saved = Store.readSize(storage().getItem(key), fallback); } catch (e) { /* storage unavailable */ }
    apply(saved, false);
    // Drag shows the new size right away through the CSS variable; the chart is redrawn and saved when the slider is let go.
    sel.addEventListener('input', function () { apply(parseInt(sel.value, 10), false); });
    sel.addEventListener('change', function () { apply(parseInt(sel.value, 10), true); render(); });
  }
  setupSizePick('name-size', '--name-size', 'busNameSize', [12, 18], 14);
  setupSizePick('row-size', '--row-size', 'busRowSize', [12, 22], 14);
  setupSizePick('col-size', '--col-size', 'busColSize', [11, 22], 13);
  setupSizePick('rownum-size', '--rownum-size', 'busRowNumSize', [14, 30], 18);
  setupSizePick('aisle-num-size', '--aisle-num-size', 'busAisleNumSize', [14, 40], 26);
  setupSizePick('aisle-pad', '--aisle-pad', 'busAislePad2', [0, 60], 4);
  setupSizePick('stop-size', '--stop-size', 'busStopSize', [26, 56], 34);
  setupSizePick('stop-num-size', '--stop-num-size', 'busStopNumSize', [40, 70], 50);
  setupSizePick('star-size', '--star-size', 'busStarSize', [22, 48], 34);
  setupSizePick('harness-size', '--harness-size', 'busHarnessSize', [22, 48], 32);
  setupSizePick('school-size', '--school-size', 'busSchoolSize', [11, 16], 14);
  setupSizePick('level-size', '--level-size', 'busLevelSize', [14, 48], 24);

  // Stop number shape and seat corner are view settings too. They apply to the web view and to exports.
  function setupStopPick(id, attr, key, allowed, fallback) {
    var sel = $(id);
    if (!sel) return;
    function apply(v, save) {
      if (allowed.indexOf(v) < 0) v = fallback;
      document.documentElement.setAttribute(attr, v);
      sel.value = v;
      if (save) { try { storage().setItem(key, v); } catch (e) { /* storage unavailable */ } }
    }
    viewApply[key] = function (v) { apply(v, true); };
    var saved = fallback;
    try { saved = storage().getItem(key) || fallback; } catch (e) { /* storage unavailable */ }
    apply(saved, false);
    sel.addEventListener('change', function () { apply(sel.value, true); render(); });
  }
  setupStopPick('stop-shape', 'data-stop-shape', 'busStopShape', ['triangle', 'circle', 'square', 'squircle'], 'triangle');
  setupStopPick('stop-corner', 'data-stop-corner', 'busStopCorner', ['bl', 'br', 'tl', 'tr'], 'bl');

  setupStopPick('driver-col', 'data-driver-col', 'busDriverCol', ['aisle', 'A', 'B', 'C', 'D'], 'aisle');
  setupStopPick('door-col', 'data-door-col', 'busDoorCol', ['aisle', 'A', 'B', 'C', 'D'], 'aisle');

  // PDF view shows the export options live, so redraw it when one changes.
  ['opt-color', 'pdf-before', 'export-frame', 'export-stops', 'export-seatnums', 'export-middle', 'export-legend', 'export-shrink', 'export-marks', 'export-firstonly', 'export-initial', 'export-date'].forEach(function (id) {
    var el = $(id);
    if (el) el.addEventListener('change', function () { if (view === 'pdf' || id === 'opt-color') render(); });
  });

  // A brand-new chart (nothing auto-saved yet) starts from the default template, if one is set.
  if (!savedChart) {
    var defName = Store.loadDefaultTemplate(storage(), templates);
    if (defName) {
      try {
        var dt = Store.loadTemplate(templates, defName);
        applyView(dt.view);
        chart.layout = Layout.createLayout(dt.layout);
        chart.features = Features.prune(dt.features || {}, seatIds(chart.layout));
        hist = History.create(Store.serialize(chart));
      } catch (e) { /* a broken default template is ignored */ }
    }
  }

  wire();
  render();

  B.app = { getChart: function () { return chart; } };
})(typeof window !== 'undefined' ? window : globalThis);
