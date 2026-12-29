// The door of the game.
//   In the browser           → only shows how to add it to the home screen
//   From the home screen     → name and Gmail → wait for approval → unlock the game
// The game itself is in an encrypted file. The key comes from the server, only after approval.
(() => {
  if (location.protocol === 'http:' && location.hostname !== 'localhost') {       // the lock only works on the secure address
    location.replace(location.href.replace('http:', 'https:'));
    return;
  }
  const { server, game } = window.GATE;
  const SAVE = 'hardo-line-member';
  const ASK_EVERY = 20000;                             // while waiting, in milliseconds
  const el = (id) => document.getElementById(id);

  let member = {};                                     // device, sent, key
  try { member = JSON.parse(localStorage.getItem(SAVE)) || {}; } catch (e) { /* start fresh */ }
  if (!member.device) {
    member.device = 'd' + [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');
  }
  const save = () => { try { localStorage.setItem(SAVE, JSON.stringify(member)); } catch (e) { /* kept until it is closed */ } };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  function show(id) {
    for (const part of ['install', 'join', 'message']) el(part).hidden = part !== id;
  }

  function say(title, text, { busy = false, retry = false } = {}) {
    el('messageTitle').textContent = title;
    el('messageText').textContent = text;
    el('spinner').hidden = !busy;
    el('retryBtn').hidden = !retry;
    show('message');
  }

  // ---------- in the browser ----------

  function showInstall() {
    const ua = navigator.userAgent;
    const iphone = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const android = /Android/.test(ua);
    const insideApp = /Instagram|FBAN|FBAV|Telegram|; wv\)/.test(ua) || (iphone && !/Safari\//.test(ua));
    el('iphone').hidden = !iphone;
    el('android').hidden = !android;
    el('computer').hidden = iphone || android;
    el('inApp').hidden = !insideApp;
    el('browserName').textContent = iphone ? 'Safari' : 'Chrome';
    el('copyBtn').hidden = !insideApp && (iphone || android);
    show('install');

    el('copyBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        el('copyBtn').textContent = 'کپی شد!';
      } catch (e) {
        prompt('این لینک رو کپی کن:', location.href);
      }
    });

    // Chrome on Android can add it with one tap
    let offer = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      offer = e;
      el('installBtn').hidden = false;
    });
    el('installBtn').addEventListener('click', () => { offer.prompt(); el('installBtn').hidden = true; });
    window.addEventListener('appinstalled', () => {
      for (const id of ['iphone', 'android', 'computer', 'installBtn', 'copyBtn', 'inApp']) el(id).hidden = true;
      el('installed').hidden = false;
    });
  }

  // ---------- the server ----------

  // Answers { state: 'new' | 'waiting' | 'yes' | 'no' | 'busy' | 'bad', key }. Throws when there is no internet.
  async function ask(action, more = {}) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 20000);
    try {
      const reply = await fetch(server, { method: 'POST', body: JSON.stringify({ action, device: member.device, ...more }), signal: stop.signal });
      return await reply.json();
    } finally {
      clearTimeout(timer);
    }
  }

  let timer = 0;
  function react(answer) {
    clearTimeout(timer);
    if (answer.state === 'yes') {
      member.key = answer.key;
      member.sent = true;
      save();
      return openGame();
    }
    delete member.key;
    member.sent = answer.state === 'waiting' || answer.state === 'no';
    save();
    if (answer.state === 'waiting') {
      say('درخواستت رسید!', 'وقتی محمد قبولت کنه، همین‌جا باز می‌شه. می‌تونی ببندی و بعداً برگردی.', { busy: true });
      timer = setTimeout(check, ASK_EVERY);
    } else if (answer.state === 'no') {
      say('این دفعه نشد', 'محمد درخواستت رو قبول نکرد. اگه فکر می‌کنی اشتباه شده، به خودش پیام بده.');
    } else {
      show('join');
    }
  }

  async function check() {
    clearTimeout(timer);
    try {
      react(await ask('check'));
    } catch (e) {
      say('وصل نشد', 'اینترنتت رو چک کن و دوباره امتحان کن.', { retry: true });
    }
  }

  el('join').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = el('name').value.trim(), gmail = el('gmail').value.trim().toLowerCase();
    if (name.length < 2) { el('joinError').textContent = 'اسمت رو بنویس.'; return el('name').focus(); }
    if (!/^[a-z0-9.+_-]+@gmail\.com$/.test(gmail)) { el('joinError').textContent = 'جیمیلت رو کامل بنویس، مثل name@gmail.com'; return el('gmail').focus(); }
    el('joinError').textContent = '';
    el('joinBtn').disabled = true;
    try {
      const answer = await ask('join', { name, gmail });
      if (answer.state === 'busy') el('joinError').textContent = 'امروز خیلی شلوغه. فردا دوباره امتحان کن.';
      else if (answer.state === 'bad') el('joinError').textContent = 'اسم یا جیمیلت درست نیست.';
      else react(answer);
    } catch (err) {
      el('joinError').textContent = 'وصل نشد. اینترنتت رو چک کن و دوباره بفرست.';
    }
    el('joinBtn').disabled = false;
  });

  // ---------- the game ----------

  let opening = false;
  async function openGame() {
    if (opening) return;
    opening = true;
    say('یه لحظه...', 'داره آماده می‌شه.', { busy: true });
    let locked;
    try {
      const reply = await fetch(game);
      if (!reply.ok) throw new Error('no game file');
      locked = await reply.arrayBuffer();
      member.game = game;
    } catch (e) {                                      // the new version did not arrive: play the one on the phone
      const old = member.game && 'caches' in window && await caches.match(member.game).catch(() => null);
      if (!old) {
        opening = false;
        return say('وصل نشد', 'اینترنتت رو چک کن و دوباره امتحان کن.', { retry: true });
      }
      locked = await old.arrayBuffer();
    }
    let page;
    try {
      const bytes = Uint8Array.from(atob(member.key), (ch) => ch.charCodeAt(0));
      const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt']);
      const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: locked.slice(0, 12) }, key, locked.slice(12));
      page = new TextDecoder().decode(open);
    } catch (e) {                                      // an old key: ask for the new one next time
      opening = false;
      delete member.key;
      save();
      return say('باز نشد', 'یه بار دیگه امتحان کن.', { retry: true });
    }
    member.server = server;                            // the game sends the play time there
    save();
    document.open();                                   // this page becomes the game
    document.write(page);
    document.close();
  }

  // A player who was accepted before can also play without internet.
  // With internet, the server is asked first, so a player who was removed cannot come in.
  async function comeBack() {
    say('یه لحظه...', 'داره آماده می‌شه.', { busy: true });
    const answer = await Promise.race([
      ask('check').catch(() => null),
      new Promise((done) => setTimeout(done, 6000, null)),
    ]);
    if (answer && ['yes', 'no', 'waiting', 'new'].includes(answer.state)) react(answer);
    else openGame();
  }

  const start = () => (member.key ? comeBack() : member.sent ? check() : show('join'));
  el('retryBtn').addEventListener('click', start);

  const fromHome = navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
    || new URLSearchParams(location.search).has('home');     // the home screen icon opens ./?home
  if (!fromHome) showInstall();
  else if (!server) say('هنوز باز نشده', 'یه کم دیگه دوباره سر بزن.');
  else start();
})();
