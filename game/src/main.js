/* ==========================================================================
 *  main.js -- bootstrap, input, main loop
 * ========================================================================== */
(function (N) {
  const canvas = document.getElementById('view');
  const game = new N.Game(canvas);
  const ui = new N.UI(game);
  let started = false, last = 0, fpsT = 0, fpsN = 0, fps = 0;

  /* ---------------- input ---------------- */
  const keys = {};
  const inp = game.input;

  /* Switching the interface language is a live operation: the static markup is
     re-translated, any open panel is re-rendered, and the log feed is dropped
     rather than left showing half one language and half the other. Nothing in
     the save file is touched -- stores and deeds carry no translated text. */
  function setLocale(id) {
    if (!N.i18n.set(id)) return false;
    const cur = N.LANGS.find(l => l.id === N.i18n.locale);
    game.log = [];
    game.logMsg(N.t('log.langTo', { n: cur.label }), 'good');
    ui.applyLang();
    ui.update();
    // the start screen quotes a save in the current language too
    if (!document.getElementById('startWrap').classList.contains('hidden')) showStart();
    return true;
  }
  function setKeys() {
    inp.fwd = !!(keys['w'] || keys['arrowup']);
    inp.back = !!(keys['s'] || keys['arrowdown']);
    inp.left = !!(keys['a'] || keys['arrowleft']);
    inp.right = !!(keys['d'] || keys['arrowright']);
    inp.jump = !!keys[' '];
    inp.sprint = !!(keys['shift']);
    /* The body's own up and down are keys of their own: J is down, K is up.
       They used to be Space and Ctrl, and that binding cost the player two
       things the body does not deserve to pay for: Ctrl under WASD is the chord
       the browser takes for itself (Ctrl+W closes the tab, and W is forward),
       and a body swimming down was sharing a key with a body pushing off the
       ground. There is no crouch in the valley, so the field that used to be
       called `sneak` was never anything but the dive. */
    inp.up = !!keys['k'];
    inp.down = !!keys['j'];
  }
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    /* Ctrl+S (Cmd+S on a Mac) is the save key the page can always answer to.
       It has to be taken out of the movement keys before it is read: 's' is
       also the key that walks the body backwards, and a player saving the
       valley should not take a step. It is the only place a Ctrl chord is read,
       because a Ctrl held down *as a body key* is a chord the browser answers
       to -- see the water keys in `setKeys`. */
    const saveChord = (k === 's' && (e.ctrlKey || e.metaKey));
    if (!saveChord) keys[k] = true;
    setKeys();
    if (!started) return;
    if (saveChord) { e.preventDefault(); game.save(); return; }
    if (k === 'e' && game.mode === 'play') game.interact();
    if (k === 'f' && game.mode === 'play') game.useSelected();
    if (k === 'r' && game.mode === 'play' && game.player.form) game.revert(N.t('log.revertManual'));
    if (k === 'v') game.thirdPerson = !game.thirdPerson;
    /* The panels are opened by clicking their buttons and closed by Esc or by
       their own close button. They used to have keys of their own -- J and H --
       and that was a key spent on a thing the mouse reaches in one click, on a
       screen where the buttons are already in the corner. J is the body's down
       key now, which is a thing only a key can do: it is held, not clicked. */
    if (k === 'l') setLocale(N.i18n.next().id);   // LOCALE_KEY; docs-sync asserts this binding exists
    if (k === 'n' && game.mode === 'play') {   // IDENTITY.nameKey; docs-sync asserts this binding exists
      const v = window.prompt(N.t('log.nameAsk'), game.name);
      if (v !== null) { game.setName(v); ui.update(); }
    }
    if (k === 'escape') { ui.showCellar(false); ui.showJournal(false); ui.showHelp(false); ui.showDead(false); game.mode = 'play'; }
    // F5 stays for the browsers that hand that key to the page. The ones that
    // keep it for themselves lose nothing either: the page has already written
    // the valley on its way out (see the leave hooks below).
    if (k === 'f5') { game.save(); e.preventDefault(); }
    if (k >= '1' && k <= '9') { game.sel = Math.min(game.inv.length - 1, +k - 1); ui.invSig = ''; }
    if (game.mode === 'cellar') {
      if (k === 'e' || k === 'enter' || k === ' ') { game.moveItem('in'); ui.renderCellar(); e.preventDefault(); }
      if (k === 'tab') { game.moveItem('out'); game.stashSel = Math.max(0, game.stashSel - 1); ui.renderCellar(); e.preventDefault(); }
      if (k === 'arrowleft') { game.invSel = Math.max(0, game.invSel - 1); ui.renderCellar(); }
      if (k === 'arrowright') { game.invSel = Math.min(game.inv.length - 1, game.invSel + 1); ui.renderCellar(); }
      if (k === 'arrowup') { game.stashSel = Math.max(0, game.stashSel - 1); ui.renderCellar(); }
      if (k === 'arrowdown') { game.stashSel = Math.min((game.openStash.items || []).length - 1, game.stashSel + 1); ui.renderCellar(); }
    }
  });
  document.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; setKeys(); });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  /* ---------------- leaving the page ----------------
     Between one save and the next the valley exists only in this tab. The page
     can be taken away at any moment -- a reload, a closed tab, a phone switched
     to another app -- and the game used to answer that by losing everything
     since the last time the player pressed the save button. So the page writes
     the valley on its way out: `pagehide` is the hook that fires on a reload,
     on a close and on a navigation, and `visibilitychange` covers the phone
     that is put to sleep without ever getting a pagehide.
     Both are gated on `started`: a page sitting on the start screen is holding
     a valley it has not loaded, and writing that fresh world would overwrite
     the very save the screen is offering back. */
  window.addEventListener('pagehide', () => { if (started) game.save(); });
  document.addEventListener('visibilitychange', () => { if (started && document.hidden) game.save(); });

  canvas.addEventListener('mousedown', () => { if (started && game.mode === 'play') canvas.requestPointerLock(); });
  document.addEventListener('mousemove', e => {
    if (document.pointerLockElement !== canvas) return;
    game.player.yaw += e.movementX * 0.0026;
    game.player.pitch -= e.movementY * 0.0026;
    game.player.pitch = Math.max(-1.55, Math.min(1.55, game.player.pitch));
  });
  canvas.addEventListener('wheel', e => {
    if (!game.inv.length) return;
    game.sel = ((game.sel + (e.deltaY > 0 ? 1 : -1)) % game.inv.length + game.inv.length) % game.inv.length;
    ui.invSig = '';
    e.preventDefault();
  }, { passive: false });

  /* ---------------- storage panel clicks ---------------- */
  document.getElementById('packItems').addEventListener('click', e => {
    const t = e.target.closest('.item'); if (!t) return;
    game.invSel = +t.dataset.i; game.moveItem('in'); ui.renderCellar();
  });
  document.getElementById('stashItems').addEventListener('click', e => {
    const t = e.target.closest('.item'); if (!t) return;
    game.stashSel = +t.dataset.i; game.moveItem('out'); ui.renderCellar();
  });
  document.getElementById('btnCloseCellar').onclick = () => ui.showCellar(false);
  document.getElementById('btnCloseJournal').onclick = () => { ui.showJournal(false); game.mode = 'play'; };
  document.getElementById('btnCloseHelp').onclick = () => { ui.showHelp(false); game.mode = 'play'; };
  document.getElementById('btnDead').onclick = () => { ui.showDead(false); canvas.requestPointerLock(); };
  document.getElementById('btnJournal').onclick = () => { game.mode = 'journal'; ui.showJournal(true); };
  document.getElementById('btnHelp').onclick = () => { game.mode = 'help'; ui.showHelp(true); };
  document.getElementById('btnSave').onclick = () => game.save();
  document.getElementById('btnLang').onclick = () => setLocale(N.i18n.next().id);

  /* ---------------- start ---------------- */
  /* A save is offered back rather than silently loaded: the valley is the same
     seed, so continuing means walking up to the very cellar you walked away
     from, with the fruit you left on the shelf still going off. */
  function showStart() {
    const wrap = document.getElementById('startWrap');
    if (!wrap) return;
    wrap.classList.remove('hidden');
    const info = game.saveInfo();
    const btn = document.getElementById('btnStart');
    btn.dataset.i18n = info ? 'start.continue' : 'start.btn';
    btn.textContent = N.t(btn.dataset.i18n);
    document.getElementById('btnFresh').classList.toggle('hidden', !info);
    const note = document.getElementById('startSave');
    note.classList.toggle('hidden', !info);
    note.textContent = info ? N.t('start.saveNote', { d: info.day, h: info.hour, n: info.items, t: info.trees }) : '';
  }

  document.getElementById('btnStart').onclick = () => {
    document.getElementById('start').classList.add('hidden');
    started = true;
    if (game.hasSave()) game.load();
    canvas.requestPointerLock();
  };
  document.getElementById('btnFresh').onclick = () => { game.clearSave(); location.reload(); };

  /* ---------------- boot ---------------- */
  const QS = new URLSearchParams(location.search);
  const AUTO = QS.has('auto');
  game.init(N.WORLD.seed);
  const loadBar = document.getElementById('loadBar'), loadTxt = document.getElementById('loadTxt');
  ui.applyLang();          // translate the static markup before the first frame
  function boot() {
    game.buildSomeChunks(22);
    loadBar.style.width = (game.progress * 100) + '%';
    loadTxt.textContent = N.t('start.gen', { p: Math.round(game.progress * 100) });
    if (!game.ready) return requestAnimationFrame(boot);
    ui.clearMinimap();   // the map window is ground, not a picture of the boot-time square
    loadTxt.textContent = N.t('start.ready');
    if (AUTO) {
      started = true;
      document.getElementById('start').classList.add('hidden');
      if (QS.get('pos')) {
        const a = QS.get('pos').split(',').map(Number);
        Object.assign(game.player, { x: a[0], y: a[1], z: a[2], yaw: a[3] || 0, pitch: a[4] || 0 });
      }
      if (QS.get('form')) { game.player.form = QS.get('form'); game.player.formT = 999; game.player.formMax = 999; }
      if (QS.get('time')) game.time = +QS.get('time');
      game.updateEnv();
    } else {
      setTimeout(showStart, 200);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(boot);

  function loop(t) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    if (!started) { game.updateEnv(); game.render(); ui.update(); return; }
    if (QS.has('freeze')) { game.updateEnv(); game.render(); ui.update(); return; }
    if (game.mode === 'play') setKeys(); else { inp.fwd = inp.back = inp.left = inp.right = inp.jump = inp.sprint = inp.up = inp.down = false; }
    game.update(dt);
    game.render();
    ui.update();
    fpsN++; fpsT += dt;
    if (fpsT > 1) { fps = fpsN / fpsT; fpsN = 0; fpsT = 0; document.getElementById('fps').textContent = Math.round(fps) + ' fps'; }
  }

  window.game = game;
  window.ui = ui;
  window.setLocale = setLocale;
  window.startGame = () => {
    started = true;
    document.getElementById('start').classList.add('hidden');
  };
})(window.FRUTARIA = window.FRUTARIA || {});
