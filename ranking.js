'use strict';

// ===== 여기만 채워 주세요 =====
// Supabase 대시보드 > Project Settings > API 에서 복사
const SUPABASE_URL = 'https://uamlualqqcqmpdkprjfs.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhbWx1YWxxcWNxbXBka3ByamZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUwNjE0OTMsImV4cCI6MjExMDYzNzQ5M30._f4p4pfcKaYbmjKRXOPpkMo7Ydcc26oVVI6lRFYsLkY';
// ==============================

const RANK_TABLE = 'pang_scores';
const RANK_VIEW = 'pang_ranking';
const RANK_STATS = 'pang_stats';
const PENDING_KEY = 'sign_pang_pending_scores_v1';
const OWNER_KEY = 'sign_pang_owner_key_v1';
let memoryOwner = '';

const ranking = (() => {
  const configured = !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.includes('YOUR-ANON');
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
  };

  function loadPending() {
    try {
      return JSON.parse(localStorage.getItem(PENDING_KEY)) ?? [];
    } catch {
      return [];
    }
  }

  function savePending(list) {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-200)));
    } catch {}
  }

  async function request(path, options = {}) {
    const response = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
      ...options,
      headers: { ...headers, ...options.headers },
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    // 저장(POST)은 응답 본문이 비어 있을 수 있어서, 내용이 있을 때만 읽습니다
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  // 올리지 못한 기록을 모아 두었다가 다시 보냅니다 (중복은 attempt_id로 막음)
  async function flush() {
    if (!configured) return;
    const pending = loadPending();
    if (!pending.length) return;
    // 기록을 한 건씩 보내서, 한 건이 막혀도 나머지는 저장되게 합니다
    const failed = [];
    for (const row of pending) {
      try {
        await request(RANK_TABLE + '?on_conflict=attempt_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify([row]),
        });
      } catch {
        failed.push(row); // 실패한 기록은 다음 번에 다시 보냅니다
      }
    }
    savePending(failed);
  }

  function enqueue(row) {
    if (!configured) return;
    savePending([...loadPending().filter(item => item.attempt_id !== row.attempt_id), row]);
    flush();
  }

  // 닉네임별 단계 최고 점수 합계 순위 (pang_ranking 보기 사용)
  function top(limit = 20) {
    return request(RANK_VIEW + '?select=nickname,total,time_ms,cleared&order=total.desc,time_ms.asc.nullslast&limit=' + limit);
  }

  // 이 기기만 아는 임의의 키 (닉네임을 처음 만든 기기인지 구분용)
  function ownerKey() {
    try {
      let key = localStorage.getItem(OWNER_KEY);
      if (!key) {
        key = crypto.randomUUID();
        localStorage.setItem(OWNER_KEY, key);
      }
      return key;
    } catch {
      if (!memoryOwner) memoryOwner = crypto.randomUUID();
      return memoryOwner;
    }
  }

  // true: 사용할 수 있음 (새 닉네임이거나 이 기기가 만든 닉네임)
  // false: 다른 기기가 이미 쓰고 있음
  async function claim(nickname) {
    if (!configured) return true;
    try {
      return await request('rpc/claim_nickname', {
        method: 'POST',
        body: JSON.stringify({ p_nick: nickname, p_owner: ownerKey() }),
      });
    } catch {
      return true; // 인터넷 문제로 확인을 못 하면 막지 않습니다.
    }
  }

  // 참가 인원 수와 플레이한 게임 수 (pang_stats 보기 사용)
  async function stats() {
    const rows = await request(RANK_STATS + '?select=players,games');
    return rows[0] ?? { players: 0, games: 0 };
  }

  // 관리자 초기화: 서버가 PIN을 확인한 뒤에만 기록을 지웁니다
  async function reset(pin) {
    const ok = await request('rpc/pang_admin_reset', {
      method: 'POST',
      body: JSON.stringify({ p_pin: pin }),
    });
    if (ok) savePending([]);
    return ok;
  }

  // PIN이 맞는지만 확인합니다 (서버에서 확인)
  async function checkPin(pin) {
    return request('rpc/pang_admin_check', {
      method: 'POST',
      body: JSON.stringify({ p_pin: pin }),
    });
  }

  return { configured, enqueue, flush, top, stats, claim, reset, checkPin };
})();

// 페이지를 열 때 저장하지 못했던 기록을 다시 보냅니다
ranking.flush();
