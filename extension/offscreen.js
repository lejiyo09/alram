/* 오프스크린 문서: 서비스 워커는 소리를 낼 수 없어서 여기서 재생한다 */
'use strict';
const ctx = new AudioContext();
const player = new MomentSounds.Player(ctx);
chrome.runtime.onMessage.addListener((m) => {
  if (m.target !== 'offscreen') return;
  if (m.type === 'play') { ctx.resume().finally(() => player.start(m.sound, m.volume, m.ramp)); }
  else if (m.type === 'stop') player.stop();
});
