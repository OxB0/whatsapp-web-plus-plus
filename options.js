// Every switch in the popup. Shared by popup.js and bridge.js.
const OPTIONS = [
  { key: 'pollList', group: 'polls', default: true },
  { key: 'keepDeleted', group: 'messages', default: true },
  { key: 'keepEdits', group: 'messages', default: true },
  { key: 'saveNotes', group: 'messages', default: true },
  { key: 'showDevice', group: 'messages', default: true },
  { key: 'markRead', group: 'messages', default: true },
  { key: 'hideRead', group: 'privacy', default: false },
  { key: 'hideStatus', group: 'privacy', default: false },
  { key: 'hideTyping', group: 'privacy', default: false },
  { key: 'hideOnline', group: 'privacy', default: false },
  { key: 'blurChats', group: 'blur', default: false },
  { key: 'blurMessages', group: 'blur', default: false },
];

// Saved deleted / edited messages are stored under this prefix, one entry each.
const NOTE_PREFIX = 'note:';

// language: '' follows Chrome.
const DEFAULTS = { language: '', ...Object.fromEntries(OPTIONS.map((option) => [option.key, option.default])) };
