/* MOMENT 다국어 문자열 (한국어 / English) */
(function (g) {
  'use strict';
  const STR = {
    ko: {
      'tab.clock': '시계', 'tab.alarm': '알람', 'tab.timer': '타이머', 'tab.stopwatch': '스톱워치', 'tab.settings': '설정',
      'a11y.idle': '클릭하거나 아무 키나 누르면 메뉴가 열립니다', 'a11y.sleep': '검은 화면으로', 'a11y.toggle': '알람 켜기/끄기', 'a11y.delete': '삭제', 'a11y.preview': '미리 듣기',
      'alarm.labelPh': '이름 (선택)', 'alarm.onceHint': '요일 미선택 = 1회 알람', 'alarm.add': '알람 추가', 'alarm.save': '저장', 'alarm.cancel': '취소',
      'alarm.sound': '알람음', 'alarm.ramp': '점점 크게', 'ramp.0': '끄기', 'ramp.30': '30초', 'ramp.60': '60초',
      'alarm.empty': '등록된 알람이 없습니다.', 'alarm.default': '알람', 'alarm.once': '1회', 'alarm.daily': '매일', 'alarm.weekdays': '평일', 'alarm.weekend': '주말',
      'alarm.editing': '알람 수정 중', 'alarm.tapToEdit': '눌러서 수정',
      'until.min': '{n}분 후', 'until.h': '{h}시간 후', 'until.hm': '{h}시간 {m}분 후',
      'toast.willRing': '{t} 울립니다', 'toast.edited': '알람을 수정했습니다', 'toast.enterTime': '시간을 입력하세요',
      'toast.skipped': '앱이 꺼져 있는 동안 지나간 알람 {n}개가 있었습니다', 'toast.snoozed': '{n}분 후 다시 울립니다', 'toast.deleted': '알람을 삭제했습니다', 'toast.undo': '실행 취소',
      'timer.h': '시', 'timer.m': '분', 'timer.s': '초', 'timer.min': '{n}분',
      'btn.start': '시작', 'btn.pause': '일시정지', 'btn.resume': '계속', 'btn.reset': '초기화', 'btn.stop': '정지', 'btn.lap': '랩',
      'sw.lap': '랩 {n}',
      'ring.alarm': '알람', 'ring.timer': '타이머', 'ring.missed': '놓친 알람', 'ring.snoozeBtn': '{n}분 후 다시', 'ring.stop': '정지',
      'ring.late': '{n}분 늦게 확인됨', 'ring.again': '다시 알림', 'ring.timeUp': '시간 종료', 'ring.timerSub': '{d} 타이머',
      'ring.clickForSound': '브라우저가 소리를 막았습니다 — 화면을 클릭하면 소리가 납니다',
      'set.idle': '검은 화면 복귀 (무조작)', 'set.sec': '{n}초', 'set.minute': '1분', 'set.never': '사용 안 함',
      'set.wake': '화면 유지 (Wake Lock)', 'set.idleClock': '대기 화면에 흐린 시계 표시', 'set.idleClockHint': '번인 방지를 위해 1분마다 위치 이동',
      'set.volume': '음량', 'set.snooze': '다시 알림 간격', 'set.timerSound': '타이머 알림음', 'set.lang': '언어', 'lang.auto': '자동',
      'set.ringStyle': '울림 화면', 'set.ringStyleHint': '깜빡임은 초당 1회 (광과민성 기준 이하)', 'ringStyle.flash': '흰색 깜빡임', 'ringStyle.steady': '계속 흰색', 'ringStyle.dark': '어두운 화면',
      'btn.preview': '미리 보기', 'ring.preview': '미리 보기 · 정지를 누르면 닫힙니다',
      'set.notif': '알림 권한', 'btn.request': '허용 요청', 'set.test': '소리 테스트', 'btn.play': '재생', 'set.fs': '전체 화면', 'btn.toggle': '전환',
      'set.sound': '소리 상태', 'sound.ready': '준비됨', 'sound.blocked': '아직 차단됨 (화면 클릭 시 해제)', 'sound.unsupported': '지원하지 않음',
      'set.ext': '알람 도우미 (확장 프로그램)', 'ext.on': '연결됨 · v{v} · 앱을 닫아도 알람이 울립니다', 'ext.off': '미설치 · 앱이 닫혀 있으면 알람이 울리지 않습니다',
      'set.keepAwake': '알람 대기 중 절전 방지', 'set.keepAwakeHint': '예약된 알람이 있으면 크롬북이 잠들지 않게 유지 (도우미 필요)',
      'set.raise': '울릴 때 MOMENT 창을 앞으로 (전체 화면)', 'set.raiseHint': '다른 창 뒤에 있으면 꺼내고, 닫혀 있으면 새 창으로 엽니다 (도우미 필요)',
      'wake.active': '활성', 'wake.waiting': '요청 대기 (화면 클릭 시 재시도)', 'wake.off': '꺼짐', 'wake.unsupported': '지원하지 않음',
      'badge.on': '화면 유지 중', 'badge.wait': '화면 유지 대기', 'badge.ext': '도우미',
      'notif.granted': '허용됨', 'notif.denied': '차단됨 (브라우저 설정에서 변경)', 'notif.default': '미설정', 'notif.unsupported': '지원하지 않음',
      'keys.title': '키보드 단축키',
      'keys.list': '아무 키: 메뉴 열기|Esc: 검은 화면|1–5: 탭 이동|Space: 타이머·스톱워치 시작/정지|L: 랩|R: 초기화|울릴 때 Enter/Esc: 정지 · S: 다시 알림',
      'notice.title': '크롬북에서 확실하게 울리려면',
      'notice.list': '알람 도우미 확장 프로그램을 설치하세요 (README 참고)|"덮개를 닫으면 절전 모드" 설정을 끄거나 덮개를 열어 두세요|크롬북 볼륨이 음소거가 아닌지 확인하세요',
    },
    en: {
      'tab.clock': 'Clock', 'tab.alarm': 'Alarm', 'tab.timer': 'Timer', 'tab.stopwatch': 'Stopwatch', 'tab.settings': 'Settings',
      'a11y.idle': 'Click or press any key to open the menu', 'a11y.sleep': 'Back to black screen', 'a11y.toggle': 'Toggle alarm', 'a11y.delete': 'Delete', 'a11y.preview': 'Preview',
      'alarm.labelPh': 'Label (optional)', 'alarm.onceHint': 'No days = one-time alarm', 'alarm.add': 'Add alarm', 'alarm.save': 'Save', 'alarm.cancel': 'Cancel',
      'alarm.sound': 'Sound', 'alarm.ramp': 'Gradual volume', 'ramp.0': 'Off', 'ramp.30': '30 s', 'ramp.60': '60 s',
      'alarm.empty': 'No alarms yet.', 'alarm.default': 'Alarm', 'alarm.once': 'Once', 'alarm.daily': 'Every day', 'alarm.weekdays': 'Weekdays', 'alarm.weekend': 'Weekends',
      'alarm.editing': 'Editing alarm', 'alarm.tapToEdit': 'Click to edit',
      'until.min': 'in {n} min', 'until.h': 'in {h} h', 'until.hm': 'in {h} h {m} min',
      'toast.willRing': 'Rings {t}', 'toast.edited': 'Alarm updated', 'toast.enterTime': 'Enter a duration',
      'toast.skipped': '{n} alarm(s) passed while the app was closed', 'toast.snoozed': 'Snoozed for {n} min', 'toast.deleted': 'Alarm deleted', 'toast.undo': 'Undo',
      'timer.h': 'h', 'timer.m': 'm', 'timer.s': 's', 'timer.min': '{n} min',
      'btn.start': 'Start', 'btn.pause': 'Pause', 'btn.resume': 'Resume', 'btn.reset': 'Reset', 'btn.stop': 'Stop', 'btn.lap': 'Lap',
      'sw.lap': 'Lap {n}',
      'ring.alarm': 'ALARM', 'ring.timer': 'TIMER', 'ring.missed': 'MISSED ALARM', 'ring.snoozeBtn': 'Snooze {n} min', 'ring.stop': 'Stop',
      'ring.late': 'noticed {n} min late', 'ring.again': 'Snoozed', 'ring.timeUp': "Time's up", 'ring.timerSub': '{d} timer',
      'ring.clickForSound': 'The browser blocked sound — click anywhere to play it',
      'set.idle': 'Return to black (idle)', 'set.sec': '{n} s', 'set.minute': '1 min', 'set.never': 'Never',
      'set.wake': 'Keep screen on (Wake Lock)', 'set.idleClock': 'Dim clock on black screen', 'set.idleClockHint': 'Moves every minute to prevent burn-in',
      'set.volume': 'Volume', 'set.snooze': 'Snooze length', 'set.timerSound': 'Timer sound', 'set.lang': 'Language', 'lang.auto': 'Auto',
      'set.ringStyle': 'Ringing screen', 'set.ringStyleHint': 'Flashes once per second (below photosensitivity limits)', 'ringStyle.flash': 'Flashing white', 'ringStyle.steady': 'Solid white', 'ringStyle.dark': 'Dark',
      'btn.preview': 'Preview', 'ring.preview': 'Preview · press Stop to close',
      'set.notif': 'Notifications', 'btn.request': 'Request', 'set.test': 'Sound test', 'btn.play': 'Play', 'set.fs': 'Full screen', 'btn.toggle': 'Toggle',
      'set.sound': 'Sound status', 'sound.ready': 'Ready', 'sound.blocked': 'Blocked (click to unlock)', 'sound.unsupported': 'Unsupported',
      'set.ext': 'Alarm helper (extension)', 'ext.on': 'Connected · v{v} · alarms ring even when the app is closed', 'ext.off': 'Not installed · alarms will not ring while the app is closed',
      'set.keepAwake': 'Prevent sleep while alarms are set', 'set.keepAwakeHint': 'Keeps the Chromebook awake while an alarm is scheduled (needs helper)',
      'set.raise': 'Bring MOMENT to front when ringing (full screen)', 'set.raiseHint': 'Raises the window if hidden, or opens a new one if closed (needs helper)',
      'wake.active': 'Active', 'wake.waiting': 'Pending (retries on click)', 'wake.off': 'Off', 'wake.unsupported': 'Unsupported',
      'badge.on': 'Screen on', 'badge.wait': 'Screen-on pending', 'badge.ext': 'Helper',
      'notif.granted': 'Allowed', 'notif.denied': 'Blocked (change in browser settings)', 'notif.default': 'Not set', 'notif.unsupported': 'Unsupported',
      'keys.title': 'Keyboard shortcuts',
      'keys.list': 'Any key: open menu|Esc: black screen|1–5: switch tab|Space: start/stop timer or stopwatch|L: lap|R: reset|While ringing Enter/Esc: stop · S: snooze',
      'notice.title': 'For reliable alarms on a Chromebook',
      'notice.list': 'Install the alarm helper extension (see README)|Turn off "Sleep when cover is closed", or keep the lid open|Make sure the Chromebook is not muted',
    },
  };
  const DAYS = { ko: ['일', '월', '화', '수', '목', '금', '토'], en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] };

  let lang = 'ko';
  function resolve(pref) { return pref === 'ko' || pref === 'en' ? pref : (navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en'; }
  function setLang(pref) { lang = resolve(pref); document.documentElement.lang = lang; return lang; }
  function t(key, vars) {
    let s = (STR[lang] && STR[lang][key]) ?? STR.ko[key] ?? key;
    if (vars) for (const k in vars) s = s.split(`{${k}}`).join(vars[k]);
    return s;
  }
  function apply(root = document) {
    root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    root.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    root.querySelectorAll('[data-i18n-list]').forEach((el) => {
      el.textContent = '';
      t(el.dataset.i18nList).split('|').forEach((x) => { const li = document.createElement('li'); li.textContent = x; el.append(li); });
    });
  }
  g.I18N = { t, apply, setLang, get lang() { return lang; }, days: () => DAYS[lang] };
})(window);
