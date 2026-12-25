<h1><img src="icons/icon128.png" width="48" align="top" alt=""> WhatsApp Web ++</h1>

A Chrome extension that adds privacy and useful features to WhatsApp Web.

**Privacy** (on by default)
- No blue ticks: read messages without the sender knowing
- No "typing..." or "recording..."
- No "online"
- View statuses without appearing in the viewers list
- Blur chats and messages until you point at them (off by default)

**Messages**
- See deleted messages, and the text before an edit
- See if a message was sent from an iPhone, Android or computer
- Click for info about the person
- ✓✓ buttons to mark one chat or all chats as read

**Groups**
- See who didn't vote in a poll, and remind them
- Export members and poll results to Excel

Works in English, Hebrew, Arabic, Russian, Spanish, French and Portuguese. Each feature has a switch in the popup, except the member export.

## Pictures

| Privacy options | Deleted and edited messages |
| :---: | :---: |
| <img src="screenshots/privacy.png" width="300" alt="Privacy switches in the popup"> | <img src="screenshots/deleted-messages.png" width="320" alt="The text of deleted and edited messages"> |
| **Info about a person and their device** | **Mark one chat or all chats as read** |
| <img src="screenshots/info-card.png" width="260" alt="Info card about a person"> | <img src="screenshots/chat-list.png" width="320" alt="Tick buttons in the chat list"> |
| **Who didn't vote in a poll** | **Export group members** |
| <img src="screenshots/poll.png" width="320" alt="People who didn't vote, inside View votes"> | <img src="screenshots/group-members.png" width="320" alt="Export button on the group info page"> |

## Install

1. [Download the latest release](https://github.com/OxB0/whatsapp-web-plus-plus/releases/latest/download/whatsapp-web-plus-plus.zip) and unzip it, or clone the repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder.
4. Refresh WhatsApp Web.

## Good to know

- With blue ticks off, chats stay unread until you click ✓✓. That click does send blue ticks.
- With "online" hidden, you may not see when others are online. Your phone still shows you online when you use it.
- **No data collection.** There is no server; everything stays on your computer.
- Deleted and edited messages are caught only while WhatsApp Web is open. They are saved unencrypted for 30 days, and you can delete them in the popup.
- A WhatsApp update can break a feature. The popup warns you when it notices.
- Unofficial and not connected to WhatsApp. Use it at your own risk.

## Inspired by

[whatsapp-web-incognito](https://github.com/tomer8007/whatsapp-web-incognito) and [WhatsApp-Web-Plus](https://github.com/Schwartzblat/WhatsApp-Web-Plus). The code here is written separately.

The pictures show test chats, not real people.
