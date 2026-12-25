// Privacy switches and deleted / edited messages.
// Runs in WhatsApp's own world and wraps single WhatsApp functions, or listens
// to its message list. It does not touch the network connection, so WhatsApp
// updates are far less likely to break it, and every hook reports its health.
(() => {
  const { t, lang } = wptText;
  const root = document.documentElement;
  const health = {};
  const report = (name, state) => {
    if (health[name] === state) return;
    health[name] = state;
    root.dataset.wptHealth = JSON.stringify(health);
  };

  let settings = {};
  const settingListeners = [];
  const readSettings = () => {
    const before = settings;
    try { settings = JSON.parse(root.dataset.wptSettings || '{}'); } catch { settings = {}; }
    settingListeners.forEach((listener) => listener(before));
  };
  new MutationObserver(readSettings).observe(root, { attributes: true, attributeFilter: ['data-wpt-settings'] });
  readSettings();

  // ---------- reaching WhatsApp's modules ----------

  const moduleInfo = (name) => {
    try { return window.require('__debug').modulesMap[name]; } catch { return undefined; }
  };
  // Asking for a module that has not arrived yet is logged by WhatsApp as an
  // error, so look first.
  const load = (name) => {
    if (typeof window.require !== 'function' || !moduleInfo(name)) return null;
    try { return window.require(name) || null; } catch { return null; }
  };

  // Replaces module[name] with a version that does nothing while blocked() is true.
  // Returns the original function.
  function block(module, name, blocked, result) {
    const original = module[name];
    if (typeof original !== 'function') throw new Error(`${name} is missing`);
    const wrapped = function (...args) {
      return blocked(...args) ? result?.() : original.apply(this, args);
    };
    module[name] = wrapped;
    if (module[name] !== wrapped) throw new Error(`${name} cannot be replaced`);
    return original;
  }

  // ---------- the hooks ----------

  const hooks = [
    {
      // Opening or reading a chat calls sendSeen. "Mark as read" in the chat
      // menu does not go through it, so that still sends the blue ticks.
      name: 'hideRead',
      modules: ['WAWebUpdateUnreadChatAction'],
      install(chats) {
        const blocked = () => settings.hideRead === true;
        block(chats, 'sendSeen', blocked, () => Promise.resolve());
        block(chats, 'sendSeenDebounced', blocked, () => Promise.resolve());
      },
    },
    {
      // Blue microphone on voice messages.
      name: 'hidePlayed',
      afterStart: true,
      modules: ['WAWebMarkPlayedMsgAction'],
      install(voice) {
        block(voice, 'markPlayed', () => settings.hideRead === true, () => Promise.resolve());
      },
    },
    {
      // The status still counts as seen on this computer until a refresh.
      name: 'hideStatus',
      afterStart: true,
      modules: ['WAWebStatusModel'],
      install(module) {
        let owner = (module.default || module).prototype;
        while (owner && !Object.hasOwn(owner, 'sendReadStatus')) owner = Object.getPrototypeOf(owner);
        if (!owner) throw new Error('sendReadStatus is missing');
        const original = owner.sendReadStatus;
        owner.sendReadStatus = function (msg, ...rest) {
          if (!settings.hideStatus) return original.call(this, msg, ...rest);
          try { this.handleReadStatus(msg.id); } catch { /* only the local "seen" mark */ }
          return Promise.resolve();
        };
      },
    },
    {
      name: 'hideTyping',
      modules: ['WAWebPresenceChatAction'],
      install(presence) {
        const blocked = () => settings.hideTyping === true;
        block(presence, 'markComposing', blocked);
        block(presence, 'markRecording', blocked);
      },
    },
    {
      name: 'hideOnline',
      modules: ['WAWebPresenceChatAction'],
      install(presence) {
        const goOnline = block(presence, 'sendPresenceAvailable', () => settings.hideOnline === true);
        const sync = (before) => {
          if (!!before.hideOnline === !!settings.hideOnline) return;
          try {
            if (settings.hideOnline) presence.sendPresenceUnavailable();
            else if (document.hasFocus()) goOnline();
          } catch { /* not connected yet: the block above is enough */ }
        };
        settingListeners.push(sync);
        sync({});
      },
    },
    {
      name: 'messages',
      afterStart: true,
      modules: ['WAWebMsgCollection'],
      install: ({ MsgCollection }) => watchMessages(MsgCollection),
    },
  ];

  // WhatsApp has started once it uses its own message list.
  const started = () => {
    const info = moduleInfo('WAWebMsgCollection');
    return !!info && info.factoryFinished !== false && !!document.querySelector('#side, #pane-side');
  };

  function installHooks() {
    for (const hook of hooks) {
      if (hook.done || (hook.afterStart && !started())) continue;
      const modules = hook.modules.map(load);
      if (modules.some((module) => !module)) {
        // Still missing long after WhatsApp started: it was renamed or removed.
        if (started()) {
          hook.misses = (hook.misses || 0) + 1;
          if (hook.misses > 100) report(hook.name, 'missing');
        }
        continue;
      }
      hook.done = true;
      try {
        hook.install(...modules);
        report(hook.name, 'ok');
      } catch (err) {
        report(hook.name, 'missing');
        console.warn(`[WhatsApp Web ++] ${hook.name}: ${err.message}`);
      }
    }
    if (hooks.some((hook) => !hook.done)) setTimeout(installHooks, started() ? 300 : 100);
  }
  installHooks();

  // ---------- deleted and edited messages ----------

  const texts = new Map(); // message id -> its current text
  // message id -> { id, alias, deleted, edits: [older texts] }. A deleted message
  // is listed under both its original id and the new one it gets (alias).
  const notes = new Map();

  // To bridge.js, which can use the extension's storage.
  const send = (type, detail) => document.dispatchEvent(new CustomEvent(type, { detail }));

  // Kept in English next to the message, and translated when shown.
  const KINDS = {
    image: 'photo', video: 'video', ptt: 'voice', audio: 'audio', document: 'document',
    sticker: 'sticker', location: 'location', vcard: 'contact', multi_vcard: 'contacts', poll_creation: 'poll',
  };
  const kindName = (type) => wptText.TEXTS.en[KINDS[type]];
  const inLanguage = (text) => text.replace(/^\[([\w ]+)\]/, (label, name) => {
    const type = Object.keys(KINDS).find((key) => kindName(key) === name);
    return type ? `[${t(KINDS[type])}]` : label;
  });

  function textOf(msg) {
    if (msg.isViewOnce) return null;
    if (msg.type === 'chat') return typeof msg.body === 'string' ? msg.body : '';
    const kind = kindName(msg.type);
    if (!kind) return null;
    // The body of a media message is its preview picture, not text.
    const text = msg.caption || msg.pollName || (msg.type === 'document' && msg.filename) || '';
    return text ? `[${kind}] ${text}` : `[${kind}]`;
  }

  // WhatsApp's rows only carry the short id of a message ("3EB0..."). This maps
  // it to the full one: false_<chat>_<short id>_<sender>.
  const fullIds = new Map();
  const fullIdOf = (rowId) => (String(rowId).includes('_') ? rowId : fullIds.get(rowId));

  function watchMessages(messages) {
    const remember = (msg) => {
      if (msg?.id) fullIds.set(msg.id.id, String(msg.id));
      if (msg?.id && msg.type === 'revoked') {
        const note = notes.get(String(msg.protocolMessageKey));
        if (note) notes.set(String(msg.id), note);
        return;
      }
      const text = msg?.id ? textOf(msg) : null;
      if (text !== null) texts.set(String(msg.id), text);
    };
    const noteFor = (id) => {
      if (!notes.has(id)) notes.set(id, { id, alias: null, deleted: null, edits: [] });
      return notes.get(id);
    };
    const save = (note, msg) => {
      // Messages that are meant to disappear are never written to the disk.
      if (!settings.saveNotes || msg.ephemeralDuration || msg.afterReadDuration) return;
      const saved = {
        id: note.id,
        alias: note.alias,
        deleted: settings.keepDeleted ? note.deleted : null,
        edits: settings.keepEdits ? note.edits : [],
      };
      if (saved.deleted || saved.edits.length) send('wpt-note-save', JSON.stringify(saved));
    };
    const restore = (saved) => {
      const note = noteFor(saved.id);
      note.alias ||= saved.alias;
      note.deleted ||= saved.deleted;
      note.edits = [...saved.edits, ...note.edits];
      if (note.alias) notes.set(note.alias, note);
    };

    const onChange = (msg) => {
      if (!msg?.id) return;
      const id = String(msg.id);
      fullIds.set(msg.id.id, id);
      if (msg.type === 'revoked') {
        // A deleted message gets a new id and points back to the original one.
        const oldId = [msg.protocolMessageKey, msg.id].filter(Boolean).map(String).find((key) => texts.has(key));
        if (!oldId || msg.id.fromMe) return;
        const note = noteFor(oldId);
        note.deleted = texts.get(oldId);
        note.alias = id;
        notes.set(id, note);
        texts.delete(oldId);
        save(note, msg);
      } else {
        const before = texts.get(id);
        const now = textOf(msg);
        if (now === null || now === before) return;
        if (before && msg.latestEditMsgKey && !msg.id.fromMe) {
          const note = noteFor(id);
          note.edits.push(before);
          save(note, msg);
        }
        texts.set(id, now);
      }
      drawSoon();
    };

    messages.getModelsArray().forEach(remember);
    messages.on('add', remember);
    messages.on('change:type', onChange);
    messages.on('change:body', onChange);
    messages.on('change:caption', onChange);
    // Messages that disappear by timer, that you delete for yourself, or that
    // were in a chat you cleared, are forgotten too.
    messages.on('remove', (msg) => {
      if (!msg?.id) return;
      const id = String(msg.id);
      texts.delete(id);
      fullIds.delete(msg.id.id);
      const note = notes.get(id);
      if (!note) return;
      notes.delete(note.id);
      notes.delete(note.alias);
      send('wpt-note-forget', note.id);
    });
    document.addEventListener('wpt-notes', (event) => {
      JSON.parse(event.detail).forEach(restore);
      messages.getModelsArray().forEach(remember);
      drawSoon();
    }, { once: true });
    if (settings.saveNotes) send('wpt-notes-load');
    settingListeners.push(drawSoon);
    new MutationObserver(drawSoon).observe(document.body, { childList: true, subtree: true });
  }

  const NOTE_CLASS = 'wpt-note';

  function noteLines(note) {
    if (!note) return [];
    const lines = [];
    if (settings.keepEdits) note.edits.forEach((text) => lines.push(`✏️ ${t('beforeEdit', { text: inLanguage(text) })}`));
    if (settings.keepDeleted && note.deleted) lines.push(`🗑️ ${t('deleted', { text: inLanguage(note.deleted) })}`);
    return lines;
  }

  // ---------- sending device ----------

  const DEVICE_CLASS = 'wpt-device';

  // Each WhatsApp app makes its message ids in its own way. Unofficial apps can
  // imitate that. Drawn on a 16 x 16 grid.
  const DEVICES = [
    { id: /^3EB0[0-9A-F]{16,18}$/, name: 'Computer', path: 'M2 2.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9.5v1.5H11v1H5v-1h1.500V11.500H2a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zm.3 1.300v6.400h11.400V3.800z' },
    { id: /^3A[0-9A-F]{18}$/, name: 'iPhone', path: 'M11.200 8.400c0-1.600 1.300-2.300 1.300-2.400-.7-1-1.800-1.200-2.200-1.200-.9-.1-1.800.6-2.300.6s-1.200-.6-2-.5c-1 0-2 .6-2.500 1.500-1.100 1.900-.3 4.600.8 6.100.5.7 1.100 1.600 1.900 1.500.8 0 1.100-.5 2-.5s1.200.5 2 .5 1.400-.7 1.900-1.500c.6-.9.8-1.700.9-1.800-.1 0-1.800-.7-1.800-2.300zM9.700 3.800c.4-.5.7-1.200.6-1.900-.6 0-1.300.4-1.700.9-.4.4-.7 1.100-.6 1.800.6 0 1.300-.3 1.700-.8z' },
    { id: /^[0-9A-F]{32}$/, name: 'Android', path: 'M4.300 2.300l1.200 2a6.500 6.500 0 0 1 5 0l1.200-2 .8.500-1.200 2A6.200 6.200 0 0 1 14.500 10.500h-13A6.200 6.200 0 0 1 4.700 4.800l-1.200-2zM5 7.200a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600zm6 0a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600z' },
  ];
  const UNKNOWN = { name: '', path: 'M8 1.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zm0 1.300a5.200 5.200 0 1 1 0 10.400A5.200 5.200 0 0 1 8 2.800zM7.300 7h1.400v4.300H7.300zM8 4.600a.85.85 0 1 1 0 1.700.85.85 0 0 1 0-1.700z' };

  // Full ids look like false_<chat>_<short id>_<sender>. "true" is my own message.
  function deviceOf(fullId) {
    const [mine, chat = '', id = ''] = String(fullId).split('_');
    if (mine !== 'false' || chat.endsWith('@newsletter')) return null;
    return DEVICES.find((device) => device.id.test(id)) || UNKNOWN;
  }

  const deviceName = (device) => (device.name === 'Computer' ? t('computer') : device.name);

  // The symbol next to the time. A click opens the info card (see content.js).
  function deviceSymbol(device, fullId) {
    const symbol = document.createElement('span');
    symbol.className = DEVICE_CLASS;
    symbol.dataset.device = device.name;
    symbol.lang = lang();
    symbol.title = device.name ? t('sentFrom', { device: deviceName(device) }) : t('personInfo');
    symbol.setAttribute('role', 'button');
    symbol.setAttribute('aria-label', symbol.title);
    symbol.style.cssText = 'display:inline-flex;margin-inline-end:4px;opacity:.7;cursor:pointer';
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [key, value] of Object.entries({ viewBox: '0 0 16 16', width: 14, height: 14, fill: 'currentColor' })) svg.setAttribute(key, value);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('d', device.path);
    svg.append(path);
    symbol.append(svg);
    symbol.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation(); // WhatsApp opens its own message info from here
      const { left, top } = symbol.getBoundingClientRect();
      send('wpt-person', JSON.stringify({ msgId: fullId, device: deviceName(device), left, top }));
    });
    return symbol;
  }

  function drawDevice(row, fullId) {
    const old = row.querySelector(`.${DEVICE_CLASS}`);
    const device = settings.showDevice && fullId ? deviceOf(fullId) : null;
    if (device && old?.dataset.device === device.name && old.lang === lang()) return;
    if (old) {
      old.remove();
      row.querySelectorAll('[data-wpt-spacer]').forEach((spacer) => {
        spacer.style.paddingInlineStart = '';
        delete spacer.dataset.wptSpacer;
      });
    }
    const meta = device && row.querySelector('[data-testid="msg-meta"]');
    if (!meta) return;
    const symbol = deviceSymbol(device, fullId);
    meta.prepend(symbol);
    // WhatsApp ends the text with an invisible copy of the time, which keeps the
    // last line clear of the real one. Make that copy wider by the same amount.
    const bubble = row.querySelector('[data-testid="msg-container"]') || row;
    const spacer = [...bubble.querySelectorAll('span')].find((span) =>
      !meta.contains(span) && span.textContent && getComputedStyle(span).visibility === 'hidden');
    if (spacer) {
      spacer.style.paddingInlineStart = '24px'; // symbol 14 + its margin 4 + some air
      spacer.dataset.wptSpacer = '';
    }
  }

  function draw() {
    for (const row of document.querySelectorAll('#main [data-testid^="conv-msg-"]')) {
      const fullId = fullIdOf(row.dataset.id);
      drawDevice(row, fullId);
      const lines = noteLines(notes.get(fullId));
      const old = row.querySelector(`.${NOTE_CLASS}`);
      const text = lines.join('\n');
      if (old && old.textContent === text) continue;
      old?.remove();
      if (!text) continue;
      const box = document.createElement('div');
      box.className = NOTE_CLASS;
      box.dir = 'auto';
      box.textContent = text; // never HTML: this is other people's text
      box.style.cssText = 'margin:4px 8px 6px;padding:5px 8px;border-inline-start:3px solid #e53935;border-radius:4px;background:rgba(229,57,53,.12);font-size:13px;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;max-width:480px';
      (row.querySelector('[data-testid="msg-container"]') || row).append(box);
    }
  }

  let drawing = false;
  function drawSoon(before) {
    // Nothing to add, and nothing left over from a switch that was just turned off.
    if (drawing || (!notes.size && !settings.showDevice && !before?.showDevice)) return;
    drawing = true;
    setTimeout(() => {
      drawing = false;
      draw();
    }, 100);
  }
})();
