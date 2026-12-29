/* 원드라이브 연결 (읽기 + 쓰기). 명단 엑셀을 받아서 고친 뒤 다시 올립니다. */
(function () {
  'use strict';
  var CFG = window.CH_CONFIG, AUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/', NAS = !!CFG.NAS, GRAPH = NAS ? 'api/graph' : 'https://graph.microsoft.com/v1.0';   // 나스 버전은 나스가 원드라이브와 대신 주고받음
  var SCOPE = 'Files.ReadWrite offline_access', REDIRECT = location.origin + location.pathname.replace(/index\.html$/, ''), LS = 'ch_auth', PK = 'ch_pkce';

  function b64url(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function randStr() { var a = new Uint8Array(32); crypto.getRandomValues(a); return b64url(a); }
  async function login() {
    var v = randStr(), s = randStr(), ch = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
    localStorage.setItem(PK, JSON.stringify({ v: v, s: s }));
    location.href = AUTH + 'authorize?' + new URLSearchParams({ client_id: CFG.CLIENT_ID, response_type: 'code', redirect_uri: REDIRECT, response_mode: 'query', scope: SCOPE, state: s, code_challenge: ch, code_challenge_method: 'S256' });
    await new Promise(function () {});
  }
  async function tokenRequest(p) {
    p.client_id = CFG.CLIENT_ID; p.scope = SCOPE;
    var r = await fetch(AUTH + 'token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(p) }), j = await r.json();
    if (!r.ok) { var e = new Error(j.error_description || j.error || '로그인 오류'); e.auth = true; throw e; }
    var a = { at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in - 120) * 1000 };
    localStorage.setItem(LS, JSON.stringify(a)); return a;
  }
  async function finishLogin() {
    var q = new URLSearchParams(location.search);
    if (!q.get('code') && !q.get('error')) return;
    history.replaceState(null, '', REDIRECT);
    if (q.get('error')) throw new Error('로그인이 취소되었거나 실패했습니다: ' + (q.get('error_description') || q.get('error')));
    var p = JSON.parse(localStorage.getItem(PK) || '{}'); localStorage.removeItem(PK);
    if (!p.v || p.s !== q.get('state')) throw new Error('로그인 확인에 실패했습니다. 다시 연결해 주세요.');
    await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT, code_verifier: p.v });
  }
  function saved() { try { return JSON.parse(localStorage.getItem(LS)); } catch (e) { return null; } }
  var refreshing = null;
  async function token() {
    if (NAS) return '';
    var a = saved();
    if (a && a.at && Date.now() < a.exp) return a.at;
    if (a && a.rt) {
      if (!refreshing) refreshing = tokenRequest({ grant_type: 'refresh_token', refresh_token: a.rt }).finally(function () { refreshing = null; });
      try { return (await refreshing).at; } catch (e) { if (!e.auth) throw new Error('OFFLINE'); localStorage.removeItem(LS); }
    }
    throw new Error('LOGIN_REQUIRED');
  }
  async function graph(path, o) {
    o = o || {}; var t = await token(), r;
    var h = { Authorization: 'Bearer ' + t }; if (o.type) h['Content-Type'] = o.type;
    try { r = await fetch(GRAPH + path, { method: o.method || 'GET', headers: h, body: o.body, cache: 'no-store' }); } catch (e) { throw new Error('OFFLINE'); }
    if (NAS && r.status >= 502) { var j = {}; try { j = await r.json(); } catch (e) { } throw Object.assign(new Error(j.error || '나스가 원드라이브에 연결하지 못했습니다.'), { unsure: true }); }
    if (r.status === 401) { localStorage.removeItem(LS); mark(false); throw new Error('LOGIN_REQUIRED'); }
    if (r.status === 403) throw new Error('원드라이브에 쓸 권한이 없습니다. 다시 연결해 주세요.');
    return r;
  }
  function enc(p) { return p.split('/').map(encodeURIComponent).join('/'); }
  async function folder(p) {
    var out = [], url = '/me/drive/root:/' + enc(p) + ':/children?$select=id,name,eTag,size,file,lastModifiedDateTime&$top=200';
    while (url) {
      var r = await graph(url);
      if (r.status === 404) throw new Error('원드라이브에서 「' + p + '」 폴더를 찾지 못했습니다. config.js의 폴더 이름을 확인해 주세요.');
      if (!r.ok) throw new Error('원드라이브 폴더를 읽지 못했습니다 (' + r.status + ')');
      var j = await r.json(); out = out.concat(j.value || []);
      url = j['@odata.nextLink'] ? j['@odata.nextLink'].replace('https://graph.microsoft.com/v1.0', '') : null;
    }
    return out.filter(function (f) { return f.file; }).map(function (f) { return { id: f.id, name: f.name, key: f.name.normalize('NFC'), eTag: f.eTag }; });
  }
  /* 폴더 안 목록 (사진 찾기용). 사진이면 작은 그림 주소도 같이 받음 */
  async function kids(id, thumbs) {
    var out = [], url = '/me/drive/' + (id ? 'items/' + encodeURIComponent(id) : 'root') + '/children?$top=200' + (thumbs ? '&$expand=thumbnails' : '&$select=id,name,folder,file'), n = 0;
    while (url) {
      var r = await graph(url);
      if ((r.status === 429 || r.status === 503) && n++ < 4) { await new Promise(function (ok) { setTimeout(ok, Math.min(20, +r.headers.get('Retry-After') || 2) * 1000); }); continue; }
      if (!r.ok) throw Object.assign(new Error(r.status === 404 ? '폴더를 찾지 못했습니다. 옮기거나 지웠다면 설정에서 다시 지정해 주세요.' : '폴더를 읽지 못했습니다 (' + r.status + ')'), { status: r.status });
      var j = await r.json(); out = out.concat(j.value || []); url = j['@odata.nextLink'] ? j['@odata.nextLink'].replace('https://graph.microsoft.com/v1.0', '') : null;
    }
    return out;
  }
  /* 이름으로 파일 하나. 없으면 null */
  async function path(p) { var r = await graph('/me/drive/root:/' + enc(p)); if (r.status === 404) return null; if (!r.ok) throw new Error('파일을 읽지 못했습니다 (' + r.status + ')'); return r.json(); }
  async function dirs(p) {
    var out = [], url = '/me/drive/root:/' + enc(p) + ':/children?$select=id,name,folder&$top=200';
    while (url) { var r = await graph(url); if (r.status === 404) return []; if (!r.ok) throw new Error('백업 폴더를 읽지 못했습니다 (' + r.status + ')'); var j = await r.json(); out = out.concat(j.value || []); url = j['@odata.nextLink'] ? j['@odata.nextLink'].replace('https://graph.microsoft.com/v1.0', '') : null; }
    return out.filter(function (f) { return f.folder; }).map(function (f) { return f.name; });
  }
  /* 나스 앱 비밀번호 */
  var NK = 'ch_nas_ok';
  function mark(on) { try { if (on) localStorage.setItem(NK, '1'); else localStorage.removeItem(NK); } catch (e) { } }
  async function auth() { try { var r = await fetch('api/auth', { cache: 'no-store' }); return await r.json(); } catch (e) { throw new Error('나스에 연결하지 못했습니다.'); } }
  async function enter(pw, next) { var r, j = {}; try { r = await fetch('api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pw: pw, next: next }) }); j = await r.json(); } catch (e) { throw new Error('나스에 연결하지 못했습니다.'); } if (!r.ok) throw new Error(j.error || '열지 못했습니다.'); }
  /* 사진 한 장의 정보와, 화면에 맞는 중간 크기(긴 쪽 1600) 주소 */
  async function pic(id) { var r = await graph('/me/drive/items/' + encodeURIComponent(id) + '?$expand=thumbnails'); if (!r.ok) throw Object.assign(new Error('사진을 찾지 못했습니다 (' + r.status + ')'), { status: r.status }); return r.json(); }
  async function mid(id) { var r = await graph('/me/drive/items/' + encodeURIComponent(id) + '/thumbnails?$select=c1600x1600'); if (!r.ok) return null; var j = await r.json(), t = j.value && j.value[0]; return t && t.c1600x1600 && t.c1600x1600.url || null; }
  /* 새 사진 올리기. 같은 이름이 이미 있으면 덮어쓰지 않고 null */
  async function put(dir, name, file) {
    var r = await graph('/me/drive/items/' + encodeURIComponent(dir) + ':/' + encodeURIComponent(name) + ':/content?@microsoft.graph.conflictBehavior=fail', { method: 'PUT', body: file, type: file.type || 'application/octet-stream' });
    if (r.status === 409) return null; if (r.status === 404) throw new Error('사진 폴더를 찾지 못했습니다. 설정에서 다시 지정해 주세요.'); if (r.status === 507) throw new Error('원드라이브에 남은 공간이 없습니다.'); if (!r.ok) throw new Error('사진을 올리지 못했습니다 (' + r.status + ')'); return r.json();
  }
  async function meta(id) { var r = await graph('/me/drive/items/' + id); if (!r.ok) throw Object.assign(new Error('파일 정보를 읽지 못했습니다 (' + r.status + ')'), { status: r.status }); return r.json(); }
  async function read(id, m) {
    m = m || await meta(id); var url = NAS ? null : m['@microsoft.graph.downloadUrl'] || m['@content.downloadUrl'], f = null;
    if (url) { try { f = await fetch(url, { cache: 'no-store' }); if (!f.ok) f = null; } catch (e) { f = null; } }
    if (!f) { f = await graph('/me/drive/items/' + id + '/content'); if (!f.ok) throw new Error(m.name + '을(를) 내려받지 못했습니다 (' + f.status + ')'); }
    return { buf: await f.arrayBuffer(), eTag: m.eTag, name: m.name, id: id };
  }
  function fail(r, name) {
    if (r.status === 423 || r.status === 409) return Object.assign(new Error('LOCKED'), { file: name });
    return new Error(name + '을(를) 저장하지 못했습니다 (' + r.status + ')');
  }
  var XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  async function write(id, data, name) { var r = await graph('/me/drive/items/' + id + '/content', { method: 'PUT', body: data, type: XLSX }); if (!r.ok) throw fail(r, name); return r.json(); }
  async function writePath(path, data, type, noReplace) {
    var r = await graph('/me/drive/root:/' + enc(path) + ':/content' + (noReplace ? '?@microsoft.graph.conflictBehavior=fail' : ''), { method: 'PUT', body: data, type: type || XLSX });
    if (!r.ok) throw fail(r, path.split('/').pop()); return r.json();
  }
  async function readJson(path) {
    var r = await graph('/me/drive/root:/' + enc(path)); if (r.status === 404) return null; if (!r.ok) throw new Error('앱 기록을 읽지 못했습니다 (' + r.status + ')');
    var f = await read((await r.json()).id); return JSON.parse(new TextDecoder().decode(f.buf));
  }
  async function del(id) { var r = await graph('/me/drive/items/' + id, { method: 'DELETE' }); if (!r.ok && r.status !== 404) throw new Error('파일을 지우지 못했습니다 (' + r.status + ')'); }
  window.CH_DRIVE = { login: login, finishLogin: finishLogin, connected: function () { if (!NAS) return !!saved(); try { return !!localStorage.getItem(NK); } catch (e) { return true; } }, path: path, dirs: dirs, pic: pic, mid: mid, put: put, auth: auth, enter: enter, mark: mark, folder: folder, kids: kids, meta: meta, read: read, write: write, writePath: writePath, readJson: readJson, del: del,
    logout: function () { localStorage.removeItem(LS); if (NAS) { mark(false); fetch('api/logout', { method: 'POST' }).catch(function () { }); } } };
})();
