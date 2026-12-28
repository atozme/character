/* 캐릭터 명단: 화면과 저장 순서 */
(function () {
  'use strict';
  var D = window.CH_DRIVE, CFG = window.CH_CONFIG, $ = function (s) { return document.querySelector(s); };
  var NAME = { name: '이름', birth: '생년', grade: '등급', job: '직업', nation: '국적', note: '비고', tag: '태그' }, NONE = '미정';
  var SORTS = ['job', 'name', 'birth', 'grade', 'nation', 'file'], CAT = ['grade', 'job', 'nation', 'birth', 'tag'];
  var X = load('ch_data') || { cols: [], rows: [] }, G = load('ch_grades') || CFG.GRADES.slice(), TS = load('ch_tags') || [], U = load('ch_ui2') || { s: 'job', d: 1 }, F = {}, Q = '', view = [], shown = 0, cw = [], busy = false, tabNow = 1, stat = 'grade';
  if (SORTS.indexOf(U.s) < 0) U.s = 'job';
  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function E(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function nz(s) { return String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ''); }
  var tt; function toast(m) { var t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(function () { t.hidden = true; }, 3200); }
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
  async function find() {
    var l = await D.folder(CFG.FOLDER), f = l.filter(function (x) { return x.key === CFG.FILE.normalize('NFC'); })[0];
    if (!f) throw new Error('원드라이브 「' + CFG.FOLDER + '」 폴더에 「' + CFG.FILE + '」 파일이 없습니다. 이름이 똑같은지 확인해 주세요.');
    return f;
  }
  function use(b, id, eTag) { var r = CH.read(b); X = { cols: r.cols, rows: r.rows, id: id, e: eTag }; store('ch_data', X); draw(); }
  async function pull(force) {
    var f = await find(); if (!force && f.id === X.id && f.eTag === X.e) return false;
    var x = await D.read(f.id); use(await CH.Book.open(x.buf, JSZip), f.id, x.eTag); return true;
  }
  function cleanTags(a) { return (Array.isArray(a) ? a : []).map(function (g) { return { n: String(g.n || '태그'), t: CH.tags((g.t || []).map(function (x) { return '#' + x; }).join('')) }; }); }
  async function pullGrades() { var j = await D.readJson(CFG.BACKUP_FOLDER + '/설정.json'); if (!j) return; if (Array.isArray(j.grades)) { G = j.grades.map(String); store('ch_grades', G); } TS = cleanTags(j.tags); store('ch_tags', TS); }
  function saveGrades() { store('ch_grades', G); store('ch_tags', TS); return D.writePath(CFG.BACKUP_FOLDER + '/설정.json', new TextEncoder().encode(JSON.stringify({ grades: G, tags: TS }, null, 1)), 'application/json'); }
  function stamp() { var d = new Date(), p = function (n) { return ('0' + n).slice(-2); }; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
  /* 늘 원본을 새로 받아 고침 → 저장본 확인 → 백업 → 그 사이 안 바뀌었으면 저장 */
  async function commit(fn) {
    if (busy) throw new Error('앞의 저장이 끝나지 않았습니다. 잠시 뒤 다시 해 주세요.');
    if (!D.connected()) throw new Error('LOGIN_REQUIRED');
    busy = true;
    try {
      var f = await find(), x = await D.read(f.id), b = await CH.Book.open(x.buf, JSZip), res = fn(b), out = await b.save(), chk = await CH.Book.open(out, JSZip); CH.read(chk);
      var st = stamp(); await D.writePath(CFG.BACKUP_FOLDER + '/' + st.slice(0, 8) + '/' + st + '_' + CFG.FILE, x.buf);
      if ((await D.meta(f.id)).eTag !== x.eTag) throw new Error('CHANGED');
      var m = await D.write(f.id, out, CFG.FILE); use(chk, f.id, m.eTag); return res;
    } catch (e) { if (e.message === 'MOVED' || e.message === 'CHANGED') { try { await pull(true); } catch (y) { } } throw e; } finally { busy = false; }
  }

  /* ── 거르기와 정렬 ── */
  var col = new Intl.Collator('ko', { numeric: true });
  function year(r) { var m = String(r.birth || '').match(/\d{4}/); return m ? +m[0] : null; }
  function vals(r, k) { if (k === 'tag') return r.tag && r.tag.length ? r.tag : ['']; if (k === 'decade') { var y = year(r); return [y === null ? '' : Math.floor(y / 10) * 10 + '년대']; } return [r[k] || '']; }
  function gradeList() { var g = G.slice(); X.rows.forEach(function (r) { if (r.grade && g.indexOf(r.grade) < 0) g.push(r.grade); }); return g; }
  function match(r, skip) {
    for (var k in F) {
      if (k === skip || !F[k].length) continue; var v = vals(r, k);
      if (k === 'tag' ? !F[k].every(function (x) { return v.indexOf(x) >= 0; }) : !F[k].some(function (x) { return v.indexOf(x) >= 0; })) return false;
    }
    return true;
  }
  function hay(r) { return r._h || (Object.defineProperty(r, '_h', { value: nz(X.cols.map(function (c) { return c.k === 'tag' ? CH.tagText(r.tag || []) : r[c.k]; }).join('\n')), configurable: true }), r._h); }
  function order(a, k, d) {
    if (k === 'file') { a.sort(function (x, y) { return (x.r - y.r) * d; }); return a; }
    var g = gradeList(), val = function (r, k) { return k === 'grade' ? (r.grade ? g.indexOf(r.grade) : null) : k === 'birth' ? year(r) : r[k] || null; };
    function by(x, y, k, d) { var p = val(x, k), q = val(y, k); if (p === null || q === null) return p === q ? 0 : p === null ? 1 : -1; return (typeof p === 'number' ? p - q : col.compare(p, q)) * d; }   // 빈칸은 늘 맨 뒤
    // 고른 칸이 같으면 기본 순서: 직업(앞 숫자) → 생년 높은 순 → 이름 가나다
    return a.sort(function (x, y) { return by(x, y, k, d) || by(x, y, 'job', 1) || by(x, y, 'birth', -1) || by(x, y, 'name', 1) || x.r - y.r; });
  }
  function count(k) {
    var n = {}, l; X.rows.forEach(function (r) { vals(r, k).forEach(function (v) { n[v] = (n[v] || 0) + 1; }); });
    if (k === 'grade') l = gradeList().filter(function (v) { return n[v]; }); else { l = Object.keys(n).filter(function (v) { return v !== ''; }); l.sort(k === 'birth' || k === 'decade' ? col.compare : function (a, b) { return n[b] - n[a] || col.compare(a, b); }); }
    if (n['']) l.push(''); return l.map(function (v) { return [v, n[v]]; });
  }

  /* ── 명단 ── */
  function hl(s) {
    s = String(s || ''); var w = Q.trim().split(/\s+/).filter(Boolean); if (!w.length || !s) return E(s);
    var re = new RegExp('(' + w.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'ig'); return s.split(re).map(function (p, i) { return i % 2 ? '<mark>' + E(p) + '</mark>' : E(p); }).join('');
  }
  function show(v, k) { return v === '' ? NONE : k === 'tag' ? '#' + v : v; }
  /* 칸 너비: 내용 길이에 맞추되 너무 길면 줄임 */
  function em(t) { var n = 0; t = String(t || ''); for (var i = 0; i < t.length; i++) n += t.charCodeAt(i) > 0x2e7f ? 1 : 0.58; return n; }
  function cell(r, k) { return k === 'tag' ? CH.tagText(r.tag || []) : String(r[k] || '').replace(/\s*\n\s*/g, ' / '); }
  function widths() {
    var wide = matchMedia('(min-width: 760px)').matches, f = wide ? 14.5 : 13.5, cap = { name: wide ? 14 : 7.5, note: 24, tag: 34 };
    cw = X.cols.map(function (c) { var m = em(c.h) + 1.4; X.rows.forEach(function (r) { m = Math.max(m, em(cell(r, c.k)) * (c.k === 'name' ? 1.05 : 1)); }); return Math.ceil(Math.min(m, cap[c.k] || 16) * f + 20); });
    cw.no = Math.max(42, Math.ceil(String(Math.max(X.rows.length, 10)).length * f * 0.62 + 17));
  }
  function rowHtml(r, i) {
    return '<tr data-i="' + i + '" tabindex="0"><td class="c0">' + (i + 1) + '</td>' + X.cols.map(function (c) { return '<td class="' + ({ name: 'cn', tag: 'ct', birth: 'cb' }[c.k] || '') + '"' + (c.k === 'name' ? ' style="left:' + cw.no + 'px"' : '') + '>' + hl(cell(r, c.k)) + '</td>'; }).join('') + '</tr>';
  }
  function list() {
    var w = Q.split(/\s+/).map(nz).filter(Boolean); view = order(X.rows.filter(function (r) { return match(r) && w.every(function (x) { return hay(r).indexOf(x) >= 0; }); }), U.s, U.d); shown = 0;
    var tn = (F.tag || []).length, nf = Object.keys(F).reduce(function (n, k) { return n + F[k].length; }, 0) - tn;
    $('#cnt').textContent = view.length === X.rows.length ? view.length + '명' : view.length + '명 / 전체 ' + X.rows.length + '명';
    $('#fl').textContent = nf ? '조건 ' + nf : '조건'; $('#fl').classList.toggle('on', !!nf); $('#tf').textContent = tn ? '태그 ' + tn : '태그'; $('#tf').classList.toggle('on', !!tn); $('#qx').hidden = !Q;
    $('#so').innerHTML = SORTS.map(function (k) { return '<option value="' + k + '"' + (k === U.s ? ' selected' : '') + '>' + (k === 'file' ? '엑셀 순서' : k === 'job' ? '기본순' : NAME[k] + '순') + '</option>'; }).join('');
    $('#dir').textContent = U.d > 0 ? '↑' : '↓'; $('#dir').setAttribute('aria-label', U.d > 0 ? '거꾸로 정렬하기' : '원래 방향으로 정렬하기');
    $('#act').innerHTML = Object.keys(F).map(function (k) { return F[k].map(function (v) { return '<button class="chip on" data-k="' + k + '" data-v="' + E(v) + '">' + E((v === '' ? NAME[k === 'decade' ? 'birth' : k] + ' ' : '') + show(v, k)) + ' ×</button>'; }).join(''); }).join('') + (nf + tn > 1 ? '<button class="chip" data-all="1">모두 풀기</button>' : '');
    var box = $('#tbl'), left = box.scrollLeft;
    if (!view.length) { box.innerHTML = '<div class="empty">' + (X.rows.length ? '맞는 캐릭터가 없습니다.' : D.connected() ? '명단이 비어 있습니다.\n위의 「+ 추가」로 첫 캐릭터를 넣어 보세요.' : '원드라이브에 연결하면 명단이 나옵니다.') + '</div>'; return; }
    widths(); var sum = cw.reduce(function (a, b) { return a + b; }, cw.no);
    box.innerHTML = '<table style="width:' + sum + 'px"><colgroup><col style="width:' + cw.no + 'px">' + cw.map(function (w, i) { return i === cw.length - 1 ? '<col>' : '<col style="width:' + w + 'px">'; }).join('') + '</colgroup><thead><tr><th class="c0"><span>순번</span></th>' + X.cols.map(function (c) {
      var on = U.s === c.k, can = SORTS.indexOf(c.k) >= 0; return '<th class="' + (c.k === 'name' ? 'cn' : '') + '"' + (c.k === 'name' ? ' style="left:' + cw.no + 'px"' : '') + (on ? ' aria-sort="' + (U.d > 0 ? 'ascending' : 'descending') + '"' : '') + '>' + (can ? '<button data-s="' + c.k + '"' + (on ? ' class="on"' : '') + '>' + E(c.h) + (on ? (U.d > 0 ? ' ↑' : ' ↓') : '') + '</button>' : '<span>' + E(c.h) + '</span>') + '</th>';
    }).join('') + '</tr></thead><tbody></tbody></table>';
    more(); box.scrollLeft = left; box.scrollTop = 0;
  }
  function more() { if (shown >= view.length) return; var to = Math.min(shown + 150, view.length), h = ''; for (var i = shown; i < to; i++) h += rowHtml(view[i], i); shown = to; $('#tbl tbody').insertAdjacentHTML('beforeend', h); }
  $('#tbl').addEventListener('scroll', function () { while (shown < view.length && this.scrollTop + this.clientHeight > this.scrollHeight - 1500) more(); }, { passive: true });
  addEventListener('resize', function () { if (tabNow === 1 && !$('#layer').innerHTML && document.activeElement !== $('#q')) list(); });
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
  document.addEventListener('keydown', function (e) { if (e.key !== 'Escape') return; if ($('#layer2').innerHTML) $('#layer2').innerHTML = ''; else close(true); });

  function card(r) {
    var s = sheet('<h2>' + E(r.name) + '</h2><dl>' + X.cols.filter(function (c) { return c.k !== 'name'; }).map(function (c) {
      var v = c.k === 'tag' ? r.tag : r[c.k]; if (c.k === 'tag' && v.length) return '<dt>' + E(c.h) + '</dt><dd class="chips">' + v.map(function (t) { return '<button class="chip" data-t="' + E(t) + '">#' + E(t) + '</button>'; }).join('') + '</dd>';
      return '<dt>' + E(c.h) + '</dt><dd' + (v && v.length ? '>' + E(v) : ' class="no">' + (c.k === 'grade' ? NONE : '비어 있음')) + '</dd>';
    }).join('') + '</dl><div class="foot"><p class="err"></p><button class="main" id="ed">수정</button><div class="act2"><button class="plain red" id="rm">삭제</button><button class="plain" id="cl">닫기</button></div></div>', r.name);
    s.onclick = function (e) { var t = e.target.closest('[data-t]'); if (t) only('tag', t.dataset.t); };
    $('#cl').onclick = function () { close(true); }; $('#ed').onclick = function () { if (!busy) form(r); };
    $('#rm').onclick = function () { if (busy || !confirm('「' + r.name + '」을(를) 명단에서 지울까요?\n엑셀에서도 그 줄이 지워집니다.')) return; run(s, function (b) { CH.del(b, r); }, '「' + r.name + '」을(를) 지웠습니다', $('#rm'), '지우는 중…'); };
  }
  async function run(s, fn, ok, btn, ing) {
    var bs = s.querySelectorAll('.foot button'), t = btn.textContent; bs.forEach(function (b) { b.disabled = true; }); btn.textContent = ing; s.querySelector('.err').textContent = '';
    try { await commit(fn); close(); toast(ok); return true; }
    catch (e) { bs.forEach(function (b) { b.disabled = false; }); btn.textContent = t; s.querySelector('.err').textContent = e.message === 'OFFLINE' ? '인터넷에 연결되지 않아 저장하지 못했습니다.' : say(e); if (e.message === 'LOGIN_REQUIRED') bans(); return false; }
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

  /* ── 추가와 수정 ── */
  function form(old) {
    var v = old ? JSON.parse(JSON.stringify(old)) : { tag: [] }, cols = X.cols.length ? X.cols : Object.keys(NAME).map(function (k) { return { k: k, h: NAME[k] }; }), first; v.tag = v.tag || [];
    var fld = function (c) {
      var id = 'f_' + c.k, l = '<label for="' + id + '">' + E(c.h) + '</label>';
      if (c.k === 'grade') return '<div class="fd"><div class="l">' + E(c.h) + '</div><div class="chips" id="gr"></div></div>';
      if (c.k === 'tag') return '<div class="fd">' + l + '<div class="chips" id="tg" style="margin:0 0 8px"></div><input class="in" id="' + id + '" placeholder="태그를 적고 엔터" autocomplete="off" autocapitalize="off" enterkeyhint="done"><div class="chips" data-g="tag"></div><button class="pick" id="tb">태그 둘러보고 고르기</button></div>';
      if (c.k === 'note') return '<div class="fd">' + l + '<textarea class="in" id="' + id + '">' + E(v.note) + '</textarea></div>';
      return '<div class="fd">' + l + '<input class="in" id="' + id + '" value="' + E(v[c.k]) + '" autocomplete="off" autocorrect="off"' + (c.k === 'birth' ? ' inputmode="numeric" placeholder="예: 1991"' : '') + '>' + (c.k === 'job' || c.k === 'nation' ? '<div class="chips" data-g="' + c.k + '"></div>' : '') + '</div>';
    };
    var s = sheet('<h2>' + (old ? '수정' : '새 캐릭터') + '</h2>' + cols.map(fld).join('') + '<div class="foot"><p class="err"></p><button class="main" id="sv">저장</button><button class="plain" id="cl">취소</button></div>', old ? '수정' : '새 캐릭터', function () { return JSON.stringify(collect()) === first || confirm('적은 내용을 버릴까요?'); });
    function grades() { var e = $('#gr'); if (e) e.innerHTML = [''].concat(gradeList()).map(function (g) { return '<button class="chip' + ((v.grade || '') === g ? ' on' : '') + '" data-gr="' + E(g) + '" aria-pressed="' + ((v.grade || '') === g) + '">' + E(g || NONE) + '</button>'; }).join(''); }
    function tagsNow() { var e = $('#tg'); if (e) { e.innerHTML = v.tag.map(function (t) { return '<button class="chip on" data-rm="' + E(t) + '" aria-label="' + E(t) + ' 빼기">#' + E(t) + ' ×</button>'; }).join(''); e.hidden = !v.tag.length; } }
    function hints(k) {
      var e = s.querySelector('[data-g="' + k + '"]'), i = $('#f_' + k); if (!e) return; var q = nz(i.value.replace(/#/g, '')), all = count(k).map(function (x) { return x[0]; }).filter(function (x) { return x && (k !== 'tag' || v.tag.indexOf(x) < 0); });
      if (q) all = all.filter(function (x) { return nz(x).indexOf(q) >= 0 && nz(x) !== q; }); if (k === 'tag' && !q) all = []; else if (k === 'tag') { TS.forEach(function (g) { g.t.forEach(function (t) { if (nz(t).indexOf(q) >= 0 && nz(t) !== q && all.indexOf(t) < 0 && v.tag.indexOf(t) < 0) all.push(t); }); }); } e.innerHTML = all.slice(0, k === 'tag' ? 10 : 8).map(function (x) { return '<button class="chip" data-p="' + E(x) + '">' + E(show(x, k)) + '</button>'; }).join('');
    }
    function addTag(t) { CH.tags('#' + t.replace(/[,#]+/g, '#')).forEach(function (x) { if (v.tag.indexOf(x) < 0) v.tag.push(x); }); tagsNow(); hints('tag'); }
    function collect() { var o = {}; cols.forEach(function (c) { if (c.k === 'grade') o.grade = v.grade || ''; else if (c.k === 'tag') { o.tag = v.tag.slice(); CH.tags(($('#f_tag').value.trim() ? '#' : '') + $('#f_tag').value.replace(/[,#]+/g, '#').trim()).forEach(function (x) { if (o.tag.indexOf(x) < 0) o.tag.push(x); }); } else o[c.k] = $('#f_' + c.k).value.trim(); }); return o; }
    grades(); tagsNow(); ['job', 'nation', 'tag'].forEach(hints); first = JSON.stringify(collect());
    s.addEventListener('input', function (e) { var k = e.target.id.slice(2); if (['job', 'nation', 'tag'].indexOf(k) >= 0) hints(k); });
    s.addEventListener('keydown', function (e) { if (e.isComposing || e.keyCode === 229) return; if (e.target.id === 'f_tag' && (e.key === 'Enter' || e.key === ',')) { e.preventDefault(); if (e.target.value.trim()) { var t = e.target.value; e.target.value = ''; addTag(t); } } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur(); });
    s.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || busy) return;
      if (b.dataset.gr !== undefined) { v.grade = b.dataset.gr; grades(); }
      else if (b.dataset.rm !== undefined) { v.tag = v.tag.filter(function (t) { return t !== b.dataset.rm; }); tagsNow(); hints('tag'); }
      else if (b.dataset.p !== undefined) { var k = b.parentNode.dataset.g, i = $('#f_' + k); if (k === 'tag') { i.value = ''; addTag('#' + b.dataset.p); } else { i.value = b.dataset.p; hints(k); } }
    });
    if ($('#tb')) $('#tb').onclick = function () { document.activeElement.blur(); browse({ title: '태그 고르기', desc: '눌러서 넣고, 다시 누르면 빠집니다.', sel: function () { return v.tag; }, toggle: function (t) { v.tag = flip(v.tag, t); }, num: function (t) { return X.rows.filter(function (r) { return (r.tag || []).indexOf(t) >= 0; }).length; }, foot: function () { return v.tag.length ? v.tag.length + '개 고름 · 완료' : '완료'; }, done: function () { tagsNow(); hints('tag'); } }); };
    $('#cl').onclick = function () { close(true); };
    $('#sv').onclick = function () {
      var o = collect(); if (!o.name) { s.querySelector('.err').textContent = '이름을 적어 주세요.'; $('#f_name').focus(); return; }
      if (old && JSON.stringify(o) === first) return close();
      if ((!old || old.name !== o.name) && X.rows.some(function (r) { return r.name === o.name; }) && !confirm('「' + o.name + '」이(가) 이미 명단에 있습니다. 그래도 저장할까요?')) return;
      run(s, function (b) { if (old) CH.edit(b, old, o); else CH.add(b, o); }, '「' + o.name + '」 저장했습니다', $('#sv'), '저장하는 중…');
    };
    if (!old && matchMedia('(min-width: 760px)').matches) $('#f_name').focus();
  }
  $('#add').onclick = function () { form(null); };

  /* ── 조건 고르기 ── */
  $('#fl').onclick = function () {
    var ks = ['job', 'grade', 'nation', 'decade', 'birth'], s = sheet('<h2>조건으로 모아보기</h2><div id="fb"></div><div class="foot"><button class="main" id="ok"></button><button class="plain" id="cl">조건 모두 풀기</button></div>', '조건', function () { list(); return true; });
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
    h += '<p class="sum">전체 ' + n + '명 · ' + NAME[stat] + ' ' + kinds + '가지. 누르면 해당 캐릭터만 모아 봅니다.</p>';
    $('#v2').innerHTML = h + '<div class="card">' + (l.length ? l.map(function (x) { return '<div class="sr"><button class="go" data-k="' + stat + '" data-v="' + E(x[0]) + '"><b>' + E(show(x[0], stat)) + '</b><em>' + x[1] + '명 · ' + (n ? Math.round(x[1] / n * 100) : 0) + '%</em><u><i style="width:' + x[1] / mx * 100 + '%"></i></u></button>' + (x[0] !== '' && stat !== 'birth' ? '<button class="ed" data-r="' + E(x[0]) + '" aria-label="' + E(x[0]) + ' 이름 바꾸기">바꾸기</button>' : '<span class="ed' + (stat === 'birth' ? ' w' : '') + '"></span>') + '</div>'; }).join('') : '<div class="empty">아직 보여드릴 내용이 없습니다.</div>') + '</div>';
  }
  $('#v2').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.c) { stat = b.dataset.c; stats(); } else if (b.dataset.r !== undefined) ren(stat, b.dataset.r); else only(b.dataset.k, b.dataset.v); };
  /* 같은 값을 한꺼번에 바꾸기 */
  function ren(k, from) {
    var n = X.rows.filter(function (r) { return vals(r, k).indexOf(from) >= 0; }).length;
    var s = sheet('<h2>' + NAME[k] + ' 이름 바꾸기</h2><p class="p" style="padding:0 0 12px">' + (n ? '「' + E(show(from, k)) + '」인 ' + n + '명이 한꺼번에 바뀝니다. 이미 있는 이름을 적으면 하나로 합쳐집니다.' : '아직 이 ' + NAME[k] + '인 캐릭터는 없습니다.') + '</p><div class="fd"><input class="in" id="rn" value="' + E(from) + '" aria-label="새 이름" autocomplete="off"></div><div class="foot"><p class="err"></p><button class="main" id="sv">바꾸기</button><button class="plain" id="cl">취소</button></div>', '이름 바꾸기');
    $('#cl').onclick = function () { close(true); };
    $('#sv').onclick = async function () {
      var to = $('#rn').value.trim(); if (k === 'tag') to = CH.tags(to ? '#' + to.replace(/#/g, '') : '')[0] || ''; if (!to) { s.querySelector('.err').textContent = '새 이름을 적어 주세요.'; return; } if (to === from) return close();
      if (n && count(k).some(function (x) { return x[0] === to; }) && !confirm('「' + to + '」이(가) 이미 있습니다. 하나로 합칠까요?')) return;
      if (n && !(await run(s, function (b) { CH.rename(b, k, from, to); }, n + '명을 「' + show(to, k) + '」(으)로 바꿨습니다', $('#sv'), '바꾸는 중…'))) return; if (!n) close();
      if (k === 'tag' && TS.some(function (g) { return g.t.indexOf(from) >= 0; })) { TS.forEach(function (g) { g.t = g.t.map(function (t) { return t === from ? to : t; }).filter(function (t, i, a) { return a.indexOf(t) === i; }); }); keepGrades(); }
      if (k === 'grade') { var i = G.indexOf(from), j = G.indexOf(to); if (i >= 0) { if (j >= 0) G.splice(i, 1); else G[i] = to; keepGrades(); } }
    };
  }

  /* ── 설정 ── */
  var gq = Promise.resolve();
  function keepGrades() { draw(); gq = gq.then(saveGrades).catch(function (e) { toast('설정을 원드라이브에 저장하지 못했습니다. ' + say(e)); }); }
  function setting() {
    var g = gradeList(), n = {}; X.rows.forEach(function (r) { n[r.grade] = (n[r.grade] || 0) + 1; });
    var tagHtml = '<div class="h2" style="padding-top:2px">태그 미리 지정하기</div><p class="p">여기 적어 두면 캐릭터를 등록하거나 수정할 때 둘러보고 고를 수 있습니다. 「외모」, 「성격」처럼 묶음을 나눠도 됩니다. 여기서 빼도 캐릭터에 붙은 태그는 그대로입니다.</p>' + (TS.length ? '<div class="card">' + TS.map(function (x, i) {
      return '<div class="tg"><div class="th"><b>' + E(x.n) + '</b><button data-gn="' + i + '">이름</button><button class="red" data-gx="' + i + '">묶음 빼기</button></div><div class="chips">' + x.t.map(function (t) { return '<button class="chip" data-tx="' + i + '" data-t="' + E(t) + '" aria-label="' + E(t) + ' 빼기">#' + E(t) + ' ×</button>'; }).join('') + '</div><input class="in" data-ti="' + i + '" placeholder="태그를 적고 엔터 (#안경 #장신처럼 여러 개도 됩니다)" aria-label="' + E(x.n) + '에 태그 추가" autocomplete="off" autocapitalize="off" enterkeyhint="done"></div>'; }).join('') + '</div>' : '') +
      '<div class="bar"><input class="in" id="gg" placeholder="새 묶음 이름 (예: 외모)" aria-label="새 묶음 이름" autocomplete="off"><button id="ga" style="min-height:46px;white-space:nowrap">묶음 추가</button></div>' + (count('tag').some(function (x) { return x[0] && !TS.some(function (g) { return g.t.indexOf(x[0]) >= 0; }); }) ? '<button class="pick" id="gi" style="margin-top:2px">지금 쓰고 있는 태그 한꺼번에 가져오기</button>' : '');
    $('#v3').innerHTML = tagHtml + '<div class="h2">등급</div><p class="p">위에 있을수록 높은 등급입니다. 이 순서로 정렬됩니다.</p><div class="card">' + g.map(function (x, i) { return '<div class="gr"><b>' + E(x) + '<small>' + (n[x] || 0) + '명</small></b><button data-u="' + i + '" aria-label="' + E(x) + ' 위로"' + (i ? '' : ' disabled') + '>▲</button><button data-d="' + i + '" aria-label="' + E(x) + ' 아래로"' + (i < g.length - 1 ? '' : ' disabled') + '>▼</button><button class="x" data-r="' + E(x) + '">바꾸기</button><button class="x red" data-x="' + E(x) + '">빼기</button></div>'; }).join('') + '</div>' +
      '<div class="bar"><input class="in" id="ng" placeholder="새 등급 이름" aria-label="새 등급 이름" autocomplete="off"><button id="na" style="min-height:46px;white-space:nowrap">등급 추가</button></div>' +
      '<div class="h2">엑셀 파일</div><p class="p">원드라이브 「' + E(CFG.FOLDER) + '」 폴더의 「' + E(CFG.FILE) + '」을(를) 읽고 고칩니다. 같은 이름의 새 파일로 바꿔도 그대로 읽습니다. 저장할 때마다 바뀌기 전 파일이 「' + E(CFG.BACKUP_FOLDER) + '」 폴더에 남습니다.</p>' +
      (D.connected() ? '<button class="plain red" id="lo">이 기기에서 원드라이브 연결 끊기</button>' : '');
  }
  $('#v3').onclick = function (e) {
    var b = e.target.closest('button'), g, i; if (!b) return; var t = b.dataset;
    if (b.id === 'lo') { if (confirm('연결을 끊고 이 기기에 저장된 명단도 지울까요?\n원드라이브의 엑셀은 그대로 있습니다.')) { D.logout(); TS = []; ['ch_data', 'ch_grades', 'ch_tags'].forEach(function (k) { localStorage.removeItem(k); }); X = { cols: [], rows: [] }; F = {}; G = CFG.GRADES.slice(); bans(); draw(); } return; }
    if (!D.connected()) return toast('먼저 원드라이브에 연결해 주세요.');
    if (b.id === 'na') { var v = $('#ng').value.trim(); if (!v) return; if (gradeList().indexOf(v) >= 0) return toast('이미 있는 등급입니다.'); G = gradeList().concat(v); return keepGrades(); }
    if (b.id === 'ga') { var gn = $('#gg').value.trim(); if (!gn) return; if (TS.some(function (x) { return x.n === gn; })) return toast('이미 있는 묶음입니다.'); TS.push({ n: gn, t: [] }); keepGrades(); return $('[data-ti="' + (TS.length - 1) + '"]').focus(); }
    if (b.id === 'gi') { var u = tagGroups().filter(function (x) { return x.rest; })[0]; if (u) { TS.push({ n: TS.length ? '기타' + (TS.some(function (x) { return x.n === '기타'; }) ? ' ' + TS.length : '') : '태그', t: u.t }); keepGrades(); } return; }
    if (t.gn !== undefined) { var nn = prompt('묶음 이름', TS[+t.gn].n); if (nn && nn.trim()) { TS[+t.gn].n = nn.trim(); keepGrades(); } return; }
    if (t.gx !== undefined) { if (!TS[+t.gx].t.length || confirm('「' + TS[+t.gx].n + '」 묶음과 미리 지정한 태그 ' + TS[+t.gx].t.length + '개를 뺄까요?\n캐릭터에 붙은 태그는 그대로입니다.')) { TS.splice(+t.gx, 1); keepGrades(); } return; }
    if (t.tx !== undefined) { TS[+t.tx].t = TS[+t.tx].t.filter(function (x) { return x !== t.t; }); return keepGrades(); }
    if (t.r !== undefined) return ren('grade', t.r);
    if (t.x !== undefined) { if (X.rows.some(function (r) { return r.grade === t.x; })) return toast('이 등급인 캐릭터가 있어 뺄 수 없습니다. 「바꾸기」로 다른 등급에 합쳐 주세요.'); if (confirm('「' + t.x + '」 등급을 뺄까요?')) { G = G.filter(function (x) { return x !== t.x; }); keepGrades(); } return; }
    if (t.u !== undefined || t.d !== undefined) { g = gradeList(); i = t.u !== undefined ? +t.u - 1 : +t.d; var x = g[i]; g[i] = g[i + 1]; g[i + 1] = x; G = g; keepGrades(); }
  };

  $('#v3').onkeydown = function (e) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; var id = e.target.id; if (id === 'gg') return $('#ga').click(); if (id === 'ng') return $('#na').click();
    var i = e.target.dataset.ti; if (i === undefined) return; if (!D.connected()) return toast('먼저 원드라이브에 연결해 주세요.');
    var add = CH.tags(e.target.value.trim() ? '#' + e.target.value.replace(/[,#]+/g, '#') : ''), dup = [];
    add.forEach(function (x) { if (TS.some(function (g) { return g.t.indexOf(x) >= 0; })) dup.push(x); else TS[+i].t.push(x); }); keepGrades(); if (dup.length) toast('이미 지정한 태그입니다: ' + dup.join(', ')); $('[data-ti="' + i + '"]').focus();
  };

  /* ── 전체 ── */
  function draw() { if (tabNow === 1) list(); else if (tabNow === 2) stats(); else setting(); }
  function tab(n) { tabNow = n; document.body.classList.toggle('t1', n === 1); [1, 2, 3].forEach(function (i) { $('#v' + i).hidden = i !== n; $('#t' + i).classList.toggle('on', i === n); $('#t' + i).setAttribute('aria-current', i === n ? 'page' : 'false'); }); $('#add').hidden = n === 3; draw(); scrollTo(0, 0); }
  [1, 2, 3].forEach(function (i) { $('#t' + i).onclick = function () { tab(i); }; });
  function bans(err) {
    var c = D.connected(), h = ''; $('#ref').hidden = !c; $('#add').style.display = c ? '' : 'none';
    if (!c) h = '<div class="ban"><span>원드라이브에 연결하면 명단 엑셀을 읽어옵니다.</span><button id="lg">연결</button></div>'; if (err) h += '<div class="ban"><span>' + E(err) + '</span><button id="rt">다시</button></div>';
    $('#bans').innerHTML = h; if ($('#lg')) $('#lg').onclick = function () { D.login(); }; if ($('#rt')) $('#rt').onclick = function () { sync(true); };
  }
  var ing = null;
  function sync(force) {
    if (ing || busy || !D.connected()) return ing; $('#ref').textContent = '읽는 중…';
    ing = (async function () {
      try { var ch = await pull(force); try { await pullGrades(); draw(); } catch (e) { if (e.message === 'LOGIN_REQUIRED') throw e; } bans(); if (force) toast(ch ? '엑셀을 새로 읽었습니다' : '바뀐 내용이 없습니다'); }
      catch (e) { bans(e.message === 'LOGIN_REQUIRED' ? '' : say(e)); }
      $('#ref').textContent = '새로 읽기'; ing = null;
    })(); return ing;
  }
  $('#ref').onclick = function () { sync(true); };
  document.addEventListener('visibilitychange', function () { if (!document.hidden && !$('#layer').innerHTML && !$('#layer2').innerHTML && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) sync(); });
  (async function () {
    bans(); tab(1); var err = null; try { await D.finishLogin(); } catch (e) { err = say(e); } bans(err); if (!err) sync();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { });
  })();
})();
