(function (root) {
  'use strict';

  // DOM builders only. No state lives here; app.js passes everything in.
  // Text is always set with textContent, so names from a CSV can never inject markup.
  var FEATURE_BUTTONS = [
    { key: 'carSeat', short: '★', label: 'Car seat (5-star belt)' },
    { key: 'harnessAttachment', short: 'H', label: 'Harness attachment' }
  ];

  function lib(n) { return root.BusApp[n]; }

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v === null || v === undefined) return;
      if (k === 'text') el.textContent = v;
      else if (k === 'style') el.setAttribute('style', v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (kid) {
      if (kid) el.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    });
    return el;
  }

  function schoolStyle(school) {
    if (!school) return '';
    var hash = 0;
    for (var i = 0; i < school.length; i++) hash = (hash * 31 + school.charCodeAt(i)) % 360;
    return 'background:hsl(' + hash + ',70%,90%);border-color:hsl(' + hash + ',45%,40%);';
  }

  function warningText(list) { return list.map(lib('needs').describe).join('; '); }

  function currentStopShape() { return document.documentElement.getAttribute('data-stop-shape') || 'triangle'; }
  function stopShapeEl(shape) {
    var sp = lib('stopShape').spec(shape);
    var el = document.createElementNS('http://www.w3.org/2000/svg', sp.tag);
    Object.keys(sp.attrs).forEach(function (k) { el.setAttribute(k, sp.attrs[k]); });
    return el;
  }

  // Bus stop number in a triangle. An SVG so the outline and number stay crisp in color, gray and black and white.
  function stopBadge(stop) {
    var ns = 'http://www.w3.org/2000/svg';
    // The positioned wrapper holds the corner and size. The SVG inside stays static: the export capture bakes an element's
    // computed style into a standalone image, and an SVG that is itself absolutely positioned ends up shifted out of view.
    var wrap = document.createElement('span');
    wrap.className = 'chip-stop';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'stop-svg');
    // The corner is stored on the badge itself, not on the page root: the export capture works on a copy where root attributes do not exist.
    wrap.setAttribute('data-corner', lib('stopShape').corner(document.documentElement.getAttribute('data-stop-corner')).id);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Bus stop ' + stop);
    var shape = currentStopShape();
    svg.setAttribute('viewBox', lib('stopShape').VIEWBOX);
    var tri = stopShapeEl(shape);
    tri.setAttribute('class', 'stop-tri');
    var t = document.createElementNS(ns, 'text');
    t.setAttribute('x', '50'); t.setAttribute('y', String(lib('stopShape').numberY(shape))); t.setAttribute('text-anchor', 'middle');
    t.setAttribute('class', 'stop-num');
    t.textContent = stop;
    svg.appendChild(tri); svg.appendChild(t);
    wrap.appendChild(svg);
    return wrap;
  }

  function studentChip(student, warnings, extraClass) {
    var chip = h('div', {
      'class': 'chip' + (extraClass ? ' ' + extraClass : ''),
      draggable: student.notRiding ? false : 'true', tabindex: '0', role: 'button', 'data-student-id': student.id,
      style: schoolStyle(student.school)
    }, [
      h('span', { 'class': 'chip-name', title: student.name, 'data-full-name': student.name, 'data-nickname': student.nickname || false, text: student.name }),
      student.nickname ? h('span', { 'class': 'chip-nickname', text: '“' + student.nickname + '”' }) : null,
      student.school ? h('span', { 'class': 'chip-school', text: student.school }) : null,
      student.stop ? stopBadge(student.stop) : null
    ]);
    if (warnings && warnings.length) {
      chip.classList.add('warn');
      chip.appendChild(h('span', { 'class': 'flag', title: warningText(warnings), 'aria-label': 'Warning: ' + warningText(warnings), text: '⚑' }));
    }
    return chip;
  }

  // Seat names that do not fit step down through nameFit tiers: smaller text first, then a shortened first name.
  // Needs the seats to be in the page so the text can be measured. Safe to call again after every render.
  // Car seat and harness badges sit at the bottom right, in the school line, and the school text leaves room for them.
  // The stop number sits just above the school line, and above the badges too when it is in the bottom right corner.
  function placeFeatureBars(container) {
    var seats = Array.prototype.slice.call(container.querySelectorAll('.seat')), info = [];
    // Pass 1: reserve room for the badges in the school line (this can wrap the school onto a second line).
    seats.forEach(function (seat) {
      var bar = seat.querySelector('.features'), school = seat.querySelector('.chip-school');
      var box = bar && bar.children.length ? bar.getBoundingClientRect() : null;
      if (school) school.style.paddingRight = box ? Math.ceil(box.width + 6) + 'px' : '';
      if (school && !school.getClientRects().length) school = null; // hidden (one-school routes)
      info.push({ seat: seat, school: school, barH: box ? box.height : 0 });
    });
    // Pass 2: put the stop number just above the (possibly taller) school line, and above the badges in the bottom right.
    var jobs = [];
    info.forEach(function (i) {
      var stop = i.seat.querySelector('.chip-stop');
      if (!stop || lib('stopShape').corner(stop.getAttribute('data-corner')).top) return;
      var gap = i.school ? i.seat.getBoundingClientRect().bottom - i.school.getBoundingClientRect().top + 2 : 4;
      var right = stop.getAttribute('data-corner') === 'br';
      jobs.push([stop, Math.max(4, Math.round(gap), right && i.barH ? Math.round(i.barH + 6) : 0)]);
    });
    jobs.forEach(function (j) { j[0].style.bottom = j[1] + 'px'; });
  }

  function fitSeatNames(container) {
    try { fitNames(container); } finally { placeFeatureBars(container); fitLabels(container); }
  }
  // First name is big and bold on its own line, last name smaller after it, so the first name reads from across a bouncing bus.
  function setName(el, text) {
    var i = text.lastIndexOf(' ');
    el.textContent = '';
    if (el.hasAttribute('data-first-only')) {
      // "Mary Jane" or "Ava N.": everything is the first name, with a trailing last initial as the small line.
      var m = /^(.*\S)\s+(\S\.)$/.exec(text);
      el.appendChild(h('span', { 'class': 'nm-first', text: m ? m[1] : text }));
      if (m) el.appendChild(h('span', { 'class': 'nm-last', text: m[2] }));
      return;
    }
    if (i < 0) { el.appendChild(h('span', { 'class': 'nm-last', text: text })); return; }
    el.appendChild(h('span', { 'class': 'nm-first', text: text.slice(0, i) }));
    el.appendChild(h('span', { 'class': 'nm-last', text: text.slice(i + 1) }));
  }
  function fitNames(container) {
    var fit = lib('nameFit');
    var base = parseInt(container.style && container.style.getPropertyValue('--name-size'), 10) || parseInt(getComputedStyle(document.documentElement).getPropertyValue('--name-size'), 10) || 14;
    var SMALL_SIZE = Math.max(9, base - 2), FLOOR_SIZE = Math.max(8, base - 4);
    // Each pass writes every pending name's next tier, then reads all overflow flags together, so the browser
    // lays out the page once per tier (at most a handful of times) instead of once per seat per tier.
    var pending = Array.prototype.map.call(container.querySelectorAll('.seat .chip-name'), function (el) {
      var full = el.getAttribute('data-full-name') || el.textContent, initial = el.getAttribute('data-initial');
      return { el: el, list: el.hasAttribute('data-first-only') ? fit.firstTiers(full, initial || '', SMALL_SIZE, FLOOR_SIZE) : fit.tiers(full, SMALL_SIZE, FLOOR_SIZE, el.getAttribute('data-nickname'), el.hasAttribute('data-show-middle')) };
    }).filter(function (p) { return p.list.length > 0; });
    function overflows(el) { return el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1; }
    for (var tier = 0; pending.length; tier++) {
      pending.forEach(function (p) {
        var t = p.list[tier];
        setName(p.el, t.text);
        p.el.style.fontSize = t.size ? t.size + 'px' : '';
      });
      pending = pending.filter(function (p) { return tier + 1 < p.list.length && overflows(p.el); });
    }
  }

  function renderSeat(seatId, ctx, isWheelchair, label) {
    var studentId = ctx.roster[seatId];
    var student = studentId !== undefined ? ctx.byId[studentId] : null;
    var feats = ctx.features[seatId] || {};
    var seat = h('div', {
      'class': 'seat' + (isWheelchair ? ' wc' : '') + (student ? ' filled' : '') + (ctx.changed[seatId] ? ' changed' : ''),
      'data-seat-id': seatId, 'data-drop': ctx.interactive ? 'true' : false, tabindex: ctx.interactive ? '0' : false
    });
    if (!isWheelchair && (ctx.interactive || feats.carSeat || feats.harnessAttachment)) seat.classList.add('has-feat');
    if (label) seat.appendChild(h('span', { 'class': 'seat-label', text: label }));
    if (student) {
      seat.appendChild(studentChip(student, ctx.warnings[studentId]));
    } else {
      seat.appendChild(h('span', { 'class': 'seat-empty', text: isWheelchair ? 'Wheelchair spot' : '' }));
    }
    if (!isWheelchair) {
      var bar = h('div', { 'class': 'features' });
      FEATURE_BUTTONS.forEach(function (f) {
        var on = !!feats[f.key];
        if (ctx.interactive) {
          bar.appendChild(h('button', {
            type: 'button', 'class': 'feature' + (on ? ' on' : ''), 'data-seat-id': seatId, 'data-feature': f.key,
            'aria-pressed': on ? 'true' : 'false', 'aria-label': f.label + ' for this seat', title: f.label, text: f.short
          }));
        } else if (on) {
          bar.appendChild(h('span', { 'class': 'feature on' + (f.key === 'harnessAttachment' ? ' feature-harness' : ''), title: f.label, text: f.short }));
        }
      });
      seat.appendChild(bar);
    }
    return seat;
  }

  function exitCell(side) {
    return h('span', { 'class': 'window-exit', role: 'img', 'aria-label': 'Emergency window exit, ' + side + ' side', title: 'Emergency window exit', text: 'EXIT' });
  }

  function markerCell(text, cls) { return h('div', { 'class': 'marker ' + cls, text: text }); }

  var LETTERS = 'ABCDEFGHIJKL';
  // A is always the window seat, then B, then C next to the aisle. The left column reads window to aisle, the right column aisle to window.
  function sideCounts(layout) {
    var most = { driver: 0, door: 0 };
    lib('busLayout').getBenches(layout).forEach(function (b) {
      if (!b.wheelchair) { most.driver = Math.max(most.driver, b.driver.length); most.door = Math.max(most.door, b.door.length); }
    });
    return most;
  }
  // One side of a header-style row: a slot per seat column plus the same spacers the seat rows have, so slots line up with the seats.
  // slotFor(side, n) returns the content of column n (0 = A).
  function slotRow(order, i, most, anyExit, slotFor) {
    var side = order[i], kids = [];
    for (var n = 0; n < most[side]; n++) kids.push(slotFor(side, n));
    if (i === 1) kids.reverse();
    var tab = anyExit ? h('span', { 'class': 'window-exit-spacer', 'aria-hidden': 'true' }) : null;
    if (tab) { if (i === 0) kids.unshift(tab); else kids.push(tab); }
    var pad = h('span', { 'class': 'window-num window-num-spacer', 'aria-hidden': 'true' });
    if (i === 0) kids.unshift(pad); else kids.push(pad);
    return h('div', { 'class': 'bench-side col-heads ' + (i === 0 ? 'left' : 'right') }, kids);
  }
  function columnHeaders(layout, order, anyExit) {
    var most = sideCounts(layout);
    function slot(side, n) { return h('div', { 'class': 'col-head', text: LETTERS.charAt(n) }); }
    var cols = [0, 1].map(function (i) { return slotRow(order, i, most, anyExit, slot); });
    return h('div', { 'class': 'bench col-head-row', 'aria-hidden': 'true' }, [cols[0], h('div', { 'class': 'aisle', text: '' }), cols[1]]);
  }
  // Driver and Door labels sit over (or, with the rear at top, under) the seat column the user picked. Default is the aisle seat column.
  function markerColumn(side, count) {
    var v = document.documentElement.getAttribute('data-' + side + '-col') || 'aisle';
    var n = v === 'aisle' ? count - 1 : LETTERS.indexOf(v);
    return Math.max(0, Math.min(count - 1, n));
  }
  function frontRow(layout, order, anyExit) {
    var most = sideCounts(layout);
    function slot(side, n) {
      var on = n === markerColumn(side, most[side]);
      return h('div', { 'class': 'col-head' }, on ? [markerCell(side === 'driver' ? 'Driver' : 'Door', side + '-marker')] : []);
    }
    var cols = [0, 1].map(function (i) { return slotRow(order, i, most, anyExit, slot); });
    return h('div', { 'class': 'bench front-row' }, [cols[0], h('div', { 'class': 'aisle', text: '\u25B2', title: 'Front of the bus', 'aria-label': 'Front of the bus' }), cols[1]]);
  }

  // Aide's view: rotate the chart half a turn so the rear exit is at the top and the driver and door are at the bottom.
  // Rows run rear to front and each row is mirrored (the driver side moves to the right), as the aide sees it facing the back.
  var rearTop = false;
  function setRearTop(on) { rearTop = !!on; }
  function rotateBus(bus) {
    Array.prototype.forEach.call(bus.querySelectorAll('.bench'), function (bench) {
      var kids = Array.prototype.slice.call(bench.children);
      if (kids.length === 3) {
        kids.forEach(function (side) {
          if (side.classList.contains('bench-side')) {
            side.classList.toggle('left'); side.classList.toggle('right');
            Array.prototype.slice.call(side.children).reverse().forEach(function (c) { side.appendChild(c); });
          }
        });
        kids.reverse().forEach(function (c) { bench.appendChild(c); });
      } else {
        kids.reverse().forEach(function (c) { bench.appendChild(c); });
      }
    });
    Array.prototype.slice.call(bus.children).reverse().forEach(function (c) { bus.appendChild(c); });
    bus.classList.add('rear-top');
  }

  // The layer sits over the whole bus. Each label is placed and sized by fractions of the layer (see js/labels.js).
  // Only the live chart gets the delete button and resize corner, so exports and the Before chart show plain labels.
  function labelLayer(labels, interactive) {
    return h('div', { 'class': 'bus-label-layer' }, labels.map(function (l) {
      return h('div', {
        'class': 'bus-label' + (interactive ? ' editable' : ''), 'data-label-id': l.id,
        style: 'left:' + l.x * 100 + '%;top:' + l.y * 100 + '%;width:' + l.w * 100 + '%;height:' + l.h * 100 + '%;'
      }, [
        h('span', { 'class': 'bus-label-text', text: l.text }),
        interactive ? h('button', { type: 'button', 'class': 'label-del', 'data-label-del': l.id, 'aria-label': 'Delete label ' + l.text, text: '\u00d7' }) : null,
        interactive ? h('span', { 'class': 'label-resize', 'data-label-resize': l.id, 'aria-hidden': 'true' }) : null
      ]);
    }));
  }
  // Sizes each label's text to its box: as big as fits on one line, at most 70% of the box height.
  function fitLabels(container) {
    var els = Array.prototype.slice.call(container.querySelectorAll('.bus-label'));
    els.forEach(function (el) { el.firstChild.style.fontSize = '100px'; });
    els.forEach(function (el) {
      var text = el.firstChild, w = el.clientWidth, hh = el.clientHeight, tw = text.offsetWidth || 1;
      text.style.fontSize = Math.max(6, Math.min(hh * 0.7, (w - 12) * 100 / tw)) + 'px';
    });
  }

  // ctx: { chart, roster, features, interactive, changed: {seatId: true}, warnings, byId, title }
  function renderBus(ctx) {
    var L = lib('busLayout'), layout = ctx.chart.layout;
    var order = L.sideOrder(layout), markers = L.getMarkers(layout);
    var bus = h('div', { 'class': 'bus' });
    var anyExit = Object.keys(layout.emergencyWindows || {}).length > 0;

    bus.appendChild(frontRow(layout, order, anyExit));

    bus.appendChild(columnHeaders(layout, order, anyExit));

    L.getBenches(layout).forEach(function (bench) {
      if (bench.wheelchair) {
        var spot = renderSeat('wc-' + bench.row, ctx, true);
        var door = h('div', { 'class': 'marker wc-door', text: 'Wheelchair door' });
        var parts = layout.doorSide === 'right' ? [spot, door] : [door, spot];
        bus.appendChild(h('div', { 'class': 'bench wc-row', 'data-row': bench.row }, parts));
        return;
      }
      // The EXIT tab sits inside its side, on the window edge of the bus, right beside that row's seats.
      var cols = order.map(function (side, i) {
        var kids = bench[side].map(function (s) { return renderSeat(s.id, ctx, false, s.label); });
        // Rows without an exit get an invisible spacer so seat columns stay lined up when any row has one.
        var tab = bench[side + 'Window'] ? exitCell(side) : (anyExit ? h('span', { 'class': 'window-exit-spacer', 'aria-hidden': 'true' }) : null);
        if (tab) { if (i === 0) kids.unshift(tab); else kids.push(tab); }
        // Row number on the window edge: odd numbers on the driver side, even on the door side, as on the official sheet.
        var num = h('span', { 'class': 'window-num', title: 'Row number', text: String(side === 'driver' ? 2 * bench.row - 1 : 2 * bench.row) });
        if (i === 0) kids.unshift(num); else kids.push(num);
        return h('div', { 'class': 'bench-side ' + (i === 0 ? 'left' : 'right') }, kids);
      });
      bus.appendChild(h('div', { 'class': 'bench', 'data-row': bench.row }, [
        cols[0], h('div', { 'class': 'aisle', text: String(bench.row) }), cols[1]
      ]));
    });
    bus.appendChild(h('div', { 'class': 'rear-exit', text: 'Rear emergency exit' }));

    if (rearTop) rotateBus(bus);
    bus.appendChild(labelLayer(ctx.chart.labels || [], ctx.interactive));
    return h('figure', { 'class': 'bus-figure' }, [ctx.title ? h('figcaption', { text: ctx.title }) : null, bus]);
  }

  var NEED_LABELS = [
    { key: 'carSeat', label: 'Car seat (5-star belt)' },
    { key: 'harnessAttachment', label: 'Harness' }, { key: 'wheelchair', label: 'Wheelchair' }
  ];

  // filter (optional) is { query, unseatedOnly }; see js/studentFilter.js.
  function renderPool(chart, warnings, filter) {
    var R = lib('roster'), E = lib('exporter');
    var seatIdx = R.seatIndex(chart.roster);
    var all = chart.students.filter(function (s) { return !s.removed; });
    var list = lib('studentFilter').filter(all, seatIdx, filter).sort(function (a, b) {
      var sa = seatIdx[a.id] !== undefined, sb = seatIdx[b.id] !== undefined;
      return sa === sb ? a.name.localeCompare(b.name) : (sa ? 1 : -1);
    });
    if (all.length && !list.length) return [h('li', { 'class': 'empty', text: 'No students match. Clear the search or turn off Unseated only.' })];
    if (!list.length) return [h('li', { 'class': 'empty', text: 'No students yet. Open "Import CSV" above and paste or choose a file.' })];
    return list.map(function (s) {
      var seatId = seatIdx[s.id];
      var needs = h('div', { 'class': 'needs' }, NEED_LABELS.map(function (n) {
        return h('label', {}, [
          h('input', { type: 'checkbox', 'data-need': n.key, 'data-student-id': s.id, checked: !!(s.needs && s.needs[n.key]) }),
          ' ' + n.label
        ]);
      }));
      var w = warnings[s.id];
      return h('li', { 'class': 'pool-item' + (seatId !== undefined ? ' seated' : '') + (s.notRiding ? ' not-riding' : '') }, [
        studentChip(s, w),
        s.notRiding ? h('div', { 'class': 'seat-note', text: 'Not riding: hidden from seat choices' }) : null,
        seatId !== undefined ? h('div', { 'class': 'seat-note', text: E.formatSeat(seatId, chart.layout) }) : null,
        w ? h('div', { 'class': 'warn-note', text: warningText(w) }) : null,
        h('label', { 'class': 'nickname-edit' }, ['Preferred name ', h('input', { type: 'text', 'class': 'nickname-input', 'data-nickname': s.id, value: s.nickname || '', placeholder: 'Nickname' })]),
        h('label', { 'class': 'nickname-edit' }, ['Stop number ', h('input', { type: 'text', 'class': 'nickname-input', maxlength: '3', size: '4', 'data-stop': s.id, value: s.stop || '', placeholder: '#' })]),
        needs,
        h('label', { 'class': 'not-riding-toggle' }, [h('input', { type: 'checkbox', 'data-not-riding': s.id, checked: !!s.notRiding }), ' Not riding']),
        h('button', { type: 'button', 'class': 'danger delete-student', 'data-delete-student': s.id, 'aria-label': 'Delete ' + s.name, text: 'Delete student' })
      ]);
    });
  }

  // Search box and list of riding students for the seat sheet. Each row says whether the person is already seated and where.
  // Picking someone who is seated swaps them with this seat's student (Roster.place does the swap). app.js filters the rows
  // as you type by hiding them (data-search holds the lowercased text), so the sheet is not redrawn while the keyboard is up.
  function sheetPicker(c, occupied) {
    var rows = c.people.map(function (p) {
      var seated = p.seatLabel !== undefined;
      return h('button', { type: 'button', 'class': 'sheet-pick' + (seated ? ' is-seated' : ''), 'data-sheet-place': p.id, 'data-search': p.search },
        [h('span', { 'class': 'sheet-pick-name', text: p.name + (p.school ? ' (' + p.school + ')' : '') }),
         h('span', { 'class': 'sheet-pick-tag', text: seated ? 'Seated \u00B7 ' + p.seatLabel : 'Not seated' })]);
    });
    var body = [
      h('input', { type: 'search', 'class': 'sheet-search', 'data-sheet-search': '1', placeholder: 'Search students', 'aria-label': 'Search students', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search' }),
      h('p', { 'class': 'hint', 'data-sheet-nomatch': '1', hidden: true, text: 'No students match.' }),
      h('div', { 'class': 'sheet-list' }, rows)
    ];
    var hint = occupied ? 'Pick a student to swap with ' + c.student.name + '. Seated students trade seats.' : 'Tap a student to put them in this seat. Seated students move here.';
    body.unshift(h('p', { 'class': 'hint', text: c.people.length ? hint : 'No students are riding.' }));
    return occupied
      ? h('details', { 'class': 'sheet-picker' }, [h('summary', { text: 'Swap with another student' })].concat(body))
      : h('div', { 'class': 'sheet-picker' }, body);
  }

  // Contents of the phone seat sheet. c = { seatId, seatLabel, student (or null), isWheelchair, features, people, warning }; people = riding students [{ id, name, school, search, seatLabel? }].
  // The fields reuse the data-nickname, data-stop, data-need and data-feature hooks, so app.js's existing change and
  // click handlers save them. Buttons use data-sheet-action (move, pool, close) and data-sheet-place (student id).
  function renderSeatSheet(c) {
    var st = c.student, kids = [];
    kids.push(h('div', { 'class': 'sheet-grip', 'aria-hidden': 'true' }));
    kids.push(h('div', { 'class': 'sheet-head' }, [
      h('div', {}, [
        h('h2', { 'class': 'sheet-title', tabindex: '-1', text: st ? st.name : 'Empty seat' }),
        h('div', { 'class': 'sheet-sub', text: c.seatLabel + (st && st.school ? ' · ' + st.school : '') })
      ]),
      h('button', { type: 'button', 'class': 'sheet-close', 'data-sheet-action': 'close', 'aria-label': 'Close', text: '\u00D7' })
    ]));
    if (c.warning) kids.push(h('p', { 'class': 'warn-note', text: c.warning }));
    if (st) {
      kids.push(h('div', { 'class': 'sheet-fields' }, [
        h('label', { 'class': 'sheet-field' }, ['Preferred name', h('input', { type: 'text', 'data-nickname': st.id, value: st.nickname || '', placeholder: 'Nickname', autocomplete: 'off' })]),
        h('label', { 'class': 'sheet-field' }, ['Stop number', h('input', { type: 'text', maxlength: '3', inputmode: 'numeric', 'data-stop': st.id, value: st.stop || '', placeholder: '#', autocomplete: 'off' })])
      ]));
      kids.push(h('div', { 'class': 'sheet-checks' }, NEED_LABELS.map(function (n) {
        return h('label', {}, [h('input', { type: 'checkbox', 'data-need': n.key, 'data-student-id': st.id, checked: !!(st.needs && st.needs[n.key]) }), ' ' + n.label]);
      })));
      kids.push(h('label', { 'class': 'sheet-checks-row' }, [h('input', { type: 'checkbox', 'data-not-riding': st.id }), ' Not riding (take out of this seat)']));
    }
    if (!c.isWheelchair || c.people.length) kids.push(sheetPicker(c, !!st));
    if (!c.isWheelchair) {
      kids.push(h('div', { 'class': 'sheet-features' }, FEATURE_BUTTONS.map(function (f) {
        var on = !!c.features[f.key];
        return h('button', { type: 'button', 'class': 'sheet-feature' + (on ? ' on' : ''), 'data-seat-id': c.seatId, 'data-feature': f.key, 'aria-pressed': on ? 'true' : 'false', text: f.short + ' ' + f.label });
      })));
    }
    if (st) {
      kids.push(h('div', { 'class': 'sheet-actions' }, [
        h('button', { type: 'button', 'class': 'primary', 'data-sheet-action': 'move', text: 'Move to another seat' }),
        h('button', { type: 'button', 'data-sheet-action': 'pool', text: 'Back to list' })
      ]));
    }
    return kids;
  }

  // One card per stop, in route order: drag handle, stop number, who gets on, up/down arrows and a position box.
  // app.js handles the clicks (data-stop-move) and the drag (js/stopList.js reads data-stop-index).
  function renderStops(students) {
    var groups = lib('stops').groups(students);
    var byId = {};
    students.forEach(function (s) { byId[s.id] = s; });
    return groups.map(function (g, i) {
      var names = g.ids.map(function (id) { return byId[id].nickname || byId[id].name; });
      var label = 'Stop ' + g.stop + ', position ' + (i + 1) + ' of ' + groups.length;
      return h('li', { 'class': 'stop-card', 'data-stop-index': String(i), 'aria-label': label }, [
        h('span', { 'class': 'stop-handle', 'data-stop-handle': String(i), 'aria-hidden': 'true', title: 'Drag to reorder', text: '\u2807' }),
        h('span', { 'class': 'stop-label', text: g.stop }),
        h('span', { 'class': 'stop-people' }, [
          h('strong', { text: names.length + (names.length === 1 ? ' student' : ' students') }),
          h('span', { 'class': 'stop-names', text: names.join(', ') })
        ]),
        g.ids.length > 1 ? h('details', { 'class': 'stop-split' }, [
          h('summary', { text: 'Give a student their own stop', title: 'Pick a student to move to a new stop right after this one' }),
          h('ul', { 'class': 'stop-split-list' }, g.ids.map(function (id) {
            var nm = byId[id].nickname || byId[id].name;
            return h('li', {}, [h('button', { type: 'button', 'data-stop-split': id, 'aria-label': 'Give ' + nm + ' their own stop after stop ' + g.stop, text: nm })]);
          }))
        ]) : null,
        groups.length > 1 ? h('details', { 'class': 'stop-split' }, [
          h('summary', { text: 'Move a student to another stop', title: 'Put a student into a stop that already exists' }),
          h('ul', { 'class': 'stop-split-list' }, g.ids.map(function (id) {
            var nm = byId[id].nickname || byId[id].name;
            var sel = h('select', { 'data-stop-join': id, 'aria-label': 'Move ' + nm + ' to stop' }, [h('option', { value: '', text: 'Move to\u2026' })].concat(
              groups.filter(function (o) { return o.stop !== g.stop; }).map(function (o) { return h('option', { value: o.stop, text: 'Stop ' + o.stop }); })));
            return h('li', { 'class': 'stop-join-row' }, [h('span', { text: nm }), sel]);
          }))
        ]) : null,
        h('span', { 'class': 'stop-controls' }, [
          h('button', { type: 'button', 'data-stop-move': String(i), 'data-to': String(i - 1), disabled: i === 0, 'aria-label': 'Move stop ' + g.stop + ' up', text: '\u25B2' }),
          h('button', { type: 'button', 'data-stop-move': String(i), 'data-to': String(i + 1), disabled: i === groups.length - 1, 'aria-label': 'Move stop ' + g.stop + ' down', text: '\u25BC' }),
          h('input', { type: 'number', 'class': 'stop-pos', min: '1', max: String(groups.length), step: '1', value: String(i + 1), 'data-stop-pos': String(i), 'aria-label': 'Position of stop ' + g.stop })
        ])
      ]);
    });
  }

  function renderChangeLog(rows, tableRows) {
    if (!rows.length) return h('p', { 'class': 'hint', text: 'No changes since the baseline.' });
    var body = h('tbody');
    rows.forEach(function (row, i) {
      var t = tableRows[i];
      body.appendChild(h('tr', {}, [
        h('td', { text: t.student }), h('td', { text: t.from }), h('td', { text: t.to }),
        h('td', {}, [h('input', {
          type: 'text', 'class': 'reason', 'data-key': row.key, value: row.reason,
          'aria-label': 'Reason for change', placeholder: 'Reason'
        })])
      ]));
    });
    return h('table', { 'class': 'change-table' }, [
      h('thead', {}, [h('tr', {}, ['Student', 'From', 'To', 'Reason'].map(function (c) { return h('th', { text: c }); }))]),
      body
    ]);
  }

  var api = { stopShapeEl: stopShapeEl, currentStopShape: currentStopShape, schoolStyle: schoolStyle, setRearTop: setRearTop, h: h, fitSeatNames: fitSeatNames, fitLabels: fitLabels, renderBus: renderBus, renderPool: renderPool, renderSeatSheet: renderSeatSheet, renderStops: renderStops, renderChangeLog: renderChangeLog, FEATURE_BUTTONS: FEATURE_BUTTONS };
  root.BusApp = root.BusApp || {};
  root.BusApp.ui = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
