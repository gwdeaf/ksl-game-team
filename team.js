// 수어 팡팡 팀전 - 3단계: 동시 시작 · 단계 타이머 · 단계 넘기기
// 점수는 아직 0점으로 넘어갑니다. 실제 게임 화면과 점수는 4단계에서 연결합니다.
(() => {
  'use strict';

  const SUPABASE_URL = 'https://uamlualqqcqmpdkprjfs.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhbWx1YWxxcWNxbXBka3ByamZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUwNjE0OTMsImV4cCI6MjExMDYzNzQ5M30._f4p4pfcKaYbmjKRXOPpkMo7Ydcc26oVVI6lRFYsLkY';

  const KEY_MEMBER = 'sign_pang_team_member_v1';
  const KEY_ROOM = 'sign_pang_team_room_v1';
  const KEY_NICK = 'sign_pang_team_nick_v1';
  const KEY_REGION = 'sign_pang_team_region_v1';
  const MAX_MEMBERS = 4;
  const STAGE_SECONDS = 60;

  const ERROR_TEXT = {
    no_room: '방을 찾을 수 없어요. 방이 닫혔거나 번호가 틀렸어요.',
    full: '방이 가득 찼어요. (최대 4명)',
    already_started: '이미 시작한 방이에요.',
    bad_nick: '닉네임을 입력해 주세요.',
    no_region: '지역 이름을 입력해 주세요.',
    need_2: '2명 이상 모여야 시작할 수 있어요.',
    not_host: '방장만 할 수 있는 작업이에요.',
    bad_key: '기기 정보를 만들지 못했어요. 새로고침 후 다시 해 주세요.',
  };

  const body = document.getElementById('team-body');
  const teamScreen = document.getElementById('team');

  let roomCode = read(KEY_ROOM);
  let lastState = null;
  let lastSignature = '';
  let listSignature = '';
  let notice = '';
  let busy = false;
  let tick = 0;
  let clockOffset = 0;      // 서버 시간 - 이 휴대폰 시간 (밀리초)
  let finishingStage = 0;   // 이 단계의 넘기기를 이미 보냈는지 확인용
  const memberKey = loadMemberKey();

  // ---------- 저장소 도우미 (저장이 막혀 있어도 게임이 멈추지 않게) ----------
  function read(key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* 저장 실패는 무시 */ }
  }
  function remove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* 무시 */ }
  }

  // 이 기기를 구분하는 값. 방장 권한과 재접속 확인에 쓴다.
  function loadMemberKey() {
    let key = read(KEY_MEMBER);
    if (key.length < 16) {
      key = (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join('');
      write(KEY_MEMBER, key);
    }
    return key;
  }

  // ---------- 시간 도우미 ----------
  // 서버 시간 문자열(마이크로초 포함)을 밀리초 숫자로 바꿉니다.
  function toMs(text) {
    return Date.parse(String(text).replace(/(\.\d{3})\d+/, '$1'));
  }
  function serverNow() {
    return Date.now() + clockOffset;
  }

  // ---------- 서버 호출 ----------
  async function rpc(name, args) {
    const response = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) throw new Error(String((data && data.message) || 'request_failed'));
    return data;
  }

  function errorText(error) {
    const message = String((error && error.message) || '');
    const key = Object.keys(ERROR_TEXT).find((name) => message.includes(name));
    return key ? ERROR_TEXT[key] : '연결에 문제가 있어요. 잠시 후 다시 해 주세요.';
  }

  // ---------- 화면 만들기 도우미 ----------
  function el(tag, props, children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === false || value === null || value === undefined) continue;
      if (key === 'text') node.textContent = value;
      else if (key === 'onclick') node.addEventListener('click', value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children || []) {
      if (child) node.append(child);
    }
    return node;
  }

  function noticeNode() {
    return notice ? el('p', { class: 'storage-alert', role: 'status', text: notice }) : null;
  }

  // ---------- 첫 화면: 방 만들기 · 대기 중인 방 목록 · 번호로 들어가기 ----------
  function renderEntry() {
    const nick = el('input', { id: 'team-nick', maxlength: 12, placeholder: '닉네임', autocomplete: 'off', spellcheck: 'false' });
    nick.value = read(KEY_NICK);
    const region = el('input', { id: 'team-region', maxlength: 10, placeholder: '예: 춘천, 서울 강남', autocomplete: 'off', spellcheck: 'false' });
    region.value = read(KEY_REGION);
    const title = el('input', { id: 'team-title', maxlength: 20, placeholder: '방 이름 (예: 1모둠)', autocomplete: 'off', spellcheck: 'false' });
    const code = el('input', { id: 'team-code', maxlength: 4, inputmode: 'numeric', placeholder: '방 번호 4자리', autocomplete: 'off' });
    const list = el('div', { id: 'room-list', class: 'room-list' });
    listSignature = '';

    body.replaceChildren(
      el('p', { class: 'storage-note', text: '2~4명이 각자 휴대폰으로 함께 해요.' }),
      el('label', { for: 'team-nick', text: '내 닉네임' }),
      nick,
      el('label', { for: 'team-region', text: '지역 (필수)' }),
      region,
      el('label', { for: 'team-title', text: '방 만들기' }),
      title,
      el('button', { class: 'primary wide', type: 'button', text: '방 만들기 (내가 방장)', onclick: createRoom }),
      el('label', { text: '대기 중인 방 (눌러서 들어가기)' }),
      list,
      el('label', { for: 'team-code', text: '방 번호로 들어가기' }),
      code,
      el('button', { class: 'outline wide', type: 'button', text: '방 번호로 들어가기', onclick: joinByTyped }),
      noticeNode(),
    );
    refreshList();
  }

  function roomButton(room) {
    return el('button', { class: 'outline wide room-card', type: 'button', onclick: () => joinByCode(room.code) }, [
      el('strong', { text: (room.region ? '[' + room.region + '] ' : '') + room.title }),
      el('span', { text: room.host + '님 · ' + room.count + ' / ' + MAX_MEMBERS + '명' }),
    ]);
  }

  async function refreshList() {
    const box = document.getElementById('room-list');
    if (!box) return;
    try {
      const rooms = await rpc('room_list', {});
      const signature = JSON.stringify(rooms);
      if (signature === listSignature) return;
      listSignature = signature;
      if (!rooms.length) {
        box.replaceChildren(el('p', { class: 'storage-note', text: '지금 열린 방이 없어요. 방을 만들어 보세요.' }));
      } else {
        box.replaceChildren(...rooms.map(roomButton));
      }
    } catch (error) {
      // 목록을 못 가져와도 방 만들기는 쓸 수 있으니 조용히 넘어갑니다.
    }
  }

  // ---------- 대기실 (시작 전) ----------
  function renderRoom(state) {
    const members = state.members || [];
    const children = [
      el('p', { class: 'team-title', text: (state.region ? '[' + state.region + '] ' : '') + (state.title || '팀전') }),
      el('p', { class: 'storage-note', text: '방 번호' }),
      el('p', { class: 'team-code', text: state.code }),
      el('p', { class: 'storage-note', text: members.length + ' / ' + MAX_MEMBERS + '명 입장' }),
      el('ul', { class: 'record-list team-members' }, members.map((member) => el('li', {}, [
        el('strong', { text: member.nickname }),
        member.is_host ? el('span', { class: 'team-tag', text: '방장' }) : null,
        member.is_me ? el('span', { class: 'team-tag me', text: '나' }) : null,
        state.me_is_host && !member.is_me && member.member_key
          ? el('button', {
              class: 'quiet team-kick',
              type: 'button',
              text: '내보내기',
              onclick: () => kickMember(member.member_key, member.nickname),
            })
          : null,
      ]))),
    ];

    if (state.me_is_host) {
      const ready = members.length >= 2;
      children.push(
        el('button', { class: 'primary wide', type: 'button', disabled: ready ? false : '', text: '시작하기', onclick: startRoom }),
        el('p', { class: 'storage-note', text: ready ? '모두 모였으면 시작을 누르세요.' : '2명 이상 모이면 시작할 수 있어요.' }),
      );
    } else {
      children.push(el('p', { class: 'storage-note', text: '방장이 시작할 때까지 기다려 주세요.' }));
    }

    children.push(el('button', { class: 'quiet wide', type: 'button', text: '방 나가기', onclick: leaveRoom }));
    children.push(noticeNode());
    body.replaceChildren(...children.filter(Boolean));
  }

  // ---------- 진행 중 (카운트다운 · 단계 타이머) ----------
  function renderPlaying(state) {
    const members = state.members || [];
    body.replaceChildren(...[
      el('p', { class: 'team-title', text: (state.region ? '[' + state.region + '] ' : '') + (state.title || '팀전') }),
      el('p', { class: 'play-stage', id: 'play-stage', text: '' }),
      el('p', { class: 'play-clock', id: 'play-clock', text: '' }),
      el('p', { class: 'storage-note', text: '지금은 단계 시간과 넘어가기만 확인해요. 점수는 0점으로 넘어가며, 게임 화면은 4단계에서 연결돼요.' }),
      el('ul', { class: 'record-list team-members' }, members.map((member) => el('li', {}, [
        el('strong', { text: member.nickname }),
        member.is_me ? el('span', { class: 'team-tag me', text: '나' }) : null,
      ]))),
      el('button', { class: 'quiet wide', type: 'button', text: '방 나가기', onclick: leaveRoom }),
      noticeNode(),
    ].filter(Boolean));
    updateClock();
  }

  // ---------- 경기 끝 ----------
  function renderFinished(state) {
    const members = state.members || [];
    const totals = members.map((member) => ({
      name: member.nickname,
      total: (member.scores || []).reduce((sum, row) => sum + (row.score || 0), 0),
    }));
    const sum = totals.reduce((acc, row) => acc + row.total, 0);
    const average = totals.length ? Math.round(sum / totals.length) : 0;

    body.replaceChildren(...[
      el('p', { class: 'team-title', text: (state.region ? '[' + state.region + '] ' : '') + (state.title || '팀전') }),
      el('p', { class: 'play-stage', text: '경기가 끝났어요' }),
      el('p', { class: 'result-avg', text: '팀 점수(평균) ' + average + '점' }),
      el('ul', { class: 'record-list team-members' }, totals.map((row) => el('li', {}, [
        el('strong', { text: row.name }),
        el('span', { text: row.total + '점' }),
      ]))),
      el('button', { class: 'quiet wide', type: 'button', text: '방 나가기', onclick: leaveRoom }),
      noticeNode(),
    ].filter(Boolean));
  }

  function render() {
    if (!roomCode) {
      renderEntry();
      return;
    }
    if (!lastState) {
      body.replaceChildren(el('p', { class: 'storage-note', text: '방 정보를 불러오는 중이에요...' }));
      return;
    }
    if (lastState.status === 'playing') renderPlaying(lastState);
    else if (lastState.status === 'finished') renderFinished(lastState);
    else renderRoom(lastState);
  }

  // ---------- 상태 관리 ----------
  function signatureOf(state) {
    return JSON.stringify(state.members) + state.status + state.me_is_host + state.title
      + state.stage + state.stage_start_at;
  }

  function applyState(state) {
    lastState = state;
    lastSignature = signatureOf(state);
    render();
  }

  function forgetRoom(message) {
    roomCode = '';
    lastState = null;
    lastSignature = '';
    finishingStage = 0;
    remove(KEY_ROOM);
    notice = message || '';
    render();
  }

  // 한 번에 한 작업만 실행하고, 실패하면 안내 문구를 보여 줍니다.
  async function run(task) {
    if (busy) return;
    busy = true;
    notice = '';
    try {
      await task();
    } catch (error) {
      notice = errorText(error);
      render();
    } finally {
      busy = false;
    }
  }

  // ---------- 동작 ----------
  function currentNick() {
    const input = document.getElementById('team-nick');
    const value = input ? input.value.trim() : '';
    if (value) write(KEY_NICK, value);
    return value;
  }

  function askNick() {
    notice = ERROR_TEXT.bad_nick;
    render();
  }

  function createRoom() {
    const nick = currentNick();
    if (!nick) return askNick();
    const titleInput = document.getElementById('team-title');
    const title = titleInput ? titleInput.value.trim() : '';
    const regionInput = document.getElementById('team-region');
    const region = regionInput ? regionInput.value.trim() : '';
    if (!region) {
      notice = ERROR_TEXT.no_region;
      render();
      return;
    }
    write(KEY_REGION, region);

    return run(async () => {
      const code = String(await rpc('room_create', {
        p_nickname: nick,
        p_member_key: memberKey,
        p_title: title,
        p_region: region,
      }));
      roomCode = code;
      write(KEY_ROOM, code);
      applyState(await rpc('room_state', { p_code: code, p_member_key: memberKey }));
    });
  }

  function joinByCode(code) {
    const nick = currentNick();
    if (!nick) return askNick();
    return run(async () => {
      const state = await rpc('room_join', { p_code: code, p_nickname: nick, p_member_key: memberKey });
      roomCode = code;
      write(KEY_ROOM, code);
      applyState(state);
    });
  }

  function joinByTyped() {
    const input = document.getElementById('team-code');
    const code = input ? input.value.trim() : '';
    if (!/^\d{4}$/.test(code)) {
      notice = '방 번호 4자리를 입력해 주세요.';
      render();
      return;
    }
    return joinByCode(code);
  }

  function startRoom() {
    return run(async () => {
      applyState(await rpc('room_start', { p_code: roomCode, p_member_key: memberKey }));
    });
  }

  function kickMember(target, name) {
    if (!window.confirm(name + '님을 방에서 내보낼까요?')) return;
    return run(async () => {
      await rpc('room_kick', { p_code: roomCode, p_member_key: memberKey, p_target: target });
      applyState(await rpc('room_state', { p_code: roomCode, p_member_key: memberKey }));
    });
  }

  function leaveRoom() {
    return run(async () => {
      try {
        await rpc('room_leave', { p_code: roomCode, p_member_key: memberKey });
      } finally {
        forgetRoom('');
      }
    });
  }

  // 0.2초마다 화면의 숫자만 바꿉니다 (카운트다운, 남은 시간).
  function updateClock() {
    const state = lastState;
    const stageEl = document.getElementById('play-stage');
    const clockEl = document.getElementById('play-clock');
    if (!roomCode || !state || state.status !== 'playing' || !stageEl || !clockEl) return;

    const t = toMs(state.stage_start_at) - serverNow();
    if (t > 0) {
      // 3, 2, 1, 시작! 순서로 보여 줍니다.
      const count = Math.max(0, Math.ceil((t - 1000) / 1000));
      stageEl.textContent = state.stage === 1 ? '곧 시작해요' : state.stage + '단계 준비';
      clockEl.textContent = count > 0 ? String(count) : '시작!';
      return;
    }

    const remaining = Math.ceil((STAGE_SECONDS * 1000 + t) / 1000);
    stageEl.textContent = state.stage + '단계 진행 중';
    if (remaining > 0) {
      clockEl.textContent = '남은 시간 ' + remaining + '초';
      return;
    }
    clockEl.textContent = '단계 마무리 중...';
    finishStage(state.stage);
  }

  // 단계 시간이 끝나면 점수를 보내고 다음 단계로 넘깁니다. (지금은 0점)
  async function finishStage(stage) {
    if (finishingStage === stage) return;
    finishingStage = stage;
    try {
      await rpc('room_submit', { p_code: roomCode, p_member_key: memberKey, p_stage: stage, p_score: 0, p_solved: 0 });
    } catch (error) {
      // 이미 넘어간 단계라면 실패해도 괜찮습니다.
    }
    try {
      applyState(await rpc('room_advance', { p_code: roomCode, p_member_key: memberKey }));
    } catch (error) {
      finishingStage = 0; // 다음 확인 때 다시 시도합니다.
    }
  }

  // 1초마다 방 상태를 확인하고, 서버 시간과의 차이를 맞춥니다.
  async function refresh() {
    if (busy || teamScreen.hidden) return;

    if (!roomCode) {
      tick += 1;
      if (tick % 2 === 0) refreshList();
      return;
    }

    try {
      const sent = Date.now();
      const state = await rpc('room_state', { p_code: roomCode, p_member_key: memberKey });
      const received = Date.now();
      if (state.server_now) {
        clockOffset = toMs(state.server_now) - (sent + received) / 2;
      }

      if (!state.me_in_room) {
        forgetRoom('이 기기는 방에 없어요. 방장이 내보냈거나 방을 나간 상태예요.');
        return;
      }
      const signature = signatureOf(state);
      if (signature !== lastSignature) {
        lastSignature = signature;
        lastState = state;
        render();
      }
    } catch (error) {
      if (String((error && error.message) || '').includes('no_room')) {
        forgetRoom('방이 닫혔어요. 3시간이 지났거나 모두 나갔어요.');
      }
      // 그 밖의 오류(인터넷 끊김 등)는 잠시 무시하고 다음 확인 때 다시 시도합니다.
    }
  }

  function openTeam() {
    show('team');
    render();
    refresh();
  }

  document.getElementById('team-btn').addEventListener('click', openTeam);
  setInterval(refresh, 1000);
  setInterval(updateClock, 200);
})();
