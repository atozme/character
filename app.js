/* 캐릭터 명단: 화면과 저장 순서 */
(function () {
  'use strict';
  var D = window.CH_DRIVE, CFG = window.CH_CONFIG, $ = function (s) { return document.querySelector(s); };
  var NAME = { name: '이름', birth: '생년', grade: '등급', job: '직업', nation: '국적', note: '비고', tag: '태그', legion: '군단', team: '조', dual: '복수국적' }, NONE = '미정';
  var SORTS = ['job', 'name', 'birth', 'grade', 'nation', 'legion', 'file'], CAT = ['grade', 'job', 'nation', 'birth', 'tag'];
  var X = load('ch_data5') || { cols: [], rows: [], head: 0 }, G = load('ch_grades') || CFG.GRADES.slice(), TS = load('ch_tags') || [], O = load('ch_org') || JSON.parse(JSON.stringify(CFG.ORG)), U = load('ch_ui2') || { s: 'job', d: 1 }, F = {}, Q = '', view = [], shown = 0, cw = [], busy = false, moving = null, tabNow = 1, stat = 'grade';
  if (SORTS.indexOf(U.s) < 0) U.s = 'job';
  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function E(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function nz(s) { return String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ''); }
  var tt; function toast(m) { var t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(function () { t.hidden = true; }, 3200); }
  function starName() { CH.stars([O.seats[0], O.legion, O.top]); } starName();
  function has(k) { return X.cols.some(function (c) { return c.k === k; }); }
  function label(k) { var c = X.cols.filter(function (x) { return x.k === k; })[0]; return c ? c.h : NAME[k] || k; }
  function say(e) {
    var m = e && e.message || String(e);
    if (m === 'OFFLINE') return '인터넷에 연결되지 않았습니다. 저장된 명단을 보여드립니다.';
    if (m === 'LOGIN_REQUIRED') return '원드라이브에 다시 연결해 주세요.';
    if (m === 'LOCKED') return '엑셀 파일이 다른 곳에서 열려 있습니다. 닫은 뒤 다시 저장해 주세요.';
    if (m === 'CHANGED' || m === 'MOVED') return '그 사이 엑셀 내용이 바뀌었습니다. 명단을 새로 읽었으니 확인하고 다시 해 주세요.';
    return m;
  }

  /* ── 원드라이브에서 읽고 쓰기 ── */
  /* B: 원드라이브에서 마지막으로 확인한 명단. W: 아직 안 올라간 바꿈들. X(화면) = B + W */
  var B = X, W = [], sent = null, mem = null, dirty = !!load('ch_sdirty'), rev = 0, known = false, gq = Promise.resolve(), timer = null, again = null, dropped = [], state = '';
  async function find() {
    var l = await D.folder(CFG.FOLDER), f = l.filter(function (x) { return x.key === CFG.FILE.normalize('NFC'); })[0];
    if (!f) throw new Error('원드라이브 「' + CFG.FOLDER + '」 폴더에 「' + CFG.FILE + '」 파일이 없습니다. 이름이 똑같은지 확인해 주세요.');
    return { id: f.id, eTag: f.eTag };
  }
  /* 아는 파일이면 폴더를 다시 훑지 않고 바로 확인. 이름이나 폴더가 달라졌으면 다시 찾음 */
  async function look() {
    if (B.id) {
      var m = null; try { m = await D.meta(B.id); } catch (e) { if (!e.status) throw e; }
      var pa = m && m.parentReference && m.parentReference.path; if (pa) { try { pa = decodeURIComponent(pa); } catch (e) { } }
      if (m && String(m.name || '').normalize('NFC') === CFG.FILE.normalize('NFC') && (!pa || pa.normalize('NFC').split(':').pop() === '/' + CFG.FOLDER.normalize('NFC'))) return { id: B.id, eTag: m.eTag, m: m };
    }
    return find();
  }
  async function bytes(f) { if (mem && mem.id === f.id && mem.e === f.eTag) return mem; var x = await D.read(f.id, f.m); mem = { id: f.id, e: x.eTag, buf: x.buf }; return mem; }
  function shape(b, id, e) { var r = CH.read(b); return { cols: r.cols, rows: r.rows, head: r.head, id: id, e: e }; }
  function sig(S) { var s = JSON.stringify([S.cols, S.rows]), h = 5381, g = 52711; for (var i = 0; i < s.length; i++) { h = Math.imul(h, 33) ^ s.charCodeAt(i); g = Math.imul(g, 31) + s.charCodeAt(i) | 0; } return s.length + ':' + h + ':' + g; }
  function base(S) {
    B = S; store('ch_data5', B); var v = B; W.forEach(function (c) { try { v = apply(v, c); } catch (e) { } });
    if (JSON.stringify([v.cols, v.rows]) === JSON.stringify([X.cols, X.rows])) { X = v; return; }
    var mv = moving; X = v; if (mv) moving = X.rows.filter(function (r) { return CH.eq(X.cols, r, mv); })[0] || null; if (!(tabNow === 3 && typing())) draw(true);
  }
  async function pull(force) {
    var f = await look(); if (!force && f.id === B.id && f.eTag === B.e) return false;
    var was = B.e, x = await bytes(f); base(shape(await CH.Book.open(x.buf, JSZip), x.id, x.e)); return x.e !== was;
  }

  /* 바꿈 하나를 명단에 적용. b 를 주면 엑셀에도 같은 일을 함. 화면과 엑셀이 늘 같은 규칙을 씀 */
  function apply(S, c, b) {
    var rows = S.rows.slice(), cols = S.cols.slice();
    (c.ens || []).forEach(function (k) { if (!cols.some(function (x) { return x.k === k; })) cols.push({ k: k, h: NAME[k] }); }); if (b && c.ens && c.ens.length) CH.ensure(b, c.ens);
    function at(o) { for (var i = 0, j = -1; i < rows.length; i++) if (CH.eq(cols, rows[i], o)) { if (rows[i].r === o.r) return i; if (j < 0) j = i; } if (j < 0) throw new Error('MOVED'); return j; }
    function neat(r) { var o = { r: r.r }; cols.forEach(function (x) { o[x.k] = CH.clean(x.k, r[x.k]); }); return o; }
    c.ops.forEach(function (p) {
      var i;
      if (p.t === 'edit') { i = at(p.o); if (b) CH.edit(b, rows[i], p.p); rows[i] = neat(mix(rows[i], p.p)); }
      else if (p.t === 'add') { if (b) CH.add(b, p.p); rows.push(neat(mix(p.p, { r: (rows.length ? rows[rows.length - 1].r : S.head) + 1 }))); }
      else if (p.t === 'del') { i = at(p.o); if (b) CH.del(b, rows[i]); var n = rows[i].r; rows.splice(i, 1); rows = rows.map(function (r) { return r.r > n ? mix(r, { r: r.r - 1 }) : r; }); }
      else if (p.t === 'rename') { if (b) CH.rename(b, p.k, p.from, p.to); rows = rows.map(function (r) { var v = CH.swap(p.k, r[p.k], p.from, p.to); if (v === null) return r; var q = {}; q[p.k] = v; return neat(mix(r, q)); }); }
    });
    if (c.sole) { var m = plan(rows).m; c.sole.forEach(function (s) { var l = m[key(s[0], s[1], s[2])]; if (!l || l.length !== 1) throw new Error('CHANGED'); }); }
    return { cols: cols, rows: rows, head: S.head, id: S.id, e: S.e };
  }

  /* 안 올라간 바꿈은 이 기기에 남겨 두고, 앱을 다시 열면 이어서 올림. 창마다 따로 둬서 두 번 올라가지 않게 함 */
  var TAB; try { TAB = sessionStorage.getItem('ch_tab'); if (!TAB) { TAB = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); sessionStorage.setItem('ch_tab', TAB); } } catch (e) { TAB = 'one'; }
  var QK = 'ch_q_' + TAB, kept = false;
  function keep() { if (!W.length) { try { localStorage.removeItem(QK); } catch (e) { } } else { store(QK, { at: Date.now(), l: W, s: sent }); kept = !!load(QK); } }
  function mine() { if (W.length && kept && !load(QK)) { W = []; sent = null; base(B); return false; } return true; }   // 다른 창이 이어받아 갔으면 손 뗌
  /* 다른 창이 살아 있는지 물어보고, 대답 없는 창의 것만 바로 이어받음 */
  var live = {}, bc = null; try { bc = new BroadcastChannel('ch_tabs'); bc.onmessage = function (e) { if (e.data === '?') bc.postMessage(TAB); else live['ch_q_' + e.data] = 1; }; } catch (e) { }
  function adopt() {
    var wait = false, ks = []; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^ch_q_/.test(k)) ks.push(k); } } catch (e) { }
    ks.sort(function (a, b) { return (load(a) || {}).at - (load(b) || {}).at; }).forEach(function (k) {
      if (k === QK && W.length) return; var q = load(k); if (!q || !q.l) return; if (k !== QK && (bc ? live[k] : Date.now() - q.at < 7000)) { wait = true; return; }
      if (W.length) { wait = true; return; }   // 하나씩 차례로
      W = q.l; sent = q.s || null; try { localStorage.removeItem(k); } catch (e) { } keep(); base(B);
    });
    if (wait) setTimeout(look4, 3000); if (W.length) kick(300);
  }
  function look4() { live = {}; if (!bc) return adopt(); try { bc.postMessage('?'); } catch (e) { } setTimeout(adopt, 250); }
  setInterval(function () { if (W.length && load(QK)) keep(); }, 2000);

  function chain(fn) { var p = gq.then(fn); gq = p.catch(function () { }); return p; }
  function kick(ms) { clearTimeout(timer); clearTimeout(again); timer = setTimeout(function () { chain(work).catch(function () { }); }, ms === undefined ? 500 : ms); mark(); }
  function mark(s) {
    if (s !== undefined) state = s; var e = $('#ss'), n = W.length, t = state === 'go' ? '저장 중…' : n || dirty ? (state === 'wait' ? '저장 대기' + (n ? ' ' + n + '건' : '') : '저장 중…') : state === 'ok' ? '저장됨' : '';
    e.textContent = t; e.className = state === 'wait' && (n || dirty) ? 'w' : ''; clearTimeout(mark.t); if (t === '저장됨') mark.t = setTimeout(function () { if (state === 'ok') mark(''); }, 2500);
  }
  /* 화면을 먼저 바꾸고 저장은 뒤에서 */
  function act(c) { if (!D.connected()) throw new Error('LOGIN_REQUIRED'); mine(); X = apply(X, c); W.push(c); keep(); draw(true); kick(); }
  async function work() {
    if (!D.connected() || !mine()) return mark(); var did = false;
    try {
      if (W.length || dirty) mark('go');
      for (var i = 0; W.length && i < 6; i++) { did = true; await flush(); }
      if (dirty) { did = true; await saveGrades(); }
      else if (known && fresh().length) { did = true; await pullGrades(); var l = fresh(); if (l.length) { var g = TS.filter(function (x) { return x.n === NEW; })[0]; if (!g) TS.push(g = { n: NEW, t: [] }); g.t = g.t.concat(l); touch(); await saveGrades(); if (tabNow === 3 && !typing()) setting(); } }
      mark(W.length || dirty ? 'go' : did ? 'ok' : state); if (W.length || dirty) kick(); if (did) bans();
    } catch (e) {
      mark('wait'); bans(e.message === 'LOGIN_REQUIRED' ? '' : (e.message === 'OFFLINE' ? '인터넷에 연결되면 저절로 저장합니다. 이 기기에 남겨 뒀습니다.' : e.message === 'LOCKED' ? '엑셀 파일이 다른 곳에서 열려 있어 기다리는 중입니다. 닫으면 저절로 저장합니다.' : '아직 저장하지 못했습니다. ' + say(e)));
      clearTimeout(again); if (e.message !== 'LOGIN_REQUIRED') again = setTimeout(function () { kick(0); }, 15000);
    }
  }
  /* 원본 확인 → 모인 바꿈을 한꺼번에 적용 → 다시 열어 확인 → 백업 → 그 사이 안 바뀌었으면 올리기 */
  async function flush() {
    var f = await look(), x = await bytes(f), book = await CH.Book.open(x.buf, JSZip), S = shape(book, x.id, x.e), list = W.slice(), bad, cur, b;
    if (sent) { if (sent.sig === sig(S)) { W.splice(0, sent.n); list = W.slice(); } sent = null; keep(); }   // 지난번에 올라갔는데 대답만 못 받은 경우
    function drop(c, e) { list = list.filter(function (y) { return y !== c; }); W = W.filter(function (y) { return y !== c; }); dropped.push((c.n || '바꾼 내용') + (/^(MOVED|CHANGED)$/.test(e.message) ? '' : ' (' + e.message + ')')); }
    do {
      bad = false; b = null; cur = S; b = book || await CH.Book.open(x.buf, JSZip); book = null;
      list.slice().every(function (c) { var nx; try { nx = apply(cur, c); } catch (e) { drop(c, e); return true; } try { apply(cur, c, b); } catch (e) { drop(c, e); bad = true; return false; } cur = nx; return true; });
    } while (bad);
    keep(); if (!list.length) { base(S); return; }
    var out = await b.save(), S2 = shape(await CH.Book.open(out, JSZip)), st = stamp();
    var r = await Promise.all([D.meta(x.id), D.writePath(CFG.BACKUP_FOLDER + '/' + st.slice(0, 8) + '/' + st + '_' + CFG.FILE, x.buf)]);
    if (r[0].eTag !== x.e) return;   // 그 사이 바뀜: 처음부터 다시
    if (!mine()) return; sent = { n: list.length, sig: sig(S2) }; keep();
    var m; try { m = await D.write(x.id, out, CFG.FILE); } catch (e) { if (e.message !== 'OFFLINE' && !e.unsure) { sent = null; keep(); } throw e; }
    W.splice(0, list.length); sent = null; keep(); S2.id = x.id; S2.e = m.eTag; mem = { id: x.id, e: m.eTag, buf: out }; base(S2);
  }

  /* 설정(등급 순서, 태그 목록) */
  function cleanTags(a) { return (Array.isArray(a) ? a : []).map(function (g) { return { n: String(g.n || '태그'), t: CH.tags((g.t || []).map(function (x) { return '#' + x; }).join('')) }; }); }
  async function pullGrades() {
    if (dirty) return false; var v = rev, was = JSON.stringify(O), j = await D.readJson(CFG.BACKUP_FOLDER + '/설정.json'); known = true; if (!j || v !== rev) return false;
    if (Array.isArray(j.grades)) { G = j.grades.map(String); store('ch_grades', G); } if (j.org && Array.isArray(j.org.seats) && j.org.seats.length === 7) { O = j.org; store('ch_org', O); }
    TS = cleanTags(j.tags); store('ch_tags', TS); PH = (Array.isArray(j.photos) ? j.photos : []).filter(function (p) { return p && p.id; }); store('ch_photos', PH); starName(); return was !== JSON.stringify(O);
  }
  var NEW = '새 태그';
  function fresh() { var k = {}; TS.forEach(function (g) { g.t.forEach(function (t) { k[t] = 1; }); }); var l = []; X.rows.forEach(function (r) { (r.tag || []).forEach(function (t) { if (!k[t]) { k[t] = 1; l.push(t); } }); }); return l; }
  function touch() { rev++; dirty = true; store('ch_sdirty', 1); store('ch_grades', G); store('ch_tags', TS); store('ch_org', O); store('ch_photos', PH); starName(); }
  async function saveGrades() { var v = rev; await D.writePath(CFG.BACKUP_FOLDER + '/설정.json', new TextEncoder().encode(JSON.stringify({ grades: G, tags: TS, org: O, photos: PH }, null, 1)), 'application/json'); if (v === rev) { dirty = false; try { localStorage.removeItem('ch_sdirty'); } catch (e) { } } }
  function stamp() { var d = new Date(), p = function (n) { return ('0' + n).slice(-2); }; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
  function typing() { var a = document.activeElement; return !!(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)); }

  /* ── 거르기와 정렬 ── */
  var col = new Intl.Collator('ko', { numeric: true });
  function year(r) { var m = String(r.birth || '').match(/\d{4}/); return m ? +m[0] : null; }
  function vals(r, k) { if (k === 'tag') return r.tag && r.tag.length ? r.tag : ['']; if (k === 'nation') { var n = CH.nations(r.nation); return n.length ? n : ['']; } if (k === 'dual') return [CH.nations(r.nation).length > 1 ? '복수국적' : '']; if (k === 'decade') { var y = year(r); return [y === null ? '' : Math.floor(y / 10) * 10 + '년대']; } return [r[k] || '']; }
  function gradeList() { var g = G.slice(); X.rows.forEach(function (r) { if (r.grade && g.indexOf(r.grade) < 0) g.push(r.grade); }); return g; }
  function match(r, skip) {
    for (var k in F) {
      if (k === skip || !F[k].length) continue; var v = vals(r, k);
      if (k === 'tag' ? !F[k].every(function (x) { return v.indexOf(x) >= 0; }) : !F[k].some(function (x) { return v.indexOf(x) >= 0; })) return false;
    }
    return true;
  }
  function finds(r, w) { var m = w.match(/^(\d+)(군단|조)$/); return m ? (m[2] === '군단' ? r.legion : r.team) === m[1] : hay(r).indexOf(w) >= 0; }   // 3군단으로 13군단이 나오지 않게
  /* 쉼표나 #로 나누면 모두 맞는 사람만. 한 덩어리 안에서는 띄어쓰기도 「모두」 */
  function hits(r, q) { return String(q || '').split(/[,，#]+/).every(function (c) { if (!c.trim()) return true; return finds(r, nz(c)) || c.split(/\s+/).map(nz).filter(Boolean).every(function (w) { return finds(r, w); }); }); }
  function hay(r) { return r._h || (Object.defineProperty(r, '_h', { value: nz(X.cols.map(function (c) { return cell(r, c.k); }).join('|')), configurable: true }), r._h); }
  function order(a, k, d) {
    if (k === 'file') { a.sort(function (x, y) { return (x.r - y.r) * d; }); return a; }
    var g = gradeList(), val = function (r, k) { return k === 'grade' ? (r.grade ? g.indexOf(r.grade) : null) : k === 'birth' ? year(r) : k === 'legion' ? line(r) : k === 'nation' ? CH.nations(r.nation)[0] || null : r[k] || null; };
    function line(r) { var s = seatOf(r); return !s ? null : s.why ? (s.g || 99) * 1000 + 999 : s.g * 1000 + s.t * 10 + s.p; }   // 군단 → 조 → 자리
    function by(x, y, k, d) { var p = val(x, k), q = val(y, k); if (p === null || q === null) return p === q ? 0 : p === null ? 1 : -1; return (typeof p === 'number' ? p - q : col.compare(p, q)) * d; }   // 빈칸은 늘 맨 뒤
    // 고른 칸이 같으면 기본 순서: 직업(앞 숫자) → 나이 많은 순 → 이름 가나다
    return a.sort(function (x, y) { return by(x, y, k, d) || by(x, y, 'job', 1) || by(x, y, 'birth', 1) || by(x, y, 'name', 1) || x.r - y.r; });
  }
  function count(k) {
    var n = {}, l; X.rows.forEach(function (r) { vals(r, k).forEach(function (v) { n[v] = (n[v] || 0) + 1; }); });
    if (k === 'grade') l = gradeList().filter(function (v) { return n[v]; }); else { l = Object.keys(n).filter(function (v) { return v !== ''; }); l.sort(k === 'birth' || k === 'decade' || k === 'legion' || k === 'job' ? col.compare : function (a, b) { return n[b] - n[a] || col.compare(a, b); }); }
    if (n['']) l.push(''); return l.map(function (v) { return [v, n[v]]; });
  }

  /* ── 명단 ── */
  function hl(s) {
    s = String(s || ''); var w = Q.split(/[\s,，#]+/).filter(Boolean); if (!w.length || !s) return E(s);
    var re = new RegExp('(' + w.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'ig'); return s.split(re).map(function (p, i) { return i % 2 ? '<mark>' + E(p) + '</mark>' : E(p); }).join('');
  }
  function show(v, k) { return v === '' ? (k === 'legion' ? '자리 없음' : NONE) : k === 'legion' && int(v) ? v + '군단' : k === 'team' && int(v) ? v + '조' : k === 'tag' ? '#' + v : v; }
  /* 칸 너비: 내용 길이에 맞추되 너무 길면 줄임 */
  function em(t) { var n = 0; t = String(t || ''); for (var i = 0; i < t.length; i++) n += t.charCodeAt(i) > 0x2e7f ? 1 : 0.58; return n; }
  function cell(r, k) { return k === 'tag' ? CH.tagText(r.tag || []) : (k === 'legion' || k === 'team') && r[k] ? show(r[k], k) : String(r[k] || '').replace(/\s*\n\s*/g, ' / '); }
  var pen = document.createElement('canvas').getContext('2d'), wkey = null, wfor = null;
  function widths() {
    var wide = matchMedia('(min-width: 700px)').matches, cs = getComputedStyle($('#tbl')), f = matchMedia('(min-width: 760px)').matches ? 14.5 : 13.5, k = wide + '|' + f; if (wkey === k && wfor === X.rows) return; wkey = k; wfor = X.rows;
    var cap = wide ? { note: 60, tag: 60 } : { name: 7.5, note: 24, tag: 34, nation: 12, job: 16 }, fam = cs.fontFamily;
    function len(t, b) { pen.font = (b ? '700 ' : '400 ') + f + 'px ' + fam; return pen.measureText(t).width; }
    cw = X.cols.map(function (c) { var m = 0, seen = {}; X.rows.forEach(function (r) { var t = cell(r, c.k); if (t && !seen[t]) { seen[t] = 1; m = Math.max(m, len(t, c.k === 'name')); } }); if (cap[c.k]) m = Math.min(m, cap[c.k] * f); return Math.ceil(Math.max(m, len(c.h + ' ↑', true))) + (c.k === 'birth' ? 25 : 20); });
    cw.no = Math.max(42, Math.ceil(String(Math.max(X.rows.length, 10)).length * f * 0.62 + 17));
  }
  function rowHtml(r, i) {
    return '<tr data-i="' + i + '" tabindex="0"><td class="c0">' + (i + 1) + '</td>' + X.cols.map(function (c) { return '<td class="' + ({ name: 'cn', tag: 'ct', birth: 'cb' }[c.k] || '') + '"' + (c.k === 'name' ? ' style="left:' + cw.no + 'px"' : '') + '>' + hl(cell(r, c.k)) + '</td>'; }).join('') + '</tr>';
  }
  function list(stay) {
    var oldShown = shown, oldTop = $('#tbl').scrollTop;
    view = order(X.rows.filter(function (r) { return match(r) && hits(r, Q); }), U.s, U.d); shown = 0;
    var tn = (F.tag || []).length, nf = Object.keys(F).reduce(function (n, k) { return n + F[k].length; }, 0) - tn;
    $('#cnt').textContent = view.length === X.rows.length ? view.length + '명' : view.length + '명 / 전체 ' + X.rows.length + '명';
    $('#fl').textContent = nf ? '조건 ' + nf : '조건'; $('#fl').classList.toggle('on', !!nf); $('#tf').textContent = tn ? '태그 ' + tn : '태그'; $('#tf').classList.toggle('on', !!tn); $('#qx').hidden = !Q;
    $('#so').innerHTML = SORTS.map(function (k) { return '<option value="' + k + '"' + (k === U.s ? ' selected' : '') + '>' + (k === 'file' ? '엑셀 순서' : k === 'job' ? '기본순' : k === 'legion' ? '군단순' : NAME[k] + '순') + '</option>'; }).join('');
    $('#dir').textContent = U.d > 0 ? '↑' : '↓'; $('#dir').setAttribute('aria-label', U.d > 0 ? '거꾸로 정렬하기' : '원래 방향으로 정렬하기');
    $('#act').innerHTML = Object.keys(F).map(function (k) { return F[k].map(function (v) { return '<button class="chip on" data-k="' + k + '" data-v="' + E(v) + '">' + E((v === '' ? NAME[k === 'decade' ? 'birth' : k] + ' ' : '') + show(v, k)) + ' ×</button>'; }).join(''); }).join('') + (nf + tn > 1 ? '<button class="chip" data-all="1">모두 풀기</button>' : '');
    var box = $('#tbl'), left = box.scrollLeft;
    if (!view.length) { box.innerHTML = '<div class="empty">' + (X.rows.length ? '맞는 캐릭터가 없습니다.' : D.connected() ? '명단이 비어 있습니다.\n위의 「+ 추가」로 첫 캐릭터를 넣어 보세요.' : '원드라이브에 연결하면 명단이 나옵니다.') + '</div>'; return; }
    widths(); var sum = cw.reduce(function (a, b) { return a + b; }, cw.no);
    box.innerHTML = '<table style="width:' + sum + 'px"><colgroup><col style="width:' + cw.no + 'px">' + cw.map(function (w, i) { return '<col style="width:' + w + 'px">'; }).join('') + '</colgroup><thead><tr><th class="c0"><span>순번</span></th>' + X.cols.map(function (c) {
      var on = U.s === c.k, can = SORTS.indexOf(c.k) >= 0; return '<th class="' + (c.k === 'name' ? 'cn' : '') + '"' + (c.k === 'name' ? ' style="left:' + cw.no + 'px"' : '') + (on ? ' aria-sort="' + (U.d > 0 ? 'ascending' : 'descending') + '"' : '') + '>' + (can ? '<button data-s="' + c.k + '"' + (on ? ' class="on"' : '') + '>' + E(c.h) + (on ? (U.d > 0 ? ' ↑' : ' ↓') : '') + '</button>' : '<span>' + E(c.h) + '</span>') + '</th>';
    }).join('') + '</tr></thead><tbody></tbody></table>';
    more(); if (stay === true) while (shown < oldShown && shown < view.length) more(); box.scrollLeft = left; box.scrollTop = stay === true ? oldTop : 0;
  }
  function more() { if (shown >= view.length) return; var to = Math.min(shown + 150, view.length), h = ''; for (var i = shown; i < to; i++) h += rowHtml(view[i], i); shown = to; $('#tbl tbody').insertAdjacentHTML('beforeend', h); }
  $('#tbl').addEventListener('scroll', function () { while (shown < view.length && this.scrollTop + this.clientHeight > this.scrollHeight - 1500) more(); }, { passive: true });
  addEventListener('resize', function () { if (tabNow === 4 && !$('#layer').innerHTML) legions(); if (tabNow === 1 && !$('#layer').innerHTML && document.activeElement !== $('#q')) list(); });
  function sortBy(k) { if (U.s === k) U.d = -U.d; else { U.s = k; U.d = 1; } store('ch_ui2', U); list(); }
  $('#so').onchange = function () { U.s = this.value; U.d = 1; store('ch_ui2', U); list(); }; $('#dir').onclick = function () { U.d = -U.d; store('ch_ui2', U); list(); };
  $('#q').oninput = function () { Q = this.value; list(); }; $('#q').onkeydown = function (e) { if (e.key === 'Enter') this.blur(); }; $('#qx').onclick = function () { Q = $('#q').value = ''; list(); $('#q').focus(); };
  $('#act').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.all) F = {}; else F[b.dataset.k] = F[b.dataset.k].filter(function (v) { return v !== b.dataset.v; }); list(); };
  $('#tbl').onclick = function (e) { var b = e.target.closest('[data-s]'); if (b) return sortBy(b.dataset.s); b = e.target.closest('tr[data-i]'); if (b) card(view[+b.dataset.i]); };
  $('#tbl').onkeydown = function (e) { if (e.key === 'Enter' && e.target.dataset.i) card(view[+e.target.dataset.i]); };
  function only(k, v) { F = {}; $('#layer2').innerHTML = ''; F[k] = [v]; Q = $('#q').value = ''; close(); tab(1); }

  /* ── 겹쳐 뜨는 창 ── */
  var onClose = null;
  function sheet(h, name, guard) { $('#toast').hidden = true; $('#layer').innerHTML = '<div class="dim"><div class="sheet" role="dialog" aria-modal="true" aria-label="' + E(name) + '">' + h + '</div></div>'; onClose = guard || null; document.body.style.overflow = 'hidden'; $('.dim').onclick = function (e) { if (e.target === this) close(true); }; return $('.sheet'); }
  function close(ask) { if (!$('#layer').innerHTML) return; if (ask && busy) return; if (ask && onClose && !onClose()) return; $('#layer').innerHTML = ''; onClose = null; document.body.style.overflow = ''; }
  document.addEventListener('keydown', function (e) { if (e.key !== 'Escape') return; if ($('#layer3').shut) return $('#layer3').shut(); if ($('#layer2').innerHTML) $('#layer2').innerHTML = ''; else close(true); });

  function card(r) {
    replan(); var sw = where(r), s = sheet('<h2>' + E(r.name) + '</h2>' + (sw ? '<p class="st">' + E(sw) + '</p>' : '') + '<div id="ph"></div><dl>' + X.cols.filter(function (c) { return c.k !== 'name'; }).map(function (c) {
      var v = c.k === 'tag' ? r.tag : r[c.k]; if (c.k === 'tag' && v.length) return '<dt>' + E(c.h) + '</dt><dd class="chips">' + v.map(function (t) { return '<button class="chip" data-t="' + E(t) + '">#' + E(t) + '</button>'; }).join('') + '</dd>';
      return '<dt>' + E(c.h) + '</dt><dd' + (v && v.length ? '>' + E(show(v, c.k)) : ' class="no">' + (c.k === 'grade' ? NONE : '비어 있음')) + '</dd>';
    }).join('') + '</dl><div class="foot"><p class="err"></p><button class="main" id="ed">수정</button><div class="act2"><button class="plain" id="sm">' + (sw ? '자리 옮기기' : '군단에 배치') + '</button><button class="plain" id="so2"' + (sw ? '' : ' disabled') + '>자리 비우기</button></div><div class="act2"><button class="plain red" id="rm">삭제</button><button class="plain" id="cl">닫기</button></div></div>', r.name);
    s.onclick = function (e) { var t = e.target.closest('[data-t]'); if (t) only('tag', t.dataset.t); }; album(r);
    $('#cl').onclick = function () { close(true); }; $('#ed').onclick = function () { if (!busy) form(r); };
    $('#sm').onclick = function () { if (busy) return; moving = r; var z = seatOf(r); $('#layer2').innerHTML = ''; close(); if (z && z.g) LG = z.g; tab(4); };
    $('#so2').onclick = function () { if (busy || !confirm('「' + r.name + '」을(를) 이 자리에서 뺄까요?\n캐릭터는 명단에 그대로 남습니다.')) return; run(s, { n: r.name, ops: [{ t: 'edit', o: r, p: out(r) }] }, '「' + r.name + '」 자리를 비웠습니다'); };
    $('#rm').onclick = function () { if (busy || !confirm('「' + r.name + '」을(를) 명단에서 지울까요?\n엑셀에서도 그 줄이 지워집니다.')) return; run(s, { n: r.name, ops: [{ t: 'del', o: r }] }, '「' + r.name + '」을(를) 지웠습니다'); };
  }
  function run(s, c, ok) { try { act(c); close(); toast(ok); return true; } catch (e) { s.querySelector('.err').textContent = say(e); if (e.message === 'LOGIN_REQUIRED') bans(); return false; } }

  /* ── 사진: 지정한 폴더들 아래에서 캐릭터 이름과 같은 폴더를 찾아 보여줌 (보기만 함) ── */
  var PH = load('ch_photos') || [], PX = load('ch_pix') || null, scan = null, shots = {};
  function fold(s) { return nz(s).replace(/[()\[\]_\-.]+/g, '_').replace(/^_+|_+$/g, ''); }
  function rootSig() { return PH.map(function (p) { return p.id; }).join(); }
  function isPic(f) { return f.file && (/^image\//.test(f.file.mimeType || '') || /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif|tiff?)$/i.test(f.name)); }
  /* 이름 폴더의 위치만 미리 찾아 둠. 이름이 맞는 폴더 안은 열어 볼 때 읽음 */
  function lookup(force) {
    if (scan || !PH.length || !D.connected()) return scan; if (!force && PX && PX.s === rootSig() && Date.now() - PX.at < 864e5) return null;
    var names = {}, out = [], seen = {}, n = 0, fail = 0, s = rootSig(), q = PH.map(function (p) { return { id: p.id, d: 0 }; }); X.rows.forEach(function (r) { names[fold(r.name)] = 1; });
    function hit(k) { return names[k] || k.split('_').some(function (_, i, a) { return i && names[a.slice(0, i).join('_')]; }); }
    async function one() {
      var x; while ((x = q.shift())) {
        if (seen[x.id] || n >= 6000) continue; seen[x.id] = 1; n++;
        try { (await D.kids(x.id)).forEach(function (f) { if (!f.folder) return; var k = fold(f.name); out.push([k, f.id, f.name]); if (!hit(k) && x.d < 7 && f.folder.childCount !== 0) q.push({ id: f.id, d: x.d + 1 }); }); }
        catch (e) { if (e.message === 'OFFLINE' || e.message === 'LOGIN_REQUIRED') throw e; fail++; }
      }
    }
    async function lane(live) { for (;;) { live.n++; try { await one(); } finally { live.n--; } if (!live.n && !q.length) return; if (!q.length) await new Promise(function (ok) { setTimeout(ok, 40); }); } }
    var live = { n: 0 };
    scan = Promise.all([1, 2, 3, 4, 5, 6].map(function () { return lane(live); })).then(function () { if (s !== rootSig()) return; PX = { at: Date.now(), s: s, f: out, bad: fail }; shots = {}; store('ch_pix', PX); }).finally(function () { scan = null; if (tabNow === 3 && !typing() && !$('#layer').innerHTML) setting(); if (s !== rootSig()) lookup(true); });
    scan.catch(function () { }); return scan;
  }
  function twins(r) { var k = fold(r.name); return X.rows.filter(function (x) { return fold(x.name) === k; }); }
  function dirs(r) {
    if (!PX) return { f: [], own: false }; var n = fold(r.name), y = year(r), job = fold(String(r.job || '').replace(/^\d+[\s.)_-]*/, '')), l = PX.f, b = fold(r.birth || '');
    var own = l.filter(function (x) { return x[0].indexOf(n + '_') === 0 && [y && String(y), b, job].indexOf(x[0].slice(n.length + 1)) >= 0 && x[0].length > n.length + 1; });
    return own.length ? { f: own, own: true } : { f: l.filter(function (x) { return x[0] === n; }), own: false };
  }
  function pics(ids) {   // 한 번 읽은 목록은 30분 동안 다시 안 읽음
    var k = ids.join(), c = shots[k]; if (c && Date.now() - c.at < 18e5) return c.p;
    var p = (async function () {
      var seen = {};
      async function walk(id, d, out) { if (seen[id]) return; seen[id] = 1; var l = await D.kids(id, true); l.sort(function (a, b) { return col.compare(a.name, b.name); }); l.filter(isPic).forEach(function (f) { var t = f.thumbnails && f.thumbnails[0] || {}; out.push({ n: f.name, s: (t.medium || t.large || t.small || {}).url || f['@microsoft.graph.downloadUrl'], l: (t.large || t.medium || {}).url || f['@microsoft.graph.downloadUrl'], o: f['@microsoft.graph.downloadUrl'] }); }); if (d < 4) for (var i = 0; i < l.length; i++) if (l[i].folder && l[i].folder.childCount !== 0) await walk(l[i].id, d + 1, out); return out; }
      var parts = await Promise.all(ids.map(async function (id) { return walk(id, 0, []); })); return [].concat.apply([], parts.map(function (x) { return x || []; })).filter(function (x) { return x.s; });
    })();
    shots[k] = { at: Date.now(), p: p }; p.catch(function () { delete shots[k]; }); return p;
  }
  function album(r) {
    var box = $('#ph'); if (!box || !PH.length) return; var live = function () { return $('#ph') === box; };
    function none(t) { if (live()) { box.innerHTML = '<p class="pn2">' + t + ' <button id="pa">다시 찾기</button></p>'; $('#pa').onclick = function () { box.innerHTML = '<p class="pn2">사진 폴더를 찾는 중…</p>'; again2(); }; } }
    function again2() { var s = lookup(true) || Promise.resolve(); s.then(show, function (e) { none(E(say(e))); }); }
    async function show() {
      if (!live()) return; var d = dirs(r), tw = twins(r).filter(function (x) { return !dirs(x).own; });
      if (!d.f.length) return none('「' + E(r.name) + '」 폴더가 없습니다.');
      box.innerHTML = '<div class="strip"><i></i><i></i><i></i><i></i></div>';
      try {
        var l = await pics(d.f.map(function (x) { return x[1]; })); if (!live()) return; if (!l.length) return none('폴더에 사진이 없습니다.');
        box.innerHTML = '<div class="strip">' + l.map(function (p, i) { return '<button data-pi="' + i + '" aria-label="사진 ' + (i + 1) + ' 크게 보기"><img loading="lazy" decoding="async" alt="" src="' + E(p.s) + '"></button>'; }).join('') + '</div><p class="pn2">사진 ' + l.length + '장' + (!d.own && tw.length > 1 ? ' · 이름이 같은 캐릭터가 ' + tw.length + '명 있습니다. 폴더 이름 뒤에 _생년이나 _직업을 붙이면 나뉩니다.' : '') + '</p>';
        box.querySelectorAll('img').forEach(function (m) { m.onerror = function () { m.parentNode.classList.add('x'); m.remove(); }; });
        box.onclick = function (e) { var b = e.target.closest('[data-pi]'); if (b) zoom(l, +b.dataset.pi, r.name); };
      } catch (e) { none(E(e.message === 'OFFLINE' ? '인터넷에 연결되지 않아 사진을 못 불러왔습니다.' : say(e))); }
    }
    if (PX && PX.s === rootSig()) show(); else { box.innerHTML = '<p class="pn2">사진 폴더를 처음 찾는 중입니다. 조금 걸릴 수 있습니다…</p>'; again2(); }
  }
  /* 크게 보기: 옆으로 넘김. 중간 크기를 먼저 보여주고, 멈춘 사진만 원본으로 바꿈 */
  function zoom(l, i, name) {
    var z = $('#layer3'), was = document.activeElement, now = -1, tm; z.innerHTML = '<div class="zm" role="dialog" aria-modal="true" aria-label="' + E(name) + ' 사진"><div class="zs">' + l.map(function () { return '<div></div>'; }).join('') + '</div><div class="zt"><span></span><button id="zx" aria-label="닫기">×</button></div><button class="zp" aria-label="앞 사진">‹</button><button class="zn" aria-label="다음 사진">›</button></div>';
    var s = z.querySelector('.zs'), c = s.children;
    function near(j) { if (j < 0 || j >= l.length || c[j].firstChild) return; var m = new Image(); m.alt = l[j].n; m.src = l[j].l; m.onerror = function () { if (l[j].o && m.src !== l[j].o) m.src = l[j].o; }; c[j].appendChild(m); }
    function full(j) { var m = c[j] && c[j].firstChild; if (!m || m.dataset.f || !l[j].o || l[j].o === l[j].l) return; m.dataset.f = 1; var b = new Image(); b.onload = function () { if (m.isConnected) m.src = b.src; }; b.src = l[j].o; }
    function at(j) { if (j === now) return; now = j; [j, j + 1, j - 1].forEach(near); z.querySelector('.zt span').textContent = (j + 1) + ' / ' + l.length; z.querySelector('.zp').hidden = j === 0; z.querySelector('.zn').hidden = j === l.length - 1; clearTimeout(tm); tm = setTimeout(function () { full(j); }, 350); }
    function go(j, soft) { s.scrollTo({ left: j * s.clientWidth, behavior: soft ? 'smooth' : 'auto' }); if (!soft) at(j); }
    s.addEventListener('scroll', function () { at(Math.max(0, Math.min(l.length - 1, Math.round(s.scrollLeft / s.clientWidth)))); }, { passive: true });
    function key2(e) { if (e.key === 'ArrowRight') go(Math.min(now + 1, l.length - 1), 1); else if (e.key === 'ArrowLeft') go(Math.max(now - 1, 0), 1); } function size() { s.scrollLeft = now * s.clientWidth; }
    z.shut = function () { clearTimeout(tm); z.innerHTML = ''; z.shut = null; removeEventListener('keydown', key2); removeEventListener('resize', size); if (was && was.focus) was.focus({ preventScroll: true }); };
    addEventListener('keydown', key2); addEventListener('resize', size); $('#zx').onclick = z.shut; z.querySelector('.zp').onclick = function () { go(now - 1, 1); }; z.querySelector('.zn').onclick = function () { go(now + 1, 1); }; s.onclick = function (e) { if (e.target.tagName !== 'IMG') z.shut(); }; go(i); $('#zx').focus();
  }
  /* 설정: 원드라이브를 둘러보며 폴더 고르기 */
  function chooser() {
    var path = [], s = sheet('<h2>사진 폴더 고르기</h2><p class="p" id="cp" style="padding:0 0 10px"></p><div id="cf" style="min-height:44vh"></div><div class="foot"><p class="err"></p><button class="main" id="co">이 폴더 지정</button><button class="plain" id="cl">닫기</button></div>', '사진 폴더 고르기'), turn = 0;
    async function d() {
      var t = ++turn, cur = path[path.length - 1]; s.querySelector('.err').textContent = ''; $('#co').disabled = !cur; $('#co').textContent = cur ? '「' + cur.n + '」 지정' : '폴더를 눌러 들어가세요'; $('#cp').textContent = '원드라이브' + path.map(function (x) { return ' › ' + x.n; }).join(''); $('#cf').innerHTML = '<div class="empty">읽는 중…</div>'; s.scrollTop = 0;
      try { var l = (await D.kids(cur ? cur.id : null)).filter(function (f) { return f.folder; }).sort(function (a, b) { return col.compare(a.name, b.name); }); if (t !== turn || !$('#cf')) return;
        $('#cf').innerHTML = (cur ? '<button class="pr" data-up="1"><b>‹ 위로</b></button>' : '') + (l.map(function (f, i) { return '<button class="pr" data-i="' + i + '"><b class="w">' + E(f.name) + '</b><span>›</span></button>'; }).join('') || '<div class="empty">안에 폴더가 없습니다.</div>');
        $('#cf').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.up) path.pop(); else path.push({ id: l[+b.dataset.i].id, n: l[+b.dataset.i].name }); d(); };
      } catch (e) { if (t === turn && $('#cf')) { $('#cf').innerHTML = path.length ? '<button class="pr" data-up="1"><b>‹ 위로</b></button>' : ''; $('#cf').onclick = function () { path.pop(); d(); }; s.querySelector('.err').textContent = say(e); } }
    }
    d(); $('#cl').onclick = function () { close(); }; $('#co').onclick = function () { var c = path[path.length - 1]; if (!c) return; if (PH.some(function (p) { return p.id === c.id; })) { s.querySelector('.err').textContent = '이미 지정한 폴더입니다.'; return; } PH.push({ id: c.id, n: path.map(function (x) { return x.n; }).join(' › ') }); close(); keepGrades(); lookup(true); setting(); toast('「' + c.n + '」에서 사진을 찾습니다'); };
  }
  function photoSet() {
    var ok = PX && PX.s === rootSig(), n = ok ? X.rows.filter(function (r) { return dirs(r).f.length; }).length : 0;
    return '<div class="h2">사진 폴더</div><p class="p">여기 지정한 원드라이브 폴더 아래에서 캐릭터 이름과 똑같은 폴더를 찾아, 상세정보에 그 안의 사진을 보여줍니다. 사진은 보기만 하고 바꾸지 않습니다.</p>' + (PH.length ? '<div class="card">' + PH.map(function (p, i) { return '<div class="gr"><b>' + E(p.n) + '</b><button class="x red" data-px="' + i + '">빼기</button></div>'; }).join('') + '</div><p class="p" style="padding-top:10px">' + (scan ? '이름 폴더를 찾는 중…' : ok ? '사진 폴더가 있는 캐릭터 ' + n + '명' + (PX.bad ? ' · 못 읽은 폴더 ' + PX.bad + '개' : '') : '아직 찾지 않았습니다.') + '</p>' : '') +
      '<div class="act2"><button class="pick" id="pf" style="margin:0">+ 폴더 지정</button>' + (PH.length ? '<button class="pick" id="pz" style="margin:0"' + (scan ? ' disabled' : '') + '>폴더 다시 찾기</button>' : '') + '</div>';
  }

  /* ── 태그 둘러보기: 미리 지정한 묶음 + 그 밖에 쓰고 있는 태그 ── */
  function tagGroups() {
    var g = TS.map(function (x) { return { n: x.n, t: x.t.slice() }; }), known = {}; g.forEach(function (x) { x.t.forEach(function (t) { known[t] = 1; }); });
    var rest = count('tag').map(function (x) { return x[0]; }).filter(function (t) { return t && !known[t]; }); if (rest.length) g.push({ n: TS.length ? '그 밖에 쓰고 있는 태그' : '쓰고 있는 태그', t: rest, rest: 1 }); return g;
  }
  function browse(o) {   // o: title, sel(), toggle(t), foot(), num(t), none, clear, add
    $('#toast').hidden = true; $('#layer2').innerHTML = '<div class="dim"><div class="sheet" role="dialog" aria-modal="true" aria-label="' + E(o.title) + '"><h2>' + E(o.title) + '</h2><p class="p" style="padding:0 0 10px">' + E(o.desc) + '</p><input class="in" id="bq" type="search" placeholder="태그 찾기" aria-label="태그 찾기" autocomplete="off" autocapitalize="off"><div id="bb" style="padding-top:14px;min-height:30vh"></div><div class="foot"><button class="main" id="bo"></button>' + (o.clear ? '<button class="plain" id="bc">태그 모두 풀기</button>' : '') + '</div></div></div>';
    var L = $('#layer2'), sh = L.querySelector('.sheet'), done = function () { L.innerHTML = ''; o.done(); };
    function d() {
      var top = sh.scrollTop, q = nz($('#bq').value.replace(/#/g, '')), sel = o.sel(), hit = 0, h = tagGroups().map(function (g) {
        var l = g.t.filter(function (t) { return !q || nz(t).indexOf(q) >= 0; }); if (!l.length) return ''; hit += l.length;
        return '<div class="fd"><div class="l">' + E(g.n) + '</div><div class="chips">' + l.map(function (t) { var on = sel.indexOf(t) >= 0, n = o.num(t); return '<button class="chip' + (on ? ' on' : !n && o.clear ? ' z' : '') + '" aria-pressed="' + on + '" data-t="' + E(t) + '">#' + E(t) + '<small>' + n + '</small></button>'; }).join('') + '</div></div>';
      }).join('');
      $('#bb').innerHTML = h || '<div class="empty">' + (q ? '그런 태그가 없습니다.' : '아직 태그가 없습니다. 「설정」에서 미리 지정할 수 있습니다.') + '</div>'; $('#bo').textContent = o.foot(); sh.scrollTop = top;
    }
    d(); $('#bq').oninput = d; $('#bb').onclick = function (e) { var b = e.target.closest('[data-t]'); if (b) { o.toggle(b.dataset.t); d(); } };
    $('#bo').onclick = done; if (o.clear) $('#bc').onclick = function () { o.clear(); d(); }; L.querySelector('.dim').onclick = function (e) { if (e.target === this) done(); };
  }
  function flip(a, t) { return a.indexOf(t) >= 0 ? a.filter(function (x) { return x !== t; }) : a.concat(t); }
  $('#tf').onclick = function () {
    document.body.style.overflow = 'hidden';
    browse({ title: '태그로 찾기', desc: '여러 개를 고르면 모두 가진 캐릭터만 나옵니다.', sel: function () { return F.tag || []; }, toggle: function (t) { F.tag = flip(F.tag || [], t); }, clear: function () { F.tag = []; },
      num: function (t) { return X.rows.filter(function (r) { return match(r) && (r.tag || []).indexOf(t) >= 0; }).length; }, foot: function () { return X.rows.filter(function (r) { return match(r); }).length + '명 보기'; }, done: function () { document.body.style.overflow = ''; list(); } });
  };

  /* ── 군단 편제: 군단 1~19 · 조 1~7 · 자리 7. 1조장이 군단장을, 1군단장이 전단장을 겸함 ── */
  var NG = CFG.LEGIONS || 19, NT = CFG.TEAMS || 7, LG = 0, seatMap = {}, lost = [];
  function seats() { return G.filter(function (x) { return O.seats.indexOf(x) >= 0; }); }   // 자리 이름은 설정의 등급 순서대로
  function int(v) { return /^\d+$/.test(v || '') ? +v : 0; }
  /* 엑셀에 적힌 군단·조·등급이 어느 자리인지. 자리가 없으면 null, 맞지 않으면 {why} */
  function seatOf(r) {
    var g = int(r.legion), t = int(r.team), p = seats().indexOf(r.grade), top = r.grade === O.top, boss = r.grade === O.legion;
    if (top) { g = r.legion ? g : 1; t = r.team ? t : 1; p = 0; } else if (boss) { t = r.team ? t : 1; p = 0; }
    if (!r.legion && !top) return r.team ? { why: '군단이 비어 있음' } : null;
    if (g < 1 || g > NG) return { why: '없는 군단: ' + r.legion };
    if (!r.team && !t) return { g: g, why: '조가 비어 있음' }; if (t < 1 || t > NT) return { g: g, why: '없는 조: ' + r.team };
    if (p < 0) return { g: g, why: r.grade ? '자리 이름이 아닌 등급: ' + r.grade : '등급이 비어 있음' };
    if (top && (g !== 1 || t !== 1)) return { g: g, why: O.top + '은 1군단 1조 자리입니다' }; if (boss && t !== 1) return { g: g, why: O.legion + '은 1조 자리입니다' };
    return { g: g, t: t, p: p };
  }
  function key(g, t, p) { return g + '-' + t + '-' + p; }
  function plan(rows) { var m = {}, bad = []; rows.forEach(function (r) { var s = seatOf(r); if (!s) return; if (s.why) return bad.push({ r: r, g: s.g || 0, why: s.why }); var k = key(s.g, s.t, s.p); (m[k] = m[k] || []).push(r); if (m[k].length > 1) bad.push({ r: r, g: s.g, why: seatName(s.g, s.t, s.p) + ' 자리에 두 명' }); }); return { m: m, bad: bad }; }
  function replan() { var x = plan(X.rows); seatMap = x.m; lost = x.bad; }
  function at(g, t, p) { return seatMap[key(g, t, p)] || []; }
  function rank(g, t, p) { return p === 0 && t === 1 ? (g === 1 ? O.top : O.legion) : seats()[p] || ''; }
  function seatName(g, t, p) { return g + '군단 ' + t + '조 ' + rank(g, t, p); }
  function where(r) { var s = seatOf(r); return !s ? '' : s.why ? s.why : seatName(s.g, s.t, s.p); }
  function placed(g) { var n = 0; for (var t = 1; t <= NT; t++) for (var p = 0; p < 7; p++) if (at(g, t, p).length) n++; return n; }
  function put(g, t, p) { return { legion: String(g), team: String(t), grade: rank(g, t, p) }; }
  function plain(gr) { return gr === O.top || gr === O.legion ? seats()[0] : gr; }
  function out(r) { return { legion: '', team: '', grade: r.grade === O.top ? O.legion : r.grade }; }   // 자리에서 빼면 군단·조만 비움
  function rung(r) { return r.grade === O.top || r.grade === O.legion ? 2 : r.grade === seats()[0] ? 1 : 0; }
  /* 군단장·조장으로 적어 둔 사람을 더 낮은 자리에 넣을 때 한 번 물어봄 */
  function lower(r, g, t, p) { var to = p === 0 ? (t === 1 ? 2 : 1) : 0; return seatOf(r) || rung(r) <= to || confirm('「' + r.name + '」은(는) ' + r.grade + '(으)로 적혀 있습니다. ' + seatName(g, t, p) + ' 자리에 넣을까요?'); }
  function mix(r, p) { var o = {}, k; for (k in r) o[k] = r[k]; for (k in p) o[k] = p[k]; return o; }
  var SEAT = ['legion', 'team', 'grade'];

  function mini(g) { var h = ''; for (var p = 0; p < 7; p++) for (var t = 1; t <= NT; t++) h += '<i' + (at(g, t, p).length ? ' class="f"' : '') + '></i>'; return '<span class="mini" aria-hidden="true">' + h + '</span>'; }
  function legions() {
    replan(); var all = 0, wide = matchMedia('(min-width: 700px)').matches, box = $('#lg0'), keep = box.scrollLeft, keepY = box.scrollTop; for (var i = 1; i <= NG; i++) all += placed(i);
    var h = '<button data-g="0" class="' + (LG ? '' : 'on') + '"><b>전체</b><small>' + all + '/' + NG * 49 + '</small></button>';
    for (i = 1; i <= NG; i++) { var b = at(i, 1, 0)[0]; h += '<button data-g="' + i + '" class="' + (LG === i ? 'on' : '') + '" aria-pressed="' + (LG === i) + '"><b>' + (wide ? i + '군단' : i) + '</b><small>' + (wide ? (b ? E(b.name) + ' · ' : '') + placed(i) : placed(i)) + '</small></button>'; }
    box.innerHTML = h; box.scrollLeft = keep; box.scrollTop = keepY;
    $('#mv').innerHTML = moving ? '<div class="ban go"><span><b>' + E(moving.name) + '</b> 옮길 자리를 누르세요' + (LG ? '' : '. 먼저 군단을 고르세요') + '</span><button id="mx">그만두기</button></div>' : '';
    if (!LG) return overview(all);
    /* 이름이 길면 글자를 줄이고 줄을 나눠 끝까지 보여줌 */
    var ww = innerWidth, room = ($('#lg1').clientWidth - (wide ? 48 : 40)) / NT - 5, base = ww >= 1000 ? 16 : wide ? 15 : 13;
    function fit(n) { var L = Math.max.apply(null, n.split(/\s+/).map(em)); return Math.max(wide ? 11 : 9.5, Math.min(base, Math.floor(room / (L * .98) * 2) / 2)); }
    var S = seats(), boss = at(LG, 1, 0)[0], bad = lost.filter(function (x) { return x.g === LG; });
    h = '<div class="lh"><button data-go="' + (LG > 1 ? LG - 1 : NG) + '" aria-label="앞 군단">‹</button><div><b>' + LG + '군단</b><span>' + rank(LG, 1, 0) + ' ' + (boss ? E(boss.name) : '비어 있음') + ' · ' + placed(LG) + '/49명</span></div><button data-go="' + (LG < NG ? LG + 1 : 1) + '" aria-label="다음 군단">›</button></div>';
    h += '<div class="gw"><table class="gt"><thead><tr><th class="rh"></th>'; for (var t = 1; t <= NT; t++) h += '<th>' + t + '조</th>'; h += '</tr></thead><tbody>';
    for (var p = 0; p < S.length; p++) {
      h += '<tr><th class="rh" scope="row">' + E(S[p]) + '</th>';
      for (t = 1; t <= NT; t++) {
        var l = at(LG, t, p), r = l[0], lead = p === 0 && t === 1, info = r ? [r.birth, String(r.job || '').replace(/^\d+[\s.)_-]*/, '')].filter(Boolean) : [];
        h += '<td><button data-seat="' + t + '-' + p + '" class="' + (r ? 'f' : 'e') + (lead ? ' lead' : '') + (r && moving && r.r === moving.r ? ' mv' : '') + (l.length > 1 ? ' dup' : '') + '" aria-label="' + E(seatName(LG, t, p) + ' ' + (r ? r.name : '비어 있음')) + '">' + (lead ? '<em>' + E(rank(LG, 1, 0)) + '</em>' : '') + (r ? '<b style="font-size:' + fit(r.name) + 'px">' + E(r.name) + '</b>' + (info.length ? '<small>' + info.map(E).join('<br>') + '</small>' : '') : '<s>+</s>') + '</button></td>';
      }
      h += '</tr>';
    }
    h += '</tbody></table></div>' + problems(bad); $('#lg1').innerHTML = h;
  }
  function problems(bad) { return bad.length ? '<div class="h2">자리를 확인해 주세요</div><p class="p">엑셀에 적힌 군단·조·등급이 편제와 맞지 않아 표에 넣지 못했습니다. 눌러서 고치세요.</p><div class="card">' + bad.map(function (x) { return '<button class="pr" data-bad="' + X.rows.indexOf(x.r) + '"><b>' + E(x.r.name) + '</b><span>' + E(x.why) + '</span></button>'; }).join('') + '</div>' : ''; }
  function overview(all) {
    var free = X.rows.filter(function (r) { return !seatOf(r); }), fb = free.filter(function (r) { return r.grade === O.legion; }).length, fc = free.filter(function (r) { return r.grade === seats()[0]; }).length;
    var h = '<div class="lh one"><div><b>1949전단</b><span>' + all + '명 배치 · 빈자리 ' + (NG * 49 - all) + ' · 자리 없는 캐릭터 ' + free.length + '명' + (fb || fc ? ' (' + [fb ? E(O.legion) + ' ' + fb : '', fc ? E(seats()[0]) + ' ' + fc : ''].filter(Boolean).join(' · ') + ')' : '') + '</span></div></div><div class="lgs">';
    for (var i = 1; i <= NG; i++) { var b = at(i, 1, 0)[0]; h += '<button data-go="' + i + '"><b>' + i + '군단</b><span>' + E(rank(i, 1, 0)) + ' ' + (b ? '<strong>' + E(b.name) + '</strong>' : '-') + '</span>' + mini(i) + '<small>' + placed(i) + '/49명</small></button>'; }
    $('#lg1').innerHTML = h + '</div>' + problems(lost.filter(function (x) { return !x.g; }));
  }
  function goLegion(n) { LG = n; legions(); $('#lg1').scrollTop = 0; scrollTo(0, 0); var b = $('#lg0 .on'); if (b) b.scrollIntoView({ block: 'nearest', inline: 'center' }); }
  $('#v4').onclick = function (e) {
    var b = e.target.closest('button'); if (!b || busy) return; var d = b.dataset;
    if (b.id === 'mx') { moving = null; return legions(); }
    if (d.g !== undefined) return goLegion(+d.g); if (d.go !== undefined) return goLegion(+d.go); if (d.bad !== undefined) return card(X.rows[+d.bad]);
    if (d.seat === undefined) return; if (!D.connected()) return toast('먼저 원드라이브에 연결해 주세요.');
    var s = d.seat.split('-'), t = +s[0], p = +s[1], l = at(LG, t, p); if (moving) return moveTo(LG, t, p, l); if (l.length) card(l[0]); else pick(LG, t, p);
  };
  var pickQ = '';
  /* 빈자리에 넣기: 자리 없는 캐릭터에서 고르거나 새로 만들기 */
  function pick(g, t, p) {
    var s = sheet('<h2>' + E(seatName(g, t, p)) + '</h2><p class="p" style="padding:0 0 10px">넣을 캐릭터를 누르세요.</p>' + qbox('pq', pickQ) + '<div id="pl"></div><div class="foot"><p class="err"></p><button class="main" id="nw">+ 새 캐릭터를 만들어 넣기</button><button class="plain" id="cl">닫기</button></div>', seatName(g, t, p)), l;
    function d() {
      pickQ = $('#pq').value; var q = pickQ.trim(), hit = function (r) { return hits(r, q); };
      l = order(X.rows.filter(function (r) { return !seatOf(r) && hit(r); }), 'job', 1); var free = l.length, want = rank(g, t, p) === O.top ? O.legion : rank(g, t, p), fit = l.filter(function (r) { return r.grade === want; }); l = fit.concat(l.filter(function (r) { return r.grade !== want; })); if (q.length) l = l.concat(order(X.rows.filter(function (r) { return seatOf(r) && hit(r); }), 'legion', 1)); l = l.slice(0, 80);
      $('#pl').innerHTML = '<div class="l pn">' + (q.length ? '찾은 캐릭터' : '자리 없는 캐릭터 ' + free + '명' + (fit.length ? ' · ' + E(want) + ' ' + fit.length + '명 먼저' : '')) + '</div>' + (l.length ? l.map(function (r, i) { var w = where(r); return '<button class="pr' + (!w && r.grade === want ? ' fit' : '') + '" data-i="' + i + '"><b>' + E(r.name) + '</b><span>' + E([r.birth, r.job, r.grade && !w ? r.grade : ''].filter(Boolean).join(' · ')) + (w ? ' <u>지금 ' + E(w) + '</u>' : '') + '</span></button>'; }).join('') : '<div class="empty">' + (q.length ? '맞는 캐릭터가 없습니다.' : '모두 자리가 있습니다.') + '</div>');
    }
    d(); wireq('pq', d); $('#cl').onclick = function () { close(true); }; $('#nw').onclick = function () { if (!busy) form(null, put(g, t, p)); };
    $('#pl').onclick = function (e) {
      var b = e.target.closest('[data-i]'); if (!b || busy) return; var r = l[+b.dataset.i], w = where(r); if (!lower(r, g, t, p)) return; if (w && !confirm('「' + r.name + '」은(는) 지금 ' + w + '입니다. ' + seatName(g, t, p) + ' 자리로 옮길까요?')) return;
      run(s, { n: r.name, ens: SEAT, ops: [{ t: 'edit', o: r, p: put(g, t, p) }], sole: [[g, t, p]] }, '「' + r.name + '」 ' + seatName(g, t, p));
    };
  }
  /* 자리 옮기기. 사람이 있는 자리를 누르면 서로 바꿈 */
  function moveTo(g, t, p, l) {
    var r = moving, s = seatOf(r), o = l[0]; if (o && o.r === r.r) { moving = null; return legions(); }
    if (l.length > 1) return toast('두 명이 들어 있는 자리입니다. 먼저 한 명을 빼 주세요.');
    var swap = o && s && !s.why; if (!lower(r, g, t, p)) return; if (o && !confirm(swap ? '「' + r.name + '」과(와) 「' + o.name + '」의 자리를 서로 바꿀까요?' : '「' + o.name + '」을(를) 빼고 「' + r.name + '」을(를) 넣을까요?\n' + o.name + '은(는) 자리 없는 캐릭터가 됩니다.')) return;
    var ops = [{ t: 'edit', o: r, p: put(g, t, p) }]; if (o) ops.push({ t: 'edit', o: o, p: swap ? put(s.g, s.t, s.p) : out(o) }); moving = null;
    try { act({ n: r.name, ens: SEAT, ops: ops, sole: swap ? [[g, t, p], [s.g, s.t, s.p]] : [[g, t, p]] }); toast(swap ? '자리를 바꿨습니다' : '「' + r.name + '」 ' + seatName(g, t, p)); }
    catch (e) { toast(say(e)); if (e.message === 'LOGIN_REQUIRED') bans(); } legions();
  }

  /* ── 추가와 수정 ── */
  function form(old, seat) {
    var v = old ? JSON.parse(JSON.stringify(old)) : mix({ tag: [] }, seat || {}), cols = X.cols.length ? X.cols.slice() : ['name', 'birth', 'job', 'nation', 'grade', 'note', 'tag'].map(function (k) { return { k: k, h: NAME[k] }; }), first;
    cols = cols.filter(function (c) { return c.k !== 'legion' && c.k !== 'team' && c.k !== 'grade'; }); cols.splice(Math.min(cols.length, 4), 0, { k: 'grade', h: label('grade') }); replan(); v.tag = v.tag || []; var nat = CH.nations(v.nation);
    function sel(k, n, u) { var h = '<option value="">없음</option>', ok = !v[k]; for (var i = 1; i <= n; i++) { if (String(i) === v[k]) ok = true; h += '<option value="' + i + '">' + i + u + '</option>'; } if (!ok) h += '<option value="' + E(v[k]) + '">' + E(v[k]) + '</option>'; return '<select class="in" id="f_' + k + '">' + h + '</select>'; }
    var fld = function (c) {
      var id = 'f_' + c.k, l = '<label for="' + id + '">' + E(c.h) + '</label>';
      if (c.k === 'grade') return '<div class="fd two"><div><label for="f_legion">군단</label>' + sel('legion', NG, '군단') + '</div><div><label for="f_team">조</label>' + sel('team', NT, '조') + '</div></div><div class="fd"><div class="l">' + E(c.h) + '</div><div class="chips" id="gr"></div><p class="hint" id="sh"></p></div>';
      if (c.k === 'tag') return '<div class="fd">' + l + '<div class="chips" id="tg" style="margin:0 0 8px"></div><input class="in" id="' + id + '" placeholder="태그를 적고 엔터" autocomplete="off" autocapitalize="off" enterkeyhint="done"><div class="chips" data-g="tag"></div><button class="pick" id="tb">태그 둘러보고 고르기</button></div>';
      if (c.k === 'note') return '<div class="fd">' + l + '<textarea class="in" id="' + id + '">' + E(v.note) + '</textarea></div>';
      if (c.k === 'nation') return '<div class="fd">' + l + '<div class="chips" id="nt" style="margin:0 0 8px"></div><input class="in" id="' + id + '" placeholder="국적을 적고 엔터 (여러 개 가능)" autocomplete="off" autocorrect="off" enterkeyhint="done"><div class="chips" data-g="nation"></div></div>';
      return '<div class="fd">' + l + '<input class="in" id="' + id + '" value="' + E(v[c.k]) + '" autocomplete="off" autocorrect="off"' + (c.k === 'birth' ? ' inputmode="numeric" placeholder="예: 1991"' : '') + '>' + (c.k === 'job' ? '<div class="chips" data-g="job"></div>' : '') + '</div>';
    };
    var s = sheet('<h2>' + (old ? '수정' : '새 캐릭터') + '</h2>' + cols.map(fld).join('') + '<div class="foot"><p class="err"></p><button class="main" id="sv">저장</button><button class="plain" id="cl">취소</button></div>', old ? '수정' : '새 캐릭터', function () { return JSON.stringify(collect()) === first || confirm('적은 내용을 버릴까요?'); });
    /* 1조 조장이면 군단장, 1군단이면 전단장으로 맞춤 */
    function rankFix(by) {
      var lead = v.grade === O.top || v.grade === O.legion;
      if (by === 'legion' && lead && (!v.team || v.team === '1')) { v.team = v.legion ? '1' : ''; v.grade = O.legion; } else if (by !== 'grade') v.grade = plain(v.grade || ''); else if (v.grade === O.top) { v.legion = '1'; v.team = '1'; } else if (v.grade === O.legion) v.team = v.legion ? '1' : '';
      if (v.team === '1' && int(v.legion) && plain(v.grade || '') === seats()[0]) v.grade = rank(+v.legion, 1, 0);
      grades();
    }
    function taken() { var z = seatOf(v); return z && !z.why ? at(z.g, z.t, z.p).filter(function (r) { return !old || r.r !== old.r; }) : []; }
    function hint() { var z = seatOf(v), o = taken(); $('#f_legion').value = v.legion || ''; $('#f_team').value = v.team || ''; $('#sh').textContent = !z ? '군단·조·등급을 고르면 자리가 정해집니다.' : z.why ? z.why : seatName(z.g, z.t, z.p) + (o.length ? ' — 지금 「' + o[0].name + '」이(가) 있습니다' : ' — 넣을 수 있습니다') + (z.t === 1 && z.p === 0 ? (z.g === 1 ? ' (1조장·군단장 겸임)' : ' (1조장 겸임)') : ''); }
    function grades() { hint(); var e = $('#gr'); if (e) e.innerHTML = [''].concat(gradeList()).map(function (g) { return '<button class="chip' + ((v.grade || '') === g ? ' on' : '') + '" data-gr="' + E(g) + '" aria-pressed="' + ((v.grade || '') === g) + '">' + E(g || NONE) + '</button>'; }).join(''); }
    function tagsNow() { var e = $('#tg'); if (e) { e.innerHTML = v.tag.map(function (t) { return '<button class="chip on" data-rm="' + E(t) + '" aria-label="' + E(t) + ' 빼기">#' + E(t) + ' ×</button>'; }).join(''); e.hidden = !v.tag.length; } }
    function natNow() { var e = $('#nt'); if (e) { e.innerHTML = nat.map(function (t) { return '<button class="chip on" data-nx="' + E(t) + '" aria-label="' + E(t) + ' 빼기">' + E(t) + ' ×</button>'; }).join('') + (nat.length > 1 ? '<span class="hint" style="padding:8px 0 0">맨 앞이 정렬 기준입니다</span>' : ''); e.hidden = !nat.length; } }
    function addNat(t) { nat = CH.nations(nat.concat(CH.nations(t)).join(',')); natNow(); hints('nation'); }
    function hints(k) {
      var e = s.querySelector('[data-g="' + k + '"]'), i = $('#f_' + k); if (!e) return; var q = nz(i.value.replace(/#/g, '')), all = count(k).map(function (x) { return x[0]; }).filter(function (x) { return x && (k !== 'tag' || v.tag.indexOf(x) < 0) && (k !== 'nation' || nat.indexOf(x) < 0); });
      if (q) all = all.filter(function (x) { return nz(x).indexOf(q) >= 0 && nz(x) !== q; }); if (k === 'tag' && !q) all = []; else if (k === 'tag') { TS.forEach(function (g) { g.t.forEach(function (t) { if (nz(t).indexOf(q) >= 0 && nz(t) !== q && all.indexOf(t) < 0 && v.tag.indexOf(t) < 0) all.push(t); }); }); } e.innerHTML = all.slice(0, k === 'tag' ? 10 : k === 'job' ? 40 : 8).map(function (x) { return '<button class="chip" data-p="' + E(x) + '">' + E(show(x, k)) + '</button>'; }).join('');
    }
    function addTag(t) { CH.tags('#' + t.replace(/[,#]+/g, '#')).forEach(function (x) { if (v.tag.indexOf(x) < 0) v.tag.push(x); }); tagsNow(); hints('tag'); }
    function collect() { var o = {}; cols.forEach(function (c) { if (c.k === 'grade') { o.grade = v.grade || ''; o.legion = v.legion || ''; o.team = v.team || ''; } else if (c.k === 'tag') { o.tag = v.tag.slice(); CH.tags(($('#f_tag').value.trim() ? '#' : '') + $('#f_tag').value.replace(/[,#]+/g, '#').trim()).forEach(function (x) { if (o.tag.indexOf(x) < 0) o.tag.push(x); }); } else if (c.k === 'nation') o.nation = CH.nations(nat.concat($('#f_nation').value).join(',')).join(', '); else o[c.k] = $('#f_' + c.k).value.trim(); }); return o; }
    grades(); tagsNow(); natNow(); ['job', 'nation', 'tag'].forEach(hints); first = JSON.stringify(collect());
    s.addEventListener('input', function (e) { var k = e.target.id.slice(2); if (['job', 'nation', 'tag'].indexOf(k) >= 0) hints(k); });
    s.addEventListener('keydown', function (e) { if (e.isComposing || e.keyCode === 229) return; if (e.target.id === 'f_tag' && (e.key === 'Enter' || e.key === ',')) { e.preventDefault(); if (e.target.value.trim()) { var t = e.target.value; e.target.value = ''; addTag(t); } } else if (e.target.id === 'f_nation' && (e.key === 'Enter' || e.key === ',')) { e.preventDefault(); var w = e.target.value; e.target.value = ''; addNat(w); } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur(); });
    s.addEventListener('paste', function (e) { if (e.target.id !== 'f_tag') return; var t = lines(e); if (t) addTag('#' + t); });
    s.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || busy) return;
      if (b.dataset.gr !== undefined) { v.grade = b.dataset.gr; rankFix('grade'); }
      else if (b.dataset.nx !== undefined) { nat = nat.filter(function (t) { return t !== b.dataset.nx; }); natNow(); hints('nation'); }
      else if (b.dataset.rm !== undefined) { v.tag = v.tag.filter(function (t) { return t !== b.dataset.rm; }); tagsNow(); hints('tag'); }
      else if (b.dataset.p !== undefined) { var k = b.parentNode.dataset.g, i = $('#f_' + k); if (k === 'tag') { i.value = ''; addTag('#' + b.dataset.p); } else if (k === 'nation') { i.value = ''; addNat(b.dataset.p); } else { i.value = b.dataset.p; hints(k); } }
    });
    ['legion', 'team'].forEach(function (k) { $('#f_' + k).onchange = function () { v[k] = this.value; rankFix(k); }; });
    if ($('#tb')) $('#tb').onclick = function () { document.activeElement.blur(); browse({ title: '태그 고르기', desc: '눌러서 넣고, 다시 누르면 빠집니다.', sel: function () { return v.tag; }, toggle: function (t) { v.tag = flip(v.tag, t); }, num: function (t) { return X.rows.filter(function (r) { return (r.tag || []).indexOf(t) >= 0; }).length; }, foot: function () { return v.tag.length ? v.tag.length + '개 고름 · 완료' : '완료'; }, done: function () { tagsNow(); hints('tag'); } }); };
    $('#cl').onclick = function () { close(true); };
    $('#sv').onclick = function () {
      var o = collect(); if (!o.name) { s.querySelector('.err').textContent = '이름을 적어 주세요.'; $('#f_name').focus(); return; }
      if (old && JSON.stringify(o) === first) return close();
      if ((!old || old.name !== o.name) && X.rows.some(function (r) { return r.name === o.name; }) && !confirm('「' + o.name + '」이(가) 이미 명단에 있습니다. 그래도 저장할까요?')) return;
      var z = seatOf(o), oc = z && !z.why ? taken() : [], chg = !old || old.legion !== o.legion || old.team !== o.team || old.grade !== o.grade; if (!chg) oc = [];
      if (oc.length && !confirm(seatName(z.g, z.t, z.p) + '에 「' + oc.map(function (r) { return r.name; }).join('」, 「') + '」이(가) 있습니다.\n빼고 「' + o.name + '」을(를) 넣을까요? 빠진 캐릭터는 명단에 그대로 남습니다.')) return;
      var ops = oc.map(function (r) { return { t: 'edit', o: r, p: out(r) }; }); ops.push(old ? { t: 'edit', o: old, p: o } : { t: 'add', p: o });
      run(s, { n: o.name, ens: o.legion || o.team ? SEAT : o.grade ? ['grade'] : [], ops: ops, sole: chg && z && !z.why ? [[z.g, z.t, z.p]] : null }, '「' + o.name + (old ? '」 고쳤습니다' : '」 추가했습니다'));
    };
    if (!old && matchMedia('(min-width: 760px)').matches) $('#f_name').focus();
  }
  $('#add').onclick = function () { form(null, tabNow === 4 && LG ? { legion: String(LG) } : null); };

  /* ── 조건 고르기 ── */
  $('#fl').onclick = function () {
    var ks = ['job', 'legion', 'grade', 'nation', 'decade', 'birth'], s = sheet('<h2>조건으로 모아보기</h2><div id="fb"></div><div class="foot"><button class="main" id="ok"></button><button class="plain" id="cl">조건 모두 풀기</button></div>', '조건', function () { list(); return true; });
    function d() {
      var top = s.scrollTop;
      $('#fb').innerHTML = ks.map(function (k) { var l = count(k); if (!l.length || !has(k === 'decade' ? 'birth' : k)) return ''; return '<div class="fd"><div class="l">' + (k === 'decade' ? '생년 (10년 단위)' : E(label(k))) + '</div><div class="chips">' + l.map(function (x) { var on = (F[k] || []).indexOf(x[0]) >= 0; return '<button class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-k="' + k + '" data-v="' + E(x[0]) + '">' + E(show(x[0], k)) + '<small>' + x[1] + '</small></button>'; }).join('') + '</div></div>'; }).join('');
      $('#ok').textContent = X.rows.filter(function (r) { return match(r); }).length + '명 보기'; s.scrollTop = top;
    }
    d(); $('#fb').onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; var k = b.dataset.k, a = F[k] || [], i = a.indexOf(b.dataset.v); if (i < 0) a = a.concat(b.dataset.v); else a = a.filter(function (x) { return x !== b.dataset.v; }); F[k] = a; d(); };
    $('#ok').onclick = function () { close(); list(); }; $('#cl').onclick = function () { F = F.tag ? { tag: F.tag } : {}; d(); };
  };

  /* ── 모아보기와 통계 ── */
  function stats() {
    var l = count(stat), n = X.rows.length, mx = Math.max.apply(null, [1].concat(l.map(function (x) { return x[1]; }))), kinds = l.filter(function (x) { return x[0] !== ''; }).length;
    var h = '<div class="seg">' + CAT.map(function (k) { return '<button data-c="' + k + '"' + (k === stat ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + NAME[k] + '</button>'; }).join('') + '</div>';
    if (stat === 'birth') { var dc = count('decade'); h += '<div class="chips" style="margin-bottom:12px">' + dc.map(function (x) { return '<button class="chip" data-k="decade" data-v="' + E(x[0]) + '">' + E(show(x[0])) + '<small>' + x[1] + '</small></button>'; }).join('') + '</div>'; }
    var du = stat === 'nation' ? X.rows.filter(function (r) { return CH.nations(r.nation).length > 1; }).length : 0; if (du) h += '<div class="chips" style="margin-bottom:12px"><button class="chip" data-k="dual" data-v="복수국적">복수국적<small>' + du + '</small></button></div>';
    h += '<p class="sum">전체 ' + n + '명 · ' + NAME[stat] + ' ' + kinds + '가지. 누르면 해당 캐릭터만 모아 봅니다.' + (du ? ' 복수국적은 나라마다 한 명씩 셉니다.' : '') + '</p>';
    $('#v2').innerHTML = h + '<div class="card">' + (l.length ? l.map(function (x) { return '<div class="sr"><button class="go" data-k="' + stat + '" data-v="' + E(x[0]) + '"><b>' + E(show(x[0], stat)) + '</b><em>' + x[1] + '명 · ' + (n ? Math.round(x[1] / n * 100) : 0) + '%</em><u><i style="width:' + x[1] / mx * 100 + '%"></i></u></button>' + (x[0] !== '' && stat !== 'birth' ? '<button class="ed" data-r="' + E(x[0]) + '" aria-label="' + E(x[0]) + ' 이름 바꾸기">바꾸기</button>' : '<span class="ed' + (stat === 'birth' ? ' w' : '') + '"></span>') + '</div>'; }).join('') : '<div class="empty">아직 보여드릴 내용이 없습니다.</div>') + '</div>';
  }
  $('#v2').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.c) { stat = b.dataset.c; stats(); } else if (b.dataset.r !== undefined) ren(stat, b.dataset.r); else only(b.dataset.k, b.dataset.v); };
  function orgAll() { return [O.top, O.legion].concat(O.seats); }
  /* 같은 값을 한꺼번에 바꾸기 */
  function ren(k, from) {
    var n = X.rows.filter(function (r) { return vals(r, k).indexOf(from) >= 0; }).length;
    var s = sheet('<h2>' + NAME[k] + ' 이름 바꾸기</h2><p class="p" style="padding:0 0 12px">' + (n ? '「' + E(show(from, k)) + '」인 ' + n + '명이 한꺼번에 바뀝니다. 이미 있는 이름을 적으면 하나로 합쳐집니다.' : '아직 이 ' + NAME[k] + '인 캐릭터는 없습니다.') + '</p><div class="fd"><input class="in" id="rn" value="' + E(from) + '" aria-label="새 이름" autocomplete="off"></div><div class="foot"><p class="err"></p><button class="main" id="sv">바꾸기</button><button class="plain" id="cl">취소</button></div>', '이름 바꾸기');
    $('#cl').onclick = function () { close(true); };
    $('#sv').onclick = function () {
      var to = $('#rn').value.trim(); if (k === 'tag') to = CH.tags(to ? '#' + to.replace(/#/g, '') : '')[0] || ''; if (!to) { s.querySelector('.err').textContent = '새 이름을 적어 주세요.'; return; } if (to === from) return close();
      if (k === 'grade' && orgAll().indexOf(from) >= 0 && orgAll().indexOf(to) >= 0) { s.querySelector('.err').textContent = '둘 다 군단 편제에 쓰는 이름이라 합칠 수 없습니다.'; return; }
      if (n && count(k).some(function (x) { return x[0] === to; }) && !confirm('「' + to + '」이(가) 이미 있습니다. 하나로 합칠까요?')) return;
      if (k === 'grade' && W.length) { s.querySelector('.err').textContent = '앞의 저장이 끝난 뒤 다시 눌러 주세요.'; return; }
      if (n && !run(s, { n: '「' + from + '」 이름 바꾸기', ops: [{ t: 'rename', k: k, from: from, to: to }] }, n + '명을 「' + show(to, k) + '」(으)로 바꿨습니다')) return; if (!n) close();
      if (k === 'tag' && TS.some(function (g) { return g.t.indexOf(from) >= 0; })) { TS.forEach(function (g) { g.t = g.t.map(function (t) { return t === from ? to : t; }).filter(function (t, i, a) { return a.indexOf(t) === i; }); }); keepGrades(); }
      if (k === 'grade') { if (O.top === from) O.top = to; if (O.legion === from) O.legion = to; O.seats = O.seats.map(function (x) { return x === from ? to : x; }); var i = G.indexOf(from), j = G.indexOf(to); if (i >= 0) { if (j >= 0) G.splice(i, 1); else G[i] = to; keepGrades(); } }
    };
  }

  /* ── 설정 ── */
  function keepGrades() { touch(); draw(true); kick(); }
  function setting() {
    var g = gradeList(), n = {}; X.rows.forEach(function (r) { n[r.grade] = (n[r.grade] || 0) + 1; });
    var tagHtml = '<div class="h2" style="padding-top:2px">태그 미리 지정하기</div><p class="p">여기 적어 두면 캐릭터를 등록하거나 수정할 때 둘러보고 고를 수 있습니다. 「외모」, 「성격」처럼 묶음을 나눠도 됩니다. 캐릭터에 새로 쓴 태그는 「새 태그」에 저절로 들어옵니다. <b>태그를 누르면</b> 그 태그가 없는 캐릭터를 골라 한 번에 붙일 수 있습니다. 지우는 건 태그 정리에서 합니다.</p>' + (TS.some(function (x) { return x.t.length; }) ? '<button class="pick" id="td" style="margin:0 0 12px">태그 정리 (옮기기 · 합치기 · 삭제)</button>' : '') + (TS.length ? '<div class="card">' + TS.map(function (x, i) {
      return '<div class="tg"><div class="th"><b>' + E(x.n) + '</b><button data-gn="' + i + '">이름</button><button class="red" data-gx="' + i + '">묶음 빼기</button></div><div class="chips">' + x.t.map(function (t) { return '<button class="chip" data-tx="' + i + '" data-t="' + E(t) + '">#' + E(t) + '<small>' + users([t]).length + '</small></button>'; }).join('') + '</div><input class="in" data-ti="' + i + '" placeholder="태그를 적고 엔터 (#안경 #장신처럼 여러 개도 됩니다)" aria-label="' + E(x.n) + '에 태그 추가" autocomplete="off" autocapitalize="off" enterkeyhint="done"></div>'; }).join('') + '</div>' : '') +
      '<div class="bar"><input class="in" id="gg" placeholder="새 묶음 이름 (예: 외모)" aria-label="새 묶음 이름" autocomplete="off"><button id="ga" style="min-height:46px;white-space:nowrap">묶음 추가</button></div>' + (count('tag').some(function (x) { return x[0] && !TS.some(function (g) { return g.t.indexOf(x[0]) >= 0; }); }) ? '<button class="pick" id="gi" style="margin-top:2px">지금 쓰고 있는 태그 한꺼번에 가져오기</button>' : '');
    $('#v3').innerHTML = tagHtml + '<div class="h2">등급</div><p class="p">위에 있을수록 높은 등급입니다. 이 순서로 정렬됩니다.</p><div class="card">' + g.map(function (x, i) { return '<div class="gr"><b>' + E(x) + '<small>' + (n[x] || 0) + '명</small></b><button data-u="' + i + '" aria-label="' + E(x) + ' 위로"' + (i ? '' : ' disabled') + '>▲</button><button data-d="' + i + '" aria-label="' + E(x) + ' 아래로"' + (i < g.length - 1 ? '' : ' disabled') + '>▼</button><button class="x" data-r="' + E(x) + '">바꾸기</button><button class="x red" data-x="' + E(x) + '">빼기</button></div>'; }).join('') + '</div>' +
      '<div class="bar"><input class="in" id="ng" placeholder="새 등급 이름" aria-label="새 등급 이름" autocomplete="off"><button id="na" style="min-height:46px;white-space:nowrap">등급 추가</button></div>' +
      photoSet() + '<div class="h2">엑셀 파일</div><p class="p">원드라이브 「' + E(CFG.FOLDER) + '」 폴더의 「' + E(CFG.FILE) + '」을(를) 읽고 고칩니다. 같은 이름의 새 파일로 바꿔도 그대로 읽습니다. 저장할 때마다 바뀌기 전 파일이 「' + E(CFG.BACKUP_FOLDER) + '」 폴더에 남습니다.</p>' +
      (D.connected() && !CFG.NAS ? '<button class="plain red" id="lo">이 기기에서 원드라이브 연결 끊기</button>' : '');
  }
  $('#v3').onclick = function (e) {
    var b = e.target.closest('button'), g, i; if (!b) return; var t = b.dataset;
    if (b.id === 'lo') { if (confirm((W.length ? '아직 안 올라간 내용이 ' + W.length + '건 있습니다. 끊으면 사라집니다.\n\n' : '') + '연결을 끊고 이 기기에 저장된 명단도 지울까요?\n원드라이브의 엑셀은 그대로 있습니다.')) { D.logout(); W = []; sent = null; keep(); dirty = false; known = false; mem = null; dropped = []; PH = []; PX = null; shots = {}; TS = []; ['ch_data5', 'ch_grades', 'ch_tags', 'ch_org', 'ch_sdirty', 'ch_photos', 'ch_pix'].forEach(function (k) { localStorage.removeItem(k); }); B = X = { cols: [], rows: [], head: 0 }; F = {}; G = CFG.GRADES.slice(); O = JSON.parse(JSON.stringify(CFG.ORG)); moving = null; bans(); draw(); } return; }
    if (!D.connected()) return toast('먼저 원드라이브에 연결해 주세요.');
    if (b.id === 'na') { var v = $('#ng').value.trim(); if (!v) return; if (gradeList().indexOf(v) >= 0) return toast('이미 있는 등급입니다.'); G = gradeList().concat(v); return keepGrades(); }
    if (b.id === 'ga') { var gn = $('#gg').value.trim(); if (!gn) return; if (TS.some(function (x) { return x.n === gn; })) return toast('이미 있는 묶음입니다.'); TS.push({ n: gn, t: [] }); keepGrades(); return $('[data-ti="' + (TS.length - 1) + '"]').focus(); }
    if (b.id === 'gi') { var u = tagGroups().filter(function (x) { return x.rest; })[0]; if (u) { TS.push({ n: TS.length ? '기타' + (TS.some(function (x) { return x.n === '기타'; }) ? ' ' + TS.length : '') : '태그', t: u.t }); keepGrades(); } return; }
    if (b.id === 'td') return tidy();
    if (t.gn !== undefined) { var nn = prompt('묶음 이름', TS[+t.gn].n); if (nn && nn.trim()) { TS[+t.gn].n = nn.trim(); keepGrades(); } return; }
    if (t.gx !== undefined) return dropGroup(+t.gx);
    if (t.tx !== undefined) return give(t.t);
    if (b.id === 'pf') return chooser(); if (b.id === 'pz') { lookup(true); return setting(); }
    if (t.px !== undefined) { if (confirm('「' + PH[+t.px].n + '」을(를) 사진 폴더에서 뺄까요?\n원드라이브의 폴더와 사진은 그대로 있습니다.')) { PH.splice(+t.px, 1); keepGrades(); lookup(true); setting(); } return; }
    if (t.r !== undefined) return ren('grade', t.r);
    if (t.x !== undefined) { if (orgAll().indexOf(t.x) >= 0) return toast('군단 편제에 쓰는 등급이라 뺄 수 없습니다. 이름은 「바꾸기」로 바꿀 수 있습니다.'); if (X.rows.some(function (r) { return r.grade === t.x; })) return toast('이 등급인 캐릭터가 있어 뺄 수 없습니다. 「바꾸기」로 다른 등급에 합쳐 주세요.'); if (confirm('「' + t.x + '」 등급을 뺄까요?')) { G = G.filter(function (x) { return x !== t.x; }); keepGrades(); } return; }
    if (t.u !== undefined || t.d !== undefined) { g = gradeList(); i = t.u !== undefined ? +t.u - 1 : +t.d; var x = g[i]; g[i] = g[i + 1]; g[i + 1] = x; G = g; keepGrades(); }
  };

  function users(l) { return X.rows.filter(function (r) { return (r.tag || []).some(function (t) { return l.indexOf(t) >= 0; }); }); }
  function names(l) { return l.slice(0, 5).map(function (r) { return r.name; }).join(', ') + (l.length > 5 ? ' 외 ' + (l.length - 5) + '명' : ''); }
  /* 태그 삭제: 목록과 캐릭터 양쪽에서. 쓰는 캐릭터가 있으면 먼저 물어봄 */
  function killTags(l) {
    var u = users(l), w = l.length === 1 ? '#' + l[0] : '고른 태그 ' + l.length + '개';
    if (u.length && !confirm(u.length + '명이 ' + w + (l.length === 1 ? ' 태그' : '') + '를 달고 있습니다.\n(' + names(u) + ')\n\n삭제하시겠습니까? 이 캐릭터들에게서도 지워집니다.')) return false;
    if (u.length) act({ n: w + ' 삭제', ops: l.map(function (t) { return { t: 'rename', k: 'tag', from: t, to: '' }; }) });
    TS.forEach(function (g) { g.t = g.t.filter(function (t) { return l.indexOf(t) < 0; }); }); keepGrades(); toast(w + (u.length ? '를 ' + u.length + '명에게서 지웠습니다' : '를 지웠습니다')); return true;
  }
  /* 태그를 누르면: 그 태그가 없는 캐릭터를 여러 명 골라 한 번에 붙임 */
  function give(t) {
    var sel = [], n = users([t]).length, l = [], s = sheet('<h2>#' + E(t) + ' 붙이기</h2><p class="p" style="padding:0 0 10px">이 태그가 없는 캐릭터입니다. 여러 명을 고를 수 있습니다.' + (n ? ' <button class="lk" id="gw">달고 있는 ' + n + '명 보기</button>' : '') + '</p>' + qbox('gq') + '<div id="gl" class="pl"></div><div class="foot"><p class="err"></p><button class="main" id="gs"></button><button class="plain" id="cl">닫기</button></div>', '태그 붙이기', function () { return !sel.length || confirm('고른 ' + sel.length + '명에게 아직 붙이지 않았습니다. 닫을까요?'); });
    function d() {
      var top = s.scrollTop, all = order(X.rows.filter(function (r) { return (r.tag || []).indexOf(t) < 0 && hits(r, $('#gq').value); }), 'job', 1); l = all.slice(0, 300);
      $('#gl').innerHTML = '<div class="l pn">' + all.length + '명' + (all.length > 1 && all.length <= 300 && $('#gq').value.trim() ? ' <button class="lk" data-all="1">모두 고르기</button>' : '') + '</div>' + (l.map(function (r, i) { var on = sel.indexOf(r) >= 0; return '<button class="pr ck' + (on ? ' on' : '') + '" role="checkbox" aria-checked="' + on + '" data-i="' + i + '"><i>' + (on ? '✓' : '') + '</i><b>' + E(r.name) + '</b><span>' + E([r.birth, r.job, CH.tagText(r.tag || [])].filter(Boolean).join(' · ')) + '</span></button>'; }).join('') || '<div class="empty">' + ($('#gq').value ? '맞는 캐릭터가 없습니다.' : '모두 이 태그를 달고 있습니다.') + '</div>') + (all.length > 300 ? '<p class="p" style="padding:10px 4px">나머지 ' + (all.length - 300) + '명은 검색해서 찾아 주세요.</p>' : '');
      $('#gs').textContent = sel.length ? sel.length + '명에게 붙이기' : '캐릭터를 고르세요'; $('#gs').disabled = !sel.length; s.scrollTop = top;
    }
    d(); wireq('gq', d); if ($('#gw')) $('#gw').onclick = function () { sel = []; only('tag', t); }; $('#cl').onclick = function () { close(true); };
    $('#gl').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.all) l.forEach(function (r) { if (sel.indexOf(r) < 0) sel.push(r); }); else { var r = l[+b.dataset.i], i = sel.indexOf(r); if (i < 0) sel.push(r); else sel.splice(i, 1); } d(); };
    $('#gs').onclick = function () { if (sel.length) run(s, { n: '#' + t + ' 붙이기', ens: ['tag'], ops: sel.map(function (r) { return { t: 'edit', o: r, p: { tag: (r.tag || []).concat(t) } }; }) }, sel.length + '명에게 #' + t + '을(를) 붙였습니다'); };
  }
  function qbox(id, v) { return '<div class="find"><input class="in" id="' + id + '" type="search" value="' + E(v || '') + '" placeholder="이름, 직업, 태그 (쉼표로 여러 개)" aria-label="캐릭터 찾기" autocomplete="off" autocorrect="off" enterkeyhint="search"><button id="' + id + 'x" aria-label="검색 지우기"' + (v ? '' : ' hidden') + '>×</button></div>'; }
  function wireq(id, d) { var i = $('#' + id), x = $('#' + id + 'x'); i.oninput = function () { x.hidden = !i.value; d(); }; i.onkeydown = function (e) { if (e.key === 'Enter') i.blur(); }; x.onclick = function () { i.value = ''; x.hidden = true; d(); i.focus(); }; }
  /* 태그 정리: 여러 개 골라 옮기기, 합치기, 삭제 */
  function tidy() {
    var sel = [], mode = '', s = sheet('<h2>태그 정리</h2><p class="p" style="padding:0 0 10px">태그를 고른 뒤 아래에서 할 일을 누르세요.</p><input class="in" id="mq" type="search" placeholder="태그 찾기" aria-label="태그 찾기" autocomplete="off" autocapitalize="off"><div id="ms" style="padding-top:14px;min-height:24vh"></div><div class="foot"><p class="err"></p><div id="mf"></div><button class="plain" id="cl">닫기</button></div>', '태그 정리');
    function cnt(t) { return users([t]).length; }
    function tags() {
      var top = s.scrollTop, q = nz($('#mq').value.replace(/#/g, ''));
      $('#ms').innerHTML = tagGroups().map(function (g) { var l = g.t.filter(function (t) { return !q || nz(t).indexOf(q) >= 0; }); return l.length ? '<div class="fd"><div class="l">' + E(g.n) + '</div><div class="chips">' + l.map(function (t) { var on = sel.indexOf(t) >= 0; return '<button class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-t="' + E(t) + '">#' + E(t) + '<small>' + cnt(t) + '</small></button>'; }).join('') + '</div></div>' : ''; }).join('') || '<div class="empty">태그가 없습니다.</div>'; s.scrollTop = top;
    }
    function foot() {
      var n = sel.length, h; s.querySelector('.err').textContent = '';
      if (mode === 'move') h = '<div class="l pn">' + n + '개를 어디로 옮길까요?</div><div class="chips">' + TS.map(function (g, j) { return '<button class="chip" data-j="' + j + '">' + E(g.n) + '</button>'; }).join('') + '<button class="chip" data-j="new">+ 새 묶음</button></div>';
      else if (mode === 'join') h = '<div class="l pn">어떤 이름으로 합칠까요?</div><div class="chips">' + sel.map(function (t) { return '<button class="chip" data-to="' + E(t) + '">#' + E(t) + '</button>'; }).join('') + '</div><div class="bar" style="margin:10px 0 0"><input class="in" id="mn" placeholder="다른 이름으로" aria-label="합칠 새 이름" autocomplete="off"><button id="mj" style="min-height:46px;white-space:nowrap">합치기</button></div>';
      else h = '<div class="act3"><button data-m="move"' + (n ? '' : ' disabled') + '>옮기기</button><button data-m="join"' + (n > 1 ? '' : ' disabled') + '>합치기</button><button data-m="kill" class="red"' + (n ? '' : ' disabled') + '>삭제</button></div>' + '<div class="l pn" style="padding:8px 0 0;text-align:center">' + (n ? n + '개 고름' + (n === 1 ? ' · 합치려면 하나 더 고르세요' : '') : '고른 태그 없음') + '</div>';
      $('#mf').innerHTML = h;
    }
    function done() { sel = []; mode = ''; tags(); foot(); }
    function join(to) {
      to = CH.tags('#' + String(to).replace(/#/g, ''))[0] || ''; if (!to) { s.querySelector('.err').textContent = '합칠 이름을 적어 주세요.'; return; }
      var from = sel.filter(function (t) { return t !== to; }), u = users(from); if (!confirm(sel.map(function (t) { return '#' + t; }).join(', ') + '\n→ #' + to + ' 하나로 합칠까요?\n\n' + (u.length ? u.length + '명의 태그가 바뀝니다. (' + names(u) + ')' : '달고 있는 캐릭터는 없습니다.'))) return;
      if (u.length) act({ n: '#' + to + ' 합치기', ops: from.map(function (t) { return { t: 'rename', k: 'tag', from: t, to: to }; }) });
      TS.forEach(function (g) { g.t = g.t.filter(function (t) { return from.indexOf(t) < 0; }); });
      if (!TS.some(function (g) { return g.t.indexOf(to) >= 0; })) { var h = TS.filter(function (g) { return g.n === home; })[0] || TS[0]; if (h) h.t.push(to); }
      keepGrades(); toast('#' + to + ' 하나로 합쳤습니다'); done();
    }
    var home = null; tags(); foot(); $('#mq').oninput = tags; $('#cl').onclick = function () { if (mode) { mode = ''; foot(); } else close(); };
    $('#ms').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; sel = flip(sel, b.dataset.t); mode = ''; var g = TS.filter(function (x) { return x.t.indexOf(sel[0]) >= 0; })[0]; home = g ? g.n : null; tags(); foot(); };
    $('#mf').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return; var d = b.dataset;
      if (d.m === 'kill') { if (killTags(sel.slice())) done(); return; } if (d.m) { mode = d.m; return foot(); }
      if (d.to !== undefined) return join(d.to); if (b.id === 'mj') return join($('#mn').value);
      if (d.j !== undefined) {
        var z; if (d.j === 'new') { var nm = (prompt('새 묶음 이름') || '').trim(); if (!nm) return; z = TS.filter(function (g) { return g.n === nm; })[0]; if (!z) TS.push(z = { n: nm, t: [] }); } else z = TS[+d.j];
        TS.forEach(function (g) { if (g !== z) g.t = g.t.filter(function (t) { return sel.indexOf(t) < 0; }); }); sel.forEach(function (t) { if (z.t.indexOf(t) < 0) z.t.push(t); }); TS = TS.filter(function (g) { return g.t.length || g.n !== NEW; }); var n = sel.length; keepGrades(); toast(n + '개를 「' + z.n + '」(으)로 옮겼습니다'); done();
      }
    };
    $('#mf').onkeydown = function (e) { if (e.key === 'Enter' && e.target.id === 'mn' && !e.isComposing && e.keyCode !== 229) join(e.target.value); };
  }
  /* 묶음 빼기: 태그를 남길지 같이 지울지 고름 */
  function dropGroup(i) {
    var g = TS[i]; if (!g.t.length) { TS.splice(i, 1); return keepGrades(); } var u = users(g.t);
    var s = sheet('<h2>「' + E(g.n) + '」 묶음 빼기</h2><p class="p" style="padding:0 0 12px">태그 ' + g.t.length + '개가 들어 있고, ' + (u.length ? u.length + '명이 이 태그들을 달고 있습니다. (' + E(names(u)) + ')' : '달고 있는 캐릭터는 없습니다.') + '</p><div class="foot">' + (g.n === NEW ? '' : '<button class="main" id="gk">묶음만 없애고 태그는 남기기</button>') + '<button class="plain red" id="gd">태그까지 모두 삭제</button><button class="plain" id="cl">취소</button></div>', '묶음 빼기');
    $('#cl').onclick = function () { close(); };
    if ($('#gk')) $('#gk').onclick = function () { close(); var z = TS.filter(function (x) { return x.n === NEW; })[0]; if (!z) TS.push(z = { n: NEW, t: [] }); g.t.forEach(function (t) { if (z.t.indexOf(t) < 0) z.t.push(t); }); TS = TS.filter(function (x) { return x.n !== g.n; }); keepGrades(); toast('태그는 「' + NEW + '」로 옮겨 뒀습니다'); };
    $('#gd').onclick = function () { if (!killTags(g.t.slice())) return; close(); TS = TS.filter(function (x) { return x.n !== g.n; }); keepGrades(); };
  }
  /* 한 줄에 하나씩 적은 글을 붙여넣으면 쉼표로 바꿔 읽음 */
  function lines(e) { var t = e.clipboardData && e.clipboardData.getData('text') || ''; if (!/[\r\n]/.test(t.trim())) return ''; e.preventDefault(); return t.split(/[\r\n]+/).map(function (x) { return x.replace(/^\s*[-•*·]\s*/, '').trim(); }).filter(Boolean).join(','); }
  function addPreset(i, text) {
    var add = CH.tags(text.trim() ? '#' + text.replace(/[,#]+/g, '#') : ''), dup = [], n = 0;
    add.forEach(function (x) { if (TS.some(function (g) { return g.t.indexOf(x) >= 0; })) dup.push(x); else { TS[i].t.push(x); n++; } }); keepGrades(); if (dup.length) toast('이미 지정한 태그입니다: ' + dup.slice(0, 5).join(', ') + (dup.length > 5 ? ' 외 ' + (dup.length - 5) + '개' : '')); else if (n > 1) toast('태그 ' + n + '개를 넣었습니다'); $('[data-ti="' + i + '"]').focus();
  }
  $('#v3').addEventListener('paste', function (e) { var i = e.target.dataset.ti; if (i === undefined || !D.connected()) return; var t = lines(e); if (t) addPreset(+i, t); });
  $('#v3').onkeydown = function (e) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; var id = e.target.id; if (id === 'gg') return $('#ga').click(); if (id === 'ng') return $('#na').click();
    var i = e.target.dataset.ti; if (i === undefined) return; if (!D.connected()) return toast('먼저 원드라이브에 연결해 주세요.');
    addPreset(+i, e.target.value);
  };

  /* ── 전체 ── */
  function draw(stay) { if (tabNow === 1) list(stay); else if (tabNow === 2) stats(); else if (tabNow === 4) legions(); else setting(); }
  function tab(n) { if (n !== 4) moving = null; tabNow = n; document.body.classList.toggle('t1', n === 1); document.body.classList.toggle('t4', n === 4); [1, 2, 3, 4].forEach(function (i) { $('#v' + i).hidden = i !== n; $('#t' + i).classList.toggle('on', i === n); $('#t' + i).setAttribute('aria-current', i === n ? 'page' : 'false'); }); $('#add').hidden = n === 3; draw(); scrollTo(0, 0); }
  [1, 2, 3, 4].forEach(function (i) { $('#t' + i).onclick = function () { tab(i); }; });
  function bans(err) {
    var c = D.connected(), h = ''; $('#ref').hidden = !c; $('#add').style.display = c ? '' : 'none';
    if (!c) h = '<div class="ban"><span>원드라이브에 연결하면 명단 엑셀을 읽어옵니다.</span><button id="lg">연결</button></div>'; if (dropped.length) h += '<div class="ban"><span>그 사이 엑셀이 바뀌어 저장하지 않은 것이 있습니다: ' + E(dropped.join(', ')) + '. 확인하고 다시 해 주세요.</span><button id="dk">확인</button></div>'; if (err) h += '<div class="ban"><span>' + E(err) + '</span><button id="rt">다시</button></div>';
    $('#bans').innerHTML = h; if ($('#lg')) $('#lg').onclick = function () { D.login(); }; if ($('#rt')) $('#rt').onclick = function () { sync(true); }; if ($('#dk')) $('#dk').onclick = function () { dropped = []; bans(); };
  }
  var ing = null;
  function sync(force) {
    if (ing || !D.connected()) return ing; $('#ref').textContent = '읽는 중…';
    ing = (async function () {
      try {
        if (W.length || dirty) { kick(0); await new Promise(function (ok) { setTimeout(ok, 30); }); }
        var ch = await chain(async function () { var ok = false, org = false; if (state === 'wait' && !force) return false; try { org = await pullGrades(); ok = true; } catch (e) { if (e.message === 'LOGIN_REQUIRED') throw e; } var c = await pull(force || org); if (ok && !typing()) draw(true); return c; });
        if (state !== 'wait') bans(); if (known && fresh().length) kick(); if (known) lookup(force && (!PX || Date.now() - PX.at > 3e5)); if (force) toast(ch ? '엑셀을 새로 읽었습니다' : '바뀐 내용이 없습니다');
      } catch (e) { bans(e.message === 'LOGIN_REQUIRED' ? '' : say(e)); }
      $('#ref').textContent = '새로 읽기'; ing = null;
    })(); return ing;
  }
  $('#ref').onclick = function () { sync(true); };
  addEventListener('online', function () { if (W.length || dirty) kick(0); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { if (timer && (W.length || dirty)) kick(0); return; } if (W.length || dirty) kick(0); if (!document.hidden && !$('#layer').innerHTML && !$('#layer2').innerHTML && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) sync(); });
  (async function () {
    ['ch_data', 'ch_data3', 'ch_data4'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { } }); if (load(QK)) adopt(); else look4(); bans(); tab(1); var err = null; try { await D.finishLogin(); } catch (e) { err = say(e); } bans(err); if (!err) sync();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { });
  })();
})();
