'use strict';

const promptVoice = (() => {
  const names = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구', '십'];
  const operators = { '+': '더하기', '−': '빼기' };
  const setting = 'sign_pang_voice_enabled';
  const synth = window.speechSynthesis;
  const available = Boolean(synth && window.SpeechSynthesisUtterance);
  let enabled = true;
  let active = null;
  let pauseTimer = 0;

  try {
    enabled = localStorage.getItem(setting) !== 'off';
  } catch {}

  function stop() {
    clearTimeout(pauseTimer);
    if (!active) return;
    active = null;
    synth.cancel();
  }

  function setEnabled(value) {
    enabled = value;
    if (!enabled) stop();
    try {
      localStorage.setItem(setting, enabled ? 'on' : 'off');
    } catch {}
  }

  function segmentsFor(prompt) {
    if (prompt.includes('→')) {
      const [first, second] = prompt.match(/\d+/g);
      return [names[Number(first)], names[Number(second)], '다음은?'];
    }
    return prompt.split(',').map(segment => {
      const tokens = segment.match(/\d+|[+−]/g) ?? [];
      return tokens.map(token => operators[token] ?? names[Number(token)]).join(' ');
    }).filter(Boolean);
  }

  function play(prompt, replay = false) {
    stop();
    if (!available || (!enabled && !replay)) return;
    const segments = segmentsFor(prompt);
    if (!segments.length) return;
    const koreanVoice = synth.getVoices().find(voice => /^ko(?:-|$)/i.test(voice.lang));

    function say(index) {
      const utterance = new SpeechSynthesisUtterance(segments[index]);
      utterance.lang = 'ko-KR';
      utterance.rate = 1;
      utterance.pitch = 1.7; // 높은 음으로 아이 목소리에 가깝게
      if (koreanVoice) utterance.voice = koreanVoice;
      utterance.onend = () => {
        if (active !== utterance) return;
        active = null;
        if (index + 1 < segments.length) pauseTimer = setTimeout(() => say(index + 1), 500);
      };
      utterance.onerror = () => {
        if (active === utterance) active = null;
      };
      active = utterance;
      synth.speak(utterance);
    }

    say(0);
  }

  return { get enabled() { return enabled; }, available, setEnabled, play, stop };
})();
