# Claude Chat Exporter

Export your [Claude.ai](https://claude.ai) conversations as Markdown files with a single click. The script injects an **Export** button into Claude's UI, right next to the Share button.

![Export button in Claude UI](screenshot.png)

## Features

- One-click export of the current conversation to a `.md` file
- Captures both your messages and Claude's responses in order
- Includes timestamps on human messages (fetched from Claude's API)
- Names the file after the conversation title automatically
- Works as a bookmarklet — no extension install required

## Installation

Create a new bookmark in your browser and paste the following as the URL:

```javascript
javascript:(async()=>{
  const s=document.createElement('script');
  s.src='https://cdn.jsdelivr.net/gh/e-labInnovations/claude-chat-exporter@main/main.js';
  s.onload=()=>console.log('Claude exporter loaded');
  s.onerror=(e)=>console.error('Failed to load script',e);
  document.head.appendChild(s);
})();
```

Name it something like **Claude Export** and save it to your bookmarks bar.

## Usage

1. Open any conversation on [claude.ai](https://claude.ai).
2. Click the **Claude Export** bookmark you created.
3. An **Export** button appears in the top-right action bar (next to **Share**).
4. Click **Export** — your conversation downloads as a Markdown file.

The button shows progress while it runs (e.g. `↓ 5H / 5C` meaning 5 human and 5 Claude messages captured), then resets after the download.

## How it works

The script:
1. Fetches the conversation metadata via Claude's internal API to get message timestamps and the conversation title.
2. Temporarily intercepts `navigator.clipboard.writeText` / `write` to capture text from Claude's own copy buttons.
3. Programmatically clicks every message's copy button — first human, then Claude — and pairs them up.
4. Builds a Markdown document and triggers a download.

No data leaves your browser.

## Credits

Inspired by and adapted from [agarwalvishal/claude-chat-exporter](https://github.com/agarwalvishal/claude-chat-exporter). Thanks for the original idea and approach.
