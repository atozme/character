/* 엑셀 파일을 고치는 부분. 바꿀 칸만 바꾸고 글꼴·색·너비는 원래 파일 그대로 둡니다. */
(function (root) {
  'use strict';
  function colNum(s) { var n = 0; for (var i = 0; i < s.length; i++) n = n * 26 + s.charCodeAt(i) - 64; return n; }
  function colName(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; } return s; }
  function esc(s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function unesc(s) {
    return s.replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(+d); })
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  function sq(s) { return String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, '').toUpperCase(); }
  function titleKey(s) { return String(s || '').normalize('NFC').replace(/\((더빙|자막)\)/g, '').replace(/[^0-9A-Za-z가-힣ㄱ-ㅎ]/g, '').toUpperCase(); }

  /* ── 수식 안의 칸 주소 옮기기 ── */
  var REF = /(\$?)([A-Z]{1,3})(\$?)(\d+)(?::(\$?)([A-Z]{1,3})(\$?)(\d+))?/g;
  function mapRefs(f, fn) {
    return f.replace(REF, function (all, d1, c1, e1, r1, d2, c2, e2, r2) {
      var o = { d1: d1, c1: c1, e1: e1, r1: +r1, d2: d2, c2: c2, e2: e2, r2: r2 === undefined ? null : +r2 };
      fn(o);
      return o.d1 + o.c1 + o.e1 + o.r1 + (o.r2 === null ? '' : ':' + o.d2 + o.c2 + o.e2 + o.r2);
    });
  }
  function translate(f, dr, dc) {
    return mapRefs(f, function (o) {
      if (!o.e1) o.r1 += dr;
      if (!o.d1) o.c1 = colName(colNum(o.c1) + dc);
      if (o.r2 !== null) { if (!o.e2) o.r2 += dr; if (!o.d2) o.c2 = colName(colNum(o.c2) + dc); }
    });
  }

  /* ── 파일 하나 ── */
  function Book() {}
  Book.open = async function (buf, JSZip) {
    var b = new Book();
    b.zip = await JSZip.loadAsync(buf);
    var wb = await b.zip.file('xl/workbook.xml').async('string');
    var rels = await b.zip.file('xl/_rels/workbook.xml.rels').async('string');
    var rid = wb.match(/<sheet\b[^>]*r:id="([^"]+)"/)[1];
    var rel = (rels.match(/<Relationship\b[^>]*>/g) || []).filter(function (x) { return x.indexOf('Id="' + rid + '"') >= 0; })[0];
    var tg = rel.match(/Target="([^"]+)"/)[1];
    b.path = tg.charAt(0) === '/' ? tg.slice(1) : 'xl/' + tg;
    b.wb = wb; b.rels = rels;
    var ss = b.zip.file('xl/sharedStrings.xml'); b.inline = !ss; b.sst = []; if (ss) b.parseSst(await ss.async('string'));   // 글자 목록이 없는 엑셀은 칸 안에 바로 적음
    b.parseSheet(await b.zip.file(b.path).async('string'));
    return b;
  };
  Book.prototype.parseSst = function (x) {
    var i = x.search(/<si[\s>\/]/), j = x.lastIndexOf('</sst>');
    if (i < 0) i = j;
    this.sstHead = x.slice(0, i); this.sstTail = x.slice(j);
    this.sst = x.slice(i, j).match(/<si\b[^>]*?(?:\/>|>[\s\S]*?<\/si>)/g) || [];
  };
  Book.prototype.str = function (i) {
    var s = (this.sst[i] || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), out = '', m, re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
    while ((m = re.exec(s))) out += m[1] || '';
    return unesc(out).replace(/\r\n/g, '\n');
  };
  Book.prototype.parseSheet = function (x) {
    var a = x.indexOf('<sheetData>'), b = x.indexOf('</sheetData>');
    if (a < 0 || b < 0) throw new Error('엑셀 시트를 읽지 못했습니다');
    this.pre = x.slice(0, a + 11); this.post = x.slice(b);
    this.rows = [];
    var body = x.slice(a + 11, b), re = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, m, shared = {};
    while ((m = re.exec(body))) {
      var row = { r: +m[1].match(/\br="(\d+)"/)[1], attrs: m[1].replace(/\s*\br="\d+"/, ''), cells: [] };
      var cr = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, k;
      while ((k = cr.exec(m[2] || ''))) {
        var at = k[1], ref = at.match(/\br="([A-Z]+)\d+"/)[1], t = at.match(/\bt="(\w+)"/), s = at.match(/\bs="(\d+)"/), inner = k[2] || '';
        var c = { col: colNum(ref), t: t ? t[1] : null, s: s ? s[1] : null, f: null, v: null, extra: null };
        var v = inner.match(/<v>([\s\S]*?)<\/v>/); if (v) c.v = v[1];
        if (c.t === 'inlineStr') c.extra = inner;
        var f = inner.match(/<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/);
        if (f) {
          var si = /t="shared"/.test(f[1]) && f[1].match(/si="(\d+)"/);
          if (si) {
            if (f[2]) { shared[si[1]] = { f: unesc(f[2]), r: row.r, c: c.col }; c.f = unesc(f[2]); }
            else { var q = shared[si[1]]; c.f = translate(q.f, row.r - q.r, c.col - q.c); }
          } else if (/t="(array|dataTable)"/.test(f[1])) throw new Error('이 엑셀에는 앱이 다룰 수 없는 배열 수식이 있습니다');
          else c.f = unesc(f[2] || '');
        }
        row.cells.push(c);
      }
      this.rows.push(row);
    }
  };
  Book.prototype.row = function (r) { for (var i = 0; i < this.rows.length; i++) if (this.rows[i].r === r) return this.rows[i]; return null; };
  Book.prototype.cell = function (r, c, make) {
    var row = this.row(r);
    if (!row) { if (!make) return null; row = { r: r, attrs: '', cells: [] }; this.rows.push(row); this.rows.sort(function (a, b) { return a.r - b.r; }); }
    for (var i = 0; i < row.cells.length; i++) if (row.cells[i].col === c) return row.cells[i];
    if (!make) return null;
    var n = { col: c, t: null, s: null, f: null, v: null, extra: null };
    row.cells.push(n); row.cells.sort(function (a, b) { return a.col - b.col; });
    return n;
  };
  Book.prototype.get = function (r, c) {
    var x = this.cell(r, c); if (!x) return null;
    if (x.f !== null) return this.calc(r, c);
    if (x.t === 's') return x.v === null ? null : this.str(+x.v);
    if (x.t === 'inlineStr') return unesc((x.extra.match(/<t\b[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
    if (x.t === 'str') return x.v === null ? null : unesc(x.v);
    return x.v === null ? null : Number(x.v);
  };
  Book.prototype.set = function (r, c, val, style) {
    var x = this.cell(r, c, true);
    x.f = null; x.extra = null;
    if (style !== undefined && style !== null) x.s = style;
    if (val === null || val === undefined || val === '') { x.t = null; x.v = null; }
    else if (typeof val === 'number') { x.t = null; x.v = String(val); }
    else if (this.inline) { x.t = 'inlineStr'; x.v = null; x.extra = '<is><t xml:space="preserve">' + esc(val) + '</t></is>'; }
    else { this.sst.push('<si><t xml:space="preserve">' + esc(val) + '</t></si>'); x.t = 's'; x.v = String(this.sst.length - 1); }
  };
  Book.prototype.lastRow = function () { return this.rows.length ? this.rows[this.rows.length - 1].r : 0; };
  Book.prototype.find = function (text) {
    var k = sq(text);
    for (var i = 0; i < this.rows.length; i++) for (var j = 0; j < this.rows[i].cells.length; j++) {
      var c = this.rows[i].cells[j];
      if (c.t === 's' && c.v !== null && sq(this.str(+c.v)) === k) return { r: this.rows[i].r, c: c.col };
    }
    return null;
  };
  Book.prototype.eachFormula = function (fn) { this.rows.forEach(function (row) { row.cells.forEach(function (c) { if (c.f !== null) c.f = fn(c.f, row.r, c.col); }); }); };
  Book.prototype.moveMerges = function (fn) {
    this.post = this.post.replace(/<sortState\b[\s\S]*?<\/sortState>/, '').replace(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g, function (_, a, r1, b, r2) { return '<mergeCell ref="' + a + fn(+r1) + ':' + b + fn(+r2) + '"/>'; });
  };
  /* n번째 줄 앞에 한 줄 끼우기. 바로 위 줄(tpl)의 모양을 따라감 */
  Book.prototype.insertRow = function (n, tpl) {
    var src = this.row(tpl === undefined ? n - 1 : tpl), attrs = src ? src.attrs : '', tr = src ? src.r : n;
    var copy = src ? src.cells.map(function (c) { return { col: c.col, t: null, s: c.s, f: c.f, v: null, extra: null }; }) : [];
    var mv = function (r) { return r >= n ? r + 1 : r; };
    this.rows.forEach(function (x) { x.r = mv(x.r); });
    this.eachFormula(function (f) {
      return mapRefs(f, function (o) {
        if (o.r2 !== null && o.r1 < o.r2 && o.r2 === n - 1) { o.r1 = mv(o.r1); o.r2 = n; }   // 표 끝에 붙으면 합계 범위도 늘림
        else { o.r1 = mv(o.r1); if (o.r2 !== null) o.r2 = mv(o.r2); }
      });
    });
    this.moveMerges(mv);
    copy.forEach(function (c) { if (c.f !== null) c.f = mapRefs(c.f, function (o) {   // 같은 줄을 가리키는 수식은 새 줄로
      if (!o.e1 && o.r1 === tr) o.r1 = n; if (o.r2 !== null && !o.e2 && o.r2 === tr) o.r2 = n; }); });
    this.rows.push({ r: n, attrs: attrs, cells: copy });
    this.rows.sort(function (a, b) { return a.r - b.r; });
  };
  Book.prototype.deleteRow = function (n) {
    var mv = function (r) { return r > n ? r - 1 : r; };
    this.rows = this.rows.filter(function (x) { return x.r !== n; });
    this.rows.forEach(function (x) { x.r = mv(x.r); });
    this.eachFormula(function (f) { return mapRefs(f, function (o) { o.r1 = mv(o.r1); if (o.r2 !== null) o.r2 = o.r2 >= n ? o.r2 - 1 : o.r2; }); });
    this.moveMerges(mv);
  };
  /* 수식이 든 칸은 엑셀이 계산해 둔 값을 읽기만 함 */
  Book.prototype.calc = function (r, c) { var x = this.cell(r, c); return x.v === null ? null : x.t === 'str' ? unesc(x.v) : x.t ? null : Number(x.v); };
  Book.prototype.save = async function () {
    var self = this, maxC = 1, minC = 999, vals = [];
    this.rows.forEach(function (row) { row.cells.forEach(function (c) { if (c.f !== null) vals.push(c); }); });
    var body = this.rows.map(function (row) {
      var cs = row.cells.map(function (c) {
        maxC = Math.max(maxC, c.col); minC = Math.min(minC, c.col);
        var h = '<c r="' + colName(c.col) + row.r + '"' + (c.s !== null ? ' s="' + c.s + '"' : '') + (c.t ? ' t="' + c.t + '"' : '');
        if (c.extra) return h + '>' + c.extra + '</c>';
        var inn = (c.f !== null ? '<f>' + esc(c.f) + '</f>' : '') + (c.v !== null ? '<v>' + c.v + '</v>' : '');
        return inn ? h + '>' + inn + '</c>' : h + '/>';
      }).join('');
      return '<row r="' + row.r + '"' + (row.attrs ? ' ' + row.attrs.trim() : '') + (cs ? '>' + cs + '</row>' : '/>');
    }).join('');
    var pre = this.pre.replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="' + colName(minC) + this.rows[0].r + ':' + colName(maxC) + this.lastRow() + '"/>');
    this.zip.file(this.path, pre + body + this.post);
    if (!this.inline) this.zip.file('xl/sharedStrings.xml', this.sstHead.replace(/ (count|uniqueCount)="\d+"/g, '') + this.sst.join('') + this.sstTail);
    if (this.zip.file('xl/calcChain.xml')) {   // 계산 순서표는 엑셀이 열 때 다시 만듦
      this.zip.remove('xl/calcChain.xml');
      this.zip.file('xl/_rels/workbook.xml.rels', this.rels.replace(/<Relationship\b[^>]*calcChain[^>]*\/>/g, ''));
      var ct = await this.zip.file('[Content_Types].xml').async('string');
      this.zip.file('[Content_Types].xml', ct.replace(/<Override\b[^>]*calcChain[^>]*\/>/g, ''));
    }
    if (vals.length) this.zip.file('xl/workbook.xml', this.wb.replace(/<calcPr\b([^>]*?)\/>/, function (a, at) { return /fullCalcOnLoad/.test(at) ? a : '<calcPr' + at + ' fullCalcOnLoad="1"/>'; }));
    return this.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  };
  /* 최근 줄들에서 가장 많이 쓴 모양 */
  Book.prototype.usualStyle = function (last, col, test) {
    var n = {}, best = null, seen = 0;
    for (var r = last; r > 1 && seen < 12; r--) { var c = this.cell(r, col); if (!c || c.s === null || (test && !test(c))) continue; seen++; n[c.s] = (n[c.s] || 0) + 1; if (best === null || n[c.s] > n[best]) best = c.s; }
    return best;
  };

  /* ── 명단 ── */
  var KNOWN = { name: ['이름', '성명', '캐릭터'], birth: ['생년', '출생연도', '생년도', '출생'], job: ['직업'], nation: ['국적'], note: ['설명', '비고', '메모', '소개', '정보'], grade: ['등급'], tag: ['태그'], legion: ['군단', '소속군단'], team: ['조', '소속조'] };
  var ADD = { legion: '군단', team: '조', grade: '등급', tag: '태그', note: '설명' };
  function keyOf(h) { var q = sq(h); for (var k in KNOWN) if (KNOWN[k].indexOf(q) >= 0) return k; return null; }
  function text(v) { return v === null || v === undefined ? '' : String(v).replace(/\s+$/, '').replace(/^\s+/, ''); }
  function num(v) { v = text(v); var m = v.normalize('NFC').match(/^제?\s*(\d+)\s*(군단|조)?$/); return m ? String(+m[1]) : v; }   // 「3군단」이라고 적어도 3으로 읽음
  /* 등급 칸의 별표: ***, **, * 를 전단장, 군단장, 조장으로 읽음 (이름은 앱 설정을 따라감) */
  var STAR = ['조장', '군단장', '전단장'];
  function stars(a) { STAR = a.slice(); }
  function starOf(v) { v = text(v).replace(/\s+/g, ''); return /^[*＊★]{1,3}$/.test(v) ? v.length : 0; }
  function grade(v) { var n = starOf(v); return n ? STAR[n - 1] : text(v); }
  function nations(v) { var seen = {}; return text(v).split(/[,，、\/\n]+/).map(text).filter(function (x) { if (!x || seen[x]) return false; seen[x] = 1; return true; }); }   // 「한국, 미국」처럼 여러 개
  function tags(v) {
    v = text(v); if (!v) return [];
    var a = v.indexOf('#') >= 0 ? v.split('#') : v.split(/[,\s]+/), seen = {};
    return a.map(function (x) { return x.replace(/[,\s]+$/, '').replace(/^\s+/, '').replace(/\s+/g, ' '); }).filter(function (x) { if (!x || seen[x]) return false; seen[x] = 1; return true; });
  }
  function tagText(a) { return a.map(function (x) { return '#' + x; }).join(' '); }
  /* 칸 이름이 있는 줄을 찾음. 위에 제목 줄이 있어도, 칸 순서가 달라도 됨 */
  function layout(b) {
    for (var i = 0; i < b.rows.length && b.rows[i].r <= 20; i++) {
      var cols = [], got = {}, r = b.rows[i].r;
      b.rows[i].cells.forEach(function (c) { var h = text(b.get(r, c.col)); if (!h) return; var k = keyOf(h); if (k && got[k]) k = null; if (k) got[k] = 1; cols.push({ c: c.col, h: h, k: k || 'x' + c.col }); });
      if (got.name && cols.length > 1 && Object.keys(got).length > 1) return { row: r, cols: cols };
    }
    throw new Error('엑셀에서 「이름, 생년, 직업…」이 적힌 칸 이름 줄을 찾지 못했습니다.');
  }
  function lastRow(b, L) { for (var i = b.rows.length - 1; i >= 0; i--) { var r = b.rows[i].r; if (r <= L.row) break; if (L.cols.some(function (c) { return text(b.get(r, c.c)); })) return r; } return L.row; }
  function readRow(b, L, r) { var o = { r: r }; L.cols.forEach(function (c) { var v = b.get(r, c.c); o[c.k] = c.k === 'tag' ? tags(v) : c.k === 'legion' || c.k === 'team' ? num(v) : c.k === 'grade' ? grade(v) : text(v); }); return o; }
  function read(b) {
    var L = layout(b), out = [], e = lastRow(b, L);
    for (var r = L.row + 1; r <= e; r++) { var o = readRow(b, L, r); if (L.cols.some(function (c) { return o[c.k].length; })) out.push(o); }
    return { cols: L.cols.map(function (c) { return { k: c.k, h: c.h }; }), rows: out, head: L.row };
  }
  function same(L, a, x) { return eq(L.cols, a, x); }
  function eq(cols, a, x) { return cols.every(function (c) { return String(c.k === 'tag' ? tagText(a[c.k] || []) : a[c.k] || '') === String(c.k === 'tag' ? tagText(x[c.k] || []) : x[c.k] || ''); }); }
  /* 화면에서 본 그 사람을 다시 찾음. 그 사이 줄이 밀렸어도 내용으로 찾고, 내용이 바뀌었으면 멈춤 */
  function locate(b, L, old) {
    if (b.row(old.r) && old.r > L.row && same(L, readRow(b, L, old.r), old)) return old.r;
    for (var r = L.row + 1, e = lastRow(b, L); r <= e; r++) if (same(L, readRow(b, L, r), old)) return r;
    throw new Error('MOVED');
  }
  function toCell(k, v) { if (k === 'tag') return tagText(v || []) || null; v = text(v); if (!v) return null; return /^\d{1,15}$/.test(v) && (k === 'birth' || k === 'legion' || k === 'team') ? Number(v) : v; }
  /* 아무 표나 읽기: key 라는 칸 이름이 있는 줄을 찾아 그 아래를 {칸 이름: 값} 으로 */
  function table(b, key) {
    var out = [], hd = null; b.rows.forEach(function (w) {
      if (!hd) { if (!w.cells.some(function (c) { return text(b.get(w.r, c.col)) === key; })) return; hd = w.cells.map(function (c) { return { c: c.col, h: text(b.get(w.r, c.col)) }; }).filter(function (x) { return x.h; }); return; }
      var o = {}, any = false; hd.forEach(function (x) { var v = text(b.get(w.r, x.c)); if (v) { o[x.h] = v; any = true; } }); if (any) out.push(o);
    }); return out;
  }
  /* 엑셀에 적었다가 다시 읽으면 어떤 값이 되는지 */
  function clean(k, v) { if (k === 'tag') return tags(tagText(v || [])); v = toCell(k, v); return v === null ? '' : k === 'grade' ? grade(v) : k === 'legion' || k === 'team' ? num(v) : text(v); }
  /* 값 하나를 바꾼 결과. 해당 없으면 null */
  function swap(k, v, from, to) {
    if (k === 'tag') { if ((v || []).indexOf(from) < 0) return null; to = tags('#' + String(to || '').replace(/#/g, ''))[0] || ''; return tags(tagText(v.map(function (t) { return t === from ? to : t; }).filter(Boolean))); }
    if (k === 'nation') { var l = nations(v); return l.indexOf(from) < 0 ? null : nations(l.map(function (x) { return x === from ? text(to) : x; }).join(',')).join(', '); }
    return (v || '') === from ? text(to) : null;
  }
  function put(b, L, r, p, old, styles) {
    L.cols.forEach(function (c) {
      if (p[c.k] === undefined) return;
      var star = c.k === 'grade' && p.legion && p.grade && starOf(b.get(r, c.c));   // 자리가 정해지면 별표를 글자로
      if (old && !star && String(toCell(c.k, old[c.k])) === String(toCell(c.k, p[c.k]))) return;   // 안 바뀐 칸은 손대지 않음
      var x = b.cell(r, c.c); if (x && x.f !== null) throw new Error('「' + c.h + '」 칸에 수식이 있어 앱에서 고칠 수 없습니다. 엑셀에서 고쳐 주세요.');
      b.set(r, c.c, toCell(c.k, p[c.k]), styles ? styles[c.k] : undefined);
    });
  }
  function add(b, p) {
    var L = layout(b), last = lastRow(b, L), r = last + 1, st = {}, src = last > L.row ? b.row(last) : null;
    if (!text(p.name)) throw new Error('이름을 적어 주세요.');
    if (src) L.cols.forEach(function (c) { st[c.k] = usual(b, L, last, c.c); });
    if (!b.row(r)) { b.rows.push({ r: r, attrs: src ? src.attrs : '', cells: [] }); b.rows.sort(function (x, y) { return x.r - y.r; }); }
    L.cols.forEach(function (c) { b.set(r, c.c, null, st[c.k]); });
    put(b, L, r, p, null, st); return r;
  }
  /* 군단·조 칸이 엑셀에 없으면 맨 오른쪽에 만듦. 모양은 생년 칸을 따라감 */
  function ensure(b, ks) {
    var L = layout(b), need = ks.filter(function (k) { return !L.cols.some(function (c) { return c.k === k; }); }); if (!need.length) return;
    var end = 0, last = lastRow(b, L); b.rows.forEach(function (w) { if (w.r >= L.row) w.cells.forEach(function (c) { if ((c.v !== null || c.f !== null || c.extra) && c.col > end) end = c.col; }); });
    var from = (L.cols.filter(function (c) { return c.k === 'birth'; })[0] || L.cols[L.cols.length - 1]).c, hs = b.cell(L.row, from).s, bs = usual(b, L, last, from);
    need.forEach(function (k) { end++; b.set(L.row, end, ADD[k], hs); for (var r = L.row + 1; r <= last; r++) if (b.row(r)) b.set(r, end, null, bs); });
  }
  function usual(b, L, last, col) { var n = {}, best = null; for (var r = last; r > L.row && r > last - 12; r--) { var c = b.cell(r, col); if (!c || c.s === null) continue; n[c.s] = (n[c.s] || 0) + 1; if (best === null || n[c.s] > n[best]) best = c.s; } return best; }
  function edit(b, old, p) { var L = layout(b), r = locate(b, L, old); if (p.name !== undefined && !text(p.name)) throw new Error('이름을 적어 주세요.'); put(b, L, r, p, old); return r; }
  function del(b, old) { var L = layout(b), r = locate(b, L, old); b.deleteRow(r); }
  /* 이름 한꺼번에 바꾸기. to 가 비면 그 값을 지움 */
  function rename(b, k, from, to) {
    var L = layout(b), n = 0, e = lastRow(b, L), c = L.cols.filter(function (x) { return x.k === k; })[0]; if (!c) return 0;
    to = k === 'tag' ? (tags('#' + String(to || '').replace(/#/g, ''))[0] || '') : text(to);
    for (var r = L.row + 1; r <= e; r++) {
      var o = readRow(b, L, r), p = {};
      if (k === 'tag') { if (o.tag.indexOf(from) < 0) continue; p.tag = []; o.tag.forEach(function (t) { var v = t === from ? to : t; if (v && p.tag.indexOf(v) < 0) p.tag.push(v); }); }
      else if (k === 'nation') { var l = nations(o.nation); if (l.indexOf(from) < 0) continue; p.nation = nations(l.map(function (x) { return x === from ? to : x; }).join(',')).join(', '); }
      else { if (o[k] !== from) continue; p[k] = to; }
      put(b, L, r, p, o); n++;
    }
    return n;
  }
  var api = { eq: eq, clean: clean, swap: swap, Book: Book, table: table, read: read, ensure: ensure, add: add, edit: edit, del: del, rename: rename, nations: nations, stars: stars, tags: tags, tagText: tagText, text: text };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CH = api;
})(typeof window !== 'undefined' ? window : this);
