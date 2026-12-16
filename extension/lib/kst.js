(function (root) {
  // KST는 늘 UTC+9다. 9시간을 더한 뒤 UTC 값만 읽으므로 PC의 시간대에 기대지 않는다.
  const KST_OFFSET_MS = 32400000;

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  // 읽을 수 없는 시각이면 null
  function kstParts(ms) {
    if (!Number.isFinite(ms)) return null;
    const d = new Date(ms + KST_OFFSET_MS);
    if (Number.isNaN(d.getTime())) return null;
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
  }

  function kstDateOf(ms) {
    const p = kstParts(ms);
    return p ? String(p.y).padStart(4, '0') + '-' + pad2(p.mo) + '-' + pad2(p.d) : '';
  }

  function kstHm(ms) {
    const p = kstParts(ms);
    return p ? pad2(p.h) + ':' + pad2(p.mi) : '';
  }

  function msToKstWall(ms) {
    return kstParts(ms) ? kstDateOf(ms) + 'T' + kstHm(ms) : '';
  }

  function kstMdHm(ms) {
    const p = kstParts(ms);
    return p ? p.mo + '/' + p.d + ' ' + kstHm(ms) : '';
  }

  function kstWallToMs(wall) {
    if (typeof wall !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wall)) return null;
    const [y, mo, d, h, mi] = wall.split(/[-T:]/).map(Number);
    const ms = Date.UTC(y, mo - 1, d, h, mi) - KST_OFFSET_MS;
    // 없는 날짜나 시각은 Date가 다음 날·다음 달로 넘긴다. 되돌려 쓴 글자가 다르면 없는 시각이다.
    return msToKstWall(ms) === wall ? ms : null;
  }

  root.kstDateOf = kstDateOf;
  root.kstWallToMs = kstWallToMs;
  root.msToKstWall = msToKstWall;
  root.kstMdHm = kstMdHm;
  root.kstHm = kstHm;
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
