(function (root) {
  const VERIFIER_BYTES = 32;
  const START_PATH = '/api/auth/extension/start';

  function base64url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // 43자. 서버가 받는 verifier와 state의 모양에 모두 맞으므로 state도 이 함수로 만든다.
  // 글자나 빈 칸은 0으로 읽혀 늘 같은 verifier가 되므로 칸마다 바이트인지 본다.
  function makeVerifier(rand) {
    const bytes = rand(VERIFIER_BYTES);
    let ok = !!bytes && bytes.length === VERIFIER_BYTES;
    for (let i = 0; ok && i < VERIFIER_BYTES; i++) ok = Number.isInteger(bytes[i]) && bytes[i] >= 0 && bytes[i] <= 255;
    if (!ok) throw new Error('rand must return 32 bytes');
    return base64url(bytes);
  }

  // verifier는 ASCII뿐이라 글자 하나가 1바이트다.
  async function challengeOf(verifier, sha256) {
    const bytes = new Uint8Array(verifier.length);
    for (let i = 0; i < verifier.length; i++) bytes[i] = verifier.charCodeAt(i);
    return base64url(new Uint8Array(await sha256(bytes)));
  }

  function buildStartUrl(base, p) {
    return base + START_PATH + '?redirect_uri=' + encodeURIComponent(p.redirectUri)
      + '&code_challenge=' + encodeURIComponent(p.codeChallenge)
      + '&state=' + encodeURIComponent(p.state);
  }

  // state를 가장 먼저 본다. 우리가 시작한 로그인이 아니면 error와 code를 읽지 않는다.
  function parseRedirect(url, state) {
    if (typeof url !== 'string') return { ok: false, reason: 'bad_url' };
    let query;
    try { query = new URL(url).searchParams; } catch (e) { return { ok: false, reason: 'bad_url' }; }
    const gotState = query.get('state');
    if (!gotState || gotState !== state) return { ok: false, reason: 'state' };
    if (query.has('error')) return { ok: false, reason: 'error', error: query.get('error') };
    const code = query.get('code');
    if (!code) return { ok: false, reason: 'no_code' };
    return { ok: true, code };
  }

  root.base64url = base64url;
  root.makeVerifier = makeVerifier;
  root.challengeOf = challengeOf;
  root.buildStartUrl = buildStartUrl;
  root.parseRedirect = parseRedirect;
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
