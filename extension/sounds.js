/* MOMENT 알람음 라이브러리 — WebAudio 합성 (음원 파일 0개, 오프라인 동작)
 * PWA(app.js)와 확장 프로그램(offscreen.js)이 같은 파일을 사용한다.
 * extension/sounds.js 는 이 파일의 사본이다. 수정 시 둘 다 같게 유지할 것.
 */
(function (g) {
  'use strict';

  // 기본 음 하나: 발음(attack) → 유지(hold) → 지수 감쇠
  function tone(c, out, t, f, dur, o = {}) {
    const { type = 'sine', vol = 0.3, attack = 0.005, hold = 0, to = 0, sweep = 0 } = o;
    const osc = c.createOscillator(), gn = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + (sweep || dur));
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.linearRampToValueAtTime(vol, t + attack);
    if (hold) gn.gain.setValueAtTime(vol, t + attack + hold);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gn).connect(out);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  const N = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI 번호 → Hz

  const SOUNDS = {
    beep: {
      ko: '클래식 비프', en: 'Classic beep', period: 1.3,
      play(c, out, t) { for (let i = 0; i < 4; i++) tone(c, out, t + i * 0.18, i % 2 ? 1046 : 880, 0.14, { type: 'square', vol: 0.16, attack: 0.008, hold: 0.1 }); },
    },
    digital: {
      ko: '디지털 시계', en: 'Digital watch', period: 1.0,
      play(c, out, t) { [0, 0.11, 0.3, 0.41].forEach((d) => tone(c, out, t + d, 2093, 0.08, { type: 'square', vol: 0.1, hold: 0.06 })); },
    },
    chime: {
      ko: '차임', en: 'Chime', period: 2.6,
      play(c, out, t) {
        [76, 72, 74, 67].forEach((n, i) => {
          tone(c, out, t + i * 0.45, N(n), 1.4, { vol: 0.32 });
          tone(c, out, t + i * 0.45, N(n) * 2, 0.8, { vol: 0.06 });
        });
      },
    },
    bell: {
      ko: '종소리', en: 'Bell', period: 3.0,
      play(c, out, t) {
        const f = 392;
        [[0.5, 0.12], [1, 0.3], [1.19, 0.12], [1.56, 0.1], [2, 0.12], [2.74, 0.06], [3.76, 0.04]]
          .forEach(([r, v]) => tone(c, out, t, f * r, 2.8 / Math.sqrt(r), { vol: v, attack: 0.003 }));
      },
    },
    marimba: {
      ko: '마림바', en: 'Marimba', period: 2.2,
      play(c, out, t) {
        [72, 76, 79, 76, 84, 79].forEach((n, i) => {
          tone(c, out, t + i * 0.18, N(n), 0.4, { vol: 0.35, attack: 0.002 });
          tone(c, out, t + i * 0.18, N(n) * 4, 0.08, { vol: 0.05, attack: 0.001 });
        });
      },
    },
    musicbox: {
      ko: '오르골', en: 'Music box', period: 3.6,
      play(c, out, t) {
        [88, 83, 79, 83, 88, 90, 88, 83].forEach((n, i) => {
          tone(c, out, t + i * 0.3, N(n), 1.0, { type: 'triangle', vol: 0.18, attack: 0.002 });
          tone(c, out, t + i * 0.3, N(n) * 2, 0.4, { vol: 0.04, attack: 0.002 });
        });
      },
    },
    pulse: {
      ko: '부드러운 파동', en: 'Soft pulse', period: 2.0,
      play(c, out, t) {
        tone(c, out, t, 523, 1.3, { vol: 0.3, attack: 0.35, hold: 0.25 });
        tone(c, out, t, 784, 1.3, { vol: 0.12, attack: 0.4, hold: 0.2 });
      },
    },
    rise: {
      ko: '상승음', en: 'Rising', period: 1.4,
      play(c, out, t) { [0, 0.6].forEach((d) => tone(c, out, t + d, 400, 0.55, { type: 'triangle', vol: 0.28, to: 1300, sweep: 0.5, hold: 0.4 })); },
    },
    birds: {
      ko: '새소리', en: 'Birds', period: 2.4,
      play(c, out, t) {
        [0, 0.09, 0.18, 0.5, 0.58, 1.1, 1.17, 1.24, 1.31].forEach((d, i) =>
          tone(c, out, t + d, 2800 + (i % 3) * 300, 0.07, { vol: 0.14, to: 4400 + (i % 2) * 500, sweep: 0.05 }));
      },
    },
    urgent: {
      ko: '긴급', en: 'Urgent', period: 1.2,
      play(c, out, t) { for (let i = 0; i < 4; i++) tone(c, out, t + i * 0.28, i % 2 ? 770 : 960, 0.26, { type: 'sawtooth', vol: 0.09, attack: 0.01, hold: 0.2 }); },
    },
  };

  /* 반복 재생기: 미리 1.5초씩 예약(look-ahead)해서 타이머가 늦어져도 끊기지 않음 */
  class Player {
    constructor(ctx) { this.ctx = ctx; this.master = null; this.timer = null; }
    get playing() { return !!this.timer; }
    start(id, volume = 0.8, rampSec = 0) {
      this.stop();
      const c = this.ctx, s = SOUNDS[id] || SOUNDS.beep, now = c.currentTime;
      const m = c.createGain(); m.connect(c.destination);
      if (rampSec > 0) { m.gain.setValueAtTime(volume * 0.05, now); m.gain.linearRampToValueAtTime(volume, now + rampSec); }
      else m.gain.setValueAtTime(volume, now);
      this.master = m;
      let next = now + 0.05;
      const sched = () => { while (next < c.currentTime + 1.5) { s.play(c, m, next); next += s.period; } };
      sched(); this.timer = setInterval(sched, 400);
    }
    stop() {
      clearInterval(this.timer); this.timer = null;
      const m = this.master; if (!m) return;
      this.master = null;
      try { const t = this.ctx.currentTime; m.gain.cancelScheduledValues(t); m.gain.setValueAtTime(m.gain.value, t); m.gain.linearRampToValueAtTime(0, t + 0.05); } catch {}
      setTimeout(() => { try { m.disconnect(); } catch {} }, 200);
    }
  }

  g.MomentSounds = { SOUNDS, Player, ids: Object.keys(SOUNDS) };
})(typeof self !== 'undefined' ? self : window);
