/* PadhAI Mimi Voice Controller
 * Shared browser-TTS controller for Mimi Chat, SmartLearn and the standalone classroom.
 * This improves delivery/prosody only; it does not synthesize a new neural voice.
 * No model downloads, API calls, storage writes or billing.
 */
(() => {
  'use strict';
  if (window.PadhAIMimiVoice) return;

  const EMOTION = {
    calm:        { rate: 0.91, pitch: 1.00, gap: 260 },
    happy:       { rate: 0.98, pitch: 1.08, gap: 170 },
    curious:     { rate: 0.94, pitch: 1.10, gap: 230 },
    excited:     { rate: 1.04, pitch: 1.13, gap: 130 },
    sad:         { rate: 0.88, pitch: 0.97, gap: 300 },
    encouraging: { rate: 0.95, pitch: 1.06, gap: 220 },
    neutral:     { rate: 0.94, pitch: 1.03, gap: 210 }
  };
  let runId = 0;
  let activeUtterance = null;
  let selectedVoice = null;

  function languageTag(lang) {
    return /^hi/i.test(String(lang || '')) ? 'hi-IN' : 'en-IN';
  }
  function chooseVoice(lang) {
    if (!('speechSynthesis' in window)) return null;
    const tag = languageTag(lang);
    const voices = speechSynthesis.getVoices() || [];
    const prefix = tag.slice(0, 2).toLowerCase();
    const pool = voices.filter(v => String(v.lang || '').toLowerCase().startsWith(prefix));
    if (!pool.length) return null;
    const score = v => {
      const n = String(v.name || '').toLowerCase();
      let s = 0;
      if (/female|woman|girl|sara|samantha|zira|heera|kalpana|priya|aditi|neerja|google.*(hindi|india)|natural|neural|enhanced/.test(n)) s += 5;
      if (/male|man|boy/.test(n)) s -= 3;
      if (String(v.lang || '').toLowerCase() === tag.toLowerCase()) s += 2;
      if (v.localService) s += 0.5;
      if (v.default) s += 0.2;
      return s;
    };
    return [...pool].sort((a, b) => score(b) - score(a))[0] || null;
  }
  function cleanText(value) {
    return String(value || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[*#_`~>]+/g, '')
      .replace(/\$\$?/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function splitSentences(text) {
    return (text.match(/[^.!?\u0964]+[.!?\u0964]*/g) || [text]).map(s => s.trim()).filter(Boolean);
  }
  function stop() {
    runId++;
    if (gapTimer) window.clearTimeout(gapTimer);
    gapTimer = 0;
    activeUtterance = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
  function inferEmotion(text, hint) {
    if (EMOTION[hint]) return hint;
    const value = String(text || '').toLowerCase();
    if (/\\b(wow|amazing|brilliant|shabash|excellent|great|वाह|शाबाश|बहुत बढ़िया)\\b/.test(value) || /!{1,}/.test(value)) return 'encouraging';
    if (/\\?$|\\b(why|how|what|wonder|सोचो|क्यों|कैसे|क्या)\\b/.test(value)) return 'curious';
    if (/\\b(calm|slowly|ध्यान से|आराम से|धीरे)\\b/.test(value)) return 'calm';
    return 'neutral';
  }
  function speak(text, options = {}) {
    if (!('speechSynthesis' in window)) {
      options.onEnd?.();
      return false;
    }
    stop();
    const id = runId;
    const content = cleanText(text);
    if (!content) { options.onEnd?.(); return false; }
    const lang = languageTag(options.lang);
    const emotion = inferEmotion(content, options.emotion);
    const style = EMOTION[emotion] || EMOTION.neutral;
    selectedVoice = chooseVoice(lang);
    const parts = splitSentences(content);
    let index = 0;
    let gapTimer = 0;
    options.onStart?.();
    const finish = () => {
      if (id !== runId) return;
      activeUtterance = null;
      options.onEnd?.();
    };
    const next = () => {
      if (id !== runId) return;
      if (index >= parts.length) { finish(); return; }
      const utterance = new SpeechSynthesisUtterance(parts[index++]);
      utterance.lang = lang;
      if (selectedVoice) utterance.voice = selectedVoice;
      utterance.rate = Math.max(0.75, Math.min(1.2, style.rate * (Number(options.speed) || 1)));
      utterance.pitch = style.pitch;
      utterance.onend = () => {
        if (id !== runId) return;
        gapTimer = window.setTimeout(next, style.gap);
      };
      utterance.onerror = event => {
        if (id !== runId) return;
        if (event.error === 'interrupted' || event.error === 'canceled') return;
        gapTimer = window.setTimeout(next, 0);
      };
      activeUtterance = utterance;
      speechSynthesis.speak(utterance);
    };
    next();
    return true;
  }
  window.PadhAIMimiVoice = Object.freeze({
    speak,
    stop,
    getVoices: () => ('speechSynthesis' in window ? speechSynthesis.getVoices() : []),
    chooseVoice,
    inferEmotion,
    supported: () => 'speechSynthesis' in window
  });
  if ('speechSynthesis' in window) {
    speechSynthesis.onvoiceschanged = () => { selectedVoice = null; };
  }
})();