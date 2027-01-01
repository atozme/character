/* 캐릭터 명단: 화면과 저장 순서 */
(function () {
  'use strict';
  var D = window.CH_DRIVE, CFG = window.CH_CONFIG, $ = function (s) { return document.querySelector(s); };
  var NAME = { name: '이름', birth: '생년', grade: '등급', job: '직업', nation: '국적', note: '설명', tag: '태그', legion: '군단', team: '조', dual: '복수국적', score: '총점' }, NONE = '미정';
  var SORTS = ['job', 'name', 'birth', 'grade', 'nation', 'legion', 'score', 'file'], CAT = ['grade', 'job', 'nation', 'birth', 'tag'];
  var X = load('ch_data6') || { cols: [], rows: [], head: 0 }, G = load('ch_grades') || CFG.GRADES.slice(), TS = load('ch_tags') || [], O = load('ch_org') || JSON.parse(JSON.stringify(CFG.ORG)), U = load('ch_ui2') || { s: 'job', d: 1 }, F = {}, Q = '', view = [], shown = 0, cw = [], busy = false, moving = null, tabNow = 1, stat = 'grade';
  if (SORTS.indexOf(U.s) < 0) U.s = 'job';
  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function E(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function nz(s) { return String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ''); }
  var tt; function toast(m, undo) { var t = $('#toast'); t.textContent = m; if (undo) { var b = document.createElement('button'); b.textContent = '되돌리기'; b.onclick = function () { t.hidden = true; undo(); }; t.appendChild(b); } t.hidden = false; clearTimeout(tt); tt = setTimeout(function () { t.hidden = true; }, undo ? 7000 : 3200); }
  function starName() { CH.stars([O.seats[0], O.legion, O.top]); } starName();
  function has(k) { return X.cols.some(function (c) { return c.k === k; }); }
  function label(k) { var c = X.cols.filter(function (x) { return x.k === k; })[0]; return c ? head(c) : NAME[k] || k; }
  function say(e) {
    var m = e && e.message || String(e);
    if (m === 'OFFLINE') return '인터넷에 연결되지 않았습니다. 저장된 명단을 보여드립니다.';
    if (m === 'LOGIN_REQUIRED') return CFG.NAS ? '비밀번호를 다시 넣어 주세요.' : '원드라이브에 다시 연결해 주세요.';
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
    B = S; store('ch_data6', B); var v = B; W.forEach(function (c) { try { v = apply(v, c); } catch (e) { } });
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
    TS = cleanTags(j.tags); store('ch_tags', TS); PH = (Array.isArray(j.photos) ? j.photos : []).filter(function (p) { return p && p.id; }); PL = (Array.isArray(j.loose) ? j.loose : []).filter(function (p) { return p && p.id; }); store('ch_loose', PL); RP = j.reps && typeof j.reps === 'object' && !Array.isArray(j.reps) ? j.reps : {}; store('ch_reps', RP); CP = j.crops && typeof j.crops === 'object' && !Array.isArray(j.crops) ? j.crops : {}; Object.keys(CP).forEach(function (k) { var c = CP[k]; if (!Array.isArray(c) || c.length !== 3 || !c.every(isFinite)) delete CP[k]; }); store('ch_crops', CP); store('ch_photos', PH); starName();
    if (j.points) { PT = cleanPts(j.points); store('ch_points', PT); } else if (Object.keys(PT).length) { dirty = true; rev++; store('ch_sdirty', 1); kick(1500); }   // 점수를 모르는 옛 버전이 설정을 저장했으면 이 기기의 점수를 도로 넣음
    return was !== JSON.stringify(O);
  }
  var NEW = '새 태그';
  function fresh() { var k = {}; TS.forEach(function (g) { g.t.forEach(function (t) { k[t] = 1; }); }); var l = []; X.rows.forEach(function (r) { (r.tag || []).forEach(function (t) { if (!k[t]) { k[t] = 1; l.push(t); } }); }); return l; }
  /* 태그 점수 { 태그: 0~5 }. 여기 없는 태그는 아직 안 매긴 것 */
  var PT = load('ch_points') || {};
  function cleanPts(o) { var q = {}; if (o && typeof o === 'object' && !Array.isArray(o)) Object.keys(o).forEach(function (k) { var v = o[k]; if (typeof v === 'number' && v >= 0 && v <= 5 && v % 1 === 0) q[k] = v; }); return q; }
  function ptMove(from, to) { if (from === to || PT[from] === undefined) return; if (to && PT[to] === undefined) PT[to] = PT[from]; delete PT[from]; }
  /* 한 사람의 총점. 점수를 매긴 태그가 하나도 없으면 null (통계와 평균에서 뺌) */
  function ptOf(r) { var l = (r.tag || []).filter(function (t, i, a) { return a.indexOf(t) === i && PT[t] !== undefined; }); return l.length ? l.reduce(function (a, t) { return a + PT[t]; }, 0) : null; }
  function ptAvg(l) { var v = l.map(ptOf).filter(function (x) { return x !== null; }); return v.length ? { a: (v.reduce(function (a, b) { return a + b; }, 0) / v.length).toFixed(1), n: v.length, of: l.length } : null; }
  function touch() { store('ch_points', PT); rev++; dirty = true; store('ch_sdirty', 1); store('ch_grades', G); store('ch_tags', TS); store('ch_org', O); store('ch_photos', PH); store('ch_loose', PL); store('ch_reps', RP); store('ch_crops', CP); starName(); }
  async function saveGrades() { var v = rev; await D.writePath(CFG.BACKUP_FOLDER + '/설정.json', new TextEncoder().encode(JSON.stringify({ grades: G, tags: TS, org: O, photos: PH, loose: PL, reps: RP, crops: CP, points: PT }, null, 1)), 'application/json'); if (v === rev) { dirty = false; try { localStorage.removeItem('ch_sdirty'); } catch (e) { } } }
  function stamp() { var d = new Date(), p = function (n) { return ('0' + n).slice(-2); }; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
  function typing() { var a = document.activeElement; return !!(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)); }

  /* ── 이름: 「강백호(백호)」는 이름이 두 개인 한 사람 ── */
  function aka(r) {
    if (r._a) return r._a; var t = String(r.name || '').trim(), al = [], main = t.replace(/[(（]([^()（）]*)[)）]/g, function (_, x) { x.split(/[,，、\/]/).forEach(function (y) { y = y.trim(); if (y) al.push(y); }); return ' '; }).replace(/\s+/g, ' ').trim(); if (!main) { main = t; al = []; }
    var ks = [main].concat(al).map(fold).filter(function (k, i, a) { return k && a.indexOf(k) === i; }); Object.defineProperty(r, '_a', { value: { n: main, a: al, k: ks }, configurable: true }); return r._a;
  }
  var nix = null, nfor = null;
  function who() { if (nfor !== X.rows) { nfor = X.rows; nix = Object.create(null); X.rows.forEach(function (r) { aka(r).k.forEach(function (k) { (nix[k] = nix[k] || []).push(r); }); }); } return nix; }
  function twins(r) { var ix = who(), l = []; aka(r).k.forEach(function (k) { (ix[k] || []).forEach(function (x) { if (l.indexOf(x) < 0) l.push(x); }); }); return l; }
  function bare(j) { return String(j || '').replace(/^\d+[\s.)_-]*/, ''); }
  /* 이름이 같은 사람이 있을 때만 붙는 구분: 생년 → 직업 → 군단 */
  function mark2(r) {
    var ix = who(), one = aka(r).k.every(function (k) { return (ix[k] || []).length < 2; }); if (one) return ''; var o = twins(r).filter(function (x) { return x !== r; }), f = [function (x) { return x.birth || ''; }, function (x) { return bare(x.job); }, function (x) { return int(x.legion) ? x.legion + '군단' : ''; }], i, v;
    for (i = 0; i < 3; i++) { v = f[i](r); if (v && o.every(function (x) { return f[i](x) !== v; })) return v; } return f[0](r) || f[1](r) || f[2](r);
  }
  function nm(r, h) { var m = mark2(r); return (h ? hl(r.name) : E(r.name)) + (m ? ' <span class="id">' + E(m) + '</span>' : ''); }
  function full(r) { var m = mark2(r); return r.name + (m ? ' ' + m : ''); }
  /* 비슷한 이름: 글자를 자음·모음으로 풀어서 하나만 다르면 비슷한 것으로 봄 */
  function near(a, b) {
    a = a.normalize('NFD'); b = b.normalize('NFD'); var lim = Math.min(a.length, b.length) >= 14 ? 2 : 1; if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > lim) return false;
    var p = [], i, j; for (j = 0; j <= b.length; j++) p[j] = j; for (i = 1; i <= a.length; i++) { var c = [i], lo = i; for (j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (c[j] < lo) lo = c[j]; } if (lo > lim) return false; p = c; } return p[b.length] <= lim;
  }
  function alike(name, not) {
    var me = aka({ name: name }).k, same = [], sim = []; if (!me.length) return { same: same, sim: sim };
    X.rows.forEach(function (r) { if (not && r.r === not.r) return; var k = aka(r).k; if (k.some(function (x) { return me.indexOf(x) >= 0; })) same.push(r); else if (k.some(function (x) { return me.some(function (y) { return near(x, y); }); })) sim.push(r); }); return { same: same, sim: sim };
  }
  function brief(r) { return [r.birth, bare(r.job), int(r.legion) ? r.legion + '군단' : ''].filter(Boolean).join(' · '); }
  function sameGroups() {
    var ix = who(), seen = {}, out = []; Object.keys(ix).forEach(function (k) { var l = ix[k]; if (l.length < 2) return; var s = l.map(function (r) { return r.r; }).sort().join(); if (seen[s]) return; seen[s] = 1; out.push({ k: k, l: order(l.slice(), 'birth', 1) }); });
    return out.sort(function (a, b) { return col.compare(a.k, b.k); });
  }
  function sameHtml() {
    var g = sameGroups(); if (!g.length) return '<div class="card"><div class="empty">이름이 같은 캐릭터가 없습니다.</div></div>';
    return '<p class="sum">이름이나 이명이 같은 캐릭터 ' + g.length + '묶음입니다. 누르면 상세정보가 나옵니다.</p>' + g.map(function (x) {
      var n = aka(x.l[0]), t = [n.n].concat(n.a).filter(function (y) { return fold(y) === x.k; })[0], seen = {}, twin = x.l.some(function (r) { var s = JSON.stringify(mix(r, { r: 0 })); if (seen[s]) return true; seen[s] = 1; return false; });
      return '<div class="h2">' + E(t) + ' <small class="cn2">' + x.l.length + '명</small></div>' + (twin ? '<p class="p" style="color:var(--red)">모든 칸이 똑같은 줄이 있습니다. 두 번 적힌 것인지 확인해 주세요.</p>' : '') + '<div class="card">' + x.l.map(function (r) { return '<button class="pr" data-who="' + X.rows.indexOf(r) + '"><b>' + E(r.name) + '</b><span>' + E([r.birth || '생년 미정', r.job, r.nation, where(r)].filter(Boolean).join(' · ')) + '</span></button>'; }).join('') + '</div>';
    }).join('');
  }

  /* ── 찾는 칸: 쉼표 = 그리고, / = 또는, - = 제외. 다 적은 조건은 조각으로 보여줌 ── */
  function terms(q) { return String(q || '').replace(/([-－−/])\s*#/g, '$1').replace(/#/g, ',').replace(/\s[-－−](?=\S)/g, ', -').split(/[,，]+/).map(function (t) { t = t.trim(); var no = /^[-－−]/.test(t); return { no: no, or: (no ? t.slice(1) : t).split('/').map(function (x) { return x.trim(); }).filter(Boolean) }; }).filter(function (t) { return t.or.length; }); }
  function hits(r, q) { return terms(q).every(function (t) { return t.no !== t.or.some(function (c) { return finds(r, nz(c)) || c.split(/\s+/).map(nz).filter(Boolean).every(function (w) { return finds(r, w); }); }); }); }
  function say2(t) { return t.or.join(' 또는 ') + (t.no ? ' 제외' : ''); }
  function raw2(t) { return (t.no ? '-' : '') + t.or.join('/'); }
  function qbox(id) { return '<div class="find qs" id="' + id + 'w"><input id="' + id + '" type="search" placeholder="찾기  ,그리고  /또는  -제외" aria-label="캐릭터 찾기. 쉼표는 그리고, 빗금은 또는, 빼기는 제외" autocomplete="off" autocorrect="off" autocapitalize="off" enterkeyhint="search"><button class="qx" id="' + id + 'x" aria-label="검색 모두 지우기" hidden>×</button></div>'; }
  function seek(id, change, start) {
    var w = $('#' + id + 'w'), i = $('#' + id), x = $('#' + id + 'x'), T = [], comp = false, api;
    function val() { return T.map(raw2).concat(i.value.trim() ? i.value : []).join(', '); }
    function draw2() { w.querySelectorAll('.qc').forEach(function (e) { e.remove(); }); T.forEach(function (t, j) { var b = document.createElement('button'); b.className = 'qc' + (t.no ? ' no' : ''); b.dataset.j = j; b.textContent = say2(t) + ' ×'; b.setAttribute('aria-label', say2(t) + ' 조건 빼기'); w.insertBefore(b, i); }); x.hidden = !T.length && !i.value; i.placeholder = T.length ? '조건 더하기' : '찾기  ,그리고  /또는  -제외'; }
    function take(all) { var v = i.value, k = all ? v.length : Math.max(v.lastIndexOf(','), v.lastIndexOf('，')); if (k < 0) return; T = T.concat(terms(v.slice(0, k))); i.value = all ? '' : v.slice(k + 1).replace(/^\s+/, ''); }
    i.addEventListener('compositionstart', function () { comp = true; }); i.addEventListener('compositionend', function () { comp = false; setTimeout(function () { if (!comp) { take(); draw2(); change(); } }, 0); });
    i.oninput = function (e) { if (!comp && !e.isComposing) take(); draw2(); change(); };
    i.onkeydown = function (e) { if (e.key === 'Enter') { var c = e.isComposing || e.keyCode === 229; if (!c) e.preventDefault(); setTimeout(function () { if (comp) return; if (i.value.trim()) { take(true); draw2(); change(); } else i.blur(); }, c ? 40 : 0); } else if (e.key === 'Backspace' && !i.value && T.length) { e.preventDefault(); i.value = raw2(T.pop()); draw2(); change(); } };
    w.onclick = function (e) { var b = e.target.closest('.qc'); if (b) { T.splice(+b.dataset.j, 1); draw2(); change(); } else if (e.target === w) i.focus(); }; x.onclick = function (e) { e.stopPropagation(); api.set(''); change(); i.focus(); };
    api = { val: val, set: function (v) { T = terms(v); i.value = ''; draw2(); } }; api.set(start || ''); return api;
  }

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
  function hay(r) { return r._h || (Object.defineProperty(r, '_h', { value: nz(X.cols.map(function (c) { return cell(r, c.k); }).join('|')), configurable: true }), r._h); }
  function order(a, k, d) {
    if (k === 'file') { a.sort(function (x, y) { return (x.r - y.r) * d; }); return a; }
    var g = gradeList(), val = function (r, k) { return k === 'score' ? ptOf(r) : k === 'grade' ? (r.grade ? g.indexOf(r.grade) : null) : k === 'birth' ? year(r) : k === 'g' ? int(r.legion) || (r.grade === O.top ? 1 : null) : k === 't' ? int(r.team) || (r.grade === O.top || r.grade === O.legion ? 1 : null) : k === 'legion' ? line(r) : k === 'nation' ? CH.nations(r.nation)[0] || null : r[k] || null; };
    function line(r) { var s = seatOf(r); return !s ? null : s.why ? (s.g || 99) * 1000 + 999 : s.g * 1000 + s.t * 10 + s.p; }   // 군단 → 조 → 자리
    function by(x, y, k, d) { var p = val(x, k), q = val(y, k); if (p === null || q === null) return p === q ? 0 : p === null ? 1 : -1; return (typeof p === 'number' ? p - q : col.compare(p, q)) * d; }   // 빈칸은 늘 맨 뒤
    // 고른 칸이 같으면 기본 순서: 직업(앞 숫자) → 나이 많은 순 → 이름 가나다
    return a.sort(function (x, y) { return by(x, y, k, d) || (k === 'grade' ? by(x, y, 'g', 1) || by(x, y, 't', 1) : 0) || by(x, y, 'job', 1) || by(x, y, 'birth', 1) || by(x, y, 'name', 1) || x.r - y.r; });
  }
  function count(k) {
    var n = {}, l; X.rows.forEach(function (r) { vals(r, k).forEach(function (v) { n[v] = (n[v] || 0) + 1; }); });
    if (k === 'grade') l = gradeList().filter(function (v) { return n[v]; }); else { l = Object.keys(n).filter(function (v) { return v !== ''; }); l.sort(k === 'birth' || k === 'decade' || k === 'legion' || k === 'job' ? col.compare : function (a, b) { return n[b] - n[a] || col.compare(a, b); }); }
    if (n['']) l.push(''); return l.map(function (v) { return [v, n[v]]; });
  }

  /* ── 명단 ── */
  function hl(s) {
    s = String(s || ''); var w = terms(Q).filter(function (t) { return !t.no; }).map(function (t) { return t.or.join(' '); }).join(' ').split(/\s+/).filter(Boolean); if (!w.length || !s) return E(s);
    var re = new RegExp('(' + w.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'ig'); return s.split(re).map(function (p, i) { return i % 2 ? '<mark>' + E(p) + '</mark>' : E(p); }).join('');
  }
  function show(v, k) { return v === '' ? (k === 'legion' ? '자리 없음' : NONE) : k === 'legion' && int(v) ? v + '군단' : k === 'team' && int(v) ? v + '조' : k === 'tag' ? '#' + v : v; }
  /* 칸 너비: 내용 길이에 맞추되 너무 길면 줄임 */
  function em(t) { var n = 0; t = String(t || ''); for (var i = 0; i < t.length; i++) n += t.charCodeAt(i) > 0x2e7f ? 1 : 0.58; return n; }
  function cell(r, k) { if (k === 'score') { var v = ptOf(r); return v === null ? '–' : String(v); } return k === 'tag' ? CH.tagText(r.tag || []) : (k === 'legion' || k === 'team') && r[k] ? show(r[k], k) : String(r[k] || '').replace(/\s*\n\s*/g, ' / '); }
  /* 화면에 보이는 칸 순서. 엑셀의 칸 순서는 그대로 두고, 여기 없는 칸은 뒤에 붙임 */
  var SHOW = ['name', 'birth', 'job', 'nation', 'tag', 'note', 'legion', 'team', 'grade'], vfor = null, vcol = [];
  function vis() { if (vfor !== X.cols) { vfor = X.cols; vcol = SHOW.map(function (k) { return X.cols.filter(function (c) { return c.k === k; })[0]; }).filter(Boolean); vcol = vcol.concat(X.cols.filter(function (c) { return vcol.indexOf(c) < 0; })); if (has('tag')) vcol.push({ k: 'score', h: '총점' }); } return vcol; }
  var pen = document.createElement('canvas').getContext('2d'), wkey = null, wfor = null;
  function widths() {
    var wide = matchMedia('(min-width: 700px)').matches, cs = getComputedStyle($('#tbl')), f = matchMedia('(min-width: 760px)').matches ? 14.5 : 13.5, k = wide + '|' + f; if (wkey === k && wfor === X.rows) return; wkey = k; wfor = X.rows;
    var cap = wide ? {} : { name: 7.5, nation: 12, job: 16 }, fam = cs.fontFamily;
    function len(t, b) { pen.font = (b ? '700 ' : '400 ') + f + 'px ' + fam; return pen.measureText(t).width; }
    cw = vis().map(function (c) { var m = 0, seen = {}; if (c.k === 'tag' || c.k === 'note') m = len('더보기', true); else X.rows.forEach(function (r) { var t = cell(r, c.k); if (c.k === 'name' && mark2(r)) { m = Math.max(m, len(t, true) + len(' ' + mark2(r)) * .85 + 4); return; } if (t && !seen[t]) { seen[t] = 1; m = Math.max(m, len(t, c.k === 'name')); } }); if (cap[c.k]) m = Math.min(m, cap[c.k] * f); return Math.ceil(Math.max(m, len(head(c) + ' ↑', true))) + (c.k === 'birth' ? 25 : 20); });
    cw.no = Math.max(42, Math.ceil(String(Math.max(X.rows.length, 10)).length * f * 0.62 + 17));
  }
  /* 태그는 설정에 적힌 순서대로 보여줌. 설정에 없는 태그는 맨 뒤 */
  var TI = {};
  function tagOrder() { TI = {}; var n = 0; TS.forEach(function (g) { g.t.forEach(function (t) { if (!(t in TI)) TI[t] = n++; }); }); }
  function ord(l) { return (l || []).map(function (t, i) { return [t in TI ? TI[t] : 1e6 + i, t]; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; }); }
  /* 태그와 설명은 명단에 「더보기」만 두고 눌러서 봄. 비어 있으면 흐리게, 검색에 걸린 것이면 표시 */
  function peek(r, k) { var t = cell(r, k); return '<span class="mo' + (!t ? ' no' : hl(t) !== E(t) ? ' hit' : '') + '">더보기</span>'; }
  function rowHtml(r, i) {
    return '<tr data-i="' + i + '" tabindex="0"><td class="c0">' + (i + 1) + '</td>' + vis().map(function (c) { return '<td class="' + ({ name: 'cn', tag: 'ct', note: 'cm', birth: 'cb', score: 'cs' }[c.k] || '') + '"' + (c.k === 'name' ? ' style="left:' + cw.no + 'px"' : '') + '>' + (c.k === 'name' ? nm(r, true) : c.k === 'tag' || c.k === 'note' ? peek(r, c.k) : c.k === 'score' ? cell(r, c.k) : hl(cell(r, c.k))) + '</td>'; }).join('') + '</tr>';
  }
  function list(stay) {
    tagOrder(); var oldShown = shown, oldTop = $('#tbl').scrollTop;
    view = order(X.rows.filter(function (r) { return match(r) && hits(r, Q); }), U.s, U.d); shown = 0;
    var tn = (F.tag || []).length, nf = Object.keys(F).reduce(function (n, k) { return n + F[k].length; }, 0) - tn;
    $('#cnt').textContent = view.length === X.rows.length ? view.length + '명' : view.length + '명 / 전체 ' + X.rows.length + '명';
    $('#fl').textContent = nf ? '조건 ' + nf : '조건'; $('#fl').classList.toggle('on', !!nf); $('#tf').textContent = tn ? '태그 ' + tn : '태그'; $('#tf').classList.toggle('on', !!tn);
    $('#so').innerHTML = SORTS.map(function (k) { return '<option value="' + k + '"' + (k === U.s ? ' selected' : '') + '>' + (k === 'file' ? '엑셀 순서' : k === 'job' ? '기본순' : k === 'legion' ? '군단순' : NAME[k] + '순') + '</option>'; }).join('');
    $('#dir').textContent = U.d > 0 ? '↑' : '↓'; $('#dir').setAttribute('aria-label', U.d > 0 ? '거꾸로 정렬하기' : '원래 방향으로 정렬하기');
    $('#act').innerHTML = (trail.length ? '<button class="chip bk" data-bk="1">‹ 돌아가기</button>' : '') + Object.keys(F).map(function (k) { return F[k].map(function (v) { return '<button class="chip on" data-k="' + k + '" data-v="' + E(v) + '">' + E((v === '' ? NAME[k === 'decade' ? 'birth' : k] + ' ' : '') + show(v, k)) + ' ×</button>'; }).join(''); }).join('') + (nf + tn > 1 ? '<button class="chip" data-all="1">모두 풀기</button>' : '');
    var box = $('#tbl'), left = atX(), sp = coarse.matches; box.classList.toggle('sp', sp);
    if (!view.length) { box.innerHTML = '<div class="empty">' + (X.rows.length ? '맞는 캐릭터가 없습니다.' : D.connected() ? '명단이 비어 있습니다.\n위의 「+ 추가」로 첫 캐릭터를 넣어 보세요.' : '원드라이브에 연결하면 명단이 나옵니다.') + '</div>'; return; }
    widths(); var sum = cw.reduce(function (a, b) { return a + b; }, cw.no);
    var top = '<table style="width:' + sum + 'px"><colgroup><col style="width:' + cw.no + 'px">' + cw.map(function (w, i) { return '<col style="width:' + w + 'px">'; }).join('') + '</colgroup>';
    box.innerHTML = (sp ? '<div id="hh">' : '') + top + '<thead><tr><th class="c0"><span>순번</span></th>' + vis().map(function (c) {
      var on = U.s === c.k, can = SORTS.indexOf(c.k) >= 0; return '<th class="' + (c.k === 'name' ? 'cn' : '') + '"' + (c.k === 'name' ? ' style="left:' + cw.no + 'px"' : '') + (on ? ' aria-sort="' + (U.d > 0 ? 'ascending' : 'descending') + '"' : '') + '>' + (can ? '<button data-s="' + c.k + '"' + (on ? ' class="on"' : '') + '>' + E(head(c)) + (on ? (U.d > 0 ? ' ↑' : ' ↓') : '') + '</button>' : '<span>' + E(head(c)) + '</span>') + '</th>';
    }).join('') + '</tr></thead>' + (sp ? '</table></div><div id="hx">' + top : '') + '<tbody></tbody></table>' + (sp ? '</div>' : ''); if (sp) pair(box.clientWidth && sum <= box.clientWidth);
    more(); if (stay === true) while (shown < oldShown && shown < view.length) more(); sx(left); box.scrollTop = stay === true ? oldTop : 0;
  }
  function more() { if (shown >= view.length) return; var to = Math.min(shown + 150, view.length), h = ''; for (var i = shown; i < to; i++) h += rowHtml(view[i], i); shown = to; $('#tbl tbody').insertAdjacentHTML('beforeend', h); }
  /* 손가락으로 쓰는 기기: 위아래는 바깥 칸(#tbl), 좌우는 안쪽 칸(#hx)이 따로 움직임.
     서로 다른 칸이라 위아래로 밀 때 좌우가 흔들리거나 처음으로 돌아갈 수 없고, 둘 다 기기 고유의 스크롤 그대로임 */
  var HX = 0, coarse = matchMedia('(hover: none) and (pointer: coarse)');
  function atX() { return $('#hx') ? HX : $('#tbl').scrollLeft; }
  function sx(v) { var a = $('#hx'), b = a || $('#tbl'); b.scrollLeft = v; HX = b.scrollLeft; if (a) $('#hh').scrollLeft = HX; }
  function pair(fits) {   // 머리줄과 내용을 나란히. 손댄 쪽이 다른 쪽을 끌고 감
    var a = $('#hx'), h = $('#hh'), on = a, st = null;
    if (fits) {   // 옆으로 움직일 것이 없으면 옆으로 민 것을 브라우저가 「뒤로 가기」로 여기지 않게
      a.addEventListener('touchstart', function (e) { st = e.touches[0]; st = { x: st.clientX, y: st.clientY }; }, { passive: true });
      a.addEventListener('touchmove', function (e) { var t = e.touches[0]; if (st && e.cancelable && a.scrollWidth <= a.clientWidth && Math.abs(t.clientX - st.x) > Math.abs(t.clientY - st.y)) e.preventDefault(); }, { passive: false });
    }
    [a, h].forEach(function (x) { x.addEventListener('touchstart', function () { on = x; }, { passive: true }); x.addEventListener('scroll', function () { if (x !== on || !x.isConnected || !x.clientWidth) return; HX = Math.max(0, x.scrollLeft); (x === a ? h : a).scrollLeft = HX; }, { passive: true }); });
  }
  $('#tbl').addEventListener('scroll', function () { while (shown < view.length && this.scrollTop + this.clientHeight > this.scrollHeight - 1500) more(); }, { passive: true });
  addEventListener('resize', function () { if (tabNow === 4 && !$('#layer').innerHTML) legions(); if (tabNow === 1 && !$('#layer').innerHTML && document.activeElement !== $('#q')) list(); });
  $('#qh').outerHTML = qbox('q'); var QS = seek('q', function () { Q = QS.val(); list(); });
  function sortBy(k) { if (U.s === k) U.d = -U.d; else { U.s = k; U.d = k === 'score' ? -1 : 1; } store('ch_ui2', U); list(); }
  $('#so').onchange = function () { U.s = this.value; U.d = U.s === 'score' ? -1 : 1; store('ch_ui2', U); list(); }; $('#dir').onclick = function () { U.d = -U.d; store('ch_ui2', U); list(); };
  var DICE = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><g fill="currentColor" stroke="none"><circle cx="8.3" cy="8.3" r="1.55"/><circle cx="15.7" cy="8.3" r="1.55"/><circle cx="12" cy="12" r="1.55"/><circle cx="8.3" cy="15.7" r="1.55"/><circle cx="15.7" cy="15.7" r="1.55"/></g></svg>';
  $('#dz').innerHTML = DICE; $('#dz').onclick = dice;
  $('#act').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.bk) return goBack(); if (b.dataset.all) F = {}; else F[b.dataset.k] = F[b.dataset.k].filter(function (v) { return v !== b.dataset.v; }); list(); };
  $('#tbl').onclick = function (e) { var b = e.target.closest('[data-s]'); if (b) return sortBy(b.dataset.s); b = e.target.closest('tr[data-i]'); if (!b) return; var o = view[+b.dataset.i]; if (e.target.closest('td.ct')) return tagBox(o); if (e.target.closest('td.cm')) return noteBox(o); var cs = e.target.closest('td.cs'); card(o, view.slice()); if (cs && $('#pt')) $('#pt').click(); };
  $('#tbl').onkeydown = function (e) { if (e.key === 'Enter' && e.target.dataset.i) card(view[+e.target.dataset.i], view.slice()); };
  /* 돌아가기: 태그 등을 눌러 다른 목록으로 가기 전의 검색, 조건, 정렬, 위치를 기억 */
  var trail = [];
  function leave() { trail.push({ t: tabNow, F: JSON.stringify(F), Q: Q, U: { s: U.s, d: U.d }, top: $('#tbl').scrollTop, left: atX(), n: shown, g: LG, y: $('#lg1').scrollTop, c: stat, w: scrollY, m: TM, tt: TT }); if (trail.length > 12) trail.shift(); }
  function goBack() {
    var p = trail.pop(); if (!p) return; F = JSON.parse(p.F); Q = p.Q; QS.set(Q); U = p.U; store('ch_ui2', U); LG = p.g; stat = p.c; TM = p.m; TT = p.tt; tab(p.t); if (p.t === 2) scrollTo(0, p.w);
    if (p.t === 1) { while (shown < p.n && shown < view.length) more(); sx(p.left); $('#tbl').scrollTop = p.top; } else if (p.t === 4) $('#lg1').scrollTop = p.y;
  }
  function only(k, v) { leave(); F = {}; $('#layer2').innerHTML = ''; F[k] = [v]; Q = ''; QS.set(''); close(); tab(1); }

  /* ── 겹쳐 뜨는 창 ── */
  var onClose = null;
  function sheet(h, name, guard) { pend = null; $('#toast').hidden = true; $('#layer').innerHTML = '<div class="dim"><div class="sheet" role="dialog" aria-modal="true" aria-label="' + E(name) + '">' + h + '</div></div>'; onClose = guard || null; document.body.style.overflow = 'hidden'; $('.dim').onclick = function (e) { if (e.target === this) close(true); }; return $('.sheet'); }
  function close(ask) { if (!$('#layer').innerHTML) return; if (ask && busy) return; if (!flush2()) return; if (ask && onClose && !onClose()) return; $('#layer').innerHTML = ''; onClose = null; document.body.style.overflow = ''; }
  document.addEventListener('keydown', function (e) { if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !$('#layer3').shut && !$('#layer2').innerHTML && !typing()) { var c = $('#layer .sheet'); if (c && c.step) { e.preventDefault(); return c.step(e.key === 'ArrowLeft' ? -1 : 1); } } if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && !e.ctrlKey && !e.metaKey && !$('#layer3').shut && !$('#layer2').innerHTML && !typing()) { var c2 = $('#layer .sheet'); if (c2 && c2.vert) { e.preventDefault(); return c2.vert(e.key === 'ArrowUp' ? -1 : 1); } } if (e.key !== 'Escape') return; if ($('#layer3').shut) return $('#layer3').shut(); if ($('#layer2').innerHTML) $('#layer2').innerHTML = ''; else close(true); });

  /* 화면이 새로 읽혀도 같은 사람을 찾아감 */
  function same2(o) { return X.rows.filter(function (r) { return r === o; })[0] || X.rows.filter(function (r) { return r.r === o.r && r.name === o.name; })[0] || X.rows.filter(function (r) { return CH.eq(X.cols, r, o); })[0]; }
  /* 설명을 쓰던 중이면 다른 곳으로 가기 전에 저장. 저장하지 못하면 false */
  var pend = null;
  function flush2() { if (!pend) return true; return pend(); }
  /* 설명 보기와 바로 고치기 (상세정보와 명단의 설명 창이 함께 씀). now: 지금 사람 */
  function noter(s, now) {
    function view2() { var r = now(); s.classList.remove('wr'); $('#nd').hidden = true; $('#nb').innerHTML = '<button id="nt2"' + (r.note ? '' : ' class="no"') + '>' + (r.note ? E(r.note) : '눌러서 설명 적기') + '</button>'; $('#nt2').onclick = write; }
    /* 설명 바로 고치기: 완료, 닫기, ‹ ›, 다른 단추 어느 쪽으로 가도 저장됨 */
    function write() {
      if (!D.connected()) { s.querySelector('.err').textContent = say(new Error('LOGIN_REQUIRED')); return; } var r = now(); s.classList.add('wr'); $('#nd').hidden = false; $('#nb').innerHTML = '<textarea class="in" id="na2" aria-label="설명" placeholder="이 사람이 누구인지 적어 두세요"></textarea>'; var a = $('#na2'), was = r.note || ''; a.value = was; function fit() { a.style.height = 'auto'; a.style.height = Math.max(110, a.scrollHeight + 2) + 'px'; } fit(); a.oninput = fit; a.focus({ preventScroll: true }); a.setSelectionRange(a.value.length, a.value.length); setTimeout(function () { if (a.isConnected) a.scrollIntoView({ block: 'nearest' }); }, 60);
      pend = function () {
        var v = a.value.trim(), o = now(); if (v === (was || '').trim()) { pend = null; return true; }
        try { act({ n: o.name, ens: ['note'], ops: [{ t: 'edit', o: o, p: { note: v } }] }); } catch (e) { s.querySelector('.err').textContent = say(e); if (e.message === 'LOGIN_REQUIRED') bans(); return false; }
        pend = null; var nm2 = o.name, rr = o.r; now(); said = { m: '「' + nm2 + '」 설명을 고쳤습니다', f: function () { var q = X.rows.filter(function (x) { return x.r === rr && x.name === nm2; })[0]; if (!q) return toast(say(new Error('MOVED'))); try { act({ n: nm2, ens: ['note'], ops: [{ t: 'edit', o: q, p: { note: was } }] }); toast('되돌렸습니다'); if ($('#layer .sheet') === s && !pend) { now(); view2(); } } catch (e) { toast(say(e)); } } }; toast(said.m, said.f); return true;
      };
      a.onblur = function () { setTimeout(function () { if (a.isConnected && pend && document.activeElement !== a && !document.hidden) { if (flush2()) { view2(); left = Date.now(); } } }, 160); };
    }
    return { view: view2, write: write };
  }
  function head(c) { return c.k === 'note' && c.h === '비고' ? '설명' : c.h; }
  function card(r, L, o2) {
    o2 = o2 || {}; var at0 = L ? L.indexOf(r) : -1, step = null, ec = ''; if (at0 < 0 || L.length < 2) L = null; if (L) step = function (d) { var wr = !!pend || Date.now() - left < 900; if (!flush2()) return; for (var i = at0 + d; i >= 0 && i < L.length; i += d) { var o = same2(L[i]); if (o) { L[i] = o; return card(o, L, { write: wr }); } } };
    tagOrder(); replan(); var vert = null, L0 = L, sw = where(r), L4 = tabNow === 4, ak = aka(r), mk = mark2(r), top = o2.dice ? '<div class="nv"><button id="dc" class="dc" aria-label="다른 사람 뽑기">' + DICE + '</button></div>' : L ? '<div class="nv"><button id="pv" aria-label="앞사람"' + (at0 ? '' : ' disabled') + '>‹</button><span>' + (at0 + 1) + '/' + L.length + '</span><button id="nx" aria-label="뒷사람"' + (at0 < L.length - 1 ? '' : ' disabled') + '>›</button></div>' : '';
    var s = sheet('<div class="hd"><h2>' + E(ak.n) + (mk ? ' <span class="id">' + E(mk) + '</span>' : '') + '</h2>' + top + '</div>' + (ak.a.length ? '<p class="ak">이명 ' + E(ak.a.join(', ')) + '</p>' : '') + (sw ? '<p class="st">' + E(sw) + '</p>' : '') + '<div class="duo"><div id="ph"></div><dl>' + vis().filter(function (c) { return c.k !== 'name' && c.k !== 'note' && c.k !== 'tag' && c.k !== 'score'; }).map(function (c) {
      var v = r[c.k];
      return '<dt>' + E(c.h) + '</dt><dd' + (v && v.length ? '>' + E(show(v, c.k)) : ' class="no">' + (c.k === 'grade' ? NONE : '비어 있음')) + '</dd>';
    }).join('') + (has('tag') ? '<dt>총점</dt><dd>' + (ptOf(r) === null ? '<span class="no2">– ' + ((r.tag || []).length ? '태그에 아직 점수가 없음' : '태그 없음') + '</span>' : '<button id="pt" aria-expanded="false"><b>' + ptOf(r) + '점</b> 내역 ▾</button>') + '</dd>' : '') + '</dl></div><div id="pu" class="pu" hidden></div>' + (X.cols.some(function (c) { return c.k === 'tag'; }) ? '<div class="tgs"><div class="l">태그' + ((r.tag || []).length ? '<button id="si">비슷한 캐릭터 ›</button>' : '') + '</div>' + ((r.tag || []).length ? '<div class="chips sm">' + ord(r.tag).map(function (t) { return '<button class="chip" data-t="' + E(t) + '">#' + E(t) + '</button>'; }).join('') + '</div>' : '<span class="no">비어 있음</span>') + '</div>' : '') + '<div class="ds"><div class="l"><span>설명</span><button id="nd" hidden>완료</button></div><div id="nb"></div></div><div class="foot"><p class="err"></p><button class="main" id="ed">수정</button><div class="act3"><button class="plain" id="sm">' + (sw ? '자리 옮기기' : '군단에 배치') + '</button><button class="plain" id="cp">정보 복사</button>' + (L4 ? '<button class="plain" id="so2"' + (sw ? '' : ' disabled') + '>군단에서 빼기</button>' : '<button class="plain red" id="rm">삭제</button>') + '</div><button class="plain" id="cl">닫기</button><button id="vd" hidden></button></div>', r.name);
    s.onclick = function (e) { var t = e.target.closest('[data-t]'); if (t && flush2()) only('tag', t.dataset.t); }; album(r, L, at0); if (L || o2.dice) { s.classList.add('nav'); swipe(s, L ? step : function () { if (flush2()) o2.dice(); }); } if (step) { s.step = step; $('#pv').onclick = function () { step(-1); }; $('#nx').onclick = function () { step(1); }; } if (o2.dice) $('#dc').onclick = function () { if (flush2()) o2.dice(); };
    function now() { r = same2(r) || r; return r; }
    /* 군단에서 연 상세정보: 위아래로 다음 조·앞 조의 같은 자리. 빈자리는 건너뜀 */
    if (L4 && L0 && !L0.flat2) {
      vert = { to: function (d) { var z = seatOf(now()); if (!z || z.why) return null; for (var t = z.t + d; t >= 1 && t <= NT; t += d) { var l = at(z.g, t, z.p); if (l.length) return { r: l[0], n: t + '조 ' + rank(z.g, t, z.p), m: l[0].name }; } return null; },
        go: function (d) { if (!flush2()) return; replan(); var x = vert.to(d); if (!x) { toast(d > 0 ? '아래 조에는 이 자리에 사람이 없습니다' : '위 조에는 이 자리에 사람이 없습니다'); return; } var i = L0.findIndex(function (q) { return q.r === x.r.r && q.name === x.r.name; }); if (i >= 0) L0[i] = x.r; else L0 = [x.r].concat(L0); card(x.r, L0); var n = $('#layer .sheet'); if (n !== s) n.classList.add(d > 0 ? 'inu' : 'ind'); } };
      s.vert = vert.go; updown(s, vert); var nxt = vert.to(1); if (nxt) { $('#vd').hidden = false; $('#vd').innerHTML = '<span>' + (coarse.matches ? '맨 아래에서 위로 밀기' : '↓ 키') + '</span> ' + E(nxt.n) + ' <b>' + E(nxt.m) + '</b>'; $('#vd').onclick = function () { vert.go(1); }; }
    }
    var N = noter(s, now), view2 = N.view, write = N.write;
    view2(); $('#nd').onclick = function (e) { e.stopPropagation(); if (flush2()) view2(); }; if (o2.write) { write(); } if (said) { toast(said.m, said.f); said = null; }
    function go(fn) { return function () { if (busy || !flush2()) return; said = null; now(); fn(); }; }
    $('#cl').onclick = function () { close(true); }; $('#ed').onclick = go(function () { form(r); });
    $('#cp').onclick = go(function () { view2(); copy(plainText(r)).then(function (ok) { toast(ok ? '「' + r.name + '」 정보를 복사했습니다' : '복사하지 못했습니다'); }); });
    if ($('#pt')) $('#pt').onclick = function (e) {
      e.stopPropagation(); var b = $('#pu'), q = now(), l = ord(q.tag).filter(function (t, i, a) { return a.indexOf(t) === i; }), y = l.filter(function (t) { return PT[t] !== undefined; }).map(function (t, i) { return [t, PT[t], i]; }).sort(function (a, c) { return c[1] - a[1] || a[2] - c[2]; }), no = l.filter(function (t) { return PT[t] === undefined; });
      b.hidden = !b.hidden; this.setAttribute('aria-expanded', String(!b.hidden)); b.innerHTML = '<p>' + y.map(function (x) { return '<span>#' + E(x[0]) + ' <b>' + x[1] + '</b></span>'; }).join(' + ') + ' = <b>' + ptOf(q) + '점</b></p>' + (no.length ? '<small>아직 점수를 안 매긴 태그: ' + no.map(function (t) { return '#' + E(t); }).join(' ') + '</small>' : '');
    };
    if ($('#si')) $('#si').onclick = function (e) { e.stopPropagation(); go(function () { simBox(r, function () { var q = same2(r); if (!q) return; if (L0) { var i = L0.findIndex(function (x) { return x === q || x.r === q.r && x.name === q.name; }); if (i >= 0) L0[i] = q; } card(q, L0, o2.dice ? { dice: o2.dice } : null); }); })(); };
    $('#sm').onclick = go(function () { moving = r; var z = seatOf(r); $('#layer2').innerHTML = ''; close(); if (z && z.g) LG = z.g; tab(4); });
    if ($('#so2')) $('#so2').onclick = go(function () { if (undoable({ n: r.name, ops: [{ t: 'edit', o: r, p: out(r) }] }, [r], '「' + full(r) + '」 군단에서 뺐습니다')) { close(); legions(); } });
    if ($('#rm')) $('#rm').onclick = go(function () { if (!confirm('「' + full(r) + '」을(를) 명단에서 지울까요?\n엑셀에서도 그 줄이 지워' + (sw ? '지고, 군단 자리도 빕니다.' : '집니다.'))) return; run(s, { n: r.name, ops: [{ t: 'del', o: r }] }, '「' + r.name + '」을(를) 지웠습니다'); });
  }
  /* 상세정보를 옆으로 밀어 다음 사람으로. 위아래 스크롤과 헷갈리지 않게 방향을 먼저 정함 */
  function swipe(s, go) {
    var a = null; function back() { s.style.transition = 'transform .16s'; s.style.transform = ''; }
    s.addEventListener('touchstart', function (e) { var t = e.touches[0]; if (a && a.d) back(); a = e.touches.length > 1 || s.classList.contains('wr') || e.target.closest('.strip, input, textarea') ? null : { x: t.clientX, y: t.clientY, at: e.timeStamp, d: '' }; }, { passive: true });
    s.addEventListener('touchmove', function (e) {
      if (!a) return; if (e.touches.length > 1) { if (a.d) back(); a = null; return; } var t = e.touches[0], x = t.clientX - a.x, y = t.clientY - a.y;
      if (!a.d) { if (Math.abs(x) < 9 && Math.abs(y) < 9) return; if (Math.abs(x) < Math.abs(y) * 1.4) { a = null; return; } a.d = 'x'; }
      if (e.cancelable) e.preventDefault(); a.m = x; s.style.transition = 'none'; s.style.transform = 'translateX(' + x * .55 + 'px)';
    }, { passive: false });
    function end(e) { var b = a; a = null; if (!b || !b.d) return; var m = b.m || 0, fast = Math.abs(m) > 28 && Math.abs(m) / Math.max(1, e.timeStamp - b.at) > .28; if (e.type === 'touchend' && (Math.abs(m) > 70 || fast)) go(m < 0 ? 1 : -1); var n = $('#layer .sheet'); if (n && n !== s) n.classList.add(m < 0 ? 'inr' : 'inl'); else back(); }
    s.addEventListener('touchend', end); s.addEventListener('touchcancel', end);
  }
  /* 더 내릴 것이 없을 때 한 번 더 위로 밀면 다음 조, 맨 위에서 아래로 당기면 앞 조.
     맨 끝에 닿은 채로 새로 민 것만 받으므로, 읽으며 내리다가 저절로 넘어가지 않음 */
  function updown(s, v) {
    var a = null, tip = null, GOAL = 74;
    function done() { s.style.transition = 'transform .16s'; s.style.transform = ''; if (tip) tip.remove(); tip = null; }
    s.addEventListener('touchstart', function (e) {
      if (a && a.d) done(); a = null; if (e.touches.length > 1 || s.classList.contains('wr') || e.target.closest('input, textarea')) return; var t = e.touches[0];
      a = { x: t.clientX, y: t.clientY, up: s.scrollTop + s.clientHeight >= s.scrollHeight - 2, dn: s.scrollTop <= 0, d: 0 };
    }, { passive: true });
    s.addEventListener('touchmove', function (e) {
      if (!a) return; if (e.touches.length > 1) { if (a.d) done(); a = null; return; } var t = e.touches[0], x = t.clientX - a.x, y = t.clientY - a.y;
      if (!a.d) {
        if (Math.abs(x) < 4 && Math.abs(y) < 4) return; if (Math.abs(y) < Math.abs(x) * 1.2 || !(y < 0 ? a.up : a.dn)) { a = null; return; }
        if (!e.cancelable) { a = null; return; } a.d = y < 0 ? 1 : -1; a.t = v.to(a.d); tip = document.createElement('div'); tip.className = 'vt ' + (a.d > 0 ? 'lo' : 'hi'); document.body.appendChild(tip);
      }
      if (e.cancelable) e.preventDefault(); var m = Math.max(0, -y * a.d); a.m = m; s.style.transition = 'none'; s.style.transform = 'translateY(' + (-a.d * m * (a.t ? .45 : .15)) + 'px)';
      tip.innerHTML = a.t ? (a.d > 0 ? '↓ ' : '↑ ') + E(a.t.n) + ' <b>' + E(a.t.m) + '</b>' : (a.d > 0 ? '마지막 조입니다' : '첫 조입니다'); tip.classList.toggle('on', !!a.t && m > GOAL); tip.style.opacity = Math.min(1, m / 40);
    }, { passive: false });
    function end(e) { var b = a; a = null; if (!b || !b.d) return; done(); if (e.type === 'touchend' && b.t && b.m > GOAL) v.go(b.d); }
    s.addEventListener('touchend', end); s.addEventListener('touchcancel', end);
  }
  var said = null, left = 0;
  function plainText(r) {
    var a = aka(r), y = String(r.birth || ''), l = [a.n + (a.a.length ? ' (이명: ' + a.a.join(', ') + ')' : ''), [/^\d{4}$/.test(y) ? y + '년생' : y, bare(r.job), r.nation].filter(Boolean).join(' / '), where(r) || r.grade || ''];
    if ((r.tag || []).length) l.push('태그: ' + ord(r.tag).join(', ')); X.cols.forEach(function (c) { if (/^x\d+$/.test(c.k) && r[c.k]) l.push(c.h + ': ' + r[c.k]); }); if (r.note) l.push('설명: ' + r.note); return l.filter(Boolean).join('\n');
  }
  /* 나스 앱(http)에서는 새 복사 방식이 막혀 있어 옛 방식으로 */
  async function copy(t) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(t); return true; } } catch (e) { }
    var a = document.createElement('textarea'); a.value = t; a.readOnly = true; a.style.cssText = 'position:fixed;left:0;top:0;opacity:0;font-size:16px'; document.body.appendChild(a); a.select(); a.setSelectionRange(0, t.length); var ok = false; try { ok = document.execCommand('copy'); } catch (e) { } a.remove(); return ok;
  }
  /* 아무나 한 명: 지금 찾은 목록에서, 한 바퀴 돌 때까지 안 겹치게 */
  var drawn = {};
  function dice() { if (!view.length) return toast('뽑을 캐릭터가 없습니다.'); var k = function (r) { return r.r + '|' + r.name; }, l = view.filter(function (r) { return !drawn[k(r)]; }); if (!l.length) { var last = dice.l; drawn = {}; l = view.filter(function (r) { return view.length < 2 || k(r) !== last; }); } var r = l[Math.floor(Math.random() * l.length)]; drawn[k(r)] = 1; dice.l = k(r); card(same2(r) || r, null, { dice: dice }); }
  function run(s, c, ok) { try { act(c); close(); toast(ok); return true; } catch (e) { s.querySelector('.err').textContent = say(e); if (e.message === 'LOGIN_REQUIRED') bans(); return false; } }

  /* ── 사진: 지정한 폴더들 아래에서 캐릭터 이름과 같은 폴더를 찾아 보여줌 (보기만 함) ── */
  var PH = load('ch_photos') || [], PX = load('ch_pix') || null, scan = null, shots = {}, PL = load('ch_loose') || [];
  function fold(s) { return nz(s).replace(/[()\[\]_\-.]+/g, '_').replace(/^_+|_+$/g, ''); }
  function rootSig() { return PH.map(function (p) { return p.id; }).join() + '|' + PL.map(function (p) { return p.id; }).join(); }
  function isPic(f) { return f.file && (/^image\//.test(f.file.mimeType || '') || /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif|tiff?)$/i.test(f.name)); }
  /* 이름 폴더의 위치만 미리 찾아 둠. 이름이 맞는 폴더 안은 열어 볼 때 읽음 */
  function lookup(force) {
    if (scan || !(PH.length || PL.length) || !D.connected()) return scan; if (!force && PX && PX.s === rootSig() && Date.now() - PX.at < 864e5) return null;
    var names = who(), out = [], loose = [], seen = {}, n = 0, fail = 0, s = rootSig(), q = PH.map(function (p) { return { id: p.id, d: 0 }; }).concat(PL.map(function (p) { return { id: p.id, d: 0, l: 1 }; }));
    function hit(k) { return names[k] || k.split('_').some(function (_, i, a) { return i && names[a.slice(0, i).join('_')]; }); }
    async function one() {
      var x; while ((x = q.shift())) {
        var sk = (x.l ? 'l' : 'f') + x.id; if (seen[sk] || n >= 6000) continue; seen[sk] = 1; n++;
        try { (await D.kids(x.id)).forEach(function (f) { if (x.l) { if (f.folder) { if (x.d < 7 && f.folder.childCount !== 0) q.push({ id: f.id, d: x.d + 1, l: 1 }); } else if (isPic(f)) loose.push([fold(f.name.replace(/\.[^.]+$/, '')), f.id, x.id]); return; } if (!f.folder) return; var k = fold(f.name); out.push([k, f.id, f.name]); if (!hit(k) && x.d < 7 && f.folder.childCount !== 0) q.push({ id: f.id, d: x.d + 1 }); }); }
        catch (e) { if (e.message === 'OFFLINE' || e.message === 'LOGIN_REQUIRED') throw e; fail++; }
      }
    }
    async function lane(live) { for (;;) { live.n++; try { await one(); } finally { live.n--; } if (!live.n && !q.length) return; if (!q.length) await new Promise(function (ok) { setTimeout(ok, 40); }); } }
    var live = { n: 0 };
    scan = Promise.all([1, 2, 3, 4, 5, 6].map(function () { return lane(live); })).then(function () { if (s !== rootSig()) return; PX = { at: Date.now(), s: s, f: out, l: loose, bad: fail }; shots = {}; PM = {}; store('ch_pmem', PM); store('ch_pix', PX); }).finally(function () { scan = null; if (tabNow === 3 && !typing() && !$('#layer').innerHTML) setting(); if (s !== rootSig()) lookup(true); });
    scan.catch(function () { }); return scan;
  }
  /* 이 이름(폴더나 파일)이 이 사람 것인지. own: 생년·직업까지 맞음, uniq: 이 사람만 쓰는 이름, shared: 동명이인과 같이 쓰는 이름 */
  function kin(k, r, file) {
    var ix = who(), y = year(r), ids = [y && String(y), fold(r.birth || ''), fold(bare(r.job))].filter(Boolean), a = aka(r).k, i, n, rest;
    for (i = 0; i < a.length; i++) {
      n = a[i]; if (k === n) return ix[n].length > 1 ? 'shared' : 'uniq'; if (k.indexOf(n) !== 0) continue; rest = k.slice(n.length);
      if (rest[0] === '_' && ids.indexOf(rest.slice(1)) >= 0) return 'own'; if (!file || ix[k]) continue;   // 「강백호2」라는 사람이 따로 있으면 그 사람 것
      if (/^_?\d{1,3}$/.test(rest)) return ix[n].length > 1 ? 'shared' : 'uniq'; var m = rest.match(/^_(.+?)_?\d{1,3}$/); if (ids.indexOf(rest.replace(/^_/, '')) >= 0 || (m && ids.indexOf(m[1]) >= 0)) return 'own';
    }
    return null;
  }
  function dirs(r) {
    if (!PX) return { f: [], l: [], n: 0 }; var F0 = [], L0 = [], has = {}, first = {}; aka(r).k.forEach(function (n) { first[n[0]] = 1; });
    PX.f.forEach(function (x) { var c = first[x[0][0]] && kin(x[0], r); if (c) { has[c] = 1; F0.push([c, x]); } }); (PX.l || []).forEach(function (x) { var c = first[x[0][0]] && kin(x[0], r, true); if (c) { has[c] = 1; L0.push([c, x]); } });
    var some = aka(r).k.some(function (n) { return who()[n].length > 1; }), mine = has.own || (has.uniq && some), pickd = function (l) { return l.filter(function (e) { return !(mine && e[0] === 'shared'); }).map(function (e) { return e[1]; }); }, a = pickd(F0), b = pickd(L0);
    return { f: a, l: b.sort(function (p, q) { return col.compare(p[0], q[0]); }), n: a.length + b.length, shared: !mine && !!has.shared };
  }
  function shot(f) { var t = f.thumbnails && f.thumbnails[0] || {}, o = f['@microsoft.graph.downloadUrl']; return { id: f.id, n: f.name, s: (t.medium || t.large || t.small || {}).url || o, l: (t.large || t.medium || {}).url || o, o: o }; }
  /* 낱장: 그 폴더의 목록을 한 번 읽어 두고, 이 사람 것만 골라 씀 */
  async function singles(l) { var by = {}; l.forEach(function (x) { by[x[2]] = 1; }); var got = {}; await Promise.all(Object.keys(by).map(async function (id) { var k = 'l' + id, c = shots[k]; if (!c || Date.now() - c.at >= 18e5) { c = shots[k] = { at: Date.now(), p: D.kids(id, true) }; c.p.catch(function () { delete shots[k]; }); } (await c.p).forEach(function (f) { got[f.id] = f; }); })); return l.map(function (x) { return got[x[1]]; }).filter(Boolean).map(shot).filter(function (x) { return x.s; }); }
  function pics(ids) {   // 한 번 읽은 목록은 30분 동안 다시 안 읽음
    var k = ids.join(), c = shots[k]; if (c && Date.now() - c.at < 18e5) return c.p;
    var p = (async function () {
      var seen = {};
      async function walk(id, d, out) { if (seen[id]) return; seen[id] = 1; var l = await D.kids(id, true); l.sort(function (a, b) { return col.compare(a.name, b.name); }); l.filter(isPic).forEach(function (f) { out.push(shot(f)); }); if (d < 4) for (var i = 0; i < l.length; i++) if (l[i].folder && l[i].folder.childCount !== 0) await walk(l[i].id, d + 1, out); return out; }
      var parts = await Promise.all(ids.map(async function (id) { return walk(id, 0, []); })); return [].concat.apply([], parts.map(function (x) { return x || []; })).filter(function (x) { return x.s; });
    })();
    shots[k] = { at: Date.now(), p: p }; p.catch(function () { delete shots[k]; }); return p;
  }
  /* ── 대표사진: 상세정보에는 한 장만. 더보기를 누르면 나머지를 읽음 ── */
  /* ── 사진 추가: 이름 폴더가 있으면 거기, 없으면 낱장 폴더로. 있던 사진은 절대 덮어쓰지 않음 ── */
  var upping = false;
  function askPhotos(r, say3, done) {
    var d = dirs(r), dir = d.f.length ? d.f[0][1] : PL[0] && PL[0].id; if (upping) return toast('앞의 사진을 올리는 중입니다. 끝난 뒤 다시 해 주세요.');
    if (!dir) return toast('이름 폴더가 없는 캐릭터입니다. 설정에서 낱장 사진 폴더를 먼저 지정해 주세요.'); var i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = true; i.id = 'uf'; i.style.display = 'none'; var o = $('#uf'); if (o) o.remove(); document.body.appendChild(i);
    i.onchange = function () { var l = [].slice.call(i.files || []); i.remove(); if (l.length) upload(r, l, dir, !d.f.length, say3).then(done); }; i.click();
  }
  /* 앱이 이 사람 사진으로 알아보는 이름: 강백호1. 동명이인이 있으면 강백호_1920_1 */
  function pure(s) { return String(s).replace(/[\\\/:*?"<>|#%\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, ''); }
  function stems(r) {
    var n = pure(aka(r).n), y = pure(r.birth || ''), j = pure(bare(r.job)), l = [n]; if (y) l.push(n + '_' + y + '_'); if (j) l.push(n + '_' + j + '_');
    var ok = l.filter(function (s) { for (var i = 1; i < 60; i++) { var k = kin(fold(s + i), r, true); if (k === 'own' || k === 'uniq') return true; } }); return ok.length ? ok[0] : n;
  }
  async function upload(r, l, dir, loose, say3) {
    upping = true; say3('올리는 중…'); var ok = [], bad = 0, why = '', stem = loose ? stems(r) : pure(aka(r).n), n = 0, seen = {};
    try {
      (await D.kids(dir)).forEach(function (f) { seen[nz(f.name.replace(/\.[^.]+$/, ''))] = 1; });
      for (var i = 0; i < l.length; i++) {
        say3('올리는 중 ' + (i + 1) + '/' + l.length); var f = l[i], x = (f.name.match(/\.(jpe?g|png|gif|webp|heic|heif|bmp|avif|tiff?)$/i) || [])[1] || ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif' })[f.type]; if (!x) { bad++; why = '사진 파일이 아닙니다'; continue; } if (f.size > 6e7) { bad++; why = '60MB가 넘는 사진입니다'; continue; } x = x.toLowerCase().replace('jpeg', 'jpg');
        try {
          for (var t = 0, m = null; !m && t < 40; t++) { do n++; while (seen[nz(stem + n)] || (loose && n < 900 && !kin(fold(stem + n), r, true))); m = await D.put(dir, stem + n + '.' + x, f); }
          if (!m) throw new Error('빈 번호를 찾지 못했습니다'); seen[nz(stem + n)] = 1; ok.push(m.id); if (loose && PX) PX.l = (PX.l || []).concat([[fold(stem + n), m.id, dir]]);
        } catch (e) { bad++; why = e.message === 'OFFLINE' ? '인터넷이 끊겼습니다' : say(e); if (e.message === 'OFFLINE' || e.message === 'LOGIN_REQUIRED') { bad += l.length - i - 1; break; } }
      }
    } catch (e) { bad = l.length; why = e.message === 'OFFLINE' ? '인터넷에 연결되지 않았습니다' : say(e); }
    upping = false; if (ok.length) { store('ch_pix', PX); var d = dirs(r); delete PM[memKey(d)]; store('ch_pmem', PM); Object.keys(shots).forEach(function (k) { if (k.indexOf(dir) >= 0 || d.f.some(function (y) { return k.indexOf(y[1]) >= 0; })) delete shots[k]; }); }
    toast(ok.length ? '「' + aka(r).n + '」 사진 ' + ok.length + '장을 올렸습니다' + (bad ? '. ' + bad + '장은 못 올렸습니다: ' + why : '') : '사진을 올리지 못했습니다: ' + why); return ok;
  }

  /* ── 대표사진 맞추기: 사진은 그대로 두고, 어디를 얼마나 크게 보일지만 기억 ── */
  var CP = load('ch_crops') || {};
  function fitTo(z, cx, cy, iw, ih, W, H) { var s = Math.max(W / iw, H / ih) * z, w = iw * s, h = ih * s, a = W / 2 / w, b = H / 2 / h; cx = Math.min(1 - a, Math.max(a, cx)); cy = Math.min(1 - b, Math.max(b, cy)); return { w: w, h: h, x: W / 2 - cx * w, y: H / 2 - cy * h, cx: cx, cy: cy }; }
  function lay(m, c) { function go2() { var f = fitTo(c[0], c[1], c[2], m.naturalWidth || 3, m.naturalHeight || 4, 300, 400); m.style.cssText = 'position:absolute;max-width:none;object-fit:fill;width:' + f.w / 3 + '%;height:' + f.h / 4 + '%;left:' + f.x / 3 + '%;top:' + f.y / 4 + '%'; } if (m.complete && m.naturalWidth) go2(); else m.addEventListener('load', go2); }
  function saveCrop(r, id, c) { RP[repKey(r)] = id; CP[id] = c; var used = {}; Object.keys(RP).forEach(function (k) { used[RP[k]] = 1; }); Object.keys(CP).forEach(function (k) { if (!used[k]) delete CP[k]; }); keepGrades(); }
  function frame(z, p, r, src, after) {
    var me = z.firstChild, b = document.createElement('div'), c = repId(r) === p.id && CP[p.id], q = c ? { z: c[0], x: c[1], y: c[2] } : null, W, H, iw = 0, ih = 0, pt = {}, last = null; b.className = 'fr'; b.innerHTML = '<p>사진을 밀고 벌려서 틀에 맞추세요</p><div class="fw"><img alt="" draggable="false"><i></i></div><div class="fz"><span aria-hidden="true">−</span><input type="range" min="0" max="100" step="1" aria-label="확대"><span aria-hidden="true">+</span></div><div class="fb"><button id="fx">취소</button><button id="f0">처음대로</button><button id="fk" disabled>완료</button></div>';
    me.appendChild(b); var m = b.querySelector('img'), w = b.querySelector('.fw'), hole = b.querySelector('i'), g = b.querySelector('input');
    function start0() { var s = fitTo(1, .5, .5, iw, ih, W, H); return { z: 1, x: .5, y: (H / 2 + (s.h - H) * .22) / s.h }; }
    function size() { var R = w.getBoundingClientRect(); W = Math.min(R.width - 40, (R.height - 24) * 3 / 4, 420); H = W * 4 / 3; hole.style.cssText = 'width:' + W + 'px;height:' + H + 'px;left:' + (R.width - W) / 2 + 'px;top:' + (R.height - H) / 2 + 'px'; w.L = (R.width - W) / 2; w.T = (R.height - H) / 2; put(); }
    function put() { if (!iw) return; if (!q) q = start0(); q.z = Math.min(6, Math.max(1, q.z)); var f = fitTo(q.z, q.x, q.y, iw, ih, W, H); q.x = f.cx; q.y = f.cy; q.w = f.w; q.h = f.h; m.style.cssText = 'width:' + f.w + 'px;height:' + f.h + 'px;transform:translate(' + (w.L + f.x) + 'px,' + (w.T + f.y) + 'px)'; g.value = Math.log(q.z) / Math.log(6) * 100; }
    /* (px, py) 자리를 붙든 채 크기만 바꿈 */
    function zoom2(to, px, py) { if (!iw) return; to = Math.min(6, Math.max(1, to)); var R = w.getBoundingClientRect(), dx = px - R.left - w.L - W / 2, dy = py - R.top - w.T - H / 2, k = to / q.z; q.x += dx / q.w - dx / (q.w * k); q.y += dy / q.h - dy / (q.h * k); q.z = to; put(); }
    function mid2() { var l = Object.keys(pt).map(function (k) { return pt[k]; }); return l.length > 1 ? { x: (l[0].x + l[1].x) / 2, y: (l[0].y + l[1].y) / 2, d: Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y) || 1 } : l.length ? { x: l[0].x, y: l[0].y, d: 0 } : null; }
    w.onpointerdown = function (e) { if (e.button) return; e.preventDefault(); try { w.setPointerCapture(e.pointerId); } catch (x) { } pt[e.pointerId] = { x: e.clientX, y: e.clientY }; last = mid2(); };
    w.onpointermove = function (e) { if (!pt[e.pointerId] || !iw) return; pt[e.pointerId] = { x: e.clientX, y: e.clientY }; var n = mid2(); q.x -= (n.x - last.x) / q.w; q.y -= (n.y - last.y) / q.h; put(); if (n.d && last.d) zoom2(q.z * n.d / last.d, n.x, n.y); last = n; };
    w.onpointerup = w.onpointercancel = function (e) { delete pt[e.pointerId]; last = mid2(); }; w.onwheel = function (e) { e.preventDefault(); zoom2(q ? q.z * Math.exp(-e.deltaY * .002) : 1, e.clientX, e.clientY); };
    b.addEventListener('gesturestart', function (e) { e.preventDefault(); }); w.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
    g.oninput = function () { var R = w.getBoundingClientRect(); zoom2(Math.pow(6, g.value / 100), R.left + w.L + W / 2, R.top + w.T + H / 2); };
    m.onload = function () { iw = m.naturalWidth; ih = m.naturalHeight; $('#fk').disabled = false; put(); }; m.onerror = function () { b.querySelector('p').textContent = '사진을 불러오지 못했습니다. 잠시 뒤 다시 해 주세요.'; }; size(); m.src = src; addEventListener('resize', size);
    mid(p.id).then(function (u) { if (!u || !b.isConnected) return; var n = new Image(); n.onload = function () { if (b.isConnected) m.src = u; }; n.src = u; });
    z.ed = function () { removeEventListener('resize', size); b.remove(); z.ed = null; var f = z.later; z.later = null; if (f) f(); };
    $('#fx').onclick = z.ed; $('#f0').onclick = function () { q = null; put(); }; $('#fk').onclick = function () { var e = function (v) { return Math.round(v * 1e4) / 1e4; }; saveCrop(r, p.id, [e(q.z), e(q.x), e(q.y)]); z.dirty = true; after(); z.ed(); toast('대표사진으로 지정했습니다'); }; $('#fk').focus({ preventScroll: true });
  }
  var RP = load('ch_reps') || {}, PM = load('ch_pmem') || {}, got = {}, idb = null, viaBlob = true;
  function repKey(r) { return aka(r).k[0] + '|' + String(r.birth || '').trim(); }
  function repId(r) { var k = repKey(r); if (RP[k]) return RP[k]; var n = aka(r).k[0]; if ((who()[n] || []).length > 1) return null; for (var x in RP) if (x.indexOf(n + '|') === 0) return RP[x]; return null; }
  function moveRep(a, b) { var x = RP[repKey(a)], k = repKey(b); if (x && k !== repKey(a)) { delete RP[repKey(a)]; RP[k] = x; keepGrades(); } }
  /* 받은 대표사진은 이 기기에 넣어 두고 다시 안 받음 (300장까지, 열흘) */
  function store2() { if (!idb) idb = new Promise(function (ok, no) { try { var q = indexedDB.open('ch_pics', 1); q.onupgradeneeded = function () { q.result.createObjectStore('p'); }; q.onsuccess = function () { ok(q.result); }; q.onerror = no; } catch (e) { no(e); } }); return idb; }
  function tx(mode, fn) { return store2().then(function (d) { return new Promise(function (ok, no) { var t = d.transaction('p', mode), q = fn(t.objectStore('p')); t.oncomplete = function () { ok(q && q.result); }; t.onerror = t.onabort = no; }); }); }
  async function saved2(id) { try { var v = await tx('readonly', function (s) { return s.get(id); }); return v && Date.now() - v.at < 864e6 ? v.b : null; } catch (e) { return null; } }
  function put3(id, b) { tx('readwrite', function (s) { return s.put({ at: Date.now(), b: b }, id); }).then(function () { return tx('readonly', function (s) { return s.getAllKeys(); }); }).then(function (k) { if (k.length > 330) return tx('readwrite', function (s) { var c = s.openCursor(), l = []; c.onsuccess = function () { var x = c.result; if (x) { l.push([x.value.at, x.key]); x.continue(); } else l.sort(function (a, b) { return a[0] - b[0]; }).slice(0, l.length - 300).forEach(function (y) { s.delete(y[1]); }); }; return c; }); }).catch(function () { }); }
  function dropPics() { store2().then(function () { return tx('readwrite', function (s) { return s.clear(); }); }).catch(function () { }); }
  function lone(id) {   // 한 장만. 같은 사진을 두 번 부르지 않음
    var big = CP[id] && CP[id][0] > 1.2, key = (big ? 'm' : '') + id; if (got[key]) return got[key]; var p = (async function () {
      var b = await saved2(key); if (b) return { id: id, src: URL.createObjectURL(b) }; var f = await D.pic(id), h = shot(f), u = (big && await D.mid(id).catch(function () { return null; })) || h.l || h.s; if (!u) throw Object.assign(new Error('GONE'), { status: 404 });
      if (viaBlob) try { var x = await fetch(u); if (!x.ok) throw 0; b = await x.blob(); put3(key, b); return { id: id, src: URL.createObjectURL(b), h: h }; } catch (e) { viaBlob = false; }
      return { id: id, src: u, h: h, at: Date.now() };
    })(); got[key] = p; p.then(function (v) { if (v.at) setTimeout(function () { if (got[key] === p) delete got[key]; }, 12e5); }, function () { delete got[key]; }); return p;
  }
  function memKey(d) { return d.f.map(function (x) { return x[1]; }).join() + '|' + d.l.map(function (x) { return x[1]; }).join(); }
  async function whole(d) { var two = await Promise.all([d.f.length ? pics(d.f.map(function (x) { return x[1]; })) : [], singles(d.l)]), l = two[0].concat(two[1]), k = memKey(d); if (l.length) { PM[k] = [l[0].id, l.length, Date.now()]; var a = Object.keys(PM); if (a.length > 1500) a.slice(0, 300).forEach(function (x) { delete PM[x]; }); } else delete PM[k]; store('ch_pmem', PM); return l; }
  /* 이 사람의 대표: 지정한 것 → 기억해 둔 첫 장 → 낱장의 첫 장 → 목록을 읽어 첫 장 */
  async function repOf(r, d) {
    var a = [repId(r), (PM[memKey(d)] || [])[0], d.f.length ? null : d.l[0] && d.l[0][1]], i; for (i = 0; i < 3; i++) if (a[i]) { try { return await lone(a[i]); } catch (e) { if (e.message === 'OFFLINE' || e.message === 'LOGIN_REQUIRED') throw e; } }
    var l = await whole(d); return l.length ? lone(l[0].id) : null;
  }
  function album(r, L, at0) {
    var box = $('#ph'); if (!box || !(PH.length || PL.length)) return; var live = function () { return $('#ph') === box; }; function wide(on) { box.parentNode.classList.toggle('pic', !!on); }
    function none(t) { if (live()) { wide(0); box.innerHTML = '<p class="pn2">' + t + ' <button id="pa">다시 찾기</button> <button data-up="1">+ 사진 추가</button></p>'; wireUp(); $('#pa').onclick = function () { box.innerHTML = '<p class="pn2">사진 폴더를 찾는 중…</p>'; again2(); }; } }
    function wireUp() { box.querySelectorAll('[data-up]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); var o = same2(r) || r; askPhotos(o, function (t) { var u = live() && box.querySelector('[data-up]'); if (u) { u.disabled = true; u.textContent = t; } }, async function (ids) {
      if (!live()) return; await show(); if (ids.length !== 1 || !live() || repId(o) === ids[0]) return; if (!confirm('방금 올린 사진을 대표사진으로 쓸까요?')) return;
      try { var p = await lone(ids[0]); if (live()) { zoom([{ id: p.id, n: '', l: p.src, s: p.src, o: p.h && p.h.o }], 0, o, dirs(o), true); $('#zr').click(); } } catch (x) { toast(say(x)); }
    }); }; }); }
    function again2() { var s = lookup(true) || Promise.resolve(); s.then(show, function (e) { none(E(say(e))); }); }
    function oops(e) { none(E(e.message === 'OFFLINE' ? '인터넷에 연결되지 않아 사진을 못 불러왔습니다.' : say(e))); }
    async function show() {
      if (!live()) return; var d = dirs(r), tw = d.shared ? twins(r).filter(function (x) { return dirs(x).shared; }) : [], warn = tw.length > 1 ? '<p class="pn2">이름이 같은 캐릭터가 ' + tw.length + '명 있어 같이 나옵니다. 사진 이름 뒤에 _생년이나 _직업을 붙이거나 이명으로 적으면 나뉩니다.</p>' : '';
      if (!d.n) return none('「' + E(aka(r).n) + '」 사진이 없습니다.');
      function side() { var n = d.f.length ? (PM[memKey(d)] || [])[1] : d.l.length; return n === 1 ? '' : '<button id="pm">더보기' + (n ? '<small>' + n + '장</small>' : '') + '</button>'; }
      var plus = '<button class="up" data-up="1" aria-label="사진 추가">+<span> 사진 추가</span></button>';
      wide(1); box.innerHTML = '<div class="rep"><button id="p1" aria-label="사진 크게 보기"></button><div class="rb">' + side() + plus + '</div></div>' + (warn ? '<p class="pn2">동명이인 ' + tw.length + '명의 사진이 섞여 있습니다</p>' : ''); box.onclick = null;
      function wireMore() { if ($('#pm')) $('#pm').onclick = function (e) { e.stopPropagation(); more2(); }; } wireMore(); wireUp();
      async function more2() {
        var b = $('#pm'); if (b) { b.disabled = true; b.textContent = '읽는 중…'; } try { var l = await whole(d); if (!live()) return; if (!l.length) return none('이름 폴더는 있는데 사진이 없습니다.');
          wide(0); box.innerHTML = '<div class="strip">' + l.map(function (p, i) { return '<button data-pi="' + i + '" aria-label="사진 ' + (i + 1) + ' 크게 보기"><img loading="lazy" decoding="async" alt="" src="' + E(p.s) + '"></button>'; }).join('') + '</div><p class="pn2">사진 ' + l.length + '장 <button id="ps">접기</button> <button data-up="1">+ 사진 추가</button></p>' + warn; wireUp(); $('#ps').onclick = function (e) { e.stopPropagation(); show(); };
          box.querySelectorAll('img').forEach(function (m) { m.onerror = function () { m.parentNode.classList.add('x'); m.remove(); }; }); box.onclick = function (e) { var b = e.target.closest('[data-pi]'); if (b) zoom(l, +b.dataset.pi, r, d); };
        } catch (e) { oops(e); }
      }
      try {
        var p = await repOf(r, d); if (!live() || !$('#p1')) return; if (!p) return none('이름 폴더는 있는데 사진이 없습니다.'); var m = new Image(); m.alt = aka(r).n + ' 대표사진'; m.onerror = function () { delete got[p.id]; delete got['m' + p.id]; if (m.parentNode) { m.parentNode.classList.add('x'); m.remove(); } }; m.src = p.src; if (CP[p.id] && repId(r) === p.id) lay(m, CP[p.id]); $('#p1').appendChild(m);
        if ($('#pm') && !$('#pm').disabled && d.f.length && PM[memKey(d)]) { var o = side(); if (o) { $('#pm').outerHTML = o; wireMore(); } else $('#pm').remove(); }
        $('#p1').onclick = function (e) { e.stopPropagation(); var one = [{ id: p.id, n: '', l: p.src, s: p.src, o: p.h && p.h.o }]; zoom(one, 0, r, d, true); };
        if (L) [1, -1].forEach(function (x) { var q = L[at0 + x], y = q && same2(q), e = y && dirs(y); if (e && e.n) repOf(y, e).then(function (v) { if (v && v.at) new Image().src = v.src; }).catch(function () { }); });   // 앞뒤 사람 것도 미리
      } catch (e) { oops(e); }
    }
    if (PX && PX.s === rootSig()) show(); else { box.innerHTML = '<p class="pn2">사진 폴더를 처음 찾는 중입니다. 조금 걸릴 수 있습니다…</p>'; again2(); }
  }
  /* 크게 보기: 작은 것 먼저 → 화면에 맞는 중간 크기로. 원본은 단추를 눌렀을 때만 받음 */
  var mids = {};
  function mid(id) { var c = mids[id]; if (c && Date.now() - c.at < 12e5) return c.p; var p = D.mid(id).catch(function () { return null; }); mids[id] = { at: Date.now(), p: p }; return p; }
  function zoom(l, i, r, d, solo) {
    var z = $('#layer3'), was = z.was || document.activeElement, now = -1, tm, name = aka(r).n; z.was = was; z.innerHTML = '<div class="zm" role="dialog" aria-modal="true" aria-label="' + E(name) + ' 사진"><div class="zs">' + l.map(function () { return '<div></div>'; }).join('') + '</div><div class="zt"><span></span><button id="zx" aria-label="닫기">×</button></div><button class="zp" aria-label="앞 사진">‹</button><button class="zn" aria-label="다음 사진">›</button><div class="zb"><button id="zr"></button><button id="zo">원본 보기</button></div></div>';
    var s = z.querySelector('.zs'), c = s.children, me = z.firstChild;
    function better(j, m) { mid(l[j].id).then(function (u) { if (!u || !m.isConnected || m.dataset.o) return; var b = new Image(); b.onload = function () { if (m.isConnected && !m.dataset.o) { m.src = b.src; m.dataset.m = 1; } }; b.src = u; }); }
    function near(j) { if (j < 0 || j >= l.length || c[j].firstChild) return; var m = new Image(); m.alt = l[j].n || name; m.src = l[j].l; m.onerror = function () { if (m.dataset.o) { delete m.dataset.o; m.src = l[j].l; $('#zo').textContent = '이 기기에서 원본을 열 수 없습니다'; } }; c[j].appendChild(m); better(j, m); }
    function foot() { var on = repId(r) === l[now].id, m = c[now].firstChild; $('#zr').textContent = on ? '✓ 대표 · 위치 조정' : '대표로 지정'; $('#zo').textContent = m && m.dataset.o ? '원본입니다' : '원본 보기'; $('#zo').disabled = !!(m && m.dataset.o); }
    function at(j) { if (j === now) return; now = j; near(j); clearTimeout(tm); tm = setTimeout(function () { near(j + 1); near(j - 1); }, 150); z.querySelector('.zt span').textContent = l.length > 1 ? (j + 1) + ' / ' + l.length : ''; z.querySelector('.zp').hidden = j === 0; z.querySelector('.zn').hidden = j === l.length - 1; foot(); }
    function go(j, soft) { s.scrollTo({ left: j * s.clientWidth, behavior: soft ? 'smooth' : 'auto' }); if (!soft) at(j); }
    s.addEventListener('scroll', function () { at(Math.max(0, Math.min(l.length - 1, Math.round(s.scrollLeft / s.clientWidth)))); }, { passive: true });
    function key2(e) { if (z.ed) return; if (e.key === 'ArrowRight') go(Math.min(now + 1, l.length - 1), 1); else if (e.key === 'ArrowLeft') go(Math.max(now - 1, 0), 1); } function size() { s.scrollLeft = now * s.clientWidth; }
    function off() { clearTimeout(tm); removeEventListener('keydown', key2); removeEventListener('resize', size); }
    z.shut = function () { if (z.ed) return z.ed(); off(); z.innerHTML = ''; z.shut = null; z.was = null; if (z.dirty) { z.dirty = false; if ($('#ph') && !$('#ph .strip')) album2(r); } if (was && was.isConnected && was.focus) was.focus({ preventScroll: true }); };
    addEventListener('keydown', key2); addEventListener('resize', size); $('#zx').onclick = z.shut; z.querySelector('.zp').onclick = function () { go(now - 1, 1); }; z.querySelector('.zn').onclick = function () { go(now + 1, 1); }; s.onclick = function (e) { if (e.target.tagName !== 'IMG') z.shut(); };
    $('#zr').onclick = function () { if (!D.connected()) return toast(say(new Error('LOGIN_REQUIRED'))); if (!z.ed) { var m = c[now].firstChild; frame(z, l[now], r, m && m.dataset.m ? m.src : l[now].l, foot); } };
    $('#zo').onclick = async function () { var j = now, m = c[j].firstChild, b = this; if (!m) return; b.disabled = true; b.textContent = '원본 받는 중…'; try { var u = shot(await D.pic(l[j].id)).o; if (!u) throw 0; var n = new Image(); n.onload = function () { if (m.isConnected) { m.dataset.o = 1; m.src = n.src; if (now === j && me.isConnected) foot(); } }; n.onerror = function () { if (now === j && me.isConnected) b.textContent = '이 기기에서 원본을 열 수 없습니다'; }; n.src = u; } catch (e) { if (now === j && me.isConnected) { b.disabled = false; b.textContent = '원본을 받지 못했습니다'; } } };
    go(i); $('#zx').focus();
    if (solo && d.f.length + d.l.length && (PM[memKey(d)] || [0, 2])[1] !== 1) whole(d).then(function more3(a) { if (!me.isConnected || a.length < 2) return; if (z.ed) { z.later = function () { more3(a); }; return; } var k = a.findIndex(function (x) { return x.id === l[0].id; }); if (k < 0) { k = 0; a = l.concat(a); } a = a.slice(); a[k] = Object.assign({}, a[k], { l: l[0].l }); off(); zoom(a, k, r, d); }).catch(function () { });
  }
  function album2(r) { var o = same2(r) || r; album(o); }
  /* 설정: 원드라이브를 둘러보며 폴더 고르기 */
  function chooser(one) {
    var LST = one ? PL : PH, path = [], s = sheet('<h2>' + (one ? '낱장 사진 폴더 고르기' : '사진 폴더 고르기') + '</h2><p class="p" id="cp" style="padding:0 0 10px"></p><div id="cf" style="min-height:44vh"></div><div class="foot"><p class="err"></p><button class="main" id="co">이 폴더 지정</button><button class="plain" id="cl">닫기</button></div>', '사진 폴더 고르기'), turn = 0;
    async function d() {
      var t = ++turn, cur = path[path.length - 1]; s.querySelector('.err').textContent = ''; $('#co').disabled = !cur; $('#co').textContent = cur ? '「' + cur.n + '」 지정' : '폴더를 눌러 들어가세요'; $('#cp').textContent = '원드라이브' + path.map(function (x) { return ' › ' + x.n; }).join(''); $('#cf').innerHTML = '<div class="empty">읽는 중…</div>'; s.scrollTop = 0;
      try { var l = (await D.kids(cur ? cur.id : null)).filter(function (f) { return f.folder; }).sort(function (a, b) { return col.compare(a.name, b.name); }); if (t !== turn || !$('#cf')) return;
        $('#cf').innerHTML = (cur ? '<button class="pr" data-up="1"><b>‹ 위로</b></button>' : '') + (l.map(function (f, i) { return '<button class="pr" data-i="' + i + '"><b class="w">' + E(f.name) + '</b><span>›</span></button>'; }).join('') || '<div class="empty">안에 폴더가 없습니다.</div>');
        $('#cf').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.up) path.pop(); else path.push({ id: l[+b.dataset.i].id, n: l[+b.dataset.i].name }); d(); };
      } catch (e) { if (t === turn && $('#cf')) { $('#cf').innerHTML = path.length ? '<button class="pr" data-up="1"><b>‹ 위로</b></button>' : ''; $('#cf').onclick = function () { path.pop(); d(); }; s.querySelector('.err').textContent = say(e); } }
    }
    d(); $('#cl').onclick = function () { close(); }; $('#co').onclick = function () { var c = path[path.length - 1]; if (!c) return; if (LST.some(function (p) { return p.id === c.id; })) { s.querySelector('.err').textContent = '이미 지정한 폴더입니다.'; return; } LST.push({ id: c.id, n: path.map(function (x) { return x.n; }).join(' › ') }); close(); keepGrades(); lookup(true); setting(); toast('「' + c.n + '」에서 사진을 찾습니다'); };
  }
  function photoSet() {
    var any = PH.length || PL.length, ok = PX && PX.s === rootSig(), n = ok ? X.rows.filter(function (r) { return dirs(r).n; }).length : 0;
    function box(l, k) { return l.length ? '<div class="card" style="margin-bottom:8px">' + l.map(function (p, i) { return '<div class="gr"><b>' + E(p.n) + '</b><button class="x red" data-' + k + '="' + i + '">빼기</button></div>'; }).join('') + '</div>' : ''; }
    return '<div class="h2">사진 폴더</div><p class="p">상세정보에 원드라이브의 사진을 보여줍니다. 이름과 이명 어느 쪽으로 적혀 있어도 찾습니다. 사진은 보기만 하고 바꾸지 않습니다.</p><p class="p"><b>이름 폴더</b> — 지정한 폴더 아래에서 「강백호」처럼 캐릭터 이름과 똑같은 폴더를 찾아 그 안을 모두 보여줍니다.</p>' + box(PH, 'px') + '<button class="pick" id="pf" style="margin:0 0 14px">+ 이름 폴더가 있는 곳 지정</button>' +
      '<p class="p"><b>낱장 사진</b> — 지정한 폴더 아래에서 「강백호.jpg」, 「강백호1.jpg」, 「강백호2.jpg」처럼 파일 이름으로 찾습니다.</p>' + box(PL, 'pl') + '<button class="pick" id="pe" style="margin:0">+ 낱장 사진이 있는 곳 지정</button>' + (any ? '<p class="p" style="padding-top:12px">' + (scan ? '사진을 찾는 중…' : ok ? '사진이 있는 캐릭터 ' + n + '명' + (PX.bad ? ' · 못 읽은 폴더 ' + PX.bad + '개' : '') : '아직 찾지 않았습니다.') + '</p><button class="pick" id="pz" style="margin:0"' + (scan ? ' disabled' : '') + '>사진 다시 찾기</button>' : '');
  }

  /* ── 태그만 보는 작은 창: 누르면 모아 보기, ×는 빼기, 아래에서 더하기 ── */
  function tagBox(r) {
    var s = sheet('<h2>' + nm(r) + ' 태그</h2><p class="p" style="padding:0 0 12px">태그를 누르면 그 태그를 가진 사람만 모아 봅니다.</p><div class="chips sm" id="xt"></div><div class="fd" style="margin-top:18px"><input class="in" id="xi" placeholder="+ 태그를 적고 엔터" aria-label="태그 추가" autocomplete="off" autocapitalize="off" enterkeyhint="done"><div class="chips sm" id="xh"></div><button class="pick" id="xb">태그 둘러보고 고르기</button></div><div class="foot"><p class="err"></p><div class="act2"><button class="plain" id="xc">상세정보</button><button class="plain" id="cl">닫기</button></div></div>', '태그');
    function put2(l) { var o = same2(r); if (!o) { s.querySelector('.err').textContent = say(new Error('MOVED')); return false; } try { act({ n: o.name, ens: ['tag'], ops: [{ t: 'edit', o: o, p: { tag: l } }] }); r = X.rows.filter(function (q) { return q.r === o.r; })[0]; s.querySelector('.err').textContent = ''; d(); return true; } catch (e) { s.querySelector('.err').textContent = say(e); if (e.message === 'LOGIN_REQUIRED') bans(); return false; } }
    function add(t) { var l = CH.tags('#' + String(t).replace(/[,，#]+/g, '#')), o = (r.tag || []).slice(); l = l.filter(function (x) { return o.indexOf(x) < 0; }); $('#xi').value = ''; if (l.length) put2(o.concat(l)); else h(); }
    function d() { tagOrder(); $('#xt').innerHTML = ord(r.tag).map(function (t) { return '<span class="chip tw"><button data-t="' + E(t) + '">#' + E(t) + '</button><button class="tx" data-x="' + E(t) + '" aria-label="' + E(t) + ' 빼기">×</button></span>'; }).join('') || '<p class="p" style="padding:0">태그가 없습니다.</p>'; h(); }
    function h() { var q = nz($('#xi').value.replace(/#/g, '')), l = []; if (q) tagGroups().forEach(function (g) { g.t.forEach(function (t) { if (nz(t).indexOf(q) >= 0 && (r.tag || []).indexOf(t) < 0 && l.indexOf(t) < 0) l.push(t); }); }); $('#xh').innerHTML = l.slice(0, 10).map(function (t) { return '<button class="chip" data-a="' + E(t) + '">#' + E(t) + '</button>'; }).join(''); }
    d(); $('#xi').oninput = h; $('#xi').onkeydown = function (e) { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(this.value); } }; $('#xi').onpaste = function (e) { var t = lines(e); if (t) add(t); };
    s.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return; var t = b.dataset; if (t.t !== undefined) return only('tag', t.t); if (t.a !== undefined) return add(t.a);
      if (t.x !== undefined) { var o = r.tag.slice(); if (put2(o.filter(function (x) { return x !== t.x; }))) toast('#' + t.x + ' 뺐습니다', function () { if ($('#layer .sheet') !== s) { var q = same2(r); if (q) try { act({ n: q.name, ops: [{ t: 'edit', o: q, p: { tag: o } }] }); } catch (y) { toast(say(y)); } } else put2(o); }); }
    };
    $('#xc').onclick = function (e) { e.stopPropagation(); toCard(r); }; $('#cl').onclick = function () { close(); };
    $('#xb').onclick = function (e) { e.stopPropagation(); document.activeElement.blur(); var l = (r.tag || []).slice(), was = l.join('#'); browse({ title: '태그 고르기', desc: '눌러서 넣고, 다시 누르면 빠집니다.', sel: function () { return l; }, toggle: function (t) { l = flip(l, t); }, num: function (t) { return users([t]).length; }, foot: function () { return l.length ? l.length + '개 고름 · 완료' : '완료'; }, done: function () { if (l.join('#') !== was) put2(l); } }); };
  }

  /* ── 설명만 보는 작은 창: 글을 누르면 바로 고치기 ── */
  function noteBox(r) {
    var s = sheet('<div class="hd"><h2>' + nm(r) + ' 설명</h2></div><div class="ds nx"><div class="l"><span></span><button id="nd" hidden>완료</button></div><div id="nb"></div></div><div class="foot"><p class="err"></p><div class="act2"><button class="plain" id="xc">상세정보</button><button class="plain" id="cl">닫기</button></div></div>', '설명');
    var N = noter(s, function () { r = same2(r) || r; return r; }); N.view(); $('#nd').onclick = function () { if (flush2()) N.view(); };
    $('#xc').onclick = function () { if (flush2()) toCard(r); }; $('#cl').onclick = function () { close(true); };
  }
  function toCard(r) { var q = same2(r); if (!q) return; var L = view.slice(), i = L.findIndex(function (x) { return x.r === q.r && x.name === q.name; }); if (i >= 0) L[i] = q; card(q, i >= 0 ? L : null); }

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

  /* ── 군단 정보: 원드라이브의 군단정보.xlsx 를 읽어 도장과 상징을 보여줌 (고치는 건 엑셀에서) ── */
  var LI = load('ch_lginfo') || { e: '', l: {} };
  async function pullInfo() {
    var m = await D.path(CFG.FOLDER + '/' + CFG.LEGION_FILE); if (!m) { if (LI.e) { LI = { e: '', l: {} }; store('ch_lginfo', LI); if (tabNow === 4) legions(); } return; } if (m.eTag === LI.e) return;
    var x = await D.read(m.id, m), l = {}; CH.table(await CH.Book.open(x.buf, JSZip), '군단').forEach(function (o) { var g = String(o['군단'] || '').match(/\d+/); if (g) l[+g[0]] = o; }); LI = { e: m.eTag, l: l }; store('ch_lginfo', LI); if (tabNow === 4 && !drag) legions();
  }
  function tint(g) { var o = LI.l[g], m = o && String(o['대표 색'] || '').match(/#?([0-9a-f]{6})/i); if (!m) return null; var n = parseInt(m[1], 16), f = function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }, L = .2126 * f(n >> 16) + .7152 * f(n >> 8 & 255) + .0722 * f(n & 255); return { c: '#' + m[1], ink: L > .3 ? '#1c1c1c' : '#fff' }; }
  function seal(g, cls) { var c = tint(g), o = LI.l[g] || {}, t = String(o['대표 글자'] || '').trim().slice(0, 2) || g; return '<span class="seal ' + (cls || '') + '"' + (c ? ' style="background:' + c.c + ';color:' + c.ink + '"' : '') + '>' + E(t) + '</span>'; }
  function info(g) {
    replan(); var o = LI.l[g] || {}, c = tint(g), done = { '군단': 1, '대표 글자': 1, '대표 색': 1, '색 이름': 1, '상징어': 1, '읽기': 1, '상징어 뜻': 1, '글자 뜻': 1 }, h = '', P = [];
    for (var t = 1; t <= NT; t++) for (var p = 0; p < 7; p++) P = P.concat(at(g, t, p));
    function item(k, v, m) { return v ? (m ? '<details class="li"><summary><span>' + E(k) + '</span><b>' + E(v) + '</b></summary><p>' + E(m) + '</p></details>' : '<div class="li"><span>' + E(k) + '</span><b>' + E(v) + '</b></div>') : ''; }
    Object.keys(o).forEach(function (k) { if (done[k] || / 뜻$/.test(k)) return; h += item(k, o[k], o[k + ' 뜻']); });
    if (o['대표 글자']) h += item('대표 글자', o['대표 글자'], o['글자 뜻']); if (o['상징어 뜻']) h += item('상징어', o['상징어'] + (o['읽기'] ? ' (' + o['읽기'] + ')' : ''), o['상징어 뜻']); if (o['대표 색']) h += item('대표 색', [o['색 이름'], o['대표 색']].filter(Boolean).join(' '));
    function mixOf(k, max) { var n = {}; P.forEach(function (r) { vals(r, k).forEach(function (v) { n[v] = (n[v] || 0) + 1; }); }); var l = Object.keys(n).filter(function (v) { return v || k !== 'tag'; }).sort(function (a, b) { return k === 'job' ? (a === '' ? 1 : b === '' ? -1 : col.compare(a, b)) : n[b] - n[a] || col.compare(a, b); }), cut = l.length - max; return l.length ? '<div class="fd"><div class="l">' + (k === 'tag' ? '많이 쓴 태그' : NAME[k]) + '</div><div class="chips">' + l.slice(0, max).map(function (v) { return '<button class="chip" data-k="' + k + '" data-v="' + E(v) + '">' + E(show(v, k)) + '<small>' + n[v] + '</small></button>'; }).join('') + (cut > 0 ? '<span class="hint">외 ' + cut + '가지</span>' : '') + '</div></div>' : ''; }
    var s = sheet('<div class="lt"' + (c ? ' style="background:' + c.c + ';color:' + c.ink + '"' : '') + '><i>' + E(o['대표 글자'] || g) + '</i><div><b>' + g + '군단</b>' + (o['상징어'] ? '<span>' + E(o['상징어']) + (o['읽기'] ? ' (' + E(o['읽기']) + ')' : '') + '</span>' : '') + '</div></div>' + (h || '<p class="p" style="padding:14px 0 6px">원드라이브 「' + E(CFG.FOLDER) + '」 폴더에 「' + E(CFG.LEGION_FILE) + '」을 넣으면 군단 상징이 나옵니다.</p>') +
      '<div class="h2" style="padding-left:0">군단 구성</div><p class="p" style="padding-left:0">' + P.length + '명 배치 · 빈자리 ' + (49 - placed(g)) + (P.length ? ' · 누르면 해당 캐릭터만 모아 봅니다' : '') + '</p>' + mixOf('job', 30) + mixOf('nation', 14) + mixOf('tag', 14) + '<div class="foot"><button class="plain" id="cl">닫기</button></div>', g + '군단 정보');
    s.classList.add('ls'); $('#cl').onclick = function () { close(); }; s.onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; var k = b.dataset.k, v = b.dataset.v; only(k, v); F.legion = [String(g)]; list(); };
  }

  /* ── 꾹 눌러 옮기기 ── */
  var drag = null, dropped2 = 0;
  function press(el, x, y, touch) {
    if (busy || drag || !D.connected()) return; var s = el.dataset.seat.split('-'), l = at(LG, +s[0], +s[1]); if (l.length !== 1) return;
    var st = { r: l[0], x: x, y: y, sx: x, sy: y, on: false, el: el, w: el.offsetWidth, h: el.offsetHeight }, tm = setTimeout(lift, 380);
    function lift() {
      moving = null; st.on = true; drag = st; var g = document.createElement('div'); g.className = 'ghost'; g.style.width = Math.min(130, st.w + 14) + 'px'; g.innerHTML = '<b>' + E(st.r.name) + '</b>' + (st.r.birth || st.r.job ? '<small>' + E(brief(st.r)) + '</small>' : ''); document.body.appendChild(g); st.g = g; document.body.classList.add('dragging');
      if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) { } legions(); place(); st.raf = requestAnimationFrame(roll);
    }
    function place() { st.g.style.transform = 'translate(' + (st.x - st.g.offsetWidth / 2) + 'px,' + (st.y - st.g.offsetHeight - (touch ? 26 : 8)) + 'px)'; aim(); }
    function aim() {
      document.querySelectorAll('.over').forEach(function (e) { e.classList.remove('over'); }); var e = document.elementFromPoint(st.x, st.y), b = e && e.closest('[data-seat],[data-g],[data-go]'); st.to = null; var g = null;
      if (b && b.dataset.seat) { st.to = b.dataset.seat; b.classList.add('over'); } else if (b) { g = b.dataset.g !== undefined ? +b.dataset.g : +b.dataset.go; b.classList.add('over'); }
      if (g === null || g === LG) { clearTimeout(st.hov); st.hg = null; } else if (st.hg !== g) { clearTimeout(st.hov); st.hg = g; st.hov = setTimeout(function () { st.hg = null; if (!drag) return; LG = g; legions(); $('#lg1').scrollTop = 0; aim(); }, 480); }
    }
    function roll() {   // 끝에 가까이 가면 목록이 따라 움직임
      if (!drag) return; [['#lg0', 1], ['#lg1', 0]].forEach(function (p) { var b = $(p[0]), q = b.getBoundingClientRect(), d = 0; if (st.x < q.left - 4 || st.x > q.right + 4 || st.y < q.top - 4 || st.y > q.bottom + 4) return; if (p[1] && b.scrollWidth > b.clientWidth + 4) { d = st.x < q.left + 34 ? -7 : st.x > q.right - 34 ? 7 : 0; if (d) b.scrollLeft += d; } else { d = st.y < q.top + 34 ? -7 : st.y > q.bottom - 34 ? 7 : 0; if (d) b.scrollTop += d; } if (d) aim(); }); st.raf = requestAnimationFrame(roll);
    }
    function move(nx, ny, e) { if (!st.on) { if (Math.abs(nx - st.sx) > 9 || Math.abs(ny - st.sy) > 9) end(true); return; } if (e.cancelable) e.preventDefault(); st.x = nx; st.y = ny; place(); }
    function end(cancel, e) {
      clearTimeout(tm); clearTimeout(st.hov); off(); if (!st.on) return; cancelAnimationFrame(st.raf); if (e && e.cancelable) e.preventDefault(); drag = null; dropped2 = Date.now(); st.g.remove(); document.body.classList.remove('dragging'); var to = st.to; if (cancel || !to || !LG) return legions();
      var q = to.split('-'); shift2(st.r, LG, +q[0], +q[1]);
    }
    function tmv(e) { var t = e.touches[0]; if (e.touches.length > 1) return end(true); move(t.clientX, t.clientY, e); } function tup(e) { end(false, e); } function tcl() { end(true); } function mmv(e) { move(e.clientX, e.clientY, e); } function mup(e) { end(false, e); } function esc(e) { if (e.key === 'Escape' && st.on) { e.stopPropagation(); end(true); } }
    function off() { if (touch) { el.removeEventListener('touchmove', tmv); el.removeEventListener('touchend', tup); el.removeEventListener('touchcancel', tcl); } else { removeEventListener('mousemove', mmv); removeEventListener('mouseup', mup); } removeEventListener('keydown', esc, true); }
    if (touch) { el.addEventListener('touchmove', tmv, { passive: false }); el.addEventListener('touchend', tup, { passive: false }); el.addEventListener('touchcancel', tcl); } else { addEventListener('mousemove', mmv); addEventListener('mouseup', mup); } addEventListener('keydown', esc, true);
  }
  var lastTouch = 0;
  $('#lg1').addEventListener('touchstart', function (e) { lastTouch = Date.now(); var b = e.target.closest('.f[data-seat]'); if (b && e.touches.length === 1) press(b, e.touches[0].clientX, e.touches[0].clientY, true); }, { passive: true });
  $('#lg1').addEventListener('mousedown', function (e) { var b = e.target.closest('.f[data-seat]'); if (b && e.button === 0 && Date.now() - lastTouch > 800) press(b, e.clientX, e.clientY, false); });
  $('#v4').addEventListener('contextmenu', function (e) { if (e.target.closest('[data-seat]')) e.preventDefault(); });
  /* 놓기: 빈칸이면 이동, 사람이 있으면 교환. 되돌리기를 잠깐 띄움 */
  function shift2(r, g, t, p) {
    var s = seatOf(r), l = at(g, t, p), o = l[0]; if (o && o.r === r.r) return legions(); if (l.length > 1) { toast('두 명이 들어 있는 자리입니다. 먼저 한 명을 빼 주세요.'); return legions(); }
    var swap = o && s && !s.why, ops = [{ t: 'edit', o: r, p: put(g, t, p) }]; if (o) ops.push({ t: 'edit', o: o, p: swap ? put(s.g, s.t, s.p) : out(o) });
    undoable({ n: r.name, ens: SEAT, ops: ops, sole: swap ? [[g, t, p], [s.g, s.t, s.p]] : [[g, t, p]] }, o ? [r, o] : [r], swap ? '「' + full(r) + '」 ↔ 「' + full(o) + '」 자리를 바꿨습니다' : '「' + full(r) + '」 ' + seatName(g, t, p)); legions();
  }
  function undoable(c, before, ok) {
    try { act(c); } catch (e) { toast(say(e)); if (e.message === 'LOGIN_REQUIRED') bans(); return false; }
    toast(ok, function () {
      try { act({ n: '되돌리기', ens: SEAT, ops: before.map(function (o) { var now = X.rows.filter(function (r) { return r.r === o.r && r.name === o.name; })[0]; if (!now) throw new Error('MOVED'); return { t: 'edit', o: now, p: { legion: o.legion || '', team: o.team || '', grade: o.grade || '' } }; }) }); toast('되돌렸습니다'); if (tabNow === 4) legions(); }
      catch (e) { toast(say(e)); }
    }); return true;
  }

  function mini(g) { var h = ''; for (var t = 1; t <= NT; t++) for (var p = 0; p < 7; p++) h += '<i' + (at(g, t, p).length ? ' class="f"' : '') + '></i>'; return '<span class="mini" aria-hidden="true">' + h + '</span>'; }
  function legions() {
    replan(); var all = 0, wide = matchMedia('(min-width: 700px)').matches, box = $('#lg0'), keep = box.scrollLeft, keepY = box.scrollTop; for (var i = 1; i <= NG; i++) all += placed(i);
    var h = '<button data-g="0" class="' + (LG ? '' : 'on') + '"><b>전체</b><small>' + all + '/' + NG * 49 + '</small></button>';
    for (i = 1; i <= NG; i++) { var b = at(i, 1, 0)[0]; h += '<button data-g="' + i + '" class="' + (LG === i ? 'on' : '') + '" aria-pressed="' + (LG === i) + '"><b>' + (wide ? i + '군단' : i) + '</b><small>' + (wide ? (b ? '<i>' + E(aka(b).n) + '</i>&nbsp;· ' : '') + placed(i) : placed(i)) + '</small></button>'; }
    box.innerHTML = h; box.scrollLeft = keep; box.scrollTop = keepY;
    $('#mv').innerHTML = moving ? '<div class="ban go"><span><b>' + E(moving.name) + '</b> 옮길 자리를 누르세요' + (LG ? '' : '. 먼저 군단을 고르세요') + '</span><button id="mx">그만두기</button></div>' : '';
    if (!LG) return overview(all);
    /* 이름이 길면 글자를 줄이고 줄을 나눠 끝까지 보여줌 */
    var ww = innerWidth, room = ($('#lg1').clientWidth - (wide ? 48 : 40)) / 7 - 5, base = ww >= 1000 ? 16 : wide ? 15 : 13;
    function fit(n) { var L = Math.max.apply(null, n.split(/\s+/).map(em)); return Math.max(wide ? 11 : 9.5, Math.min(base, Math.floor(room / (L * .98) * 2) / 2)); }
    var S = seats(), boss = at(LG, 1, 0)[0], bad = lost.filter(function (x) { return x.g === LG; }), av = ptAvg(seated(LG));
    h = '<div class="lh"><button data-go="' + (LG > 1 ? LG - 1 : NG) + '" aria-label="앞 군단">‹</button><button class="ln" data-info="' + LG + '" aria-label="' + LG + '군단 정보 보기">' + seal(LG) + '<span class="lx"><b>' + LG + '군단</b><span>' + rank(LG, 1, 0) + ' ' + (boss ? E(boss.name) : '비어 있음') + ' · ' + placed(LG) + '/49명</span>' + (av ? '<span class="av">평균 <b>' + av.a + '점</b> · ' + av.of + '명 중 ' + av.n + '명 기준</span>' : '') + '</span></button><button data-go="' + (LG < NG ? LG + 1 : 1) + '" aria-label="다음 군단">›</button></div>';
    var tc = tint(LG); h += '<div class="ll"' + (tc ? ' style="background:' + tc.c + '"' : '') + '></div><div class="gw"><table class="gt"><thead><tr><th class="rh"></th>' + S.map(function (x) { return '<th>' + E(x) + '</th>'; }).join('') + '</tr></thead><tbody>';
    var held = moving || (drag && drag.r);
    for (var t = 1; t <= NT; t++) {
      var ta = ptAvg(seated(LG, t)); h += '<tr><th class="rh" scope="row">' + t + '조' + (ta ? '<i title="' + ta.of + '명 중 ' + ta.n + '명 평균">' + ta.a + '</i>' : '') + '</th>';
      for (var p = 0; p < S.length; p++) {
        var l = at(LG, t, p), r = l[0], lead = p === 0 && t === 1, inf = r ? [r.birth, bare(r.job)].filter(Boolean) : [], mk = r && !wide ? mark2(r) : '';
        h += '<td><button data-seat="' + t + '-' + p + '" class="' + (r ? 'f' : 'e') + (lead ? ' lead' : '') + (r && held && r.r === held.r ? ' mv' : '') + (l.length > 1 ? ' dup' : '') + '" aria-label="' + E(seatName(LG, t, p) + ' ' + (r ? full(r) : '비어 있음')) + '">' + (lead ? '<em>' + E(rank(LG, 1, 0)) + '</em>' : '') + (r ? '<b style="font-size:' + fit(r.name) + 'px">' + E(r.name) + '</b>' + (mk ? '<span class="id">' + E(mk) + '</span>' : '') + (inf.length ? '<small>' + inf.map(E).join('<br>') + '</small>' : '') : '<s>+</s>') + '</button></td>';
      }
      h += '</tr>';
    }
    h += '</tbody></table></div>' + problems(bad); $('#lg1').innerHTML = h;
  }
  function seated(g, t) { var l = []; for (var a = t || 1; a <= (t || NT); a++) for (var p = 0; p < 7; p++) l = l.concat(at(g, a, p)); return l; }
  function problems(bad) { return bad.length ? '<div class="h2">자리를 확인해 주세요</div><p class="p">엑셀에 적힌 군단·조·등급이 편제와 맞지 않아 표에 넣지 못했습니다. 눌러서 고치세요.</p><div class="card">' + bad.map(function (x) { return '<button class="pr" data-bad="' + X.rows.indexOf(x.r) + '"><b>' + nm(x.r) + '</b><span>' + E(x.why) + '</span></button>'; }).join('') + '</div>' : ''; }
  function overview(all) {
    var free = X.rows.filter(function (r) { return !seatOf(r); }), fb = free.filter(function (r) { return r.grade === O.legion; }).length, fc = free.filter(function (r) { return r.grade === seats()[0]; }).length;
    var h = '<div class="lh one"><div><b>1949전단</b><span>' + all + '명 배치 · 빈자리 ' + (NG * 49 - all) + ' · 자리 없는 캐릭터 ' + free.length + '명' + (fb || fc ? ' (' + [fb ? E(O.legion) + ' ' + fb : '', fc ? E(seats()[0]) + ' ' + fc : ''].filter(Boolean).join(' · ') + ')' : '') + '</span></div></div><div class="lgs">';
    for (var i = 1; i <= NG; i++) { var b = at(i, 1, 0)[0]; h += '<button data-go="' + i + '"><b>' + (LI.l[i] ? seal(i, 'sm') : '') + i + '군단</b><span>' + E(rank(i, 1, 0)) + ' ' + (b ? '<strong>' + E(b.name) + '</strong>' : '-') + '</span>' + mini(i) + '<small>' + placed(i) + '/49명' + (function (q) { return q ? '<br>평균 <strong>' + q.a + '점</strong>' : ''; })(ptAvg(seated(i))) + '</small></button>'; }
    $('#lg1').innerHTML = h + '</div>' + problems(lost.filter(function (x) { return !x.g; }));
  }
  function goLegion(n) { LG = n; legions(); $('#lg1').scrollTop = 0; scrollTo(0, 0); var b = $('#lg0 .on'); if (b) b.scrollIntoView({ block: 'nearest', inline: 'center' }); }
  $('#v4').onclick = function (e) {
    var b = e.target.closest('button'); if (!b || busy || Date.now() - dropped2 < 450) return; var d = b.dataset; if (d.info) return info(+d.info);
    if (b.id === 'mx') { moving = null; return legions(); }
    if (d.g !== undefined) return goLegion(+d.g); if (d.go !== undefined) return goLegion(+d.go); if (d.bad !== undefined) return card(X.rows[+d.bad]);
    if (d.seat === undefined) return; if (!D.connected()) return toast('먼저 원드라이브에 연결해 주세요.');
    var s = d.seat.split('-'), t = +s[0], p = +s[1], l = at(LG, t, p); if (moving) return moveTo(LG, t, p, l); if (l.length) { var seq = []; for (var a = 1; a <= NT; a++) for (var c = 0; c < 7; c++) seq = seq.concat(at(LG, a, c)); card(l[0], seq); } else pick(LG, t, p);
  };
  var pickQ = '';
  /* 빈자리에 넣기: 자리 없는 캐릭터에서 고르거나 새로 만들기 */
  /* 이 자리 다음의 빈칸: 1조 조장 → 2조 조장 → … → 마지막 조 조장 → 1조 부장 → 2조 부장 … */
  function nextSeat(g, t, p) { replan(); for (var i = p * NT + t; i < NT * 7; i++) { var a = i % NT + 1, b = Math.floor(i / NT); if (!at(g, a, b).length) return [a, b]; } return null; }
  function pick(g, t, p, done) {
    replan(); var s = sheet('<h2>' + E(seatName(g, t, p)) + '</h2>' + (done ? '<p class="okp"><span>✓ ' + E(done.m) + '</span><button id="un">되돌리기</button></p>' : '<p class="p" style="padding:0 0 10px">넣을 캐릭터를 누르세요. 넣으면 다음 빈칸으로 이어집니다.</p>') + qbox('pq') + '<div id="pl"></div><div class="foot"><p class="err"></p><button class="main" id="nw">+ 새 캐릭터를 만들어 넣기</button><div class="act2"><button class="plain" id="sk">이 칸 건너뛰기</button><button class="plain" id="cl">닫기</button></div></div>', seatName(g, t, p)), l, qs = seek('pq', function () { d(); }, pickQ);
    function d() {
      pickQ = qs.val(); var q = pickQ.trim(), hit = function (r) { return hits(r, q); };
      l = order(X.rows.filter(function (r) { return !seatOf(r) && hit(r); }), 'job', 1); var free = l.length, want = rank(g, t, p) === O.top ? O.legion : rank(g, t, p), fit = l.filter(function (r) { return r.grade === want; }); l = fit.concat(l.filter(function (r) { return r.grade !== want; })); if (q.length) l = l.concat(order(X.rows.filter(function (r) { return seatOf(r) && hit(r); }), 'legion', 1)); l = l.slice(0, 80);
      $('#pl').innerHTML = '<div class="l pn">' + (q.length ? '찾은 캐릭터' : '자리 없는 캐릭터 ' + free + '명' + (fit.length ? ' · ' + E(want) + ' ' + fit.length + '명 먼저' : '')) + '</div>' + (l.length ? l.map(function (r, i) { var w = where(r); return '<button class="pr' + (!w && r.grade === want ? ' fit' : '') + '" data-i="' + i + '"><b>' + nm(r) + '</b><span>' + E([r.birth, r.job, r.grade && !w ? r.grade : ''].filter(Boolean).join(' · ')) + (w ? ' <u>지금 ' + E(w) + '</u>' : '') + (r.note ? '<i>' + E(r.note.split(/\n/)[0]) + '</i>' : '') + '</span></button>'; }).join('') : '<div class="empty">' + (q.length ? '맞는 캐릭터가 없습니다.' : '모두 자리가 있습니다.') + '</div>');
    }
    d(); $('#cl').onclick = function () { close(true); }; $('#nw').onclick = function () { if (!busy) form(null, put(g, t, p), function (o) { onward({ m: '「' + o.name + '」 ' + seatName(g, t, p) }); }); };
    /* 넣은 뒤 다음 빈칸으로. 더 없으면 닫음 */
    function onward(d2) { if (pickQ && !X.rows.some(function (r) { return !seatOf(r) && hits(r, pickQ.trim()); })) pickQ = ''; var n = nextSeat(g, t, p); if (n) return pick(g, n[0], n[1], d2); close(); legions(); toast(d2 ? d2.m + '. ' + g + '군단의 남은 칸을 다 지났습니다' : g + '군단의 마지막 빈칸입니다', d2 && d2.f); }
    $('#sk').onclick = function () { onward(null); }; if (done && !done.f) $('#un').remove(); if (done && done.f) $('#un').onclick = function () { done.f(); };
    $('#pl').onclick = function (e) {
      var b = e.target.closest('[data-i]'); if (!b || busy) return; var r = l[+b.dataset.i], w = where(r); if (!lower(r, g, t, p)) return; if (w && !confirm('「' + full(r) + '」은(는) 지금 ' + w + '입니다. ' + seatName(g, t, p) + ' 자리로 옮길까요?')) return;
      var was = { legion: r.legion || '', team: r.team || '', grade: r.grade || '' }, m = '「' + full(r) + '」 ' + seatName(g, t, p), id = r.r, nm3 = r.name;
      if (run(s, { n: r.name, ens: SEAT, ops: [{ t: 'edit', o: r, p: put(g, t, p) }], sole: [[g, t, p]] }, m)) onward({ m: m, f: function () { var o = X.rows.filter(function (x) { return x.r === id && x.name === nm3; })[0]; if (!o) return toast(say(new Error('MOVED'))); try { act({ n: nm3, ens: SEAT, ops: [{ t: 'edit', o: o, p: was }] }); close(); pick(g, t, p); } catch (e) { toast(say(e)); } } });
    };
  }
  /* 자리 옮기기. 사람이 있는 자리를 누르면 서로 바꿈 */
  function moveTo(g, t, p, l) {
    var r = moving, o = l[0]; if (o && o.r === r.r) { moving = null; return legions(); }
    if (!lower(r, g, t, p)) return; moving = null; shift2(r, g, t, p);
  }

  /* ── 추가와 수정 ── */
  function form(old, seat, after) {
    var v = old ? JSON.parse(JSON.stringify(old)) : mix({ tag: [] }, seat || {}), cols = X.cols.length ? X.cols.slice() : ['name', 'birth', 'job', 'nation', 'grade', 'note', 'tag'].map(function (k) { return { k: k, h: NAME[k] }; }), first;
    cols = cols.filter(function (c) { return c.k !== 'legion' && c.k !== 'team' && c.k !== 'grade'; }); cols.splice(Math.min(cols.length, 4), 0, { k: 'grade', h: label('grade') }); replan(); v.tag = v.tag || []; var nat = CH.nations(v.nation);
    function sel(k, n, u) { var h = '<option value="">없음</option>', ok = !v[k]; for (var i = 1; i <= n; i++) { if (String(i) === v[k]) ok = true; h += '<option value="' + i + '">' + i + u + '</option>'; } if (!ok) h += '<option value="' + E(v[k]) + '">' + E(v[k]) + '</option>'; return '<select class="in" id="f_' + k + '">' + h + '</select>'; }
    var fld = function (c) {
      var id = 'f_' + c.k, l = '<label for="' + id + '">' + E(head(c)) + '</label>';
      if (c.k === 'grade') return '<div class="fd two"><div><label for="f_legion">군단</label>' + sel('legion', NG, '군단') + '</div><div><label for="f_team">조</label>' + sel('team', NT, '조') + '</div></div><div class="fd"><div class="l">' + E(c.h) + '</div><div class="chips" id="gr"></div><p class="hint" id="sh"></p></div>';
      if (c.k === 'tag') return '<div class="fd">' + l + '<div class="chips" id="tg" style="margin:0 0 8px"></div><input class="in" id="' + id + '" placeholder="태그를 적고 엔터" autocomplete="off" autocapitalize="off" enterkeyhint="done"><div class="chips" data-g="tag"></div><button class="pick" id="tb">태그 둘러보고 고르기</button></div>';
      if (c.k === 'note') return '<div class="fd">' + l + '<textarea class="in" id="' + id + '">' + E(v.note) + '</textarea></div>';
      if (c.k === 'nation') return '<div class="fd">' + l + '<div class="chips" id="nt" style="margin:0 0 8px"></div><input class="in" id="' + id + '" placeholder="국적을 적고 엔터 (여러 개 가능)" autocomplete="off" autocorrect="off" enterkeyhint="done"><div class="chips" data-g="nation"></div></div>';
      return '<div class="fd">' + l + '<input class="in" id="' + id + '" value="' + E(v[c.k]) + '" autocomplete="off" autocorrect="off"' + (c.k === 'birth' ? ' inputmode="numeric" placeholder="예: 1991"' : c.k === 'name' ? ' placeholder="이명이 있으면 강백호(백호)처럼"' : '') + '>' + (c.k === 'job' ? '<div class="chips" data-g="job"></div>' : c.k === 'name' ? '<div id="ns" role="status"></div>' : '') + '</div>';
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
    function nameHint() {
      var v2 = $('#f_name').value.trim(), e = $('#ns'); if (!v2 || (old && v2 === old.name)) { e.innerHTML = ''; return; } var a = alike(v2, old), line = function (l) { return l.slice(0, 4).map(function (r) { var b = brief(r); return E(r.name) + (b ? ' <i>' + E(b) + '</i>' : ''); }).join(', ') + (l.length > 4 ? ' 외 ' + (l.length - 4) + '명' : ''); };
      e.innerHTML = (a.same.length ? '<p class="nw"><b>같은 이름이 있습니다</b> ' + line(a.same) + '</p>' : '') + (a.sim.length ? '<p class="nw s"><b>비슷한 이름이 있습니다</b> ' + line(a.sim) + '</p>' : '');
    }
    s.addEventListener('input', function (e) { if (e.target.id === 'f_name') nameHint(); var k = e.target.id.slice(2); if (['job', 'nation', 'tag'].indexOf(k) >= 0) hints(k); });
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
      var sm = !old || old.name !== o.name ? alike(o.name, old).same : []; if (sm.length && !confirm('같은 이름이 이미 명단에 있습니다.\n' + sm.slice(0, 5).map(function (r) { return r.name + (brief(r) ? ' (' + brief(r) + ')' : ''); }).join('\n') + '\n\n동명이인으로 저장할까요?')) return;
      var z = seatOf(o), oc = z && !z.why ? taken() : [], chg = !old || old.legion !== o.legion || old.team !== o.team || old.grade !== o.grade; if (!chg) oc = [];
      if (oc.length && !confirm(seatName(z.g, z.t, z.p) + '에 「' + oc.map(function (r) { return r.name; }).join('」, 「') + '」이(가) 있습니다.\n빼고 「' + o.name + '」을(를) 넣을까요? 빠진 캐릭터는 명단에 그대로 남습니다.')) return;
      var ops = oc.map(function (r) { return { t: 'edit', o: r, p: out(r) }; }); ops.push(old ? { t: 'edit', o: old, p: o } : { t: 'add', p: o });
      run(s, { n: o.name, ens: o.legion || o.team ? SEAT : o.grade ? ['grade'] : [], ops: ops, sole: chg && z && !z.why ? [[z.g, z.t, z.p]] : null }, '「' + o.name + (old ? '」 고쳤습니다' : '」 추가했습니다')) && (old ? moveRep(old, o) : after && after(o));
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

  /* ── 경향: 태그끼리, 태그와 설정이 전체 평균보다 얼마나 쏠렸는지. 태그가 하나도 없는 사람은 셈에서 뺌 ──
     우연으로 보기 어려운 것만: 아무렇게나 붙였어도 이만큼 쏠릴 확률(초기하분포)을 구하고,
     한꺼번에 수천 쌍을 보는 만큼 엄격하게 거름(Benjamini-Hochberg, 5%). 5명 미만은 뺌 */
  var LF = [0];
  function lf(n) { for (var i = LF.length; i <= n; i++) LF[i] = LF[i - 1] + Math.log(i); return LF[n]; }
  function luck(q, more) { var s = 0, i = q.k, to = more ? Math.min(q.n, q.nb) : Math.max(0, q.n + q.nb - q.N), c = lf(q.nb) + lf(q.N - q.nb) + lf(q.n) + lf(q.N - q.n) - lf(q.N); for (; more ? i <= to : i >= to; i += more ? 1 : -1) if (q.nb - i >= 0 && q.N - q.nb - q.n + i >= 0) s += Math.exp(c - lf(i) - lf(q.nb - i) - lf(q.n - i) - lf(q.N - q.nb - q.n + i)); return s; }
  function real(l, more, ok) { var m = l.length, c = l.filter(ok); c.forEach(function (q) { q.luck = luck(q, more); }); c.sort(function (a, b) { return a.luck - b.luck || Math.abs(b.z) - Math.abs(a.z); }); var last = -1; c.forEach(function (q, i) { if (q.luck <= .05 * (i + 1) / m) last = i; }); return c.slice(0, last + 1); }
  var TM = 'pair', TT = '', TN = {}, DIM = ['job', 'nation', 'decade', 'grade', 'legion'], LEAST = 5;
  function bare2(v, k) { return k === 'decade' ? v + '생' : k === 'job' ? String(v).replace(/^\d+\s*/, '') || v : show(v, k); }
  function tally() {
    var R0 = X.rows.filter(function (r) { return (r.tag || []).length; }), n = {}, two = {}, D0 = {};
    R0.forEach(function (r) { var l = r.tag.filter(function (t, i, a) { return a.indexOf(t) === i; }).sort(); l.forEach(function (a, i) { n[a] = (n[a] || 0) + 1; for (var j = i + 1; j < l.length; j++) { var q = l[i] + '#' + l[j]; two[q] = (two[q] || 0) + 1; } }); });
    DIM.forEach(function (k) {
      if (!has(k === 'decade' ? 'birth' : k)) return; var d = D0[k] = { N: 0, v: {}, t: {}, x: {} };
      R0.forEach(function (r) { var v = vals(r, k).filter(function (x) { return x !== ''; }); if (!v.length) return; d.N++; v.forEach(function (x) { d.v[x] = (d.v[x] || 0) + 1; }); r.tag.forEach(function (t, i, a) { if (a.indexOf(t) !== i) return; d.t[t] = (d.t[t] || 0) + 1; v.forEach(function (x) { var q = t + '#' + x; d.x[q] = (d.x[q] || 0) + 1; }); }); });
    });
    return { N: R0.length, n: n, two: two, d: D0, out: X.rows.length - R0.length, both: function (a, b) { return two[a < b ? a + '#' + b : b + '#' + a] || 0; } };
  }
  /* a인 na명 가운데 k명이 b일 때, 전체 N명 가운데 nb명이 b인 것과 견줌 */
  function lean(k, na, nb, N) { var e = na * nb / N, v = e * (1 - nb / N) * (N - na) / Math.max(1, N - 1); return { k: k, n: na, nb: nb, N: N, e: e, p: k / na, all: nb / N, x: e ? k / e : 0, z: v > 0 ? (k - e) / Math.sqrt(v) : 0 }; }
  function strong(l) { return real(l, true, function (q) { return q.k >= 3 && q.x >= 1.5; }); }
  function weak(l) { return real(l, false, function (q) { return q.e >= 4 && q.x <= .35; }); }
  function pairsOf(C) { var t = Object.keys(C.n).filter(function (x) { return C.n[x] >= LEAST; }), l = []; t.forEach(function (a, i) { for (var j = i + 1; j < t.length; j++) { var b = t[j], f = C.n[a] <= C.n[b] ? [a, b] : [b, a], q = lean(C.both(a, b), C.n[f[0]], C.n[f[1]], C.N); q.a = f[0]; q.b = f[1]; l.push(q); } }); return l; }
  function setsOf(C) { var l = []; Object.keys(C.d).forEach(function (k) { var d = C.d[k]; Object.keys(d.v).forEach(function (v) { if (d.v[v] < LEAST) return; Object.keys(d.t).forEach(function (t) { if (d.t[t] < LEAST) return; var q = lean(d.x[t + '#' + v] || 0, d.v[v], d.t[t], d.N); q.b = t; q.dim = k; q.v = v; l.push(q); }); }); }); return l; }
  function pc(x) { var v = x * 100; return (v > 0 && v < 1 ? '1% 미만' : Math.round(v) + '%'); }
  function tg(t) { return '<button class="tn" data-tt="' + E(t) + '">#' + E(t) + '</button>'; }
  function bar(q) { return '<u class="bb"><i style="width:' + Math.min(100, q.p * 100) + '%"></i><s style="left:' + Math.min(99.4, q.all * 100) + '%"></s></u>'; }
  function times(q) { return q.x >= 10 ? '10배 이상' : q.x.toFixed(1).replace(/\.0$/, '') + '배'; }
  function trendRow(q, no) {
    var who = q.dim ? '<span class="tv">' + E(bare2(q.v, q.dim)) + '</span>' : tg(q.a), go = JSON.stringify(q.dim ? [[q.dim, q.v]].concat(q.k ? [['tag', q.b]] : []) : [['tag', q.a]].concat(q.k ? [['tag', q.b]] : []));
    return '<div class="tr2"><p>' + who + ' <span>' + q.n + '명 중</span> ' + (no ? tg(q.b) + ' <b>' + (q.k ? q.k + '명뿐' : '한 명도 없음') + '</b>' : '<b>' + q.k + '명</b><span>이</span> ' + tg(q.b)) + '</p><button class="tl" data-go="' + E(go) + '"><span>' + (no ? '전체에서는 ' + pc(q.all) : pc(q.p) + ' · 전체에서는 ' + pc(q.all) + ' · ' + times(q)) + '</span><em>' + (q.k || q.n) + '명 보기 ›</em>' + bar(q) + '</button></div>';
  }
  function some(l, id, first, no) { var m = TN[id] || first; return l.length ? '<div class="card">' + l.slice(0, m).map(function (q) { return trendRow(q, no); }).join('') + '</div>' + (l.length > m ? '<button class="pick mr" data-more="' + id + '" data-n="' + (m + 20) + '">더보기 (' + (l.length - m) + '개 더)</button>' : '') : ''; }
  function trend() {
    var C = tally(), h = '<div class="seg" style="margin-bottom:10px">' + [['pair', '태그끼리'], ['set', '태그와 설정'], ['tag', '태그 하나씩']].map(function (x) { return '<button data-tm="' + x[0] + '"' + (TM === x[0] ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + x[1] + '</button>'; }).join('') + '</div>';
    if (!C.N) return h + '<div class="empty">태그를 단 캐릭터가 아직 없습니다.</div>';
    var base = '태그가 있는 ' + C.N + '명으로 셈했습니다.' + (C.out ? ' 태그가 없는 ' + C.out + '명은 뺐습니다.' : '');
    if (TM === 'tag') { if (TT && !C.n[TT]) TT = ''; return h + (TT ? dig(C, TT) : '<p class="sum">태그를 누르면 그 태그의 경향을 보여줍니다. ' + base + '</p>' + tagGroups().map(function (g) { var l = g.t.filter(function (t) { return C.n[t]; }); return l.length ? '<div class="h2">' + E(g.n) + '</div><div class="chips" style="padding-bottom:4px">' + l.map(function (t) { return '<button class="chip" data-tt="' + E(t) + '">#' + E(t) + '<small>' + C.n[t] + '</small></button>'; }).join('') + '</div>' : ''; }).join('')); }
    var l = TM === 'pair' ? pairsOf(C) : setsOf(C), a = strong(l), b = weak(l);
    h += '<p class="sum">' + base + ' ' + LEAST + '명이 안 되는 ' + (TM === 'pair' ? '태그는' : '태그와 설정은') + ' 빼고, 우연일 수 있는 것도 걸렀습니다. 막대의 세로선이 전체 평균입니다.</p>';
    if (!a.length && !b.length) return h + '<div class="empty">우연이라고 보기 어려울 만큼 쏠린 것은 아직 없습니다.\n태그가 더 쌓이면 나올 수 있습니다.</div>';
    return h + (a.length ? '<div class="h2">' + (TM === 'pair' ? '유독 같이 붙는 태그' : '유독 많은 태그') + '</div>' + some(a, TM + 'a', 10) : '') + (b.length ? '<div class="h2">' + (TM === 'pair' ? '좀처럼 같이 안 붙는 태그' : '유독 없는 태그') + '</div>' + some(b, TM + 'b', 5, true) : '');
  }
  /* 태그 하나의 경향 */
  function dig(C, t) {
    var n = C.n[t], few = n < LEAST, h = '<div class="dg"><button class="chip bk" data-tt="">‹ 태그 목록</button><h3>#' + E(t) + '</h3><button class="chip" data-go="' + E(JSON.stringify([['tag', t]])) + '">' + n + '명 보기</button></div>' + (few ? '<p class="warn2">' + n + '명뿐이라 우연일 수 있습니다. 참고만 해 주세요.</p>' : '');
    var o = Object.keys(C.n).filter(function (x) { return x !== t; }).map(function (x) { var q = lean(C.both(t, x), n, C.n[x], C.N); q.b = x; return q; });
    function line(name, q, go) { var hot = q.x >= 1.5 && q.k >= (few ? 2 : 3); return '<button class="tl dl" data-go="' + E(JSON.stringify(go)) + '"><b' + (hot ? ' class="ht"' : '') + '>' + name + '</b><em>' + q.k + '명 · ' + pc(q.p) + (hot ? ' <strong>' + times(q) + '</strong>' : '') + '</em>' + bar(q) + '</button>'; }
    var m = TN['dig' + t] || 8, on = o.filter(function (q) { return q.k; }).sort(function (a, b) { return (a.k < 2) - (b.k < 2) || b.z - a.z || b.k - a.k; }), no = o.filter(function (q) { return !q.k; }).sort(function (a, b) { return b.e - a.e; });
    h += '<div class="h2">같이 붙는 태그</div><p class="p">평균보다 많이 붙는 순서입니다. 막대의 세로선이 전체 평균입니다.</p>' + (on.length ? '<div class="card">' + on.slice(0, m).map(function (q) { return line('#' + E(q.b), q, [['tag', t], ['tag', q.b]]); }).join('') + '</div>' + (on.length > m ? '<button class="pick mr" data-more="' + E('dig' + t) + '" data-n="' + (m + 30) + '">더보기 (' + (on.length - m) + '개 더)</button>' : '') : '<p class="p">같이 붙은 태그가 없습니다.</p>');
    if (no.length) { var w = TN['no' + t] || 15; h += '<div class="h2">한 번도 같이 안 붙은 태그 ' + no.length + '개</div><div class="chips" style="padding:6px 0 4px">' + no.slice(0, w).map(function (q) { return '<button class="chip" data-tt="' + E(q.b) + '">#' + E(q.b) + '<small>' + C.n[q.b] + '</small></button>'; }).join('') + (no.length > w ? '<button class="chip" data-more="' + E('no' + t) + '" data-n="999">+' + (no.length - w) + '</button>' : '') + '</div>'; }
    Object.keys(C.d).forEach(function (k) {
      var d = C.d[k], nt = d.t[t] || 0; if (!nt) return; var l = Object.keys(d.v).map(function (v) { var q = lean(d.x[t + '#' + v] || 0, nt, d.v[v], d.N); q.v = v; return q; }).filter(function (q) { return q.k; }).sort(function (a, b) { return b.k - a.k || b.x - a.x; }), c = TN[k + t] || 5;
      h += '<div class="h2">' + (k === 'decade' ? '나이대' : NAME[k]) + '</div><div class="card">' + l.slice(0, c).map(function (q) { return line(E(bare2(q.v, k)), q, [['tag', t], [k, q.v]]); }).join('') + '</div>' + (l.length > c ? '<button class="pick mr" data-more="' + E(k + t) + '" data-n="99">더보기 (' + (l.length - c) + '개 더)</button>' : '');
    });
    return h;
  }
  /* 비슷한 캐릭터: 겹치는 태그가 드물수록 크게 침 */
  function tagKin(r) {
    var C = tally(), w = function (t) { return Math.log((C.N + 1) / C.n[t]); }, mine = (r.tag || []).filter(function (t, i, a) { return a.indexOf(t) === i; }), sum = function (l) { return l.reduce(function (a, t) { return a + w(t); }, 0); }, me = sum(mine);
    return X.rows.filter(function (q) { return q !== r && (q.tag || []).length; }).map(function (q) { var its = q.tag.filter(function (t, i, a) { return a.indexOf(t) === i; }), c = its.filter(function (t) { return mine.indexOf(t) >= 0; }).sort(function (a, b) { return C.n[a] - C.n[b]; }), i = sum(c); return { r: q, c: c, s: i / Math.max(.001, me + sum(its) - i) }; }).filter(function (x) { return x.c.length; }).sort(function (a, b) { return b.s - a.s || b.c.length - a.c.length || col.compare(a.r.name, b.r.name); }).slice(0, 10);
  }
  function simBox(r, back) {
    var l = tagKin(r), mine = (r.tag || []).length, s = sheet('<h2>' + nm(r) + '<br>비슷한 캐릭터</h2><p class="p" style="padding:0 0 8px">태그 ' + mine + '개를 견줬습니다. 드문 태그가 겹칠수록 위에 나옵니다.</p>' + (l.length ? l.map(function (x, i) { var z = where(x.r), j = bare2(x.r.job || '', 'job'); return '<button class="sm1" data-i="' + i + '"><b>' + nm(x.r) + '</b><em>' + x.c.length + '개 겹침</em><span>' + E([j, z].filter(Boolean).join(' · ')) + '</span><i>' + x.c.map(function (t) { return '#' + E(t); }).join(' ') + '</i></button>'; }).join('') : '<div class="empty">태그가 겹치는 캐릭터가 없습니다.</div>') + '<div class="foot"><p class="err"></p><div class="act2"><button class="plain" id="xc">‹ ' + E(r.name) + '</button><button class="plain" id="cl">닫기</button></div></div>', '비슷한 캐릭터');
    var L = l.map(function (x) { return x.r; }); L.flat2 = true;
    s.onclick = function (e) { var b = e.target.closest('[data-i]'); if (!b) return; var q = same2(L[+b.dataset.i]); if (!q) return; L[+b.dataset.i] = q; card(q, L); }; $('#xc').onclick = function (e) { e.stopPropagation(); back(); }; $('#cl').onclick = function () { close(true); };
  }
  function goto2(a) { leave(); F = {}; a.forEach(function (x) { (F[x[0]] = F[x[0]] || []).push(x[1]); }); Q = ''; QS.set(''); close(); tab(1); }

  /* ── 모아보기와 통계 ── */
  function stats() {
    var big = '<div class="seg sg0"><button data-c="' + (stat === 'trend' ? 'grade' : stat) + '"' + (stat === 'trend' ? '' : ' class="on"') + ' aria-pressed="' + (stat !== 'trend') + '">종류별</button><button data-c="trend"' + (stat === 'trend' ? ' class="on"' : '') + ' aria-pressed="' + (stat === 'trend') + '">경향</button></div>';
    if (stat === 'trend') { tagOrder(); $('#v2').innerHTML = big + trend(); return; }
    var l = stat === 'same' ? [] : count(stat), n = X.rows.length, mx = Math.max.apply(null, [1].concat(l.map(function (x) { return x[1]; }))), kinds = l.filter(function (x) { return x[0] !== ''; }).length;
    var h = big + '<div class="seg">' + CAT.map(function (k) { return '<button data-c="' + k + '"' + (k === stat ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + NAME[k] + '</button>'; }).join('') + '</div>';
    if (stat === 'birth') { var dc = count('decade'); h += '<div class="chips" style="margin-bottom:12px">' + dc.map(function (x) { return '<button class="chip" data-k="decade" data-v="' + E(x[0]) + '">' + E(show(x[0])) + '<small>' + x[1] + '</small></button>'; }).join('') + '</div>'; }
    var sg = sameGroups().length; h += '<div class="chips" style="margin-bottom:12px"><button class="chip' + (stat === 'same' ? ' on' : '') + '" data-c="same" aria-pressed="' + (stat === 'same') + '">같은 이름<small>' + sg + '</small></button></div>'; if (stat === 'same') { $('#v2').innerHTML = h + sameHtml(); return; }
    var du = stat === 'nation' ? X.rows.filter(function (r) { return CH.nations(r.nation).length > 1; }).length : 0; if (du) h += '<div class="chips" style="margin-bottom:12px"><button class="chip" data-k="dual" data-v="복수국적">복수국적<small>' + du + '</small></button></div>';
    h += '<p class="sum">전체 ' + n + '명 · ' + NAME[stat] + ' ' + kinds + '가지. 누르면 해당 캐릭터만 모아 봅니다.' + (du ? ' 복수국적은 나라마다 한 명씩 셉니다.' : '') + '</p>';
    $('#v2').innerHTML = h + '<div class="card">' + (l.length ? l.map(function (x) { return '<div class="sr"><button class="go" data-k="' + stat + '" data-v="' + E(x[0]) + '"><b>' + E(show(x[0], stat)) + '</b><em>' + x[1] + '명 · ' + (n ? Math.round(x[1] / n * 100) : 0) + '%</em><u><i style="width:' + x[1] / mx * 100 + '%"></i></u></button>' + (x[0] !== '' && stat !== 'birth' && stat !== 'tag' ? '<button class="ed" data-r="' + E(x[0]) + '" aria-label="' + E(x[0]) + ' 이름 바꾸기">바꾸기</button>' : '<span class="ed' + (stat === 'birth' || stat === 'tag' ? ' w' : '') + '"></span>') + '</div>'; }).join('') : '<div class="empty">아직 보여드릴 내용이 없습니다.</div>') + '</div>';
  }
  $('#v2').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.c) { stat = b.dataset.c; stats(); } else if (b.dataset.tm) { TM = b.dataset.tm; TT = ''; stats(); } else if (b.dataset.tt !== undefined) { TM = 'tag'; TT = b.dataset.tt; stats(); scrollTo(0, 0); } else if (b.dataset.more) { TN[b.dataset.more] = +b.dataset.n; stats(); } else if (b.dataset.go) goto2(JSON.parse(b.dataset.go)); else if (b.dataset.who !== undefined) card(X.rows[+b.dataset.who]); else if (b.dataset.r !== undefined) ren(stat, b.dataset.r); else only(b.dataset.k, b.dataset.v); };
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
      if (k === 'tag') ptMove(from, to);
      if (k === 'tag' && TS.some(function (g) { return g.t.indexOf(from) >= 0; })) { TS.forEach(function (g) { g.t = g.t.map(function (t) { return t === from ? to : t; }).filter(function (t, i, a) { return a.indexOf(t) === i; }); }); keepGrades(); }
      if (k === 'grade') { if (O.top === from) O.top = to; if (O.legion === from) O.legion = to; O.seats = O.seats.map(function (x) { return x === from ? to : x; }); var i = G.indexOf(from), j = G.indexOf(to); if (i >= 0) { if (j >= 0) G.splice(i, 1); else G[i] = to; keepGrades(); } }
    };
  }

  /* ── 설정 ── */
  function keepGrades() { touch(); draw(true); kick(); }
  function setting() {
    var g = gradeList(), n = {}; X.rows.forEach(function (r) { n[r.grade] = (n[r.grade] || 0) + 1; });
    var tagHtml = '<div class="h2" style="padding-top:2px">태그 미리 지정하기</div><p class="p">여기 적어 두면 캐릭터를 등록하거나 수정할 때 둘러보고 고를 수 있습니다. 「외모」, 「성격」처럼 묶음을 나눠도 됩니다. 캐릭터에 새로 쓴 태그는 「새 태그」에 저절로 들어옵니다. <b>태그를 누르면</b> 그 태그가 없는 캐릭터를 골라 한 번에 붙일 수 있습니다. 지우는 건 태그 정리에서 합니다.</p>' + (TS.some(function (x) { return x.t.length; }) ? (function (l) { return '<button class="pick" id="ps" style="margin:0 0 8px">태그 점수 매기기 (' + l.length + '개 중 ' + l.filter(function (t) { return PT[t] !== undefined; }).length + '개 매김)</button>'; })(ptTags()) + '<button class="pick" id="td" style="margin:0 0 12px">태그 정리 (옮기기 · 이름 바꾸기 · 합치기 · 삭제)</button>' : '') + (TS.length ? '<div class="card">' + TS.map(function (x, i) {
      return '<div class="tg"><div class="th"><b>' + E(x.n) + '</b><button data-gn="' + i + '">이름</button><button class="red" data-gx="' + i + '">묶음 빼기</button></div><div class="chips">' + x.t.map(function (t) { return '<button class="chip" data-tx="' + i + '" data-t="' + E(t) + '">#' + E(t) + '<small>' + users([t]).length + '</small></button>'; }).join('') + '</div><input class="in" data-ti="' + i + '" placeholder="태그를 적고 엔터 (#안경 #장신처럼 여러 개도 됩니다)" aria-label="' + E(x.n) + '에 태그 추가" autocomplete="off" autocapitalize="off" enterkeyhint="done"></div>'; }).join('') + '</div>' : '') +
      '<div class="bar"><input class="in" id="gg" placeholder="새 묶음 이름 (예: 외모)" aria-label="새 묶음 이름" autocomplete="off"><button id="ga" style="min-height:46px;white-space:nowrap">묶음 추가</button></div>' + (count('tag').some(function (x) { return x[0] && !TS.some(function (g) { return g.t.indexOf(x[0]) >= 0; }); }) ? '<button class="pick" id="gi" style="margin-top:2px">지금 쓰고 있는 태그 한꺼번에 가져오기</button>' : '');
    $('#v3').innerHTML = tagHtml + '<div class="h2">등급</div><p class="p">위에 있을수록 높은 등급입니다. 이 순서로 정렬됩니다.</p><div class="card">' + g.map(function (x, i) { return '<div class="gr"><b>' + E(x) + '<small>' + (n[x] || 0) + '명</small></b><button data-u="' + i + '" aria-label="' + E(x) + ' 위로"' + (i ? '' : ' disabled') + '>▲</button><button data-d="' + i + '" aria-label="' + E(x) + ' 아래로"' + (i < g.length - 1 ? '' : ' disabled') + '>▼</button><button class="x" data-r="' + E(x) + '">바꾸기</button><button class="x red" data-x="' + E(x) + '">빼기</button></div>'; }).join('') + '</div>' +
      '<div class="bar"><input class="in" id="ng" placeholder="새 등급 이름" aria-label="새 등급 이름" autocomplete="off"><button id="na" style="min-height:46px;white-space:nowrap">등급 추가</button></div>' +
      photoSet() + '<div class="h2">엑셀 파일</div><p class="p">원드라이브 「' + E(CFG.FOLDER) + '」 폴더의 「' + E(CFG.FILE) + '」을(를) 읽고 고칩니다. 같은 이름의 새 파일로 바꿔도 그대로 읽습니다. 저장할 때마다 바뀌기 전 파일이 「' + E(CFG.BACKUP_FOLDER) + '」 폴더에 남습니다.</p><button class="pick" id="bk" style="margin:0 0 10px">백업으로 되돌리기</button>' +
      (!D.connected() ? '' : CFG.NAS ? '<div class="act2"><button class="plain" id="pw">비밀번호 바꾸기</button><button class="plain red" id="lo">이 기기에서 로그아웃</button></div>' : '<button class="plain red" id="lo">이 기기에서 원드라이브 연결 끊기</button>');
  }
  $('#v3').onclick = function (e) {
    var b = e.target.closest('button'), g, i; if (!b) return; var t = b.dataset;
    if (b.id === 'lo') { if (confirm((W.length ? '아직 안 올라간 내용이 ' + W.length + '건 있습니다. 끊으면 사라집니다.\n\n' : '') + (CFG.NAS ? '로그아웃하고' : '연결을 끊고') + ' 이 기기에 저장된 명단도 지울까요?\n원드라이브의 엑셀은 그대로 있습니다.')) { D.logout(); W = []; sent = null; keep(); dirty = false; known = false; mem = null; dropped = []; PH = []; PL = []; RP = {}; CP = {}; PT = {}; PM = {}; got = {}; mids = {}; dropPics(); PX = null; LI = { e: '', l: {} }; Q = pickQ = ''; QS.set(''); shots = {}; TS = []; ['ch_data6', 'ch_grades', 'ch_tags', 'ch_org', 'ch_sdirty', 'ch_photos', 'ch_loose', 'ch_lginfo', 'ch_reps', 'ch_crops', 'ch_points', 'ch_pmem', 'ch_pix'].forEach(function (k) { localStorage.removeItem(k); }); B = X = { cols: [], rows: [], head: 0 }; F = {}; G = CFG.GRADES.slice(); O = JSON.parse(JSON.stringify(CFG.ORG)); moving = null; $('#tbl').innerHTML = $('#lg0').innerHTML = $('#lg1').innerHTML = $('#v2').innerHTML = ''; bans(); draw(); } return; }
    if (!D.connected()) return toast('먼저 원드라이브에 연결해 주세요.');
    if (b.id === 'na') { var v = $('#ng').value.trim(); if (!v) return; if (gradeList().indexOf(v) >= 0) return toast('이미 있는 등급입니다.'); G = gradeList().concat(v); return keepGrades(); }
    if (b.id === 'ga') { var gn = $('#gg').value.trim(); if (!gn) return; if (TS.some(function (x) { return x.n === gn; })) return toast('이미 있는 묶음입니다.'); TS.push({ n: gn, t: [] }); keepGrades(); return $('[data-ti="' + (TS.length - 1) + '"]').focus(); }
    if (b.id === 'gi') { var u = tagGroups().filter(function (x) { return x.rest; })[0]; if (u) { TS.push({ n: TS.length ? '기타' + (TS.some(function (x) { return x.n === '기타'; }) ? ' ' + TS.length : '') : '태그', t: u.t }); keepGrades(); } return; }
    if (b.id === 'td') return tidy(); if (b.id === 'ps') return ptBox();
    if (t.gn !== undefined) { var nn = prompt('묶음 이름', TS[+t.gn].n); if (nn && nn.trim()) { TS[+t.gn].n = nn.trim(); keepGrades(); } return; }
    if (t.gx !== undefined) return dropGroup(+t.gx);
    if (t.tx !== undefined) return give(t.t);
    if (b.id === 'pf') return chooser(); if (b.id === 'pe') return chooser(true); if (b.id === 'bk') return restore(); if (b.id === 'pw') return nasLogin(true); if (b.id === 'pz') { lookup(true); return setting(); }
    if (t.px !== undefined) { if (confirm('「' + PH[+t.px].n + '」을(를) 사진 폴더에서 뺄까요?\n원드라이브의 폴더와 사진은 그대로 있습니다.')) { PH.splice(+t.px, 1); keepGrades(); lookup(true); setting(); } return; }
    if (t.pl !== undefined) { if (confirm('「' + PL[+t.pl].n + '」을(를) 낱장 사진 폴더에서 뺄까요?\n원드라이브의 폴더와 사진은 그대로 있습니다.')) { PL.splice(+t.pl, 1); keepGrades(); lookup(true); setting(); } return; }
    if (t.r !== undefined) return ren('grade', t.r);
    if (t.x !== undefined) { if (orgAll().indexOf(t.x) >= 0) return toast('군단 편제에 쓰는 등급이라 뺄 수 없습니다. 이름은 「바꾸기」로 바꿀 수 있습니다.'); if (X.rows.some(function (r) { return r.grade === t.x; })) return toast('이 등급인 캐릭터가 있어 뺄 수 없습니다. 「바꾸기」로 다른 등급에 합쳐 주세요.'); if (confirm('「' + t.x + '」 등급을 뺄까요?')) { G = G.filter(function (x) { return x !== t.x; }); keepGrades(); } return; }
    if (t.u !== undefined || t.d !== undefined) { g = gradeList(); i = t.u !== undefined ? +t.u - 1 : +t.d; var x = g[i]; g[i] = g[i + 1]; g[i + 1] = x; G = g; keepGrades(); }
  };

  /* ── 백업으로 되돌리기 ── */
  function restore() {
    var s = sheet('<h2>백업으로 되돌리기</h2><p class="p" id="rp" style="padding:0 0 10px">되돌아갈 날짜를 고르세요.</p><div id="rl" style="min-height:44vh"></div><div class="foot"><p class="err"></p><button class="main" id="ro" hidden></button><button class="plain" id="cl">닫기</button></div>', '백업으로 되돌리기'), turn = 0;
    $('#cl').onclick = function () { if (!busy) close(); };
    function day(n) { var m = n.match(/^(\d{4})(\d\d)(\d\d)/); return m ? +m[1] + '년 ' + +m[2] + '월 ' + +m[3] + '일' : n; } function hour(n) { var m = n.match(/_(\d\d)(\d\d)(\d\d)_/); if (!m) return n; var h = +m[1]; return (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + '시 ' + +m[2] + '분 ' + +m[3] + '초'; }
    async function load3(fn) { var t = ++turn; s.querySelector('.err').textContent = ''; $('#ro').hidden = true; $('#rl').innerHTML = '<div class="empty">읽는 중…</div>'; s.scrollTop = 0; try { var v = await fn(); return t === turn && $('#rl') ? v : null; } catch (e) { if (t === turn && $('#rl')) { $('#rl').innerHTML = '<button class="pr" id="rb"><b class="w">‹ 날짜 다시 고르기</b></button>'; $('#rb').onclick = days; s.querySelector('.err').textContent = say(e); } return null; } }
    async function days() {
      $('#rp').textContent = '되돌아갈 날짜를 고르세요.'; var l = await load3(function () { return D.dirs(CFG.BACKUP_FOLDER); }); if (!l) return; l = l.filter(function (n) { return /^\d{8}$/.test(n); }).sort().reverse();
      $('#rl').innerHTML = l.map(function (n) { return '<button class="pr" data-n="' + n + '"><b class="w">' + day(n) + '</b><span>›</span></button>'; }).join('') || '<div class="empty">아직 백업이 없습니다.</div>'; $('#rl').onclick = function (e) { var b = e.target.closest('[data-n]'); if (b) times(b.dataset.n); };
    }
    async function times(d) {
      $('#rp').textContent = day(d) + '. 적힌 시각에 저장하기 직전의 명단입니다.'; var l = await load3(function () { return D.folder(CFG.BACKUP_FOLDER + '/' + d); }); if (!l) return; l = l.filter(function (f) { return /\.xlsx$/i.test(f.name); }).sort(function (a, b) { return a.name < b.name ? 1 : -1; });
      $('#rl').innerHTML = '<button class="pr" data-back="1"><b class="w">‹ 날짜 다시 고르기</b></button>' + l.map(function (f, i) { return '<button class="pr" data-i="' + i + '"><b class="w">' + hour(f.name) + '</b><span>›</span></button>'; }).join(''); $('#rl').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.back) days(); else look3(d, l[+b.dataset.i]); };
    }
    async function look3(d, f) {
      $('#rp').textContent = day(d) + ' ' + hour(f.name); var v = await load3(async function () { var x = await D.read(f.id); return { buf: x.buf, S: shape(await CH.Book.open(x.buf, JSZip)) }; }); if (!v) return;
      function bag(l) { var m = {}; l.forEach(function (r) { var k = JSON.stringify(mix(r, { r: 0 })); (m[k] = m[k] || []).push(r); }); return m; } function minus(a, b) { var m = bag(b), o = []; a.forEach(function (r) { var k = JSON.stringify(mix(r, { r: 0 })); if (m[k] && m[k].length) m[k].pop(); else o.push(r); }); return o; }
      var gone = minus(X.rows, v.S.rows), back = minus(v.S.rows, X.rows), ed = []; gone = gone.filter(function (r) { var i = back.findIndex(function (q) { return q.name === r.name; }); if (i < 0) return true; ed.push(r); back.splice(i, 1); return false; });
      function row(t, l) { return l.length ? '<div class="fd"><div class="l">' + t + ' ' + l.length + '명</div><p>' + E(l.slice(0, 30).map(function (r) { return r.name; }).join(', ')) + (l.length > 30 ? ' 외 ' + (l.length - 30) + '명' : '') + '</p></div>' : ''; }
      $('#rl').innerHTML = '<button class="pr" data-back="1" style="margin-bottom:10px"><b class="w">‹ 시각 다시 고르기</b></button><p class="p" style="padding:0 0 14px">그때 ' + v.S.rows.length + '명 · 지금 ' + X.rows.length + '명</p>' + (row('되살아나는 캐릭터', back) + row('사라지는 캐릭터', gone) + row('그때 내용으로 바뀌는 캐릭터', ed) || '<div class="empty">지금 명단과 내용이 같습니다.</div>'); $('#rl').onclick = function (e) { if (e.target.closest('[data-back]') && !busy) times(d); };
      var b = $('#ro'); b.hidden = !(back.length + gone.length + ed.length); b.disabled = false; b.textContent = '이때로 되돌리기'; b.onclick = async function () {
        if (busy) return; if (W.length) { s.querySelector('.err').textContent = '앞의 저장이 끝난 뒤 다시 눌러 주세요.'; return; } if (!confirm(day(d) + ' ' + hour(f.name) + '의 명단으로 되돌릴까요?\n지금 명단도 백업해 두니, 마음이 바뀌면 다시 돌아올 수 있습니다.')) return;
        busy = true; b.disabled = true; b.textContent = '되돌리는 중…';
        try { await chain(async function () { var c = await look(), x = await bytes(c), st = stamp(); await D.writePath(CFG.BACKUP_FOLDER + '/' + st.slice(0, 8) + '/' + st + '_' + CFG.FILE, x.buf); var m = await D.write(c.id, v.buf, CFG.FILE); mem = { id: c.id, e: m.eTag, buf: v.buf }; base(shape(await CH.Book.open(v.buf, JSZip), c.id, m.eTag)); }); busy = false; close(); draw(); toast('되돌렸습니다'); }
        catch (e) { busy = false; b.disabled = false; b.textContent = '이때로 되돌리기'; s.querySelector('.err').textContent = say(e); }
      };
    }
    days();
  }

  /* ── 나스 앱 비밀번호 ── */
  async function nasLogin(change) {
    var a; try { a = await D.auth(); } catch (e) { return bans(say(e)); } if (a.ok && !change) { D.mark(true); bans(); return sync(); }
    var set = a.set, s = sheet('<h2>' + (change ? '비밀번호 바꾸기' : set ? '비밀번호' : '비밀번호 정하기') + '</h2><p class="p" style="padding:0 0 12px">' + (set ? (change ? '바꾸면 다른 기기에서는 새 비밀번호를 한 번 넣어야 합니다.' : '한 번 넣으면 이 기기는 기억합니다.') : '이 나스 앱에서 쓸 비밀번호를 정하세요. 다른 곳에서 쓰는 비밀번호와 다르게 해 주세요.') + '</p><form id="nf">' + (set ? '<div class="fd"><label for="n0">' + (change ? '지금 비밀번호' : '비밀번호') + '</label><input class="in" id="n0" type="password" autocomplete="current-password"></div>' : '') + (!set || change ? '<div class="fd"><label for="n1">새 비밀번호 (4자 이상)</label><input class="in" id="n1" type="password" autocomplete="new-password"></div><div class="fd"><label for="n2">한 번 더</label><input class="in" id="n2" type="password" autocomplete="new-password"></div>' : '') + '<div class="foot"><p class="err"></p><button class="main" type="submit">' + (change ? '바꾸기' : set ? '열기' : '정하기') + '</button><button class="plain" type="button" id="cl">닫기</button></div></form>', '비밀번호');
    $('#cl').onclick = function () { close(); }; (s.querySelector('.in')).focus();
    $('#nf').onsubmit = async function (e) {
      e.preventDefault(); var er = s.querySelector('.err'), n1 = $('#n1'); er.textContent = ''; if (n1 && n1.value.length < 4) { er.textContent = '4자 이상으로 정해 주세요.'; return; } if (n1 && n1.value !== $('#n2').value) { er.textContent = '두 칸이 서로 다릅니다.'; return; }
      var b = s.querySelector('.main'); b.disabled = true; try { await D.enter(set ? $('#n0').value : '', n1 ? n1.value : ''); close(); D.mark(true); bans(); toast(change ? '비밀번호를 바꿨습니다' : '열렸습니다'); if (!change) sync(); } catch (x) { b.disabled = false; er.textContent = say(x); }
    };
  }

  /* ── 태그 점수 매기기 ── */
  function ptTags() { var l = []; tagGroups().forEach(function (g) { g.t.forEach(function (t) { if (l.indexOf(t) < 0) l.push(t); }); }); return l; }
  var ptS = 'tag';
  function ptBox() {
    var tm = 0, was = JSON.stringify(PT), s = sheet('<h2>태그 점수 매기기</h2><p class="p" style="padding:0 0 10px">누르면 바로 정해집니다. 정한 점수를 한 번 더 누르면 안 매긴 것으로 돌아갑니다.</p><div class="seg" id="pg"></div><input class="in" id="pq2" type="search" placeholder="태그 찾기" aria-label="태그 찾기" autocomplete="off" autocapitalize="off"><p class="sum" id="pn2" style="padding-top:10px"></p><div id="pb"></div><div class="foot"><p class="err"></p><button class="main" id="cl">완료</button></div>', '태그 점수 매기기', function () { clearTimeout(tm); if (JSON.stringify(PT) !== was) keepGrades(); return true; }); s.classList.add('pts');
    function head3() { var l = ptTags(), n = l.filter(function (t) { return PT[t] !== undefined; }).length; $('#pn2').textContent = '태그 ' + l.length + '개 중 ' + n + '개를 매겼습니다.' + (l.length > n ? ' 남은 태그 ' + (l.length - n) + '개' : ''); }
    function row(t, n) { return '<div class="pw" data-w="' + E(t) + '"><b>#' + E(t) + '<small>' + n + '명</small></b><div role="group" aria-label="' + E(t) + ' 점수">' + [0, 1, 2, 3, 4, 5].map(function (v) { return '<button data-v="' + v + '"' + (PT[t] === v ? ' class="on"' : '') + ' aria-pressed="' + (PT[t] === v) + '">' + v + '</button>'; }).join('') + '</div></div>'; }
    /* 순서는 여기서만 정함. 점수를 누르는 동안에는 줄이 움직이지 않음 */
    function d() {
      $('#pg').innerHTML = [['tag', '태그 순서'], ['high', '높은 점수순'], ['none', '안 매긴 것만']].map(function (x) { return '<button data-o="' + x[0] + '"' + (ptS === x[0] ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + x[1] + '</button>'; }).join('');
      var num = {}, q = nz($('#pq2').value.replace(/#/g, '')), ok = function (t) { return !q || nz(t).indexOf(q) >= 0; }, g; X.rows.forEach(function (r) { (r.tag || []).forEach(function (t, i, a) { if (a.indexOf(t) === i) num[t] = (num[t] || 0) + 1; }); });
      if (ptS === 'high') { var l = ptTags().filter(ok); g = [5, 4, 3, 2, 1, 0].map(function (v) { var z = l.filter(function (t) { return PT[t] === v; }); return { n: v + '점', t: z.sort(function (a, b) { return (num[b] || 0) - (num[a] || 0) || col.compare(a, b); }) }; }).concat({ n: '아직 안 매김', t: l.filter(function (t) { return PT[t] === undefined; }) }); }
      else { var done = {}; g = tagGroups().map(function (x) { return { n: x.n, t: x.t.filter(function (t) { if (done[t] || !ok(t) || ptS === 'none' && PT[t] !== undefined) return false; return done[t] = true; }) }; }); }
      g = g.filter(function (x) { return x.t.length; }); head3();
      $('#pb').innerHTML = g.map(function (x) { return '<div class="h2">' + E(x.n) + ' <small>' + x.t.length + '개</small></div>' + x.t.map(function (t) { return row(t, num[t] || 0); }).join(''); }).join('') || '<div class="empty">' + (q ? '맞는 태그가 없습니다.' : ptS === 'none' ? '모든 태그에 점수를 매겼습니다.' : '아직 태그가 없습니다.') + '</div>';
    }
    d(); $('#pq2').oninput = d; $('#pg').onclick = function (e) { var b = e.target.closest('[data-o]'); if (!b) return; ptS = b.dataset.o; d(); };
    $('#pb').onclick = function (e) {
      var b = e.target.closest('[data-v]'); if (!b) return; var w = b.closest('.pw'), t = w.dataset.w, v = +b.dataset.v; if (PT[t] === v) delete PT[t]; else PT[t] = v;
      w.querySelectorAll('[data-v]').forEach(function (x) { var on = PT[t] === +x.dataset.v; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); }); head3(); touch(); clearTimeout(tm); tm = setTimeout(function () { kick(); }, 1200);
    };
    $('#cl').onclick = function () { close(true); };
  }

  function users(l) { return X.rows.filter(function (r) { return (r.tag || []).some(function (t) { return l.indexOf(t) >= 0; }); }); }
  function names(l) { return l.slice(0, 5).map(function (r) { return r.name; }).join(', ') + (l.length > 5 ? ' 외 ' + (l.length - 5) + '명' : ''); }
  /* 태그 삭제: 목록과 캐릭터 양쪽에서. 쓰는 캐릭터가 있으면 먼저 물어봄 */
  function killTags(l) {
    var u = users(l), w = l.length === 1 ? '#' + l[0] : '고른 태그 ' + l.length + '개';
    if (u.length && !confirm(u.length + '명이 ' + w + (l.length === 1 ? ' 태그' : '') + '를 달고 있습니다.\n(' + names(u) + ')\n\n삭제하시겠습니까? 이 캐릭터들에게서도 지워집니다.')) return false;
    if (u.length) act({ n: w + ' 삭제', ops: l.map(function (t) { return { t: 'rename', k: 'tag', from: t, to: '' }; }) });
    l.forEach(function (t) { ptMove(t, ''); }); TS.forEach(function (g) { g.t = g.t.filter(function (t) { return l.indexOf(t) < 0; }); }); keepGrades(); toast(w + (u.length ? '를 ' + u.length + '명에게서 지웠습니다' : '를 지웠습니다')); return true;
  }
  /* 태그를 누르면: 그 태그가 없는 캐릭터를 여러 명 골라 한 번에 붙임 */
  function give(t) {
    var sel = [], n = users([t]).length, l = [], s = sheet('<h2>#' + E(t) + ' 붙이기</h2><p class="p" style="padding:0 0 10px">이 태그가 없는 캐릭터입니다. 여러 명을 고를 수 있습니다.' + (n ? ' <button class="lk" id="gw">달고 있는 ' + n + '명 보기</button>' : '') + '</p>' + qbox('gq') + '<div id="gl" class="pl"></div><div class="foot"><p class="err"></p><button class="main" id="gs"></button><button class="plain" id="cl">닫기</button></div>', '태그 붙이기', function () { return !sel.length || confirm('고른 ' + sel.length + '명에게 아직 붙이지 않았습니다. 닫을까요?'); });
    function d() {
      var top = s.scrollTop, all = order(X.rows.filter(function (r) { return (r.tag || []).indexOf(t) < 0 && hits(r, qs.val()); }), 'job', 1); l = all.slice(0, 300);
      $('#gl').innerHTML = '<div class="l pn">' + all.length + '명' + (all.length > 1 && all.length <= 300 && qs.val() ? ' <button class="lk" data-all="1">모두 고르기</button>' : '') + '</div>' + (l.map(function (r, i) { var on = sel.indexOf(r) >= 0; return '<button class="pr ck' + (on ? ' on' : '') + '" role="checkbox" aria-checked="' + on + '" data-i="' + i + '"><i>' + (on ? '✓' : '') + '</i><b>' + nm(r) + '</b><span>' + E([r.birth, r.job, CH.tagText(r.tag || [])].filter(Boolean).join(' · ')) + '</span></button>'; }).join('') || '<div class="empty">' + (qs.val() ? '맞는 캐릭터가 없습니다.' : '모두 이 태그를 달고 있습니다.') + '</div>') + (all.length > 300 ? '<p class="p" style="padding:10px 4px">나머지 ' + (all.length - 300) + '명은 검색해서 찾아 주세요.</p>' : '');
      $('#gs').textContent = sel.length ? sel.length + '명에게 붙이기' : '캐릭터를 고르세요'; $('#gs').disabled = !sel.length; s.scrollTop = top;
    }
    var qs = seek('gq', function () { d(); }); d(); if ($('#gw')) $('#gw').onclick = function () { sel = []; only('tag', t); }; $('#cl').onclick = function () { close(true); };
    $('#gl').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.all) l.forEach(function (r) { if (sel.indexOf(r) < 0) sel.push(r); }); else { var r = l[+b.dataset.i], i = sel.indexOf(r); if (i < 0) sel.push(r); else sel.splice(i, 1); } d(); };
    $('#gs').onclick = function () { if (sel.length) run(s, { n: '#' + t + ' 붙이기', ens: ['tag'], ops: sel.map(function (r) { return { t: 'edit', o: r, p: { tag: (r.tag || []).concat(t) } }; }) }, sel.length + '명에게 #' + t + '을(를) 붙였습니다'); };
  }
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
      else if (mode === 'name') h = '<div class="l pn">#' + E(sel[0]) + '의 새 이름</div><div class="bar" style="margin:6px 0 0"><input class="in" id="mn" value="' + E(sel[0]) + '" aria-label="새 이름" autocomplete="off" autocapitalize="off"><button id="mj" style="min-height:46px;white-space:nowrap">바꾸기</button></div>';
      else h = '<div class="act3"><button data-m="move"' + (n ? '' : ' disabled') + '>옮기기</button>' + (n > 1 ? '<button data-m="join">합치기</button>' : '<button data-m="name"' + (n ? '' : ' disabled') + '>이름 바꾸기</button>') + '<button data-m="kill" class="red"' + (n ? '' : ' disabled') + '>삭제</button></div>' + '<div class="l pn" style="padding:8px 0 0;text-align:center">' + (n ? n + '개 고름' + (n === 1 ? ' · 여러 개 고르면 합칠 수 있습니다' : '') : '고른 태그 없음') + '</div>';
      $('#mf').innerHTML = h;
    }
    function done() { sel = []; mode = ''; tags(); foot(); }
    function join(to) {
      if (mode === 'name') {
        var a = sel[0], b = CH.tags('#' + String(to).replace(/#/g, ''))[0] || '', er = s.querySelector('.err'); if (!b) { er.textContent = '새 이름을 적어 주세요.'; return; } if (b === a) return done(); var n = users([a]).length, ex = users([b]).length || TS.some(function (g) { return g.t.indexOf(b) >= 0; });
        if (ex && !confirm('#' + b + '이(가) 이미 있습니다. 하나로 합칠까요?')) return; if (n) act({ n: '#' + a + ' 이름 바꾸기', ops: [{ t: 'rename', k: 'tag', from: a, to: b }] });
        ptMove(a, b); TS.forEach(function (g) { g.t = ex ? g.t.filter(function (t) { return t !== a; }) : g.t.map(function (t) { return t === a ? b : t; }); }); if (!TS.some(function (g) { return g.t.indexOf(b) >= 0; }) && TS[0]) (TS.filter(function (g) { return g.n === home; })[0] || TS[0]).t.push(b); keepGrades(); toast('#' + a + ' → #' + b + (n ? ' (' + n + '명)' : '')); return done();
      }
      to = CH.tags('#' + String(to).replace(/#/g, ''))[0] || ''; if (!to) { s.querySelector('.err').textContent = '합칠 이름을 적어 주세요.'; return; }
      var from = sel.filter(function (t) { return t !== to; }), u = users(from); if (!confirm(sel.map(function (t) { return '#' + t; }).join(', ') + '\n→ #' + to + ' 하나로 합칠까요?\n\n' + (u.length ? u.length + '명의 태그가 바뀝니다. (' + names(u) + ')' : '달고 있는 캐릭터는 없습니다.'))) return;
      if (u.length) act({ n: '#' + to + ' 합치기', ops: from.map(function (t) { return { t: 'rename', k: 'tag', from: t, to: to }; }) });
      from.forEach(function (t) { ptMove(t, to); }); TS.forEach(function (g) { g.t = g.t.filter(function (t) { return from.indexOf(t) < 0; }); });
      if (!TS.some(function (g) { return g.t.indexOf(to) >= 0; })) { var h = TS.filter(function (g) { return g.n === home; })[0] || TS[0]; if (h) h.t.push(to); }
      keepGrades(); toast('#' + to + ' 하나로 합쳤습니다'); done();
    }
    var home = null; tags(); foot(); $('#mq').oninput = tags; $('#cl').onclick = function () { if (mode) { mode = ''; foot(); } else close(); };
    $('#ms').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; sel = flip(sel, b.dataset.t); mode = ''; var g = TS.filter(function (x) { return x.t.indexOf(sel[0]) >= 0; })[0]; home = g ? g.n : null; tags(); foot(); };
    $('#mf').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return; var d = b.dataset;
      if (d.m === 'kill') { if (killTags(sel.slice())) done(); return; } if (d.m) { mode = d.m; foot(); if (mode === 'name') { $('#mn').focus(); $('#mn').select(); } return; }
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
  function tab(n) { if (n !== 4) moving = null; $('#toast').hidden = true; tabNow = n; document.body.classList.toggle('t1', n === 1); document.body.classList.toggle('t4', n === 4); [1, 2, 3, 4].forEach(function (i) { $('#v' + i).hidden = i !== n; $('#t' + i).classList.toggle('on', i === n); $('#t' + i).setAttribute('aria-current', i === n ? 'page' : 'false'); }); $('#add').hidden = n === 3; draw(); scrollTo(0, 0); }
  [2, 3].forEach(function (i) { $('#t' + i).onclick = function () { trail = []; tab(i); }; });
  /* 명단을 보다가 다시 누르면 전체 명단의 맨 위로. 군단은 누를 때마다 19개 군단 화면으로 */
  $('#t1').onclick = function () { if (tabNow !== 1) { trail = []; return tab(1); } if (Q || Object.keys(F).some(function (k) { return F[k].length; })) { trail = []; leave(); F = {}; Q = ''; QS.set(''); } else trail = []; list(); sx(0); };
  $('#t4').onclick = function () { trail = []; LG = 0; tab(4); $('#lg1').scrollTop = 0; $('#lg0').scrollLeft = $('#lg0').scrollTop = 0; };
  function bans(err) {
    var c = D.connected(), h = ''; $('#ref').hidden = !c; $('#add').style.display = c ? '' : 'none';
    if (!c) h = '<div class="ban"><span>' + (CFG.NAS ? '비밀번호를 넣으면 명단이 열립니다.</span><button id="lg">열기' : '원드라이브에 연결하면 명단 엑셀을 읽어옵니다.</span><button id="lg">연결') + '</button></div>'; if (dropped.length) h += '<div class="ban"><span>그 사이 엑셀이 바뀌어 저장하지 않은 것이 있습니다: ' + E(dropped.join(', ')) + '. 확인하고 다시 해 주세요.</span><button id="dk">확인</button></div>'; if (err) h += '<div class="ban"><span>' + E(err) + '</span><button id="rt">다시</button></div>';
    $('#bans').innerHTML = h; if ($('#lg')) $('#lg').onclick = function () { if (CFG.NAS) nasLogin(); else D.login(); }; if ($('#rt')) $('#rt').onclick = function () { sync(true); }; if ($('#dk')) $('#dk').onclick = function () { dropped = []; bans(); };
  }
  var ing = null;
  function sync(force) {
    if (ing || !D.connected()) return ing; $('#ref').textContent = '읽는 중…';
    ing = (async function () {
      try {
        if (W.length || dirty) { kick(0); await new Promise(function (ok) { setTimeout(ok, 30); }); }
        var ch = await chain(async function () { var ok = false, org = false; if (state === 'wait' && !force) return false; try { org = await pullGrades(); ok = true; } catch (e) { if (e.message === 'LOGIN_REQUIRED') throw e; } var c = await pull(force || org); await pullInfo().catch(function (e) { if (e.message === 'LOGIN_REQUIRED') throw e; }); if (ok && !typing()) draw(true); return c; });
        if (state !== 'wait') bans(); if (known && fresh().length) kick(); if (known) lookup(force && (!PX || Date.now() - PX.at > 3e5)); if (force) toast(ch ? '엑셀을 새로 읽었습니다' : '바뀐 내용이 없습니다');
      } catch (e) { bans(e.message === 'LOGIN_REQUIRED' ? '' : say(e)); }
      $('#ref').textContent = '새로 읽기'; ing = null;
    })(); return ing;
  }
  $('#ref').onclick = function () { sync(true); };
  addEventListener('online', function () { if (W.length || dirty) kick(0); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { flush2(); if (timer && (W.length || dirty)) kick(0); return; } if (W.length || dirty) kick(0); if (!document.hidden && !$('#layer').innerHTML && !$('#layer2').innerHTML && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) sync(); });
  (async function () {
    ['ch_data', 'ch_data3', 'ch_data4', 'ch_data' + 5].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { } }); if (load(QK)) adopt(); else look4(); bans(); tab(1); var err = null; try { await D.finishLogin(); } catch (e) { err = say(e); } bans(err); if (CFG.NAS && !D.connected()) nasLogin(); else if (!err) sync();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { });
  })();
})();
