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
  const KEY_TEAM_HISTORY = 'sign_pang_team_history_v1';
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
    dup_title: '같은 이름의 방이 이미 있어요. 다른 이름으로 만들어 주세요.',
  };

  const body = document.getElementById('team-body');
  const teamScreen = document.getElementById('team');

  let roomCode = read(KEY_ROOM);
  let lastState = null;
  let lastSignature = '';
  let listSignature = '';
  let notice = '';
  let entryMode = ''; // 첫 화면에서 고른 것: '' | 'make'(방 만들기) | 'join'(방 들어가기)
  let busy = false;
  let tick = 0;
  let rankTick = 0;
  let clockOffset = 0;      // 서버 시간 - 이 휴대폰 시간 (밀리초)
  let startedStage = 0;     // 이 휴대폰에서 게임을 시작한 단계
  let reportedStage = 0;    // 점수를 서버에 보낸 단계
  let lastAdvanceAt = 0;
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
  // 첫 화면: 닉네임을 먼저 쓰고, 큰 버튼으로 "방 만들기" 또는 "방 들어가기"를 고릅니다.
  // 1단계: 닉네임만 보입니다. 저장된 닉네임이 있으면 칸에 미리 적혀 있습니다.
  // 2단계: 닉네임을 확인한 뒤 "방 만들기" 또는 "방 들어가기"를 고릅니다.
  function nextFromNick() {
    const nick = currentNick();
    if (!nick) return askNick();
    entryMode = 'choose';
    renderEntry();
  }

  function renderEntry() {
    const title = el('input', { id: 'team-title', maxlength: 20, placeholder: '예: 춘천-1팀', autocomplete: 'off', spellcheck: 'false' });
    const list = el('div', { id: 'room-list', class: 'room-list' });
    listSignature = '';

    if (!entryMode) {
      const nick = el('input', { id: 'team-nick', maxlength: 12, placeholder: '닉네임', autocomplete: 'off', spellcheck: 'false' });
      nick.value = read(KEY_NICK);
      body.replaceChildren(...[
        el('p', { class: 'storage-note', text: '2~4명이 각자 휴대폰으로 함께 해요.' }),
        el('label', { for: 'team-nick', text: '내 닉네임' }),
        nick,
        el('button', { class: 'primary wide', type: 'button', text: '다음', onclick: nextFromNick }),
        noticeNode(),
      ].filter(Boolean));
      return;
    }

    const makeMode = entryMode === 'make';
    const joinMode = entryMode === 'join';
    body.replaceChildren(...[
      el('p', { class: 'storage-note', text: '2~4명이 각자 휴대폰으로 함께 해요.' }),
      el('div', { class: 'nick-row' }, [
        el('span', { text: '닉네임: ' + (read(KEY_NICK) || '') }),
        el('button', { class: 'quiet', type: 'button', text: '닉네임 바꾸기', onclick: () => { entryMode = ''; notice = ''; renderEntry(); } }),
      ]),
      el('div', { class: 'entry-choice' }, [
        el('button', { class: 'primary entry-big' + (makeMode ? ' on' : ''), type: 'button', text: '방 만들기', onclick: () => { entryMode = 'make'; renderEntry(); } }),
        el('button', { class: 'primary entry-big' + (joinMode ? ' on' : ''), type: 'button', text: '방 들어가기', onclick: () => { entryMode = 'join'; renderEntry(); } }),
      ]),
      makeMode ? el('div', { class: 'entry-panel' }, [
        el('label', { for: 'team-title', text: '방 이름 (지역-팀명)' }),
        title,
        el('button', { class: 'primary wide', type: 'button', text: '방 만들기 (내가 방장)', onclick: createRoom }),
      ]) : null,
      joinMode ? el('div', { class: 'entry-panel' }, [
        el('label', { text: '열린 방 (눌러서 들어가기)' }),
        list,
      ]) : null,
      noticeNode(),
    ].filter(Boolean));
    refreshList();
  }

  function roomButton(room) {
    return el('button', { class: 'outline wide room-card', type: 'button', onclick: () => joinByCode(room.code) }, [
      el('strong', { text: room.title }),
      el('span', { text: room.host + '님 · ' + room.count + ' / ' + MAX_MEMBERS + '명' }),
    ]);
  }

  // 방 목록: 처음에는 10개만 보이고, "더 보기"로 나머지를 펼칩니다.
  let roomsCache = [];
  let roomListFull = false;
  const ROOM_LIST_PREVIEW = 10;

  function drawRoomList() {
    const box = document.getElementById('room-list');
    if (!box) return;
    if (!roomsCache.length) {
      box.replaceChildren(el('p', { class: 'storage-note', text: '지금 열린 방이 없어요. 방을 만들어 보세요.' }));
      return;
    }
    const shown = roomListFull ? roomsCache : roomsCache.slice(0, ROOM_LIST_PREVIEW);
    const nodes = shown.map(roomButton);
    if (roomsCache.length > ROOM_LIST_PREVIEW) {
      nodes.push(el('button', {
        class: 'quiet wide',
        type: 'button',
        text: roomListFull ? '접기' : '더 보기 (' + (roomsCache.length - ROOM_LIST_PREVIEW) + '개 더)',
        onclick: () => {
          roomListFull = !roomListFull;
          drawRoomList();
        },
      }));
    }
    box.replaceChildren(...nodes);
  }

  async function refreshList() {
    const box = document.getElementById('room-list');
    if (!box) return;
    try {
      const rooms = await rpc('room_list', {});
      const signature = JSON.stringify(rooms);
      if (signature === listSignature) return;
      listSignature = signature;
      roomsCache = rooms;
      drawRoomList();
    } catch (error) {
      // 목록을 못 가져와도 방 만들기는 쓸 수 있으니 조용히 넘어갑니다.
    }
  }

  // ---------- 대기실 (시작 전) ----------
  function renderRoom(state) {
    const members = state.members || [];
    const children = [
      el('p', { class: 'team-title', text: state.title || '팀전' }),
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

    if (state.me_is_host) {
      children.push(el('button', { class: 'quiet wide', type: 'button', text: '방 닫기 (방장)', onclick: closeRoom }));
    }
    children.push(el('button', { class: 'quiet wide', type: 'button', text: '방 나가기', onclick: leaveRoom }));
    children.push(noticeNode());
    body.replaceChildren(...children.filter(Boolean));
  }

  // ---------- 진행 중 (카운트다운 · 단계 타이머) ----------
  function renderPlaying(state) {
    const members = state.members || [];
    body.replaceChildren(...[
      el('p', { class: 'team-title', text: state.title || '팀전' }),
      el('p', { class: 'play-stage', id: 'play-stage', text: '' }),
      el('p', { class: 'play-clock', id: 'play-clock', text: '' }),
      el('ul', { class: 'record-list team-members' }, members.map((member) => el('li', {}, [
        el('strong', { text: member.nickname }),
        member.is_me ? el('span', { class: 'team-tag me', text: '나' }) : null,
      ]))),
      el('button', { class: 'quiet wide', type: 'button', text: '방 나가기', onclick: leaveRoom }),
      noticeNode(),
    ].filter(Boolean));
    updateClock();
  }

  // ---------- 팀전 기록 (이 기기에 저장, '내 기록' 화면에서 봅니다) ----------
  function readHistory() {
    try {
      const value = JSON.parse(read(KEY_TEAM_HISTORY) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (error) {
      return [];
    }
  }

  // 경기가 끝나면 내 점수와 팀 평균을 한 번만 저장합니다.
  function saveTeamResult(state) {
    const members = state.members || [];
    const me = members.find((member) => member.is_me);
    if (!me) return;
    const byStage = [1, 2, 3, 4, 5].map((stage) => {
      const found = (me.scores || []).find((row) => row.stage === stage);
      return found ? found.score : 0;
    });
    const total = byStage.reduce((sum, value) => sum + value, 0);
    const teamSum = members.reduce((acc, member) => acc + (member.scores || []).reduce((a, row) => a + (row.score || 0), 0), 0);
    const avg = members.length ? Math.round(teamSum / members.length) : 0;

    const key = state.code + ':' + total + ':' + avg;
    const history = readHistory();
    if (history.some((item) => item.key === key)) return;
    history.unshift({
      key, at: Date.now(), title: state.title || '팀전', region: state.region || '',
      byStage, total, avg, count: members.length,
    });
    write(KEY_TEAM_HISTORY, JSON.stringify(history.slice(0, 30)));
  }

  function renderTeamHistory() {
    const list = document.getElementById('team-history');
    if (!list) return;
    const history = readHistory();
    if (!history.length) {
      list.replaceChildren(el('li', {}, [el('span', { text: '아직 팀전 기록이 없어요.' })]));
      return;
    }
    list.replaceChildren(...history.map((item) => el('li', {}, [
      el('strong', { text: item.title + ' · 내 ' + item.total + '점' }),
      el('span', { text: new Date(item.at).toLocaleDateString('ko-KR') + ' · 팀 평균 ' + item.avg + '점 · ' + item.count + '명 · ' + item.byStage.join(' / ') }),
    ])));
  }

  // ---------- 경기 끝: 개인별 단계 점수, 팀 평균, 지역 순위 ----------
  function renderFinished(state) {
    saveTeamResult(state);
    const members = state.members || [];
    const rows = members.map((member) => {
      const byStage = [1, 2, 3, 4, 5].map((stage) => {
        const found = (member.scores || []).find((row) => row.stage === stage);
        return found ? found.score : 0;
      });
      return { name: member.nickname, byStage, total: byStage.reduce((sum, value) => sum + value, 0) };
    });
    const sum = rows.reduce((acc, row) => acc + row.total, 0);
    const average = rows.length ? Math.round(sum / rows.length) : 0;

    const table = el('table', { class: 'team-table' }, [
      el('thead', {}, [el('tr', {}, ['이름', '1단계', '2단계', '3단계', '4단계', '5단계', '합계'].map((text) => el('th', { text })))]),
      el('tbody', {}, rows.map((row) => el('tr', {}, [
        el('td', { text: row.name }),
        ...row.byStage.map((value) => el('td', { text: String(value) })),
        el('td', { class: 'sum', text: String(row.total) }),
      ]))),
    ]);

    body.replaceChildren(...[
      el('p', { class: 'team-title', text: state.title || '팀전' }),
      el('p', { class: 'play-stage', text: '경기가 끝났어요' }),
      el('p', { class: 'result-avg', text: '팀 점수(평균) ' + average + '점' }),
      table,
      state.region ? el('p', { class: 'storage-note', text: '지역 순위 (' + state.region + ')' }) : null,
      state.region ? el('div', { id: 'team-rank', class: 'room-list' }, [el('p', { class: 'storage-note', text: '순위를 불러오는 중...' })]) : null,
      el('p', { class: 'storage-note', text: '이 방은 끝난 뒤 1시간이 지나면 자동으로 지워져요.' }),
      state.me_is_host ? el('button', { class: 'primary wide', type: 'button', text: '다시 시작', onclick: restartRoom }) : null,
      state.me_is_host ? el('button', { class: 'quiet wide', type: 'button', text: '방 닫기 (방장)', onclick: closeRoom }) : null,
      el('button', { class: 'quiet wide', type: 'button', text: '방 나가기', onclick: leaveRoom }),
      noticeNode(),
    ].filter(Boolean));
    refreshRank(state);
  }

  // 같은 지역에서 끝난 방을 점수 순서로 보여 줍니다. 같은 점수는 공동 순위입니다.
  async function refreshRank(state) {
    const box = document.getElementById('team-rank');
    if (!box || !state.region) return;
    try {
      const rows = await rpc('room_results', { p_region: state.region });
      if (!rows.length) {
        box.replaceChildren(el('p', { class: 'storage-note', text: '아직 끝난 방이 없어요.' }));
        return;
      }
      const rankOf = (avg) => 1 + rows.filter((row) => row.avg > avg).length;
      const tieOf = (avg) => rows.filter((row) => row.avg === avg).length;
      box.replaceChildren(...rows.map((row) => {
        const rank = rankOf(row.avg);
        const tie = tieOf(row.avg) > 1;
        const label = (rank === 1 && !tie ? '🏆 우승 ' : rank + '위' + (tie ? ' (공동)' : ' ')) + '';
        return el('div', { class: 'room-card team-rank-row' + (row.code === state.code ? ' mine' : '') }, [
          el('strong', { text: label + ' · ' + row.title }),
          el('span', { text: '팀 평균 ' + row.avg + '점 · ' + row.count + '명' }),
        ]);
      }));
    } catch (error) {
      // 순위를 못 가져와도 개인 결과는 그대로 보입니다.
    }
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
    if (state.status === 'waiting') {
      startedStage = 0;
      reportedStage = 0;
    }
    lastState = state;
    lastSignature = signatureOf(state);
    render();
  }

  function forgetRoom(message) {
    roomCode = '';
    lastState = null;
    lastSignature = '';
    startedStage = 0;
    reportedStage = 0;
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
    const value = input ? input.value.trim() : String(read(KEY_NICK) || '').trim();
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

    // "지역-팀명" 형식입니다. 예: 춘천-1팀 → 지역은 "춘천"
    const titleInput = document.getElementById('team-title');
    const title = titleInput ? titleInput.value.trim() : '';
    const dash = title.indexOf('-');
    const region = dash > 0 ? title.slice(0, dash).trim() : '';
    const team = dash > 0 ? title.slice(dash + 1).trim() : '';
    if (!region || !team) {
      notice = '방 이름은 "지역-팀명"으로 써 주세요. (예: 춘천-1팀)';
      render();
      return;
    }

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

  // 방장: 끝난 방을 대기실로 되돌립니다. 팀원은 그대로 있고, 방장이 다시 시작을 누르면 됩니다.
  function restartRoom() {
    return run(async () => {
      applyState(await rpc('room_restart', { p_code: roomCode, p_member_key: memberKey }));
    });
  }

  function closeRoom() {
    if (!window.confirm('방을 닫을까요? 모든 팀원이 나가게 되고 점수도 지워져요.')) return;
    return run(async () => {
      await rpc('room_close', { p_code: roomCode, p_member_key: memberKey });
      forgetRoom('방을 닫았어요.');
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

  // 0.2초마다 화면의 숫자를 바꾸고, 단계 시간이 되면 게임을 시작하거나 넘깁니다.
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

    const stage = state.stage;
    const msLeft = STAGE_SECONDS * 1000 + t;
    stageEl.textContent = stage + '단계 진행 중';

    if (msLeft > 0) {
      clockEl.textContent = '남은 시간 ' + Math.ceil(msLeft / 1000) + '초';
      if (startedStage !== stage && window.pangTeamStart && !teamScreen.hidden) {
        // 게임 화면을 열고, 이 방의 문제 순서로 남은 시간만큼 진행합니다.
        startedStage = stage;
        window.pangTeamStart(state.seed, stage - 1, msLeft, (score, solved) => reportStage(stage, score, solved));
      }
      return;
    }

    clockEl.textContent = '단계 마무리 중...';
    // 게임 화면이 끝낼 때까지 기다리고, 5초가 지나도 보고가 없으면 0점으로 넘깁니다.
    if (startedStage === stage && msLeft > -5000) {
      if (reportedStage === stage) advanceRoom();
      return;
    }
    reportStage(stage, 0, 0);
  }

  // 단계 점수를 서버에 보내고, 모두 보냈으면 다음 단계로 넘깁니다.
  async function reportStage(stage, score, solved) {
    if (reportedStage === stage) return;
    reportedStage = stage;
    try {
      await rpc('room_submit', { p_code: roomCode, p_member_key: memberKey, p_stage: stage, p_score: score, p_solved: solved });
    } catch (error) {
      // 이미 넘어간 단계라면 실패해도 괜찮습니다.
    }
    advanceRoom();
  }

  // 다음 단계로 넘기기를 요청합니다. 서버가 조건을 확인하므로 여러 번 불러도 괜찮습니다.
  async function advanceRoom() {
    if (busy || !roomCode || Date.now() - lastAdvanceAt < 2000) return;
    lastAdvanceAt = Date.now();
    try {
      applyState(await rpc('room_advance', { p_code: roomCode, p_member_key: memberKey }));
    } catch (error) {
      // 다음 확인 때 다시 시도합니다.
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
      // 활동 표시: 방에 있다는 신호를 보냅니다. 실패해도 게임은 계속됩니다.
      rpc('room_ping', { p_code: roomCode, p_member_key: memberKey }).catch(() => {});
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
      if (state.status === 'finished' && ++rankTick % 5 === 0) refreshRank(state);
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

  // 순위 화면: 끝난 팀전을 모든 지역에서 모아 팀 평균 순서로 보여 줍니다. 처음에는 5팀만, 전체보기로 모두 펼칩니다.
  let teamRankRows = [];
  let teamRankShowAll = false;
  const TEAM_RANK_PREVIEW = 3;
  const TEAM_RANK_LIMIT = 20;

  // 팀 시상대: 1위는 가운데, 2위는 왼쪽, 3위는 오른쪽
  function renderTeamPodium(top3) {
    const podium = document.getElementById('team-podium');
    if (!podium) return;
    if (!top3.length) {
      podium.replaceChildren();
      podium.hidden = true;
      return;
    }
    const slot = (row, place) => el('div', { class: 'podium-slot place-' + place }, [
      el('p', { class: 'podium-name', text: row.title }),
      el('div', { class: 'podium-block' }, [
        el('b', { text: place + '위' }),
        el('span', { class: 'podium-score', text: row.avg + '점' }),
      ]),
    ]);
    podium.replaceChildren(...[1, 2, 3].map((place) => (top3[place - 1] ? slot(top3[place - 1], place) : null)).filter(Boolean));
    podium.hidden = false;
  }

  function drawTeamRank() {
    const box = document.getElementById('team-rank-all');
    const more = document.getElementById('team-rank-more');
    const rows = teamRankRows;
    const rankOf = (avg) => 1 + rows.filter((row) => row.avg > avg).length;
    const tieOf = (avg) => rows.filter((row) => row.avg === avg).length;
    const shown = teamRankShowAll ? rows.slice(0, TEAM_RANK_LIMIT) : rows.slice(0, TEAM_RANK_PREVIEW);
    renderTeamPodium(rows.slice(0, 3));
    box.replaceChildren(...shown.slice(3).map((row) => {
      const rank = rankOf(row.avg);
      const tie = tieOf(row.avg) > 1;
      return el('div', { class: 'room-card team-rank-row' }, [
        el('strong', { text: (rank === 1 && !tie ? '🏆 ' : '') + rank + '위' + (tie ? ' (공동)' : '') + ' · ' + row.title }),
        el('span', { text: '팀 평균 ' + row.avg + '점 · ' + row.count + '명' }),
      ]);
    }));
    more.hidden = rows.length <= TEAM_RANK_PREVIEW;
    more.textContent = teamRankShowAll ? '접기' : '20위까지 보기';
  }

  async function refreshTeamRankAll() {
    const box = document.getElementById('team-rank-all');
    if (!box) return;
    try {
      const rows = await rpc('room_results', { p_region: null });
      if (!rows.length) {
        box.replaceChildren(el('p', { class: 'storage-note', text: '아직 끝난 팀전이 없어요.' }));
        document.getElementById('team-rank-more').hidden = true;
        renderTeamPodium([]);
        return;
      }
      teamRankRows = rows;
      drawTeamRank();
    } catch (error) {
      // 다음 확인 때 다시 시도합니다.
    }
  }

  const teamMore = document.getElementById('team-rank-more');
  if (teamMore) {
    teamMore.addEventListener('click', () => {
      teamRankShowAll = !teamRankShowAll;
      drawTeamRank();
    });
  }

  const rankScreen = document.getElementById('rank');
  if (rankScreen) {
    new MutationObserver(() => {
      if (!rankScreen.hidden) refreshTeamRankAll();
    }).observe(rankScreen, { attributes: true, attributeFilter: ['hidden'] });
    setInterval(() => {
      if (!rankScreen.hidden) refreshTeamRankAll();
    }, 5000);
  }

  // '내 기록' 화면이 열릴 때 팀전 기록을 보여 줍니다.
  const recordsScreen = document.getElementById('records');
  if (recordsScreen) {
    new MutationObserver(() => {
      if (!recordsScreen.hidden) renderTeamHistory();
    }).observe(recordsScreen, { attributes: true, attributeFilter: ['hidden'] });
  }
  setInterval(refresh, 1000);
  setInterval(updateClock, 200);
})();
