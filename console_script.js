// WhatsApp poll: who has not voted?
// Paste into the DevTools console on web.whatsapp.com with the group chat open.
// Everything stays in this tab: it only reads data and sends nothing.
(async () => {
  // ---------- 1. Turn off anti-DevTools tricks ----------
  if (!window.__devtoolsUnblocked) {
    window.__devtoolsUnblocked = true;
    // Page code can no longer cancel F12 / Ctrl+Shift+I, J, C.
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F12' || (e.ctrlKey && e.shiftKey && /^Key[IJC]$/.test(e.code))) e.stopImmediatePropagation();
    }, true);
    // Page code can no longer wipe the console.
    console.clear = () => {};
    // "debugger" traps built from strings no longer pause the page.
    const strip = (args) => args.map((a) => (typeof a === 'string' ? a.replace(/\bdebugger\b/g, '') : a));
    const NativeFunction = Function;
    const SafeFunction = new Proxy(NativeFunction, {
      apply: (target, _self, args) => target(...strip(args)),
      construct: (target, args) => new target(...strip(args)),
    });
    window.Function = SafeFunction;
    NativeFunction.prototype.constructor = SafeFunction;
  }

  // ---------- 2. WhatsApp's own data ----------
  const load = (name) => {
    try { return window.require(name) || null; } catch { return null; }
  };
  const ChatCollection = load('WAWebChatCollection')?.ChatCollection || load('WAWebCollections')?.Chat;
  if (!ChatCollection) {
    alert('WhatsApp is not ready. Log in, wait for your chats to appear, then paste the script again.');
    return;
  }
  const ContactCollection = load('WAWebContactCollection')?.ContactCollection || load('WAWebCollections')?.Contact;
  const groupModule = load('WAWebGroupMetadataCollection');
  const GroupMetadata = groupModule?.default || groupModule;
  const VoteCollection = load('WAWebPollsPollVoteCollection')?.PollVoteCollection;
  const VotesSchema = load('WAWebPollsVotesSchema');
  const ApiContact = load('WAWebApiContact');
  const WidFactory = load('WAWebWidFactory');
  const ContactGetters = load('WAWebFrontendContactGetters');
  const LidUtils = load('WAWebLidMigrationUtils');
  const MeUser = load('WAWebUserPrefsMeUser');
  const ChatLoader = load('WAWebChatLoadMessages');

  const attempt = (fn) => {
    try { return fn(); } catch { return undefined; }
  };
  const models = (collection) => collection?.getModelsArray?.() || collection?.toArray?.() || collection?._models || [];
  const withTimeout = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);

  // WhatsApp knows a person by a phone id and by a hidden "lid" id, and the
  // votes and the members list may use different ones. Returns both.
  function idsOf(id) {
    const wid = attempt(() => WidFactory.asUserWidOrThrow(typeof id === 'string' ? WidFactory.createWid(id) : id)) || id;
    const other = attempt(() => ApiContact.getAlternateUserWid(wid));
    return [wid, other].filter(Boolean).map(String);
  }

  const myIds = new Set(
    [attempt(() => MeUser.getMaybeMePnUser()), attempt(() => MeUser.getMaybeMeLidUser())].filter(Boolean).map(String)
  );

  function describe(participant) {
    const ids = idsOf(participant.id);
    const contact = participant.contact || attempt(() => ContactCollection.get(participant.id));
    const phoneId = ids.find((id) => id.endsWith('@c.us'));
    const phone = phoneId ? `+${phoneId.split('@')[0]}` : '';
    const digits = (text) => String(text).replace(/\D/g, '');
    let name = contact?.name || contact?.pushname || contact?.verifiedName || attempt(() => ContactGetters.getFormattedName(contact)) || '';
    if (phone && digits(name) === digits(phone)) name = '';
    if (ids.some((id) => myIds.has(id))) name = 'You';
    return { ids, name: name || (phone ? '' : 'Unknown'), phone };
  }

  // Ids of everybody whose latest vote has at least one option selected.
  async function readVoters(poll) {
    const latest = new Map(); // id -> { time, voted }
    const note = (sender, options, time) => {
      for (const id of idsOf(sender)) {
        if (latest.has(id) && latest.get(id).time > time) continue;
        latest.set(id, { time, voted: options.length > 0 });
      }
    };

    let sources = 0;
    let lastError;
    try {
      const keys = [poll.id, attempt(() => LidUtils.getAlternateMsgKey(poll.id))].filter(Boolean).map(String);
      const rows = await VotesSchema.getTable().anyOf(['parentMsgKey'], keys);
      for (const row of rows) note(row.sender, new Uint8Array(row.selectedOptionLocalIds), row.senderTimestampMs || 0);
      sources++;
    } catch (err) { lastError = err; }
    try {
      const [votes] = VoteCollection.getForParentAddressingModeInsensitive([poll.id]);
      for (const vote of models(votes)) note(vote.sender, Array.from(vote.selectedOptionLocalIds || []), vote.senderTimestampMs || 0);
      sources++;
    } catch (err) { lastError = err; }
    // Never report "nobody voted" just because the votes could not be read.
    if (!sources) throw new Error(`the votes could not be read (${lastError?.message})`);

    return new Set([...latest].filter(([, v]) => v.voted).map(([id]) => id));
  }

  async function readMembers(chat) {
    if (GroupMetadata?.update) {
      await withTimeout(Promise.resolve().then(() => GroupMetadata.update(chat.id)).catch(() => {}), 8000);
    }
    const metadata = chat.groupMetadata || attempt(() => GroupMetadata.get(chat.id));
    const members = models(metadata?.participants).map(describe);
    if (!members.length) throw new Error('the group members could not be read');
    return members;
  }

  const pollsOf = (chat) => models(chat.msgs).filter((m) => m.type === 'poll_creation').sort((a, b) => b.t - a.t);

  // ---------- 3. Panel ----------
  document.getElementById('wa-poll-panel')?.remove();
  const make = (tag, style, props = {}) => {
    const el = Object.assign(document.createElement(tag), props);
    el.style.cssText = style;
    return el;
  };
  const buttonStyle = 'padding:8px;border:0;border-radius:6px;background:#128c7e;color:#fff;font:600 13px sans-serif;cursor:pointer;flex:1';
  const panel = make('div', 'position:fixed;top:16px;right:16px;z-index:2147483647;width:320px;box-sizing:border-box;padding:14px;border-radius:10px;background:#fff;color:#222;font:13px sans-serif;box-shadow:0 4px 24px rgba(0,0,0,.4);direction:ltr', { id: 'wa-poll-panel' });
  const head = make('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-weight:700;font-size:15px;color:#075e54');
  const close = make('button', 'border:0;background:none;color:#222;font-size:18px;cursor:pointer', { textContent: '×', title: 'Close' });
  head.append(make('span', '', { textContent: 'Who has not voted?' }), close);
  const select = make('select', 'width:100%;padding:6px;margin-bottom:8px;background:#fff;color:#222;border:1px solid #ccc;border-radius:6px', { id: 'wa-poll-select' });
  const info = make('div', 'margin-bottom:8px;line-height:1.4;overflow-wrap:anywhere', { id: 'wa-poll-info' });
  const output = make('textarea', 'width:100%;height:220px;box-sizing:border-box;padding:6px;background:#fff;color:#222;border:1px solid #ccc;border-radius:6px;resize:vertical;user-select:text', { id: 'wa-poll-output', readOnly: true });
  const buttons = make('div', 'display:flex;gap:6px;margin-top:8px');
  const copy = make('button', buttonStyle, { textContent: 'Copy', id: 'wa-poll-copy' });
  const refresh = make('button', buttonStyle, { textContent: 'Refresh', id: 'wa-poll-refresh' });
  const older = make('button', buttonStyle, { textContent: 'Older polls', id: 'wa-poll-older' });
  buttons.append(copy, refresh, older);
  panel.append(head, select, info, output, buttons);
  document.body.append(panel);

  let chat = null;
  let polls = [];
  let run = 0; // only the newest request may write to the panel

  async function showPoll() {
    const mine = ++run;
    const poll = polls[select.selectedIndex];
    output.value = '';
    if (!poll) return;
    info.textContent = 'Reading votes...';
    try {
      const [members, voters] = await Promise.all([readMembers(chat), readVoters(poll)]);
      if (mine !== run) return;
      const missing = members.filter((m) => !m.ids.some((id) => voters.has(id)));
      info.textContent = `${members.length - missing.length} of ${members.length} members voted, ${missing.length} did not.`;
      // Votes that fit no member: people who left, or an id WhatsApp could not link.
      const memberIds = new Set(members.flatMap((m) => m.ids));
      const strangers = new Set([...voters].map((id) => idsOf(id)).filter((ids) => !ids.some((id) => memberIds.has(id))).map((ids) => ids.sort().join()));
      if (strangers.size) {
        info.textContent += ` Warning: ${strangers.size} more vote(s) could not be matched to a member. They may have left the group, or may be listed below by mistake.`;
      }
      output.value = missing.length
        ? missing.map((m) => [m.name, m.phone].filter(Boolean).join(' | ')).sort((a, b) => a.localeCompare(b)).join('\n')
        : 'Everyone voted!';
    } catch (err) {
      if (mine === run) info.textContent = `Error: ${err.message}`;
    }
  }

  async function loadChat() {
    const mine = ++run;
    output.value = '';
    select.replaceChildren();
    polls = [];
    chat = ChatCollection.getActive?.() || models(ChatCollection).find((c) => c.active) || null;
    if (!chat || !String(chat.id).endsWith('@g.us')) {
      info.textContent = 'Open the group chat that has the poll, then click Refresh.';
      return;
    }
    if (!pollsOf(chat).length) await findOlder(mine);
    if (mine === run) await fillPolls();
  }

  async function fillPolls(selected) {
    polls = pollsOf(chat);
    select.replaceChildren(...polls.map((p) => {
      const date = new Date(p.t * 1000).toLocaleDateString();
      return make('option', '', { textContent: `${date} - ${p.pollName || 'Poll'}` });
    }));
    if (!polls.length) {
      info.textContent = 'No poll found yet. Click "Older polls" to look further back.';
      return;
    }
    select.selectedIndex = Math.max(0, polls.indexOf(selected));
    await showPoll();
  }

  // Loads earlier messages until another poll turns up.
  async function findOlder(mine) {
    const before = pollsOf(chat).length;
    for (let i = 0; i < 15 && mine === run; i++) {
      info.textContent = `Looking for polls in older messages... (${i + 1})`;
      const count = models(chat.msgs).length;
      await withTimeout(Promise.resolve().then(() => ChatLoader.loadEarlierMsgs({ chat })).catch(() => {}), 10000);
      if (pollsOf(chat).length > before || models(chat.msgs).length === count) return;
    }
  }

  select.onchange = showPoll;
  refresh.onclick = loadChat;
  older.onclick = async () => {
    if (!chat || !String(chat.id).endsWith('@g.us')) return loadChat();
    const mine = ++run;
    const before = polls.length;
    await findOlder(mine);
    if (mine !== run) return;
    const all = pollsOf(chat);
    await fillPolls(all.length > before ? all[before] : all[select.selectedIndex]);
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.value);
    } catch {
      output.select();
      document.execCommand('copy');
    }
    copy.textContent = 'Copied!';
    setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
  };
  close.onclick = () => { run++; panel.remove(); };

  await loadChat();
})();
