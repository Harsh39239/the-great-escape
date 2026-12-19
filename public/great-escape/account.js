'use strict';
// Simple accounts stored in Supabase: sign in to keep your progress online (any browser, any device),
// or play as a guest (progress stays in this browser). Works on static hosting such as Vercel: no game server needed.
// Passwords are hashed with bcrypt inside the database and never stored in the browser.
async function db(fn, args) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(`${SUPABASE.url}/rest/v1/rpc/${fn}`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE.key, Authorization: `Bearer ${SUPABASE.key}` },
      body: JSON.stringify(args),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error((j && j.message) || 'Server error');
    return j;
  } finally { clearTimeout(t); }
}
const GUEST_KEY = 'great-escape-v1';
const Account = {
  user: null,
  key() { return this.user ? 'great-escape-u:' + this.user.toLowerCase() : GUEST_KEY; },

  token: null,
  async init() {
    try {
      const tok = localStorage.getItem('ge-token');
      if (tok) {
        const j = await db('ge_load', { p_token: tok });
        if (j && j.user) { this.token = tok; this.adopt(j.user, j.progress); return; }
        localStorage.removeItem('ge-token');
      }
    } catch (e) { /* offline: play as guest */ }
    this.render();
    // no sign-in pop-up: PLAY is one click. Sign in any time from the menu corner.
  },

  showLogin(msg) {
    $('loginErr').textContent = msg || '';
    $('loginUser').value = ''; $('loginPass').value = '';
    show('login');
    setTimeout(() => $('loginUser').focus(), 50);
  },

  async submit(kind) {
    const username = $('loginUser').value.trim(), password = $('loginPass').value;
    $('loginErr').textContent = '';
    if (!username || !password) { $('loginErr').textContent = 'Enter a username and password.'; return; }
    $('btnLogin').disabled = $('btnRegister').disabled = true;
    try {
      // a new account starts from this browser's guest progress, so nothing is lost
      if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { $('loginErr').textContent = 'Username: 3-20 letters, numbers or _'; return; }
      if (password.length < 6) { $('loginErr').textContent = 'Password: at least 6 characters'; return; }
      let j;
      try {
        j = kind === 'register' ? await db('ge_register', { p_username: username, p_password: password, p_progress: prog })
          : await db('ge_login', { p_username: username, p_password: password });
      } catch (err) { $('loginErr').textContent = err.name === 'AbortError' ? 'The account server is slow. Try again.' : err.message; return; }
      this.token = j.token; localStorage.setItem('ge-token', j.token);
      $('loginPass').value = '';
      hide('login');
      this.adopt(j.user, j.progress);
      toast(kind === 'register' ? `Welcome, ${j.user}! Your progress is saved to your account.` : `Welcome back, ${j.user}.`, 'good');
    } catch (e) {
      $('loginErr').textContent = 'Can\'t reach the account server.';
    } finally { $('btnLogin').disabled = $('btnRegister').disabled = false; }
  },

  adopt(user, progress) {
    this.user = user;
    if (progress) {
      prog = Object.assign({ unlocked: 1, stars: [], times: [], sfx: true, music: true, hints: true, voice: true, talkVoice: true }, progress);
      prog.tele = fixTelemetry(Object.assign(newTelemetry(), prog.tele || {}));
    } else this.pushNow();
    Audio.setSfx(prog.sfx); Audio.setMusic(prog.music);
    AI.invalidate(); AI.plans = {}; AI.lastPlan = null;
    try { localStorage.setItem(this.key(), JSON.stringify(prog)); } catch (e) { /* ignore */ }
    syncSoundButtons(); this.render();
  },

  async logout() {
    try { if (this.token) await db('ge_logout', { p_token: this.token }); } catch (e) { /* ignore */ }
    localStorage.removeItem('ge-token'); this.token = null;
    localStorage.removeItem('ge-guest');
    location.reload();   // reloads the guest save for this browser
  },
  guest() { localStorage.setItem('ge-guest', '1'); hide('login'); this.render(); },

  // saves go to the server shortly after they happen (one request at a time)
  syncT: null,
  sync() { if (!this.user) return; clearTimeout(this.syncT); this.syncT = setTimeout(() => this.pushNow(), 1500); },
  async pushNow() {
    if (!this.user) return;
    try {
      const ok = await db('ge_save', { p_token: this.token, p_progress: prog });
      if (ok === false) { this.user = null; this.token = null; localStorage.removeItem('ge-token'); this.render(); toast('Signed out. Sign in again to keep saving to your account.', 'bad'); }
    } catch (e) { /* offline: the local copy is kept and the next save retries */ }
  },

  render() {
    const el = $('account');
    el.innerHTML = this.user
      ? `<span>👤 <b>${esc(this.user)}</b> · saved to your account</span><button id="btnLogout">LOG OUT</button>`
      : `<span>👤 Guest · saved in this browser</span><button id="btnSignIn">SIGN IN</button>`;
    const b = $('btnLogout') || $('btnSignIn');
    b.onclick = () => (this.user ? this.logout() : this.showLogin());
  },
};

// ───────── player feedback (stored in Supabase for user testing) ─────────
const Feedback = {
  rating: 0, from: null,
  open(from) {
    this.from = from; this.rating = 0; this.paint();
    $('fbLiked').value = ''; $('fbConfusing').value = ''; $('fbErr').textContent = '';
    $('fbName').value = Account.user || '';
    if (mode === 'play') pauseGame();
    show('feedback');
  },
  close() { hide('feedback'); },
  paint() { [...$('fbStars').children].forEach((b) => b.classList.toggle('on', +b.dataset.n <= this.rating)); },
  async send() {
    if (!this.rating) { $('fbErr').textContent = 'Tap the stars to rate the game.'; return; }
    $('btnFbSend').disabled = true;
    try {
      const level = Math.max(...(prog.stars || []).map((s, i) => (s ? i + 1 : 0)), 0);
      await db('ge_feedback', {
        p_rating: this.rating, p_liked: $('fbLiked').value, p_confusing: $('fbConfusing').value, p_name: $('fbName').value || null,
        p_token: Account.token || null, p_device: (isTouch ? 'phone/tablet' : 'computer'), p_level: level,
        p_meta: { stars: prog.stars || [], from: this.from, screen: innerWidth + 'x' + innerHeight },
      });
      this.close(); pop('THANK YOU!', 'good');
    } catch (e) { $('fbErr').textContent = e.message || 'Could not send. Try again.'; }
    finally { $('btnFbSend').disabled = false; }
  },
};
