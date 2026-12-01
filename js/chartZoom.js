(function (root) {
  'use strict';

  // Zoom and pan for the bus chart. The pure helpers are tested; attach() wires pinch, ctrl+wheel and double-tap.
  // Single-finger touches are never touched, so scrolling and tap-to-place keep working.
  var MIN = 0.4, MAX = 3, STEP = 0.25;

  function clamp(z) { return Math.max(MIN, Math.min(MAX, z)); }
  function round2(z) { return Math.round(z * 100) / 100; }
  // dir is 1 (zoom in) or -1 (zoom out). Lands on multiples of STEP so repeated taps are predictable.
  function step(z, dir) {
    var next = dir > 0 ? (Math.floor(round2(z) / STEP + 1e-6) + 1) * STEP : (Math.ceil(round2(z) / STEP - 1e-6) - 1) * STEP;
    return round2(clamp(next));
  }
  function pinch(startZoom, startDist, dist) { return startDist > 0 ? clamp(startZoom * dist / startDist) : startZoom; }
  // New scroll offset that keeps the content under `point` (offset from the viewport edge) still while zoom changes by `ratio`.
  function scrollAfter(scroll, point, ratio) { return (scroll + point) * ratio - point; }
  // Zoom that makes content of natural width `contentW` fit a viewport of `viewW`. Never above 1 and never below MIN.
  function fitZoom(viewW, contentW) { return contentW > 0 ? round2(Math.max(MIN, Math.min(1, viewW / contentW))) : 1; }

  function dist(t) { var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY; return Math.sqrt(dx * dx + dy * dy); }
  function mid(t) { return { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }; }

  // h: { getZoom(), setZoom(z, clientX, clientY), onToggle(clientX, clientY) }
  function attach(el, h) {
    var start = null, lastTap = null, lastToggle = 0;
    function background(target) { return !(target.closest && target.closest('.seat, button, input, select, textarea, a, label, .chip, .bus-label')); }

    el.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) {
        var m = mid(e.touches);
        start = { zoom: h.getZoom(), dist: dist(e.touches), x: m.x, y: m.y };
        lastTap = null;
      } else start = null;
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (!start || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      var m = mid(e.touches);
      h.setZoom(pinch(start.zoom, start.dist, dist(e.touches)), m.x, m.y);
    }, { passive: false });
    el.addEventListener('touchend', function (e) {
      if (start) { if (e.touches.length < 2) start = null; return; }
      if (e.changedTouches.length !== 1 || e.touches.length || !background(e.target)) { lastTap = null; return; }
      var t = e.changedTouches[0], now = Date.now();
      if (lastTap && now - lastTap.t < 320 && Math.abs(t.clientX - lastTap.x) < 30 && Math.abs(t.clientY - lastTap.y) < 30) {
        lastTap = null; lastToggle = now;
        h.onToggle(t.clientX, t.clientY);
      } else lastTap = { t: now, x: t.clientX, y: t.clientY };
    }, { passive: true });
    el.addEventListener('touchcancel', function () { start = null; }, { passive: true });

    // Trackpad pinch and ctrl+wheel arrive as wheel events with ctrlKey. Zoom the chart instead of the whole page.
    el.addEventListener('wheel', function (e) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      h.setZoom(h.getZoom() * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    }, { passive: false });
    el.addEventListener('dblclick', function (e) {
      if (Date.now() - lastToggle < 600 || !background(e.target)) return;
      h.onToggle(e.clientX, e.clientY);
    });
  }

  var api = { MIN: MIN, MAX: MAX, STEP: STEP, clamp: clamp, step: step, pinch: pinch, scrollAfter: scrollAfter, fitZoom: fitZoom, attach: attach };
  root.BusApp = root.BusApp || {};
  root.BusApp.chartZoom = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
