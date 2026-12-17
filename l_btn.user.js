// ==UserScript==
// @name         L ボタン
// @namespace    youtube-summary-viewer
// @version      0.3
// @description  m.youtube.com の動画の画面に、大きなボタン(⏮ 前・⏭ 次・早送り・速さ)を出す(T02 S27)
// @match        https://m.youtube.com/*
// @run-at       document-end
// @inject-into  page
// @noframes
// @updateURL    https://ochi1216.github.io/youtube-summary-viewer/l_btn.user.js
// @downloadURL  https://ochi1216.github.io/youtube-summary-viewer/l_btn.user.js
// ==/UserScript==
/* 公開するときに、この頭と l_bookmarklet_20261218.js をつないで l_btn.user.js にする:
   cat l_btn_userscript_header_20261218.txt l_bookmarklet_20261218.js > youtube-summary-viewer/l_btn.user.js
   版を上げたら @version も上げる(自動更新の判定に使われる見込み。未確認)。 */
window.__lbtnVia = 'Userscripts';
/* L ボタン(ブックマークレット)。T02 S27、2026-12-18。設計: youtube-manager/docs/PLAN_l_bookmarklet_20261218.md
   m.youtube.com の画面に、大きなボタン(⏭ 次・+60・+30・−10・速さ)を重ねる。
   - 外から読み込まない(CSP)。要素は createElement と textContent だけ(Trusted Types)。見た目は element.style。
   - 頼るのはページの動画(video)だけ。⏭ は終わりの直前まで送り、L の次は YouTube 自身に始めさせる。
   - もう一度タップすると、作り直す(二重に出ない)。
   公開: youtube-summary-viewer/l_btn.js(入れ方のページ l_btn_install.html が読み込んで javascript: の URL にする)。 */
(function () {
  var ID = 'lbtn-root';
  var VER = 'v0.3';
  var old = document.getElementById(ID);
  if (old) { old.remove(); }
  if (window.__lbtnTimer) { clearInterval(window.__lbtnTimer); window.__lbtnTimer = null; }
  if (window.__lbtnLayout) { window.removeEventListener('resize', window.__lbtnLayout); window.__lbtnLayout = null; }

  var state = window.__lbtnState || { rate: 1.0, log: [], lastV: '', lastAd: false, newAt: 0, startedLogged: true };
  window.__lbtnState = state;

  function now() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function vid() {
    var m = location.href.match(/[?&]v=([\w-]{6,})/);
    return m ? m[1] : '';
  }
  function isWatch() { return /^\/watch/.test(location.pathname); }
  function getVideo() {
    return document.querySelector('video.html5-main-video') || document.querySelector('video');
  }
  function isAd() {
    var p = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
    return !!(p && p.classList && p.classList.contains('ad-showing'));
  }
  function log(msg) {
    state.log.push(now() + ' ' + msg);
    if (state.log.length > 60) { state.log.shift(); }
    renderStatus(msg);
  }

  var root = document.createElement('div');
  root.id = ID;
  root.style.cssText = 'position:fixed;left:0;right:0;top:0;bottom:0;z-index:2147483646;pointer-events:none;' +
    'font-family:-apple-system,sans-serif;';

  /* ボタンの大きさは種類(S 小・M 中・L 大)と向きで決める(v0.2: 横持ちは低くして下の端へ寄せる) */
  var SIZES = {
    port: { S: [44, 36, 16], M: [72, 56, 18], L: [72, 88, 26], gap: 6, bottom: 90 },
    land: { S: [34, 30, 14], M: [64, 44, 16], L: [64, 60, 22], gap: 4, bottom: 8 }
  };
  var buttons = [];
  function btn(label, kind, fn) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.__kind = kind;
    b.style.cssText = 'pointer-events:auto;display:block;padding:0;' +
      'border:2px solid #e94560;border-radius:14px;background:rgba(26,26,46,0.72);color:#fff;' +
      'font-weight:bold;-webkit-tap-highlight-color:transparent;' +
      'touch-action:manipulation;-webkit-user-select:none;user-select:none;';
    buttons.push(b);
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      try { fn(b); } catch (err) { log('⚠️ ' + (err && err.message ? err.message : err)); }
    }, true);
    ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup'].forEach(function (t) {
      b.addEventListener(t, function (e) { e.stopPropagation(); }, false);
    });
    return b;
  }

  /* ページの YouTube プレーヤー(#movie_player)の操作を先に使う。無ければ video を直接動かす。
     (PC で、video を終わりの直前へ直接送ると読み込み中のまま止まった。12/18) */
  function player() {
    var p = document.getElementById('movie_player');
    return (p && typeof p.seekTo === 'function' && typeof p.getCurrentTime === 'function') ? p : null;
  }
  function curTime() { var p = player(); var v = getVideo(); return p ? p.getCurrentTime() : (v ? v.currentTime : 0); }
  function dur() { var p = player(); var v = getVideo(); var d = p ? p.getDuration() : (v ? v.duration : 0); return (isFinite(d) && d > 0) ? d : 0; }
  function seekTo(t) {
    var p = player();
    if (p) { p.seekTo(t, true); return; }
    var v = getVideo();
    if (v) { v.currentTime = t; }
  }

  function seek(sec) {
    if (!player() && !getVideo()) { log('⚠️ 動画が見つからない'); return; }
    if (isAd()) { log('📺 広告中は送れない'); return; }
    var from = curTime();
    var to = Math.max(0, from + sec);
    var d = dur();
    if (d && to > d - 2) { to = Math.max(0, d - 2); }
    seekTo(to);
    log((sec > 0 ? '⏩ +' : '⏪ ') + sec + '秒 ' + Math.round(from) + '→' + Math.round(to));
  }

  /* ⏭: 終わりの1秒前へ送り、L の次は YouTube に始めさせる(見た扱いになる)。
     8秒たっても同じ動画のままなら、再生リストの中にいるときだけ YouTube の「次へ」(nextVideo)を呼ぶ。 */
  function next() {
    if (!player() && !getVideo()) { log('⚠️ 動画が見つからない'); return; }
    if (isAd()) { log('📺 広告中は送れない'); return; }
    var d = dur();
    if (!d) { log('⚠️ 長さが分からない'); return; }
    var id = vid();
    seekTo(Math.max(0, d - 1));
    var p = player();
    if (p && typeof p.playVideo === 'function') { p.playVideo(); }
    else { var v = getVideo(); if (v && v.paused) { v.play().catch(function () {}); } }
    log('⏭ 終わりまで送った(' + id + ')');
    setTimeout(function () {
      if (vid() !== id) { return; }
      var pp = player();
      var inList = /[?&]list=/.test(location.href);
      if (pp && inList && typeof pp.nextVideo === 'function') {
        pp.nextVideo();
        log('⏭ 8秒たっても替わらないので、YouTube の「次へ」を呼んだ');
      } else {
        log('⏸ 8秒たっても次へ替わらない' + (inList ? '' : '(再生リストの外)'));
      }
    }, 8000);
  }

  /* ⏮: 再生リストの中のときだけ、YouTube の「前へ」(previousVideo)を呼ぶ。見た扱いにはしない。 */
  function prev() {
    var p = player();
    if (!/[?&]list=/.test(location.href)) { log('⏮ 再生リストの外なので戻れない'); return; }
    if (!p || typeof p.previousVideo !== 'function') { log('⚠️ 「前へ」が使えない'); return; }
    if (isAd()) { log('📺 広告中は戻れない'); return; }
    p.previousVideo();
    log('⏮ 前の動画へ(' + vid() + 'から)');
  }

  var RATES = [1.0, 1.5, 2.0];
  function applyRate() {
    var p = player();
    if (p && typeof p.setPlaybackRate === 'function') { p.setPlaybackRate(state.rate); }
    var v = getVideo();
    if (v && Math.abs(v.playbackRate - state.rate) > 0.01) { v.playbackRate = state.rate; }
  }
  function rateLabel() { return '速さ ' + state.rate.toFixed(1); }
  function cycleRate(b) {
    var i = RATES.indexOf(state.rate);
    state.rate = RATES[(i + 1) % RATES.length];
    applyRate();
    b.textContent = rateLabel();
    log('🐇 ' + rateLabel());
  }

  var right = document.createElement('div');
  right.appendChild(btn('+60', 'M', function () { seek(60); }));
  right.appendChild(btn('+30', 'M', function () { seek(30); }));
  right.appendChild(btn('⏭ 次', 'L', next));

  var left = document.createElement('div');
  var topRow = document.createElement('div');
  topRow.style.cssText = 'display:flex;pointer-events:none;';
  var closeB = btn('✕', 'S', function () {
    if (window.__lbtnTimer) { clearInterval(window.__lbtnTimer); window.__lbtnTimer = null; }
    window.removeEventListener('resize', layout);
    root.remove();
  });
  var copyB = btn('📋', 'S', function () {
    var text = 'L ボタン ' + VER + ' ' + navigator.userAgent + '\n' + state.log.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { log('📋 記録をコピーした'); },
        function () { log('⚠️ コピーできなかった'); });
    } else { log('⚠️ コピーできない'); }
  });
  topRow.appendChild(closeB);
  topRow.appendChild(copyB);
  left.appendChild(topRow);
  left.appendChild(btn(rateLabel(), 'M', cycleRate));
  left.appendChild(btn('−30', 'M', function () { seek(-30); }));
  left.appendChild(btn('−10', 'M', function () { seek(-10); }));
  left.appendChild(btn('⏮ 前', 'L', prev));

  var status = document.createElement('div');
  function renderStatus(msg) { status.textContent = msg; }

  /* 向きに合わせて並べ直す(縦: 下から90px上 / 横: 下の端) */
  function layout() {
    var land = window.innerWidth > window.innerHeight;
    var z = land ? SIZES.land : SIZES.port;
    var sb = 'env(safe-area-inset-bottom, 0px)';
    var bottom = 'calc(' + sb + ' + ' + z.bottom + 'px)';
    right.style.cssText = 'position:absolute;right:calc(env(safe-area-inset-right, 0px) + 6px);bottom:' + bottom + ';pointer-events:none;';
    left.style.cssText = 'position:absolute;left:calc(env(safe-area-inset-left, 0px) + 6px);bottom:' + bottom + ';pointer-events:none;';
    buttons.forEach(function (b) {
      var d = z[b.__kind];
      b.style.width = d[0] + 'px';
      b.style.height = d[1] + 'px';
      b.style.fontSize = d[2] + 'px';
      b.style.margin = z.gap + 'px 0';
    });
    closeB.style.marginRight = '6px';
    var colW = z.L[0] + 12;
    status.style.cssText = 'position:absolute;pointer-events:none;color:#fff;background:rgba(26,26,46,0.72);' +
      'border-radius:8px;padding:3px 8px;font-size:12px;line-height:1.4;white-space:nowrap;overflow:hidden;' +
      'text-overflow:ellipsis;' + (land
        ? 'left:calc(env(safe-area-inset-left, 0px) + ' + colW + 'px);right:calc(env(safe-area-inset-right, 0px) + ' + colW + 'px);bottom:' + bottom + ';'
        : 'left:6px;right:' + colW + 'px;bottom:calc(' + sb + ' + 60px);');
  }
  layout();
  window.addEventListener('resize', layout);
  window.__lbtnLayout = layout;

  root.appendChild(right);
  root.appendChild(left);
  root.appendChild(status);
  (document.body || document.documentElement).appendChild(root);

  /* 1秒ごとに見張る: 動画が替わったか・タップなしで始まったか・広告・速さの戻り */
  if (!state.lastV) { state.lastV = vid(); }
  window.__lbtnTimer = setInterval(function () {
    var v = getVideo();
    var id = vid();
    var ad = isAd();
    /* v0.3: 動画の画面(/watch)でだけ出す。プレーヤーの操作が使えるかが変わったら記録する */
    root.style.display = isWatch() ? '' : 'none';
    var pl = !!player();
    if (pl !== state.lastPl) {
      state.lastPl = pl;
      if (isWatch()) { log('🔧 プレーヤーの操作: ' + (pl ? '使える' : '使えない')); } else { state.lastPl = undefined; }
    }
    if (ad !== state.lastAd) {
      state.lastAd = ad;
      log(ad ? '📺 広告が出た(' + id + ')' : '✅ 広告が終わった');
    }
    if (id && id !== state.lastV) {
      state.lastV = id;
      state.newAt = Date.now();
      state.startedLogged = false;
      log('🔄 次の動画へ(' + id + ')');
    }
    if (v && !state.startedLogged && state.newAt) {
      var sec = Math.round((Date.now() - state.newAt) / 1000);
      if (!v.paused && v.currentTime > 0.5) {
        state.startedLogged = true;
        log('▶️ タップなしで始まった(' + sec + '秒)');
      } else if (sec >= 15) {
        state.startedLogged = true;
        log('⏸ 15秒たっても始まらない');
      }
    }
    if (v && !ad && Math.abs(v.playbackRate - state.rate) > 0.01) { applyRate(); }
  }, 1000);

  state.lastPl = undefined;
  root.style.display = isWatch() ? '' : 'none';
  log('✅ L ボタン ' + VER + ' を出した(' + (vid() || '動画なし') + '・' + (window.__lbtnVia || 'ブックマーク') + ')');
})();
