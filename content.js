// Adds a "Didn't vote" list to WhatsApp Web's own "View votes" panel.
// Runs in the page's world (see "world": "MAIN" in manifest.json) so it can
// read WhatsApp's own data. Nothing is sent unless you click "Send" yourself.
(() => {
  const { t, lang, dir } = wptText;
  const BOX_ID = 'wa-poll-missing';
  const REFRESH_MS = 3000;

  // ---------- WhatsApp's own data ----------

  const load = (name) => {
    try { return window.require(name) || null; } catch { return null; }
  };
  const attempt = (fn) => {
    try { return fn(); } catch { return undefined; }
  };
  const models = (collection) => collection?.getModelsArray?.() || collection?.toArray?.() || collection?._models || [];

  // WhatsApp knows a person by a phone id and by a hidden "lid" id, and the
  // votes and the members list may use different ones. Returns both.
  function idsOf(id) {
    const { asUserWidOrThrow, createWid } = load('WAWebWidFactory');
    const wid = attempt(() => asUserWidOrThrow(typeof id === 'string' ? createWid(id) : id)) || id;
    const other = attempt(() => load('WAWebApiContact').getAlternateUserWid(wid));
    return [wid, other].filter(Boolean).map(String);
  }

  function describe(participant) {
    const ids = idsOf(participant.id);
    const contact = participant.contact || attempt(() => load('WAWebContactCollection').ContactCollection.get(participant.id));
    const phoneId = ids.find((id) => id.endsWith('@c.us'));
    const phone = phoneId ? `+${phoneId.split('@')[0]}` : '';
    const digits = (text) => String(text).replace(/\D/g, '');
    let name = contact?.name || contact?.pushname || contact?.verifiedName ||
      attempt(() => load('WAWebFrontendContactGetters').getFormattedName(contact)) || '';
    if (phone && digits(name) === digits(phone)) name = '';

    const me = load('WAWebUserPrefsMeUser');
    const myIds = [attempt(() => me.getMaybeMePnUser()), attempt(() => me.getMaybeMeLidUser())].filter(Boolean).map(String);
    const isMe = ids.some((id) => myIds.includes(id));
    if (isMe) name = t('you');
    return { ids, name: name || (phone ? '' : t('unknown')), phone, isMe, isAdmin: !!(participant.isAdmin || participant.isSuperAdmin) };
  }

  function readMembers(groupId) {
    const module = load('WAWebGroupMetadataCollection');
    const metadata = (module?.default || module)?.get(groupId);
    const members = models(metadata?.participants).filter((p) => !attempt(() => p.id.isBot())).map(describe);
    if (!members.length) throw new Error(t('errMembers'));
    return members;
  }

  // Everybody whose latest vote has at least one option selected: id -> option ids.
  async function readVoters(pollKey) {
    const latest = new Map(); // id -> { time, options }
    const note = (sender, options, time) => {
      for (const id of idsOf(sender)) {
        if (latest.has(id) && latest.get(id).time > time) continue;
        latest.set(id, { time, options: Array.from(options) });
      }
    };

    let sources = 0;
    let lastError;
    try {
      const keys = [pollKey, attempt(() => load('WAWebLidMigrationUtils').getAlternateMsgKey(pollKey))].filter(Boolean).map(String);
      const rows = await load('WAWebPollsVotesSchema').getTable().anyOf(['parentMsgKey'], keys);
      for (const row of rows) note(row.sender, new Uint8Array(row.selectedOptionLocalIds), row.senderTimestampMs || 0);
      sources++;
    } catch (err) { lastError = err; }
    try {
      const [votes] = load('WAWebPollsPollVoteCollection').PollVoteCollection.getForParentAddressingModeInsensitive([pollKey]);
      for (const vote of models(votes)) note(vote.sender, Array.from(vote.selectedOptionLocalIds || []), vote.senderTimestampMs || 0);
      sources++;
    } catch (err) { lastError = err; }
    // Never report "nobody voted" just because the votes could not be read.
    if (!sources) throw new Error(`${t('errVotes')} (${lastError?.message})`);

    return new Map([...latest].filter(([, v]) => v.options.length).map(([id, v]) => [id, v.options]));
  }

  async function findMissing(pollKey) {
    const members = readMembers(pollKey.remote);
    const voters = await readVoters(pollKey);
    members.sort((a, b) => (a.name || a.phone).localeCompare(b.name || b.phone));
    for (const m of members) m.options = voters.get(m.ids.find((id) => voters.has(id))) || [];
    const missing = members.filter((m) => !m.options.length);
    // Votes that fit no member: people who left, or an id WhatsApp could not link.
    const memberIds = new Set(members.flatMap((m) => m.ids));
    const strangers = new Set(
      [...voters.keys()].map(idsOf).filter((ids) => !ids.some((id) => memberIds.has(id))).map((ids) => ids.sort().join())
    );
    return { missing, members, total: members.length, unmatched: strangers.size };
  }

  const pollOf = (pollKey) => attempt(() => load('WAWebMsgCollection').MsgCollection.get(pollKey));

  // ---------- actions ----------

  // One message to the group that quotes the poll and mentions the missing people.
  async function sendReminder(pollKey, people, text) {
    const chat = load('WAWebChatCollection')?.ChatCollection.get(pollKey.remote);
    const send = load('WAWebSendTextMsgChatAction')?.sendTextMsgToChat;
    if (!chat || !send) throw new Error(t('errChanged'));
    const { createWid } = load('WAWebWidFactory');
    const wids = people.map((m) => createWid(m.ids[0]));
    const body = `${text.trim()}\n${wids.map((wid) => `@${wid.user}`).join(' ')}`.trim();
    const result = await send(chat, body, { mentionedJidList: wids, quotedMsg: pollOf(pollKey) });
    const outcome = result?.messageSendResult;
    if (outcome !== undefined && outcome !== 'OK') throw new Error(t('errAnswer', { answer: outcome }));
  }

  // A leading = + - @ would run as a formula in Excel. The names come from other people.
  const cell = (text) => `"${String(text).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
  // ="..." keeps Excel from turning a phone number into 9.7E+11.
  const phoneCell = (phone) => (phone ? `"=""${phone}"""` : '');

  // rows: ready-made cells. The file is named after the poll or the group.
  function download(title, headings, rows) {
    const csv = '\ufeff' + [headings.map(cell), ...rows].map((row) => row.join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `${title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim().slice(0, 60) || 'WhatsApp'}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  function downloadVotes(pollKey, members) {
    const poll = pollOf(pollKey);
    const names = new Map((poll?.pollOptions || []).map((option) => [option.localId, option.name]));
    const choice = (m) => m.options.map((id) => names.get(id) ?? id).join('; ');
    download(poll?.pollName || 'poll', [t('name'), t('phone'), t('voted'), t('choice')],
      members.map((m) => [cell(m.name), phoneCell(m.phone), cell(t(m.options.length ? 'yes' : 'no')), cell(choice(m))]));
  }

  function exportMembers(chat) {
    const members = readMembers(chat.id).sort((a, b) => (a.name || a.phone).localeCompare(b.name || b.phone));
    const title = chat.formattedTitle || chat.name || 'group';
    download(t('membersFile', { title }), [t('name'), t('phone'), t('admin')],
      members.map((m) => [cell(m.name), phoneCell(m.phone), cell(t(m.isAdmin ? 'yes' : 'no'))]));
    // In a community's announcement group, WhatsApp may give non-admins only part of the list.
    const metadata = chat.groupMetadata;
    const partial = attempt(() => load('WAWebGroupMetadataGetters').getIsCag(metadata)) &&
      metadata.size > models(metadata.participants).length;
    const total = partial ? metadata.size : members.length;
    return { count: members.length, total, noPhone: members.filter((m) => !m.phone).length };
  }

  // A download button on the group info page, between "12 members" and its search button.
  function updateExportButton() {
    const section = document.querySelector('[data-testid="group-info-participants-entrance"]');
    const old = document.getElementById('wpt-export-members');
    if (old && section?.contains(old)) return;
    old?.remove();
    const search = section?.querySelector('h2') && section.querySelector('button');
    let place = search;
    while (place && !place.parentElement.querySelector('h2')) place = place.parentElement;
    if (!place || !section.contains(place.parentElement) || !attempt(() => chatOfRow(section))) return;
    const button = iconButton('wpt-export-members', t('exportMembers'), 'M12 4v11m-4.500-4.500L12 15l4.500-4.500M5 19.500h14');
    const label = button.lastChild;
    let timer;
    button.onclick = (event) => {
      event.stopPropagation();
      try {
        const { count, total, noPhone } = exportMembers(chatOfRow(section));
        label.textContent = [t(total > count ? 'savedPart' : 'saved', { n: count, total }), noPhone && t('noPhone', { n: noPhone })].filter(Boolean).join(', ');
      } catch (err) {
        label.textContent = t('failed');
        button.title = err.message;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { label.textContent = ''; }, 4000);
    };
    place.before(button);
  }

  // ---------- mark as read ----------

  const setting = (key) => JSON.parse(document.documentElement.dataset.wptSettings || '{}')[key] !== false;

  // The same chats as WhatsApp's own "Mark all as read": in the list, unread, not archived.
  function unreadChats() {
    const { getShouldAppearInList } = load('WAWebFrontendChatGetters');
    const { matchFilter } = load('WAWebChatMessageSearch');
    const { UNREAD } = load('WAWebChatSearchFilters').SearchFilters;
    return models(load('WAWebChatCollection').ChatCollection)
      .filter((chat) => !chat.archive && getShouldAppearInList(chat) && matchFilter(chat, { kind: UNREAD }));
  }

  // This sends the blue ticks, also while "Don't send blue ticks" is on.
  const markRead = (chats) => Promise.all(chats.map((chat) =>
    load('WAWebUpdateUnreadChatAction').markUnread(chat, { unread: false, allowAction: false, showToast: false })));

  const markButton = (id, title) => iconButton(id, title, 'M2 12.500l4.500 4.500L16 7.500M11 16l1 1L21.500 7.500');

  function iconButton(id, title, drawing) {
    const button = document.createElement('button');
    button.id = id;
    button.title = title;
    button.setAttribute('aria-label', title);
    button.style.cssText = 'flex:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:40px;height:40px;padding:0 8px;border:0;border-radius:20px;background:none;color:inherit;font:inherit;font-size:13px;white-space:nowrap;cursor:pointer';
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(key, value);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', drawing);
    svg.append(path);
    button.append(svg, document.createElement('span'));
    button.lastChild.dir = 'auto';
    return button;
  }

  function drawMarkAll(count) {
    let button = document.getElementById('wpt-mark-all');
    const header = document.querySelector('[data-testid="chatlist-header"]');
    // The row that holds WhatsApp's own buttons ("New chat" and the menu): the
    // smallest part of the bar that has its last two buttons in it.
    const [one, two] = [...(header?.querySelectorAll('button, [role="button"]') || [])].filter((el) => el !== button).slice(-2);
    let row = one?.parentElement;
    while (two && row && !row.contains(two)) row = row.parentElement;
    if (!count || !row) return button?.remove();
    if (!button) {
      button = markButton('wpt-mark-all', t('markAll'));
      const label = button.lastChild;
      let timer;
      const reset = () => { label.textContent = ''; };
      button.onclick = async () => {
        clearTimeout(timer);
        if (!label.textContent) {
          // Ask first: this sends blue ticks to everybody.
          label.textContent = t('confirmAll', { n: unreadChats().length });
          timer = setTimeout(reset, 5000);
          return;
        }
        label.textContent = t('marking');
        try {
          await markRead(unreadChats());
          reset();
        } catch {
          label.textContent = t('failed');
          timer = setTimeout(reset, 3000);
        }
        drawMarkButtons();
      };
    }
    if (button.parentElement !== row) row.prepend(button);
  }

  function drawMarkOne(chat) {
    let button = document.getElementById('wpt-mark-one');
    const header = document.querySelector('#main [data-testid="conversation-header"]');
    if (!chat || !header) return button?.remove();
    if (!button) {
      button = markButton('wpt-mark-one', t('markOne'));
      button.onclick = async (event) => {
        event.stopPropagation();
        const active = load('WAWebChatCollection').ChatCollection.getActive();
        try { if (active) await markRead([active]); } catch { button.lastChild.textContent = t('failed'); return; }
        drawMarkButtons();
      };
    }
    if (button.parentElement !== header) header.append(button);
  }

  // The chat shown by a row of the chat list or by the group info page, taken from the
  // React component that drew it.
  function chatOfRow(element) {
    const fiberName = Object.keys(element).find((key) => key.startsWith('__reactFiber$'));
    let fiber = fiberName && element[fiberName];
    for (let i = 0; fiber && i < 60; i++, fiber = fiber.return) {
      const id = fiber.memoizedProps?.chat?.id;
      if (id) return load('WAWebChatCollection').ChatCollection.get(id);
    }
    return null;
  }

  // A small button before the green unread number of each chat.
  function updateMarkRows() {
    const on = setting('markRead');
    const badges = on ? [...document.querySelectorAll('#pane-side [data-testid="icon-unread-count"]')] : [];
    for (const button of document.querySelectorAll('.wpt-mark-row')) {
      if (!badges.some((badge) => badge.parentElement === button.parentElement)) button.remove();
    }
    for (const badge of badges) {
      if (badge.parentElement.querySelector(':scope > .wpt-mark-row') || !attempt(() => chatOfRow(badge))) continue;
      const button = markButton('', t('markOne'));
      button.removeAttribute('id');
      button.className = 'wpt-mark-row';
      button.tabIndex = -1; // keyboard users have "Mark as read" in the chat's own menu
      button.style.cssText += ';min-width:0;height:22px;padding:0 2px;margin-inline-end:4px;opacity:.75';
      button.firstChild.setAttribute('width', 20);
      button.firstChild.setAttribute('height', 20);
      // Do not open the chat, start dragging it, or use its keyboard shortcuts.
      for (const type of ['click', 'mousedown', 'pointerdown', 'keydown']) button.addEventListener(type, (event) => event.stopPropagation());
      button.addEventListener('click', async () => {
        // WhatsApp reuses rows for other chats, so look at the moment of the click.
        const chat = attempt(() => chatOfRow(badge));
        if (!chat) return;
        button.disabled = true;
        try { await markRead([chat]); } catch { button.title = t('tryAgain'); }
        button.disabled = false;
        drawMarkButtons();
      });
      badge.before(button);
    }
  }

  function drawMarkButtons() {
    if (document.hidden || !document.querySelector('[data-testid="chatlist-header"], #main')) return;
    const unread = (setting('markRead') && attempt(unreadChats)) || [];
    drawMarkAll(unread.length);
    updateMarkOne();
    updateMarkRows();
  }

  function updateMarkOne() {
    const active = setting('markRead') && document.getElementById('main') &&
      attempt(() => load('WAWebChatCollection').ChatCollection.getActive());
    drawMarkOne(active && active.unreadCount ? active : null);
  }

  // ---------- info about a person ----------

  const COUNTED = new Set(['chat', 'image', 'video', 'ptt', 'ptv', 'audio', 'document', 'sticker', 'location', 'vcard', 'multi_vcard', 'poll_creation', 'event_creation']);
  const MAX_ROWS = 20000;
  const day = (seconds) => new Date(seconds * 1000).toLocaleDateString(lang() === 'en' ? undefined : lang(), { day: 'numeric', month: 'short', year: 'numeric' });

  // From the messages stored on this computer, newest first. The texts stay encrypted.
  async function readActivity(chatId, ids) {
    const { beginningOfChat, endOfChat } = load('WAWebDBMessageUtils');
    const rows = await load('WAWebSchemaMessage').getMessageTable().between(['internalId'], beginningOfChat(chatId), endOfChat(chatId),
      { lowerInclusive: true, upperInclusive: true, reverse: true, limit: MAX_ROWS, shouldDecrypt: false });
    const counted = rows.filter((row) => COUNTED.has(row.type));
    const mine = counted.filter((row) => !String(row.id).startsWith('true_') &&
      idsOf(String(row.author || row.from).replace(/:\d+@/, '@')).some((id) => ids.includes(id)));
    const times = (list) => list.map((row) => row.t).filter(Boolean).sort((a, b) => a - b);
    const polls = counted.filter((row) => row.type === 'poll_creation' && !row.pollHideVoterNames).map((row) => String(row.id));
    let voted = 0;
    for (const poll of polls) {
      const voters = await readVoters(load('WAWebMsgKey').default?.fromString(poll) || load('WAWebMsgKey').fromString(poll));
      if (ids.some((id) => voters.has(id))) voted++;
    }
    return { count: mine.length, times: times(mine), since: times(counted)[0], polls: polls.length, voted };
  }

  async function sharedGroups(contact) {
    await load('WAWebFindCommonGroupsContactAction').findCommonGroups(contact);
    return models(contact.commonGroups).map((chat) => chat.formattedTitle || chat.name).filter(Boolean);
  }

  function personOf(msgId) {
    const msg = load('WAWebMsgCollection').MsgCollection.get(msgId);
    if (!msg) throw new Error(t('errGone'));
    const chatId = msg.id.remote;
    const sender = msg.author || msg.id.participant || chatId;
    const contact = load('WAWebContactCollection').ContactCollection.get(sender);
    const isGroup = String(chatId).endsWith('@g.us');
    const module = isGroup && load('WAWebGroupMetadataCollection');
    const participants = isGroup ? models((module.default || module).get(chatId)?.participants) : [];
    const ids = idsOf(sender);
    const participant = participants.find((p) => idsOf(p.id).some((id) => ids.includes(id)));
    return { chatId, isGroup, contact, participant, ...describe(participant || { id: sender, contact }) };
  }

  function closeCard() {
    document.getElementById('wpt-person')?.remove();
  }

  function openCard({ msgId, device, left, top }) {
    closeCard();
    const dark = document.body.classList.contains('dark');
    const card = make('div', `position:fixed;z-index:10000;width:300px;max-height:70vh;overflow-y:auto;box-sizing:border-box;padding:14px 16px;border-radius:12px;font-size:13px;line-height:1.4;user-select:text;box-shadow:0 6px 24px rgba(0,0,0,.35);background:${dark ? '#233138' : '#fff'};color:${dark ? '#e9edef' : '#111b21'}`);
    card.id = 'wpt-person';
    card.dir = dir();
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', t('personInfo'));
    const place = () => {
      card.style.left = `${Math.max(8, Math.min(left, innerWidth - card.offsetWidth - 8))}px`;
      card.style.top = `${Math.max(8, Math.min(top + 20, innerHeight - card.offsetHeight - 8))}px`;
    };
    // The values can be in another direction than the card, so name the sides.
    const [near, far] = dir() === 'rtl' ? ['right', 'left'] : ['left', 'right'];
    const row = (label, value) => {
      const line = make('div', 'display:flex;gap:12px;padding:5px 0;border-top:1px solid rgba(128,128,128,.25)');
      const text = make('span', `flex:1;text-align:${far};overflow-wrap:anywhere`, value);
      text.dir = 'auto';
      line.append(make('span', 'flex:none;opacity:.7', label), text);
      card.append(line);
      return text;
    };
    // Shows "..." until the value is there. One part failing leaves the rest alone.
    const later = async (label, read) => {
      const text = row(label, '...');
      try { text.textContent = await read(); } catch { text.textContent = t('notAvailable'); }
      place();
    };

    const head = make('div', 'display:flex;gap:8px;align-items:start;margin-bottom:8px');
    const title = make('b', `flex:1;font-size:15px;text-align:${near};overflow-wrap:anywhere`);
    title.dir = 'auto';
    const close = make('button', 'border:0;background:none;color:inherit;font-size:18px;line-height:1;cursor:pointer', '×');
    close.setAttribute('aria-label', t('close'));
    close.onclick = closeCard;
    head.append(title, close);
    card.append(head);
    document.body.append(card);
    try {
      const person = personOf(msgId);
      const { contact, participant, ids } = person;
      title.textContent = person.name || person.phone;
      if (device) row(t('thisMessage'), device);
      if (contact?.pushname && contact.pushname !== person.name) row(t('chosenName'), contact.pushname);
      row(t('phone'), person.phone || t('hiddenPhone'));
      if (contact?.username) row(t('username'), contact.username);
      const phoneId = ids.find((id) => id.endsWith('@c.us'));
      const country = phoneId && attempt(() => load('WAWebCountryCodeUtils').getCountryCodeFromPn(load('WAWebWidFactory').createWid(phoneId)));
      if (country) row(t('country'), attempt(() => new Intl.DisplayNames([lang()], { type: 'region' }).of(country)) || country);
      if (contact?.isBusiness) row(t('account'), t('business'));
      if (person.isGroup) row(t('inGroup'), t(!participant ? 'notMember' : person.isAdmin ? 'admin' : 'member'));
      if (participant?.joinTime > 0) row(t('joined'), day(participant.joinTime));
      if (contact && !person.isMe) {
        later(t('shared'), async () => {
          const names = await sharedGroups(contact);
          return names.length > 5 ? `${names.length}: ${names.slice(0, 5).join(', ')}...` : names.join(', ') || t('none');
        });
      }
      const activity = readActivity(person.chatId, ids);
      later(t('messagesHere'), async () => {
        const { count, since } = await activity;
        return since ? t('since', { n: count, date: day(since) }) : String(count);
      });
      later(t('firstLast'), async () => {
        const { times } = await activity;
        return times.length ? `${day(times[0])} - ${day(times.at(-1))}` : t('none');
      });
      if (person.isGroup) {
        later(t('polls'), async () => {
          const { polls, voted } = await activity;
          return polls ? t('votedIn', { n: voted, total: polls }) : t('noPolls');
        });
      }
      card.append(make('div', 'margin-top:8px;font-size:11px;opacity:.7', t('onlyStored')));
    } catch (err) {
      title.textContent = t('notAvailable');
      card.append(make('div', '', err.message));
    }
    place();
  }

  document.addEventListener('wpt-person', (event) => openCard(JSON.parse(event.detail)));
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest?.('#wpt-person')) closeCard();
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !document.getElementById('wpt-person')) return;
    event.stopPropagation(); // Escape would also close the chat
    closeCard();
  }, true);

  // ---------- finding the open "View votes" panel ----------

  // The poll shown by a panel, taken from the React component that drew it.
  function pollKeyOf(element) {
    const fiberName = Object.keys(element).find((key) => key.startsWith('__reactFiber$'));
    let fiber = fiberName && element[fiberName];
    for (let i = 0; fiber && i < 15; i++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (props?.msgKey && typeof props.onViewAllVotes === 'function') return props.msgKey;
    }
    return null;
  }

  function findPanel() {
    const byMarker = document.querySelectorAll('[data-testid="poll-details-drawer"]');
    // If WhatsApp ever drops the marker, check each of its panels instead.
    for (const element of byMarker.length ? byMarker : document.querySelectorAll('.copyable-area')) {
      const pollKey = pollKeyOf(element);
      if (pollKey) return { element, pollKey };
    }
    return null;
  }

  // Polls can be set to hide who voted; do not work around that.
  function hidesVoters(pollKey) {
    return pollOf(pollKey)?.pollHideVoterNames === true;
  }

  // ---------- the list ----------

  const make = (tag, style, text = '') => {
    const el = document.createElement(tag);
    el.style.cssText = style;
    el.textContent = text;
    return el;
  };

  const MAX_MENTIONS = 250;
  const BUTTON = 'background:#128c7e;color:#fff;border:0;border-radius:14px;padding:5px 14px;font-weight:600;cursor:pointer';

  function createBox(pollKey) {
    const box = make('div', 'flex:none;display:flex;flex-direction:column;max-height:45%;box-sizing:border-box;padding:12px 24px;border-bottom:1px solid rgba(128,128,128,.35);font-size:14px;color:inherit');
    box.id = BOX_ID;
    box.dir = dir();
    const head = make('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;flex:none');
    const title = make('button', 'flex:1 0 auto;max-width:100%;text-align:start;font-weight:600;font-size:15px;color:#e53935;cursor:pointer;background:none;border:0;padding:4px 0');
    const copy = make('button', BUTTON, t('copy'));
    const excel = make('button', BUTTON, t('excel'));
    excel.title = t('excelTitle');
    const remind = make('button', BUTTON, t('remind'));
    head.append(title, copy, excel, remind);

    const form = make('div', 'display:none;flex:none;margin-top:8px');
    const message = make('textarea', 'width:100%;height:54px;box-sizing:border-box;padding:6px;border:1px solid rgba(128,128,128,.5);border-radius:6px;background:transparent;color:inherit;font:inherit;resize:vertical');
    message.value = t('reminder');
    message.dir = 'auto';
    const send = make('button', `${BUTTON};margin-top:6px`);
    form.append(message, send);
    const note = make('div', 'flex:none;font-size:12px;opacity:.75;margin-top:4px');
    const list = make('div', 'overflow-y:auto;min-height:0;margin-top:6px;user-select:text');
    box.append(head, form, note, list);
    // Keep WhatsApp's keyboard shortcuts away from what is typed here.
    for (const type of ['keydown', 'keypress', 'keyup', 'paste']) form.addEventListener(type, (e) => e.stopPropagation());

    let open = true;
    let heading = t('noVote');
    let text = '';
    let people = []; // who a reminder would mention
    let everyone = [];
    const drawTitle = () => { title.textContent = `${open ? '▾' : '▸'} ${heading}`; };
    title.onclick = () => {
      open = !open;
      list.style.display = open ? '' : 'none';
      drawTitle();
    };
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = t('copied');
      } catch {
        copy.textContent = t('copyFailed');
      }
      setTimeout(() => { copy.textContent = t('copy'); }, 1500);
    };

    excel.onclick = () => downloadVotes(pollKey, everyone);
    remind.onclick = () => { form.style.display = form.style.display === 'none' ? '' : 'none'; };
    send.onclick = async () => {
      send.disabled = true;
      send.textContent = t('sending');
      try {
        await sendReminder(pollKey, people, message.value);
        form.style.display = 'none';
        remind.textContent = t('sent');
        setTimeout(() => { remind.textContent = t('remind'); }, 3000);
      } catch (err) {
        note.textContent = t('notSent', { error: err.message });
      }
      send.disabled = false;
      drawSend();
    };
    const drawSend = () => {
      if (send.disabled) return;
      send.textContent = t('sendReminder', { n: people.length });
    };

    let shown = null;
    box.show = (result) => {
      const key = JSON.stringify(result);
      if (key === shown) return; // keep the scroll position and selection
      shown = key;
      const { missing = [], members = [], total, unmatched, error } = result;
      everyone = members;
      people = missing.filter((m) => !m.isMe);
      drawSend();
      text = missing.map((m) => [m.name, m.phone].filter(Boolean).join(' | ')).join('\n');
      heading = error ? t('notAvailableVotes') : missing.length ? t('missing', { n: missing.length, total }) : t('everyoneVoted');
      copy.style.display = missing.length ? '' : 'none';
      excel.style.display = members.length ? '' : 'none';
      const canRemind = people.length > 0 && people.length <= MAX_MENTIONS;
      remind.style.display = canRemind ? '' : 'none';
      if (!canRemind) form.style.display = 'none';
      note.textContent = error
        ? t('error', { error })
        : unmatched
          ? t('unmatched', { n: unmatched })
          : '';
      list.replaceChildren(...missing.map((m) => {
        const row = make('div', 'display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-top:1px solid rgba(128,128,128,.15)');
        const name = make('span', 'overflow-wrap:anywhere', m.name || m.phone);
        name.dir = 'auto';
        row.append(name);
        if (m.name && m.phone) {
          const phone = make('span', 'opacity:.7;white-space:nowrap', m.phone);
          phone.dir = 'ltr';
          row.append(phone);
        }
        return row;
      }));
      drawTitle();
    };
    drawTitle();
    return box;
  }

  // ---------- keeping it up to date ----------

  let current = null; // { box, poll } for the panel that is open now

  async function refresh(box, pollKey) {
    let result;
    try {
      result = await findMissing(pollKey);
    } catch (err) {
      result = { error: err.message };
    }
    if (current?.box === box) box.show(result);
  }

  // Another language was chosen in the popup: everything is drawn again.
  let drawnIn = lang();
  function checkLanguage() {
    if (drawnIn === lang()) return;
    drawnIn = lang();
    closeCard();
    for (const button of document.querySelectorAll('#wpt-mark-all, #wpt-mark-one, .wpt-mark-row, #wpt-export-members')) button.remove();
    current?.box.remove();
    current = null;
  }

  function update() {
    checkLanguage();
    const panel = findPanel();
    const enabled = JSON.parse(document.documentElement.dataset.wptSettings || '{}').pollList !== false;
    const usable = enabled && panel && String(panel.pollKey.remote).endsWith('@g.us') && !hidesVoters(panel.pollKey);
    if (!usable) {
      current?.box.remove();
      current = null;
      return;
    }
    const { element, pollKey } = panel;
    const poll = String(pollKey);
    if (current && current.poll === poll && element.contains(current.box)) return;

    current?.box.remove();
    const box = createBox(pollKey);
    current = { box, poll, pollKey };
    // Between the header and WhatsApp's own scrolling list of voters.
    element.insertBefore(box, element.lastElementChild);
    refresh(box, pollKey);
  }

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      update();
      updateMarkOne();
      updateMarkRows();
      updateExportButton();
    }, 100);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // New votes appear while the panel is open, and the popup switch applies.
  setInterval(() => {
    update();
    drawMarkButtons();
    if (current?.box.isConnected && !document.hidden) refresh(current.box, current.pollKey);
  }, REFRESH_MS);
})();
