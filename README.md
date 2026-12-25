# <img src="icons/icon.svg" width="32" alt=""> WhatsApp Poll Tracker

A Chrome extension that adds what is missing from WhatsApp Web, starting with **who didn't vote in a poll**.

<img src="screenshots/poll.png" width="300" alt="The list of people who didn't vote, inside View votes"> <img src="screenshots/chat-list.png" width="300" alt="Mark-as-read buttons in the chat list">

<img src="screenshots/group-members.png" width="300" alt="The export button on the group info page">

(Test chats, not real people.)

## Features

**Polls and groups**
- See who didn't vote, inside WhatsApp's own "View votes" panel
- Copy the list, save it for Excel, or send one reminder that mentions them
- Export a group's members (name, phone, admin) from the group info page

**Messages**
- Keep showing messages that were deleted, and the text before an edit
- See which kind of device a message was sent from, and click it for info about the person
- ✓✓ buttons to mark one chat or all chats as read

**Privacy** (off until you turn them on)
- Don't send blue ticks
- Hide status views, "typing...", "recording..." and "online"
- Blur the chat list or the messages until you point at them

Everything has a switch in the extension's popup, except the member export button.

## Install

1. Download this repository (**Code > Download ZIP**) and unzip it, or clone it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder.
4. Refresh WhatsApp Web.

After changing or updating the files, open the popup, click **Update now** and refresh WhatsApp Web.

## Good to know

- It has no server and collects nothing. It only sends a message when you click **Send** on a reminder.
- Deleted and edited messages are only caught while WhatsApp Web is open. They are saved **unencrypted** on your computer for 30 days, and you can delete them in the popup.
- The mark-as-read buttons send blue ticks, even when "Don't send blue ticks" is on.
- It uses WhatsApp Web's internal code, so a WhatsApp update can break a feature. The popup tells you when it notices that.
- This is not an official WhatsApp product. Use it at your own risk: WhatsApp's terms do not allow unofficial changes to its app.

## Files

| File | What it does |
| --- | --- |
| `content.js` | Poll list, member export, mark-as-read buttons, info card |
| `features.js` | Deleted and edited messages, sending device, privacy options |
| `bridge.js` | Connects the page with the saved settings and messages |
| `options.js` | The list of switches |
| `popup.*` | The popup |
| `blur.css` | Blurring |
| `console_script.js` | Only the poll list, for pasting into the console without the extension |
