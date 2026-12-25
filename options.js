// Every switch in the popup. Shared by popup.js and bridge.js.
const OPTIONS = [
  { key: 'pollList', group: 'Polls', default: true, label: "Show who didn't vote", hint: 'In the "View votes" panel of group polls' },
  { key: 'keepDeleted', group: 'Messages', default: true, label: 'Show deleted messages', hint: 'Text deleted while WhatsApp Web is open' },
  { key: 'keepEdits', group: 'Messages', default: true, label: 'Show text before edits', hint: 'Edits made while WhatsApp Web is open' },
  { key: 'saveNotes', group: 'Messages', default: true, label: 'Keep them after a refresh', hint: 'Saved on this computer for 30 days, not encrypted. Chats with disappearing messages are never saved' },
  { key: 'showDevice', group: 'Messages', default: true, label: 'Show sending device', hint: 'A symbol next to the time: iPhone, Android or computer. Click it for info about the person' },
  { key: 'markRead', group: 'Messages', default: true, label: 'Mark-as-read buttons', hint: 'A ✓✓ next to each unread chat, one above the list for all chats, and one in an open unread chat. They send blue ticks' },
  { key: 'hideRead', group: 'Privacy', default: false, label: "Don't send blue ticks", hint: 'Chats stay unread. To send them, right-click the chat and choose "Mark as read"' },
  { key: 'hideStatus', group: 'Privacy', default: false, label: 'Hide status views', hint: "People won't see that you viewed their status here" },
  { key: 'hideTyping', group: 'Privacy', default: false, label: 'Hide "typing..." and "recording..."', hint: '' },
  { key: 'hideOnline', group: 'Privacy', default: false, label: 'Hide "online"', hint: "You may not see when others are online. Your phone still shows you online when you use it" },
  { key: 'blurChats', group: 'Blur until hover', default: false, label: 'Chat list', hint: '' },
  { key: 'blurMessages', group: 'Blur until hover', default: false, label: 'Messages', hint: '' },
];

// Saved deleted / edited messages are stored under this prefix, one entry each.
const NOTE_PREFIX = 'note:';

const DEFAULTS = Object.fromEntries(OPTIONS.map((option) => [option.key, option.default]));
