import Foundation

/// JavaScript injetado nas visualizações HTML: seleção de trechos, botão "Comentar" e marcas de anotações.
enum AnnotatorScript {
    static let source: String = #"""
(function () {
  'use strict';
  if (window.__hubAnnotatorInstalled) { return; }
  window.__hubAnnotatorInstalled = true;

  var BTN_ID = 'hub-comment-btn';
  var pending = null;
  var btn = document.createElement('button');

  function post(msg) {
    try {
      window.webkit.messageHandlers.hub.postMessage(msg);
    } catch (e) {
      // fora do WKWebView: nada a fazer
    }
  }

  // Normaliza espaços para envio (exato, prefixo, sufixo).
  function squash(s) {
    return s.replace(/\s+/g, ' ').trim();
  }

  // Remove todos os espaços para casamento robusto (quebras de bloco, nbsp etc.).
  function stripWs(s) {
    return s.replace(/\s+/g, '');
  }

  function isExcluded(node) {
    var p = node.parentNode;
    while (p && p !== document.body) {
      var tag = p.nodeName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE' || p.id === BTN_ID) {
        return true;
      }
      p = p.parentNode;
    }
    return false;
  }

  function textNodes() {
    var out = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    var node;
    while ((node = walker.nextNode())) {
      if (!isExcluded(node)) { out.push(node); }
    }
    return out;
  }

  // Offset (UTF-16) de um ponto de fronteira no texto concatenado dos nós de texto.
  function boundaryOffset(nodes, container, offset) {
    var range = document.createRange();
    range.setStart(container, offset);
    range.collapse(true);
    var acc = 0;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n === container) { return acc + offset; }
      // Ponto fora deste nó: ou ele começa no ponto/depois dele (para), ou termina antes (soma).
      if (range.comparePoint(n, 0) !== -1) { break; }
      acc += n.nodeValue.length;
    }
    return acc;
  }

  function hideBtn() {
    btn.style.display = 'none';
  }

  function showBtn(range) {
    var rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) { return; }
    var left = rect.left + window.pageXOffset + rect.width / 2 - 36;
    btn.style.left = Math.max(4, left) + 'px';
    btn.style.top = (rect.bottom + window.pageYOffset + 6) + 'px';
    btn.style.display = 'block';
  }

  function updateSelection() {
    pending = null;
    hideBtn();
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) { return; }
    var range = sel.getRangeAt(0);
    if (range.collapsed) { return; }
    var common = range.commonAncestorContainer;
    if (!document.body.contains(common)) { return; }
    var el = common.nodeType === 1 ? common : common.parentNode;
    if (!el || (el.closest && el.closest('#' + BTN_ID))) { return; }

    var nodes = textNodes();
    var raw = nodes.map(function (n) { return n.nodeValue; }).join('');
    var start = boundaryOffset(nodes, range.startContainer, range.startOffset);
    var end = boundaryOffset(nodes, range.endContainer, range.endOffset);
    if (end <= start) { return; }

    var exato = squash(raw.slice(start, end));
    if (exato.length < 3) { return; }
    pending = {
      exato: exato,
      prefixo: squash(raw.slice(Math.max(0, start - 32), start)),
      sufixo: squash(raw.slice(end, end + 32))
    };
    showBtn(range);
  }

  // Desembrulha marcas anteriores e une nós de texto para a próxima rodada.
  function clearMarks() {
    var marks = document.querySelectorAll('mark[data-hub]');
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i];
      var parent = m.parentNode;
      if (!parent) { continue; }
      while (m.firstChild) { parent.insertBefore(m.firstChild, m); }
      parent.removeChild(m);
    }
    document.body.normalize();
  }

  // Envolve os nós de texto entre as posições canônicas [start, end) em <mark>.
  function wrapRange(nodes, map, start, end, item) {
    var a = map[start];
    var b = map[end - 1];
    var segments = [];
    for (var ni = a[0]; ni <= b[0]; ni++) {
      var from = ni === a[0] ? a[1] : 0;
      var to = ni === b[0] ? b[1] + 1 : nodes[ni].nodeValue.length;
      if (to > from) { segments.push({ node: nodes[ni], from: from, to: to }); }
    }
    for (var k = 0; k < segments.length; k++) {
      var seg = segments[k];
      var node = seg.node;
      if (seg.to < node.nodeValue.length) { node.splitText(seg.to); }
      var target = seg.from > 0 ? node.splitText(seg.from) : node;
      var mark = document.createElement('mark');
      mark.setAttribute('data-hub', item.id);
      mark.setAttribute('data-estado', item.estado || '');
      target.parentNode.insertBefore(mark, target);
      mark.appendChild(target);
    }
  }

  function applyHighlight(item) {
    var key = stripWs(item.exato);
    if (!key) { return; }
    var prefix = stripWs(item.prefixo || '');
    var suffix = stripWs(item.sufixo || '');

    var nodes = textNodes();
    var canon = [];
    var map = [];
    for (var i = 0; i < nodes.length; i++) {
      var s = nodes[i].nodeValue;
      for (var j = 0; j < s.length; j++) {
        var ch = s.charAt(j);
        if (!/\s/.test(ch)) {
          canon.push(ch);
          map.push([i, j]);
        }
      }
    }
    var text = canon.join('');

    // Primeiro: ocorrência com prefixo e sufixo; depois: primeira ocorrência do exato.
    var found = -1;
    var firstAny = -1;
    var pos = text.indexOf(key);
    while (pos !== -1) {
      if (firstAny < 0) { firstAny = pos; }
      var before = text.slice(Math.max(0, pos - prefix.length), pos);
      var after = text.slice(pos + key.length, pos + key.length + suffix.length);
      var okPrefix = prefix.length === 0 || prefix.slice(prefix.length - before.length) === before;
      var okSuffix = suffix.length === 0 || suffix.slice(0, after.length) === after;
      if (okPrefix && okSuffix) { found = pos; break; }
      pos = text.indexOf(key, pos + 1);
    }
    if (found < 0) { found = firstAny; }
    if (found < 0) { return; }

    wrapRange(nodes, map, found, found + key.length, item);
  }

  window.__hubSetHighlights = function (list) {
    if (!document.body) { return; }
    clearMarks();
    if (!list || typeof list.length !== 'number') { return; }
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (item && typeof item.id === 'string' && typeof item.exato === 'string') {
        applyHighlight(item);
      }
    }
  };

  function injectStyle() {
    var style = document.createElement('style');
    style.id = 'hub-annotator-style';
    style.textContent =
      'mark[data-hub]{background:rgba(255,204,0,0.35);color:inherit;border-radius:2px;cursor:pointer;}' +
      'mark[data-hub][data-estado="na_fila"]{background:rgba(255,140,0,0.4);}' +
      'mark[data-hub][data-estado="respondida"]{background:rgba(52,199,89,0.35);}' +
      '#' + BTN_ID + '{position:absolute;display:none;z-index:2147483647;margin:0;padding:4px 10px;' +
      'font:12px -apple-system,BlinkMacSystemFont,sans-serif;line-height:16px;color:#ffffff;' +
      'background:#3a3a3c;border:none;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,0.3);cursor:pointer;}';
    (document.head || document.documentElement).appendChild(style);
  }

  function init() {
    if (!document.body) { return; }
    injectStyle();

    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = 'Comentar';
    btn.style.display = 'none';
    document.body.appendChild(btn);

    // mousedown no botão não pode limpar a seleção.
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var msg = pending;
      pending = null;
      hideBtn();
      var sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); }
      if (msg) {
        post({ type: 'selection', exato: msg.exato, prefixo: msg.prefixo, sufixo: msg.sufixo });
      }
    });

    document.addEventListener('mousedown', function (e) {
      if (e.target && e.target.id === BTN_ID) { return; }
      pending = null;
      hideBtn();
    }, true);

    document.addEventListener('mouseup', function (e) {
      if (e.target && e.target.id === BTN_ID) { return; }
      setTimeout(updateSelection, 0);
    }, true);

    document.addEventListener('keyup', function () {
      setTimeout(updateSelection, 0);
    }, true);

    document.addEventListener('click', function (e) {
      var t = e.target;
      var el = t && t.nodeType === 1 ? t : (t ? t.parentNode : null);
      var m = el && el.closest ? el.closest('mark[data-hub]') : null;
      if (m) { post({ type: 'click', id: m.getAttribute('data-hub') }); }
    }, true);
  }

  init();
})();
"""#
}
