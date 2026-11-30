(function (root) {
  'use strict';

  // Pointer-event drag for the Stops list, so one code path covers mouse, pen and touch (HTML5 drag does not fire on phones).
  // Only the handle starts a drag, so scrolling the list by touch still works. onMove(from, to) gets 0-based positions.
  function attach(list, onMove) {
    var drag = null;

    function cardAt(x, y) {
      var el = document.elementFromPoint(x, y);
      return el && el.closest ? el.closest('.stop-card') : null;
    }
    function clearMarks() {
      Array.prototype.forEach.call(list.querySelectorAll('.drop-above, .drop-below, .stop-dragging'), function (n) {
        n.classList.remove('drop-above', 'drop-below', 'stop-dragging');
      });
    }
    function indexOf(card) { return card && list.contains(card) ? parseInt(card.getAttribute('data-stop-index'), 10) : null; }

    // Scroll the page while dragging near the top or bottom edge, so long lists are reachable on a small screen.
    function autoScroll(y) {
      var edge = 56, vh = window.innerHeight;
      if (y < edge) window.scrollBy(0, -Math.ceil((edge - y) / 4));
      else if (y > vh - edge) window.scrollBy(0, Math.ceil((y - (vh - edge)) / 4));
    }

    list.addEventListener('pointerdown', function (e) {
      var handle = e.target.closest && e.target.closest('[data-stop-handle]');
      if (!handle || (e.pointerType === 'mouse' && e.button !== 0)) return;
      var card = handle.closest('.stop-card');
      drag = { from: indexOf(card), to: null, id: e.pointerId, handle: handle };
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* older browsers: moves still reach us through the list */ }
      card.classList.add('stop-dragging');
      e.preventDefault();
    });

    list.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      Array.prototype.forEach.call(list.querySelectorAll('.drop-above, .drop-below'), function (n) { n.classList.remove('drop-above', 'drop-below'); });
      var over = cardAt(e.clientX, e.clientY), to = indexOf(over);
      drag.to = to;
      if (to !== null && to !== drag.from) over.classList.add(to > drag.from ? 'drop-below' : 'drop-above');
      autoScroll(e.clientY);
    });

    function finish(e, commit) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag;
      drag = null;
      try { d.handle.releasePointerCapture(d.id); } catch (err) { /* already released */ }
      clearMarks();
      if (commit && d.to !== null && d.to !== d.from) onMove(d.from, d.to);
    }
    list.addEventListener('pointerup', function (e) { finish(e, true); });
    list.addEventListener('pointercancel', function (e) { finish(e, false); });
  }

  var api = { attach: attach };
  root.BusApp = root.BusApp || {};
  root.BusApp.stopList = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
