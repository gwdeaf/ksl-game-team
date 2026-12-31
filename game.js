'use strict';

const STAGES = [
  { name: '숫자 팡', icon: '🌱', color: '#ffdc78', seconds: 5.7 },
  { name: '숫자 팡팡', icon: '🌈', color: '#b9efcf', seconds: 5.7, targets: [0, 3] },
  { name: '숫자 팡팡팡', icon: '⚡', color: '#ffb7d5', seconds: 3.1, targets: [7, 10] },
  { name: '계산왕 팡', icon: '🧮', color: '#cbb5ff', seconds: 5.7 },
  { name: '최종 팡팡 챌린지', icon: '🏆', color: '#acdfff', seconds: 4.2 },
];
const PALETTE = [
  ['#ffd873', '#e8b244'], ['#ffafd1', '#e47baa'], ['#abebd1', '#62ccad'],
  ['#afdcff', '#76ace5'], ['#dac0ff', '#b38ce8'], ['#ffc596', '#e49569'],
];
const NUMBERS = Array.from({ length: 11 }, (_, number) => number);
const EDGES = ['bottom', 'left', 'top', 'right'];
const MAX_BALLOONS = 3;
const GOAL = 10;

// 격려 문구 (무작위로 골라 보여 줍니다)
const PRAISE = ['잘했어요!', '대단해요!', '척척박사!', '최고예요!', '멋져요!', '정말 잘 찾았어요!'];
const RETRY = ['괜찮아요, 다시 찾아봐요!', '거의 다 왔어요!', '천천히 찾아봐요!', '한 번 더 해볼까요?'];

// 팀전은 방마다 같은 문제 순서가 필요해서, 문제를 만들 때만 seed 기반 난수를 씁니다.
let rng = Math.random;
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(list) {
  return list[Math.floor(rng() * list.length)];
}

// 연속 정답 배수: 3연속 ×1.2, 5연속 이상 ×1.5
function comboMultiplier(combo) {
  return combo >= 5 ? 1.5 : combo >= 3 ? 1.2 : 1;
}

// 기록 화면에 보여 줄 시간 (예: 3분 20초)
function formatTime(ms) {
  if (ms == null) return '시간 기록 없음';
  const seconds = Math.round(ms / 1000);
  return Math.floor(seconds / 60) + '분 ' + (seconds % 60) + '초';
}
const MAX_LIVES = 3;
const STORE = 'sign_pang_touch_v1';
const HISTORY_LIMIT = 100;
const $ = id => document.getElementById(id);
const stageLabel = index => (index + 1) + '단계 ' + STAGES[index].name;
const screens = [...document.querySelectorAll('.screen')];
const layer = $('balloons');
const dateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
const bank = NUMBERS.map(number => {
  const image = new Image();
  image.src = 'signs/' + number + '.png';
  return image;
});

let currentScreen = 'home';
let memory = { selected: '', players: {} };
let storageUnavailable = false;
let run = null;
let frameId = 0;
let lastFrame = 0;
let leaveAction = '';
let resumeAfterDialog = false;
let startAfterProfile = false;

function readStore() {
  if (storageUnavailable) return memory;
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return memory;
    const stored = JSON.parse(raw);
    if (stored && typeof stored.selected === 'string' && stored.players && typeof stored.players === 'object') {
      memory = stored;
    }
  } catch {
    storageUnavailable = true;
    $('storage-alert').hidden = false;
  }
  return memory;
}

function writeStore(records) {
  memory = records;
  try {
    localStorage.setItem(STORE, JSON.stringify(records));
    storageUnavailable = false;
    $('storage-alert').hidden = true;
  } catch {
    storageUnavailable = true;
    $('storage-alert').hidden = false;
  }
}

function getPlayer(records, name = records.selected) {
  return records.players['player:' + name] ?? { bests: [], cleared: [], attempts: [] };
}

function hasNickname(records) {
  return Boolean(records.selected) && (records.selected !== '플레이어' || records.nicknameConfirmed);
}

function activeStage(player) {
  return player.challenge?.status === 'active' ? player.challenge.stage : 0;
}

function checkpoint(status, records = readStore()) {
  const player = getPlayer(records, run.player);
  player.bests[run.stage] = Math.max(player.bests[run.stage] ?? 0, run.score);
  if (status === 'cleared') player.cleared[run.stage] = true;
  const challenge = player.challenge;
  if (challenge?.attemptId === run.id) {
    challenge.lives = run.lives;
    if (status !== 'interrupted') {
      delete challenge.attemptId;
      if (status === 'failed') challenge.status = 'failed';
      else if (run.stage === STAGES.length - 1) challenge.status = 'completed';
      else challenge.stage = run.stage + 1;
    }
  }
  const attempt = {
    id: run.id, stage: run.stage, score: run.score, solved: run.solved,
    date: Date.now(), status,
  };
  player.attempts = [attempt, ...player.attempts.filter(item => item.id !== run.id)].slice(0, HISTORY_LIMIT);
  records.players['player:' + run.player] = player;
  writeStore(records);
  if (status !== 'interrupted') {
    ranking.enqueue({
      attempt_id: run.id, nickname: run.player, stage: run.stage,
      score: run.score, solved: run.solved, cleared: status === 'cleared',
      duration_ms: Math.round(run.playMs),
    });
  }
}

function show(screen, focus = true) {
  currentScreen = screen;
  for (const section of screens) section.hidden = section.id !== screen;
  window.scrollTo(0, 0);
  $('gear-btn').hidden = screen === 'game';
  if (screen === 'home') renderHome();
  if (screen === 'records') renderRecords();
  if (screen === 'rank') renderRanking();
  if (focus) $(screen).querySelector('[tabindex="-1"]')?.focus({ preventScroll: true });
}

function renderHome() {
  const records = readStore();
  const player = getPlayer(records);
  const challenge = player.challenge;
  const upcoming = activeStage(player);
  const cleared = challenge?.status === 'completed' ? STAGES.length : upcoming;
  $('home-count').textContent = cleared + ' / 5단계 완료';
  $('home-progress').value = cleared;
  let startLabel = '게임 시작';
  if (!hasNickname(records)) startLabel = '닉네임 설정하고 시작';
  else if (challenge?.status === 'active') startLabel = '이어서 하기';
  else if (challenge) startLabel = '1단계부터 다시 도전';
  $('start-hint').textContent = startLabel;

  const stageButtons = STAGES.map((stage, index) => {
    const button = document.createElement('button');
    const done = index < cleared;
    button.className = 'stage';
    button.type = 'button';
    button.disabled = index !== upcoming;
    button.classList.toggle('ready', !button.disabled);
    button.style.setProperty('--chip', stage.color);

    const icon = document.createElement('span');
    icon.className = 'stage-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = stage.icon;
    const name = document.createElement('strong');
    name.textContent = stageLabel(index);
    button.append(icon, name);
    if (button.disabled) {
      const status = document.createElement('span');
      status.className = 'stage-status';
      status.setAttribute('aria-hidden', 'true');
      status.textContent = done ? '✓' : '🔒';
      button.setAttribute('aria-label', name.textContent + (done ? ' 완료' : ' 잠김'));
      button.append(status);
    }
    button.addEventListener('click', () => begin(index));
    return button;
  });
  $('stages').replaceChildren(...stageButtons);
}

function recordRow(label, value, detail) {
  const item = document.createElement('li');
  const left = document.createElement('span');
  const score = document.createElement('strong');
  left.textContent = label;
  score.textContent = value;
  if (detail) {
    const meta = document.createElement('small');
    meta.textContent = detail;
    left.append(meta);
  }
  item.append(left, score);
  return item;
}

function renderRecords() {
  const records = readStore();
  const player = getPlayer(records);
  $('profile-name').textContent = hasNickname(records) ? records.selected : '닉네임 미설정';
  $('total-score').textContent = player.bests.reduce((sum, score) => sum + (score ?? 0), 0) + '점';
  $('record-count').textContent = player.cleared.filter(Boolean).length + ' / 5';
  $('stage-bests').replaceChildren(...STAGES.map((_, index) => recordRow(
    stageLabel(index),
    player.bests[index] == null ? '기록 없음' : player.bests[index] + '점',
  )));
  renderHistory(player.attempts, 15);
}

// 개인전 순위: 처음에는 5위까지만 보이고, 전체보기 버튼으로 모두 펼칩니다.
let personalRows = [];
let personalFastest = null;
let personalShowAll = false;
const PERSONAL_RANK_PREVIEW = 3;

// 시상대: 왼쪽부터 1위, 2위, 3위 순서로 놓습니다.
function renderPodium(top3) {
  const podium = $('rank-podium');
  if (!top3.length) {
    podium.replaceChildren();
    podium.hidden = true;
    return;
  }
  const slot = (row, place) => {
    const col = document.createElement('div');
    col.className = 'podium-slot place-' + place;
    const name = document.createElement('p');
    name.className = 'podium-name';
    name.textContent = row.nickname;
    col.append(name);
    if (row === personalFastest) {
      const fast = document.createElement('p');
      fast.className = 'podium-fast';
      fast.textContent = '⚡ 가장 빠름';
      col.append(fast);
    }
    const block = document.createElement('div');
    block.className = 'podium-block';
    const rank = document.createElement('b');
    rank.textContent = place + '위';
    const score = document.createElement('span');
    score.className = 'podium-score';
    score.textContent = row.total + '점';
    const time = document.createElement('span');
    time.className = 'podium-time';
    time.textContent = formatTime(row.time_ms);
    block.append(rank, score, time);
    col.append(block);
    return col;
  };
  podium.replaceChildren(...[1, 2, 3].map((place) => top3[place - 1] ? slot(top3[place - 1], place) : null).filter(Boolean));
  podium.hidden = false;
}

function drawPersonalRank() {
  const list = $('rank-list');
  const more = $('rank-more');
  const shown = personalShowAll ? personalRows : personalRows.slice(0, PERSONAL_RANK_PREVIEW);
  renderPodium(personalRows.slice(0, 3));
  list.replaceChildren(...shown.slice(3).map((row, index) => rankRow(row, index + 3, row === personalFastest)));
  more.hidden = personalRows.length <= PERSONAL_RANK_PREVIEW;
  more.textContent = personalShowAll ? '접기' : '20위까지 보기';
  more.onclick = () => {
    personalShowAll = !personalShowAll;
    drawPersonalRank();
  };
}

async function renderRanking() {
  const list = $('rank-list');
  const status = $('rank-status');
  if (!ranking.configured) {
    list.replaceChildren();
    $('rank-stats').textContent = '';
    status.textContent = '온라인 순위가 아직 연결되지 않았어요.';
    return;
  }
  status.textContent = '불러오는 중...';
  try {
    const [rows, info] = await Promise.all([ranking.top(), ranking.stats()]);
    $('rank-stats').textContent = '참가 인원 ' + info.players + '명 · 플레이한 게임 ' + info.games + '번';
    // 5단계를 모두 깬 기록 중 가장 빠른 사람에게 ⚡ 표시
    const fastest = rows.reduce((best, row) => (
      row.cleared === 5 && row.time_ms != null && (!best || row.time_ms < best.time_ms) ? row : best
    ), null);
    personalRows = rows;
    personalFastest = fastest;
    drawPersonalRank();
    status.textContent = rows.length ? '' : '아직 등록된 순위가 없어요.';
  } catch {
    list.replaceChildren();
    $('rank-more').hidden = true;
    renderPodium([]);
    $('rank-stats').textContent = '';
    status.textContent = '순위를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.';
  }
}

// 순위표 한 줄: 4위 이하만 목록에 나오고, 걸린 시간을 작게 보여 줍니다.
function rankRow(row, index, isFastest) {
  const item = document.createElement('li');
  const left = document.createElement('span');
  const dots = document.createElement('small');
  const score = document.createElement('strong');
  left.textContent = (index + 1) + '위 ' + row.nickname;
  if (isFastest) {
    const badge = document.createElement('em');
    badge.className = 'fast-badge';
    badge.textContent = '⚡ 가장 빠름';
    left.append(badge);
  }
  dots.className = 'rank-time';
  dots.textContent = formatTime(row.time_ms);
  left.append(dots);
  score.textContent = row.total + '점';
  item.append(left, score);
  return item;
}

function renderHistory(attempts, count) {
  const list = $('history');
  const statusLabels = { cleared: '완료', failed: '미완료', interrupted: '중단' };
  list.replaceChildren(...attempts.slice(0, count).map(item => recordRow(
    stageLabel(item.stage) + ' · ' + statusLabels[item.status],
    item.score + '점',
    dateFormat.format(item.date) + ' · 정답 ' + item.solved + ' / ' + GOAL,
  )));
  if (!attempts.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = '아직 플레이 기록이 없어요.';
    list.append(empty);
  }
  if (attempts.length > count) {
    const more = document.createElement('button');
    more.className = 'quiet history-more';
    more.type = 'button';
    more.textContent = '기록 더 보기';
    more.addEventListener('click', () => renderHistory(attempts, count + 15));
    const item = document.createElement('li');
    item.className = 'empty';
    item.append(more);
    list.append(item);
  }
}

const PHONE_KEY = 'sign_pang_phone_v1';

function readPhones() {
  try {
    return JSON.parse(localStorage.getItem(PHONE_KEY)) ?? {};
  } catch {
    return {};
  }
}

function cleanPhone(value) {
  return String(value || '').replace(/\D/g, '');
}

// 한국 휴대전화 번호 (010, 011, 016~019)
function validPhone(value) {
  return /^01[016789]\d{7,8}$/.test(cleanPhone(value));
}

async function switchPlayer(name, phone = '') {
  const nickname = name.trim().slice(0, 12);
  if (!nickname) {
    $('nickname').setCustomValidity('닉네임을 입력해 주세요.');
    $('nickname').reportValidity();
    return;
  }
  if (!(await ranking.claim(nickname))) {
    $('nickname').setCustomValidity('이미 다른 기기에서 쓰는 닉네임이에요. 다른 닉네임을 입력해 주세요.');
    $('nickname').reportValidity();
    return;
  }
  if (phone) {
    const phones = readPhones();
    phones[nickname] = cleanPhone(phone);
    try { localStorage.setItem(PHONE_KEY, JSON.stringify(phones)); } catch {}
    ranking.saveContact(nickname, phone); // 실패해도 게임은 계속 됩니다
  }
  const records = readStore();
  records.selected = nickname;
  records.nicknameConfirmed = true;
  writeStore(records);
  $('profile-dialog').close();
  if (startAfterProfile) begin(activeStage(getPlayer(records)));
  else renderRecords();
}

function openProfiles(starting = false) {
  startAfterProfile = starting;
  const records = readStore();
  $('profile-title').textContent = starting ? '닉네임 설정' : '플레이어 변경';
  $('save-profile').textContent = starting ? '게임 시작' : '선택하기';
  $('nickname').setCustomValidity('');
  $('nickname').value = hasNickname(records) ? records.selected : '';
  $('phone').setCustomValidity('');
  $('phone').value = readPhones()[$('nickname').value] ?? '';
  const names = Object.keys(records.players).map(key => key.slice(7));
  $('saved-profiles').replaceChildren(...names.map(name => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'outline';
    button.textContent = name;
    button.addEventListener('click', () => switchPlayer(name));
    return button;
  }));
  $('profile-dialog').showModal();
}

const randInt = (a, b) => a + Math.floor(rng() * (b - a + 1));

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function mathQuestion(add) {
  if (add) {
    const answer = randInt(1, 10);
    const first = randInt(0, answer);
    return { answer, prompt: first + ' + ' + (answer - first) + ' = ?', label: '계산 결과를 터뜨리세요' };
  }
  const first = randInt(1, 10);
  const second = randInt(1, first);
  return { answer: first - second, prompt: first + ' − ' + second + ' = ?', label: '계산 결과를 터뜨리세요' };
}

function sequenceQuestion() {
  const step = rng() < .5 ? 1 : -1;
  const first = step === 1 ? randInt(0, 8) : randInt(2, 10);
  return { answer: first + 2 * step, prompt: first + ' → ' + (first + step) + ' → ?', label: '다음 숫자를 터뜨리세요' };
}

function makeQuestions(stage) {
  if (stage === STAGES[0]) {
    const [first, second] = shuffle(NUMBERS.slice());
    return Array.from({ length: GOAL }, (_, index) => {
      const answer = index < GOAL / 2 ? first : second;
      return { answer, prompt: String(answer), label: '터뜨릴 숫자' };
    });
  }
  if (stage.targets) {
    const targets = stage.targets.slice();
    if (stage === STAGES[2]) {
      const extraNumbers = NUMBERS.filter(number => !targets.includes(number));
      targets.push(extraNumbers[randInt(0, extraNumbers.length - 1)]);
    }
    const rotation = shuffle(targets.slice());
    const answers = shuffle(Array.from({ length: GOAL }, (_, index) => rotation[index % rotation.length]));
    return answers.map(answer => ({ answer, targets, prompt: targets.join(', '), label: '터뜨릴 숫자' }));
  }
  if (stage === STAGES[3]) {
    return shuffle([true, true, true, true, true, false, false, false, false, false]).map(mathQuestion);
  }
  return shuffle(['number', 'number', 'number', 'sequence', 'sequence', 'sequence', 'add', 'add', 'subtract', 'subtract']).map(kind => {
    if (kind === 'sequence') return sequenceQuestion();
    if (kind !== 'number') return mathQuestion(kind === 'add');
    const answer = randInt(0, 10);
    return { answer, prompt: String(answer), label: '터뜨릴 숫자' };
  });
}

function begin(stage) {
  const records = readStore();
  const player = getPlayer(records);
  if (!STAGES[stage] || stage !== activeStage(player)) return;
  if (!hasNickname(records)) {
    openProfiles(true);
    return;
  }
  cancelAnimationFrame(frameId);
  clearBalloons();
  $('effects').replaceChildren();
  const challenge = player.challenge?.status === 'active'
    ? player.challenge
    : { stage: 0, lives: MAX_LIVES, status: 'active' };
  run = {
    id: Date.now() + '-' + crypto.getRandomValues(new Uint32Array(2)).join('-'),
    player: records.selected, stage, questions: makeQuestions(STAGES[stage]),
    items: [], nextNumbers: [], nextEdges: [], balloonCount: 0, delay: 0,
    score: 0, solved: 0, lives: challenge.lives, phase: 'countdown', paused: false, countdown: 2,
    combo: 0, bestCombo: 0, playMs: 0,
  };
  challenge.attemptId = run.id;
  player.challenge = challenge;
  records.players['player:' + run.player] = player;
  writeStore(records);
  $('game-stage').textContent = stageLabel(stage);
  $('game-home').textContent = '단계 선택';
  $('game-retry').hidden = false;
  $('field').style.borderColor = STAGES[stage].color;
  $('feedback').textContent = '정답 풍선을 터치하세요!';
  $('game-time').textContent = '⏱ 0.0초';
  resetTargetFlash();
  updateTarget();
  updateHud();
  show('game');
  renderOverlay();
  lastFrame = performance.now();
  frameId = requestAnimationFrame(frame);
}

// 팀전: 방의 문제 순서(seed)로 한 단계를 시작합니다. msLeft 가 지나면 자동으로 끝납니다.
function beginTeam(seed, stage, msLeft, onDone) {
  cancelAnimationFrame(frameId);
  clearBalloons();
  $('effects').replaceChildren();
  const saved = rng;
  rng = mulberry32(seed * 10 + stage);
  const questions = makeQuestions(STAGES[stage]);
  rng = saved;
  run = {
    team: true, onDone, stage, questions,
    id: 'team', player: '', hintsUsed: 0, shownPrompt: '',
    items: [], nextNumbers: [], nextEdges: [], balloonCount: 0, delay: 0,
    score: 0, solved: 0, lives: MAX_LIVES, phase: 'playing', paused: false, countdown: 0,
    combo: 0, bestCombo: 0, playMs: 0, endMs: Date.now() + msLeft,
  };
  $('game-stage').textContent = stageLabel(stage);
  $('game-home').textContent = '팀 화면';
  $('game-retry').hidden = true;
  $('field').style.borderColor = STAGES[stage].color;
  $('feedback').textContent = '정답 풍선을 터치하세요!';
  $('game-time').textContent = '⏱ 0.0초';
  resetTargetFlash();
  updateTarget();
  updateHud();
  show('game');
  renderOverlay();
  lastFrame = performance.now();
  frameId = requestAnimationFrame(frame);
}

// 팀전 단계를 끝내고 팀 화면으로 돌아갑니다. 지금까지의 점수를 team.js 로 넘깁니다.
function endTeam() {
  if (!run || !run.team || run.phase === 'finished') return;
  run.phase = 'finished';
  resetTargetFlash();
  cancelAnimationFrame(frameId);
  clearBalloons();
  const { onDone, score, solved } = run;
  run = null;
  $('game-home').textContent = '단계 선택';
  $('game-retry').hidden = false;
  show('team');
  onDone(score, solved);
}
window.pangTeamStart = beginTeam;

function updateTarget() {
  const question = run.questions[run.solved];
  const target = $('target');
  $('mission-label').textContent = question.label;
  target.textContent = question.prompt;
  $('hint-btn').disabled = false;
  // 숫자가 실제로 바뀔 때만 크게 띄웁니다 (같은 숫자가 이어지면 다시 띄우지 않음)
  const changed = run.shownPrompt !== question.prompt;
  run.shownPrompt = question.prompt;
  if (changed && run.phase === 'playing') showTargetFlash();
}

// 터뜨릴 숫자가 바뀔 때 가운데에 크게 잠깐 보여 줍니다
function showTargetFlash() {
  const flash = $('target-flash');
  const question = run.questions[run.solved];
  if (!question) return;
  flash.querySelector('span').textContent = question.label;
  const strong = flash.querySelector('strong');
  strong.textContent = question.prompt;
  // 계산식처럼 긴 문제는 글씨를 작게 해서 화면 안에 모두 보이게 합니다
  strong.classList.toggle('long', question.prompt.length > 4);
  flash.classList.remove('show');
  void flash.offsetWidth;
  flash.classList.add('show');
}

let hintOpen = false;

// 힌트: 0~10 수어 그림을 한 화면에 보여 줍니다 (첫 번째는 무료, 이후 2점 차감, 창이 뜨는 동안 일시정지)
function showHint() {
  if (!run || run.phase !== 'playing' || run.paused) return;
  const question = run.questions[run.solved];
  if (!question) return;
  if (!Number.isInteger(question.answer) || question.answer < 0 || question.answer > 10) return;
  // 첫 번째 힌트는 무료, 두 번째부터는 2점 차감
  if (run.hintsUsed > 0) {
    run.score = Math.max(0, run.score - 2);
    updateHud();
  }
  run.hintsUsed = (run.hintsUsed || 0) + 1;
  hintOpen = true;
  pause(true);
  $('hint-dialog').showModal();
}

$('hint-dialog').addEventListener('close', () => {
  if (!hintOpen) return;
  hintOpen = false;
  if (run && run.phase === 'playing' && run.paused) pause(false, true);
});

// 오답이면 화면이 잠깐 흔들리고 붉게 깜빡입니다
function hitField() {
  const field = $('field');
  field.classList.remove('hit');
  void field.offsetWidth;
  field.classList.add('hit');
  setTimeout(() => field.classList.remove('hit'), 500);
}

// 단계를 깨면 색종이를 떨어뜨립니다
function celebrate() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#ffdc67', '#ff7eb6', '#8fd3ff', '#9ff0c2', '#c3a6ff', '#ffb36b'];
  for (let i = 0; i < 70; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti';
    piece.style.left = (Math.random() * 100) + 'vw';
    piece.style.background = colors[i % colors.length];
    piece.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px');
    piece.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
    piece.style.animationDuration = (1.8 + Math.random() * 1.4) + 's';
    piece.style.animationDelay = (Math.random() * 0.4) + 's';
    document.body.append(piece);
    setTimeout(() => piece.remove(), 3800);
  }
}

function resetTargetFlash() {
  const flash = $('target-flash');
  flash.classList.remove('show');
  flash.querySelector('span').textContent = '';
  flash.querySelector('strong').textContent = '';
}

function updateHud() {
  $('score').textContent = run.score;
  $('answered').textContent = run.solved + ' / ' + GOAL;
  $('game-progress').value = run.solved;
  $('hearts').textContent = '♥'.repeat(run.lives) + '♡'.repeat(MAX_LIVES - run.lives);
  $('hearts').setAttribute('aria-label', run.lives + '개');
}

function clearBalloons() {
  layer.replaceChildren();
  if (run) run.items = [];
}

function spawnBalloon() {
  if (!run.nextNumbers.length) {
    const { answer, targets = [answer] } = run.questions[run.solved];
    const distractors = shuffle(NUMBERS.filter(number => !targets.includes(number))).slice(0, 2);
    run.nextNumbers = shuffle([answer, ...distractors]);
  }
  if (!run.nextEdges.length) run.nextEdges = shuffle(EDGES.slice());

  const number = run.nextNumbers.pop();
  const edge = run.nextEdges.pop();
  const lane = Math.random();
  const finishLane = Math.max(0, Math.min(1, lane + (Math.random() - .5) * .42));
  const [color, shade] = PALETTE[randInt(0, PALETTE.length - 1)];
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'balloon';
  button.setAttribute('aria-label', '수어 풍선 ' + ++run.balloonCount);
  button.style.setProperty('--balloon-color', color);
  button.style.setProperty('--balloon-shade', shade);

  const image = bank[number].cloneNode();
  image.alt = '';
  image.draggable = false;
  button.append(image);
  const item = { number, edge, lane, finishLane, button, age: 0 };
  button.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && event.isPrimary) {
      event.preventDefault();
      pop(item);
    }
  });
  button.addEventListener('click', () => pop(item));
  run.items.push(item);
  layer.append(button);
  run.delay = randInt(520, 990) / 1000;
}

function moveBalloons(elapsed) {
  const seconds = STAGES[run.stage].seconds;
  for (const item of run.items) {
    item.age += elapsed;
    if (item.age >= seconds) item.button.remove();
  }
  run.items = run.items.filter(item => item.age < seconds);
  run.delay -= elapsed;
  if (run.delay <= 0 && run.items.length < MAX_BALLOONS) spawnBalloon();

  const width = layer.clientWidth;
  const height = layer.clientHeight;
  for (const item of run.items) {
    const halfWidth = item.button.offsetWidth / 2;
    const halfHeight = item.button.offsetHeight / 2;
    const fraction = item.age / seconds;
    const lane = item.lane + (item.finishLane - item.lane) * fraction;
    const acrossX = halfWidth + 5 + Math.max(0, width - 2 * halfWidth - 10) * lane;
    const acrossY = halfHeight + 9 + Math.max(0, height - 2 * halfHeight - 18) * lane;
    const alongX = (width + halfWidth) * fraction - halfWidth / 2;
    const alongY = (height + halfHeight) * fraction - halfHeight / 2;
    const horizontal = item.edge === 'left' || item.edge === 'right';
    const x = horizontal ? (item.edge === 'left' ? alongX : width - alongX) : acrossX;
    const y = horizontal ? acrossY : (item.edge === 'top' ? alongY : height - alongY);
    item.button.style.transform = 'translate3d(' + (x - halfWidth) + 'px, ' + (y - halfHeight) + 'px, 0)';
  }
}

function burst(item, correct, label) {
  const effect = document.createElement('span');
  effect.className = correct ? 'pop-effect' : 'pop-effect bad';
  effect.textContent = label;
  const buttonRect = item.button.getBoundingClientRect();
  const fieldRect = layer.getBoundingClientRect();
  effect.style.left = (buttonRect.left - fieldRect.left + buttonRect.width / 2) + 'px';
  effect.style.top = (buttonRect.top - fieldRect.top + buttonRect.height * .4) + 'px';
  $('effects').append(effect);
  setTimeout(() => effect.remove(), 560);
}

function pop(item) {
  if (!run || run.phase !== 'playing' || run.paused || !run.items.includes(item)) return;
  const records = run.team ? null : readStore();
  if (!run.team && getPlayer(records, run.player).challenge?.attemptId !== run.id) {
    returnToHome();
    return;
  }
  const correct = item.number === run.questions[run.solved].answer;
  let points = 0;
  let label = '−1 ♥';
  if (correct) {
    // 빨리 맞힐수록 최대 +10점, 연속 정답이면 배수 적용
    const speed = Math.round(10 * Math.max(0, 1 - item.age / STAGES[run.stage].seconds));
    run.combo++;
    run.bestCombo = Math.max(run.bestCombo, run.combo);
    points = Math.round((10 + speed) * comboMultiplier(run.combo));
    label = pick(PRAISE) + '\n+' + points;
  } else {
    run.combo = 0;
    hitField();
  }
  burst(item, correct, label);
  item.button.remove();
  run.items = run.items.filter(candidate => candidate !== item);
  if (correct) {
    run.score += points;
    run.solved++;
    const multiplier = comboMultiplier(run.combo);
    $('feedback').textContent = multiplier > 1
      ? run.combo + '연속 정답! ×' + multiplier + ' 보너스'
      : '맞았어요! ' + run.solved + ' / ' + GOAL;
    if (run.solved === GOAL) {
      run.score += run.lives * 10;
      finish(true, records);
      return;
    }
    if (run.questions[run.solved].answer !== item.number) {
      clearBalloons();
      run.nextNumbers = [];
      run.delay = .4;
      if (run.stage === 0) $('feedback').textContent = '정답 5개! 이제 새 숫자를 찾아요.';
    } else {
      run.delay = Math.min(run.delay, .38);
    }
    updateTarget();
  } else {
    run.lives--;
    $('feedback').textContent = pick(RETRY) + ' 기회가 하나 줄었어요.';
    if (!run.lives) {
      finish(false, records);
      return;
    }
  }
  updateHud();
  if (!run.team) checkpoint('interrupted', records);
}

function finish(passed, records) {
  if (run.team) return endTeam();
  run.phase = 'finished';
  resetTargetFlash();
  cancelAnimationFrame(frameId);
  updateHud();
  clearBalloons();
  checkpoint(passed ? 'cleared' : 'failed', records);
  const best = getPlayer(records, run.player).bests[run.stage];
  const finalStage = run.stage === STAGES.length - 1;
  $('result-symbol').hidden = !passed;
  $('failure-art').hidden = passed;
  $('result-stage').textContent = stageLabel(run.stage);
  $('result-title').textContent = passed ? (finalStage ? '모든 단계 완료!' : '단계 완료!') : '하트를 모두 썼어요!';
  $('result-detail').textContent = passed
    ? '남은 하트 ' + run.lives + '개 · 보너스 ' + run.lives * 10 + '점'
    : '정답 ' + run.solved + ' / ' + GOAL + '개 · 다시 도전하면 1단계부터 시작해요.';
  $('result-score').textContent = run.score + '점';
  $('result-best').textContent = best + '점';
  $('next').hidden = !passed || finalStage;
  $('retry').hidden = passed && !finalStage;
  show('result');
  if (passed) celebrate();
  if (passed && finalStage) showFinalRank(records);
}

// 5단계까지 클리어하면 총점과 순위를 가운데 팝업으로 보여 줍니다.
async function showFinalRank(records) {
  const bests = getPlayer(records, run.player).bests;
  const total = Object.values(bests).reduce((sum, value) => sum + value, 0);
  $('rank-pop-score').textContent = total + '점';
  $('rank-pop-list').replaceChildren(...STAGES.map((_, index) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    const value = document.createElement('strong');
    name.textContent = stageLabel(index);
    value.textContent = (bests[index] ?? 0) + '점';
    item.append(name, value);
    return item;
  }));
  $('rank-pop-time').textContent = '';
  $('rank-pop-rank').textContent = '순위를 확인하는 중...';
  $('rank-pop').hidden = false;
  if (!ranking.configured) {
    $('rank-pop-rank').textContent = '온라인 순위가 연결되지 않았어요';
    return;
  }
  try {
    await ranking.flush();
    const rows = await ranking.top(200);
    const me = rows.find(row => row.nickname === run.player);
    if (me && me.time_ms != null) $('rank-pop-time').textContent = '총 소요 시간 ' + formatTime(me.time_ms);
    // 점수가 같으면 더 빨리 끝낸 사람이 앞섭니다
    if (!me) $('rank-pop-time').textContent = '온라인 기록을 아직 저장하지 못했어요. 인터넷을 확인한 뒤 다시 열어 주세요.';
    const rank = me
      ? rows.filter(row => row.total > me.total || (row.total === me.total && (row.time_ms ?? Infinity) < (me.time_ms ?? Infinity))).length + 1
      : rows.filter(row => row.total > total).length + 1;
    $('rank-pop-rank').textContent = rank + '등 입니다!';
  } catch {
    $('rank-pop-rank').textContent = '순위를 불러오지 못했어요';
  }
}

function renderOverlay() {
  $('field-overlay').hidden = !run.paused && run.phase !== 'countdown';
  $('overlay-title').textContent = run.paused ? '일시정지' : String(Math.max(1, Math.ceil(run.countdown)));
  $('resume').hidden = !run.paused;
  $('overlay-tip').hidden = run.paused || run.phase !== 'countdown';
  $('pause').textContent = run.paused ? '계속하기' : '일시정지';
  layer.inert = run.paused || run.phase === 'countdown';
}

function frame(now) {
  if (currentScreen !== 'game' || !run || run.phase === 'finished') return;
  const elapsed = Math.max(0, (now - lastFrame) / 1000);
  lastFrame = now;
  if (!run.paused) {
    if (run.phase === 'countdown') {
      run.countdown -= elapsed;
      if (run.countdown <= 0) {
        run.phase = 'playing';
        showTargetFlash();
        moveBalloons(0);
      }
      renderOverlay();
    } else {
      if (run.team && Date.now() >= run.endMs) {
        endTeam();
        return;
      }
      run.playMs += elapsed * 1000;
      $('game-time').textContent = '⏱ ' + (run.playMs / 1000).toFixed(1) + '초';
      moveBalloons(elapsed);
    }
  }
  frameId = requestAnimationFrame(frame);
}

function pause(paused, focusPause = false) {
  if (!run || currentScreen !== 'game') return;
  run.paused = paused;
  lastFrame = performance.now();
  renderOverlay();
  if (focusPause) (paused ? $('resume') : $('pause')).focus({ preventScroll: true });
}

function askToLeave(action) {
  leaveAction = action;
  resumeAfterDialog = !run.paused;
  pause(true);
  $('leave-title').textContent = run.team ? '팀 화면으로 돌아갈까요?' : action === 'home' ? '단계 선택으로 돌아갈까요?' : '이 단계를 다시 시작할까요?';
  $('leave-detail').textContent = run.team ? '지금까지의 점수로 이 단계를 끝내요.' : '현재 단계는 처음부터 시작하고, 남은 하트 ' + run.lives + '개는 이어서 써요.';
  $('leave-confirm').textContent = action === 'home' ? '나가기' : '다시 시작';
  const dialog = $('leave-dialog');
  dialog.returnValue = 'cancel';
  dialog.showModal();
}

function returnToHome() {
  cancelAnimationFrame(frameId);
  clearBalloons();
  run = null;
  show('home');
}

$('leave-dialog').addEventListener('close', event => {
  if (event.currentTarget.returnValue !== 'confirm') {
    if (resumeAfterDialog && !document.hidden) pause(false);
    return;
  }
  if (run && run.team) {
    endTeam();
    return;
  }
  checkpoint('interrupted');
  if (leaveAction === 'retry') {
    begin(run.stage);
    return;
  }
  returnToHome();
});

$('start').addEventListener('click', () => begin(activeStage(getPlayer(readStore()))));
$('next').addEventListener('click', () => begin(run.stage + 1));
$('retry').addEventListener('click', () => begin(0));
$('game-home').addEventListener('click', () => askToLeave('home'));
$('game-retry').addEventListener('click', () => askToLeave('retry'));
$('pause').addEventListener('click', () => pause(!run.paused, true));
$('hint-btn').addEventListener('click', showHint);
$('resume').addEventListener('click', () => pause(false, true));
$('help').addEventListener('click', () => $('help-dialog').showModal());
$('learn-btn').addEventListener('click', () => show('learn'));
$('records-btn').addEventListener('click', () => show('records'));
$('rank-btn').addEventListener('click', () => show('rank'));
$('rank-pop-close').addEventListener('click', () => { $('rank-pop').hidden = true; });

// 설정(톱니바퀴): PIN을 맞춰야 초기화 버튼이 보입니다
let adminPin = '';
$('gear-btn').addEventListener('click', () => {
  adminPin = '';
  $('pin-input').value = '';
  $('pin-error').hidden = true;
  $('pin-form').hidden = false;
  $('settings-panel').hidden = true;
  $('settings-status').textContent = '';
  $('settings-dialog').showModal();
  $('pin-input').focus();
});
$('pin-form').addEventListener('submit', async event => {
  event.preventDefault();
  const pin = $('pin-input').value.trim();
  try {
    const ok = await ranking.checkPin(pin);
    if (!ok) {
      $('pin-error').textContent = 'PIN이 맞지 않아요.';
      $('pin-error').hidden = false;
      return;
    }
    adminPin = pin;
    $('pin-form').hidden = true;
    $('settings-panel').hidden = false;
  } catch {
    $('pin-error').textContent = '확인하지 못했어요. 인터넷을 확인해 주세요.';
    $('pin-error').hidden = false;
  }
});
$('settings-reset').addEventListener('click', async () => {
  if (!confirm('모든 순위 기록을 지울까요? 되돌릴 수 없습니다.')) return;
  try {
    const ok = await ranking.reset(adminPin);
    $('settings-status').textContent = ok ? '순위 기록을 모두 지웠어요.' : 'PIN이 맞지 않아요. 다시 입력해 주세요.';
    if (ok) renderRanking();
  } catch (error) {
    // 오류 내용을 함께 보여 줘서 원인을 확인할 수 있게 합니다
    $('settings-status').textContent = '초기화하지 못했어요. 인터넷을 확인해 주세요. (' + error.message + ')';
  }
});
$('rank-pop-ranking').addEventListener('click', () => { $('rank-pop').hidden = true; show('rank'); });
$('rank-pop-records-btn').addEventListener('click', () => { $('rank-pop').hidden = true; show('records'); });
$('profile-btn').addEventListener('click', () => openProfiles());
$('cancel-profile').addEventListener('click', () => $('profile-dialog').close());
$('nickname').addEventListener('input', event => event.target.setCustomValidity(''));
$('phone').addEventListener('input', event => event.target.setCustomValidity(''));
$('profile-form').addEventListener('submit', event => {
  event.preventDefault();
  const phone = $('phone').value.trim();
  if (phone && !validPhone(phone)) {
    $('phone').setCustomValidity('휴대전화 번호를 정확히 입력해 주세요. 예: 010-1234-5678 (비워 두어도 돼요)');
    $('phone').reportValidity();
    return;
  }
  switchPlayer($('nickname').value, phone);
});
for (const button of document.querySelectorAll('[data-home]')) {
  button.addEventListener('click', () => show('home'));
}
for (const button of document.querySelectorAll('[data-records]')) {
  button.addEventListener('click', () => show('records'));
}

for (const number of NUMBERS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'learn-card';
  const image = bank[number].cloneNode();
  image.alt = '';
  button.append(image, document.createTextNode(String(number)));
  button.addEventListener('click', () => {
    $('sign-title').textContent = '숫자 ' + number;
    $('large-sign').src = image.src;
    $('large-sign').alt = '숫자 ' + number + '의 한국수어 이미지';
    $('sign-dialog').showModal();
  });
  $('learn-grid').append(button);
}

// 힌트 창에 0~10 수어 그림을 모두 채웁니다
for (const number of NUMBERS) {
  const card = document.createElement('div');
  card.className = 'learn-card';
  const image = bank[number].cloneNode();
  image.alt = '';
  card.append(image, document.createTextNode(String(number)));
  $('hint-all').append(card);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && currentScreen === 'game') pause(true);
});
window.addEventListener('storage', event => {
  if (event.key !== STORE) return;
  if (currentScreen === 'home' || currentScreen === 'records') show(currentScreen, false);
  if (currentScreen === 'game' && getPlayer(readStore(), run.player).challenge?.attemptId !== run.id) returnToHome();
});

ranking.flush();

show('home', false);
