function setupClaudeExporter() {
  // ── Preserve originals once ───────────────────────────────────────────────
  const originalWriteText = navigator.clipboard.writeText.bind(
    navigator.clipboard,
  );
  const originalWrite = navigator.clipboard.write.bind(navigator.clipboard);

  const SELECTORS = {
    copyButton: 'button[data-testid="action-bar-copy"]',
    conversationTitle:
      '[data-testid="chat-title-button"] .truncate, button[data-testid="chat-title-button"] div.truncate',
    messageActionsGroup: '[role="group"][aria-label="Message actions"]',
    feedbackButton: 'button[aria-label="Give positive feedback"]',
    actionsBar: '[data-testid="wiggle-controls-actions"]',
    shareButton: '[data-testid="wiggle-controls-actions-share"]',
  };

  const DELAYS = { copy: 120 };

  // ── Per-export state (reset on every click) ───────────────────────────────
  let capturedResponses = [];
  let humanMessages = [];
  let conversationData = null;
  let currentCapture = null;
  let interceptorActive = false;

  // ── Clipboard interceptors (installed once, gated by interceptorActive) ───

  navigator.clipboard.writeText = async function (text) {
    if (interceptorActive && text) {
      const type = currentCapture === humanMessages ? "user" : "claude";
      console.log(
        `📋 [writeText] Captured ${type} #${currentCapture.length + 1}`,
      );
      currentCapture.push({ type, content: text });
      updateButtonState();
    }
    return originalWriteText(text);
  };

  navigator.clipboard.write = async function (items) {
    if (interceptorActive && items?.length) {
      try {
        for (const item of items) {
          // ClipboardItem exposes text/plain most of the time
          for (const mimeType of ["text/plain", "text/html"]) {
            if (item.types?.includes(mimeType)) {
              const blob = await item.getType(mimeType);
              const text = await blob.text();
              if (text) {
                const type =
                  currentCapture === humanMessages ? "user" : "claude";
                console.log(
                  `📋 [write/${mimeType}] Captured ${type} #${currentCapture.length + 1}`,
                );
                currentCapture.push({ type, content: text });
                updateButtonState();
                break; // take first matching mime, don't double-push
              }
            }
          }
        }
      } catch (err) {
        console.warn("Could not read ClipboardItem:", err);
      }
    }
    return originalWrite(items);
  };

  // ── Utilities ─────────────────────────────────────────────────────────────

  function delay(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function downloadMarkdown(content, filename) {
    const blob = new Blob([content], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }

  function formatTimestamp(isoString) {
    if (!isoString) return null;
    return new Date(isoString).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  async function fetchConversationData() {
    try {
      const conversationId = window.location.pathname.split("/").pop();
      const orgId = document.cookie.match(/lastActiveOrg=([^;]+)/)?.[1];
      if (!conversationId || !orgId) {
        console.warn("Could not get conversation/org ID");
        return null;
      }
      const url = `/api/organizations/${orgId}/chat_conversations/${conversationId}?tree=true&rendering_mode=messages&render_all_tools=true`;
      const res = await fetch(url, {
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        console.warn(`API error: ${res.status}`);
        return null;
      }
      return await res.json();
    } catch (e) {
      console.warn("fetchConversationData failed:", e);
      return null;
    }
  }

  function getMessageTimestamps(data) {
    const map = new Map();
    if (!data?.chat_messages) return map;
    for (const msg of data.chat_messages) {
      if (msg.sender === "human") {
        const text = msg.content
          ?.map((c) => c.text ?? "")
          .join("")
          .trim();
        if (text) map.set(text, formatTimestamp(msg.created_at));
      }
    }
    return map;
  }

  function getConversationTitle() {
    if (conversationData?.name) {
      const t = conversationData.name.trim();
      if (t && t !== "New conversation")
        return t
          .replace(/[<>:"/\\|?*]/g, "_")
          .replace(/\s+/g, "_")
          .replace(/_{2,}/g, "_")
          .replace(/^_+|_+$/g, "")
          .toLowerCase()
          .substring(0, 100);
    }
    const el = document.querySelector(SELECTORS.conversationTitle);
    const t = el?.textContent?.trim();
    if (!t || t === "Claude" || t.includes("New conversation"))
      return "claude_conversation";
    return t
      .replace(/[<>:"/\\|?*]/g, "_")
      .replace(/\s+/g, "_")
      .replace(/_{2,}/g, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase()
      .substring(0, 100);
  }

  function getCopyButtons(claudeOnly) {
    const groups = document.querySelectorAll(SELECTORS.messageActionsGroup);
    const btns = [];
    groups.forEach((g) => {
      const hasFeedback = !!g.querySelector(SELECTORS.feedbackButton);
      if (hasFeedback === claudeOnly) {
        const b = g.querySelector(SELECTORS.copyButton);
        if (b) btns.push(b);
      }
    });
    return btns;
  }

  async function triggerCopyButtons(buttons) {
    for (let i = 0; i < buttons.length; i++) {
      if (buttons[i].offsetParent !== null) {
        buttons[i].scrollIntoView({ behavior: "instant", block: "nearest" });
        buttons[i].click();
        console.log(`🖱️ Clicked copy button ${i + 1}/${buttons.length}`);
      }
      if (i < buttons.length - 1) await delay(DELAYS.copy);
    }
  }

  async function waitForCaptures(targetArray, expectedCount) {
    const maxWait = 3000,
      step = 100;
    let elapsed = 0;
    while (elapsed < maxWait) {
      if (targetArray.length >= expectedCount) {
        console.log(`✅ Captured ${expectedCount} in ${elapsed}ms`);
        return;
      }
      await delay(step);
      elapsed += step;
    }
    console.warn(`⚠️ Timeout: captured ${targetArray.length}/${expectedCount}`);
  }

  function buildMarkdown(timestamps) {
    let md = "# Conversation with Claude\n\n";
    const max = Math.max(humanMessages.length, capturedResponses.length);
    for (let i = 0; i < max; i++) {
      if (i < humanMessages.length && humanMessages[i].content) {
        const ts = timestamps?.get(humanMessages[i].content?.trim());
        md += `${ts ? `## Human (${ts}):` : "## Human:"}\n\n${humanMessages[i].content}\n\n---\n\n`;
      }
      if (i < capturedResponses.length)
        md += `## Claude:\n\n${capturedResponses[i].content}\n\n---\n\n`;
    }
    return md;
  }

  // ── Button helpers ────────────────────────────────────────────────────────

  const EXPORT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"
      style="flex-shrink:0;margin-right:3px;">
      <path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>
    </svg>`;

  function setButtonLoading(msg) {
    const btn = document.getElementById("claude-export-btn");
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = msg;
    }
  }

  function resetButton() {
    const btn = document.getElementById("claude-export-btn");
    if (!btn) return;
    btn.disabled = false;
    btn.innerHTML = `${EXPORT_ICON}Export`;
  }

  function updateButtonState() {
    if (!interceptorActive) return;
    const h = humanMessages.length,
      c = capturedResponses.length;
    setButtonLoading(`↓ ${h}H / ${c}C`);
  }

  // ── Main export handler ───────────────────────────────────────────────────

  async function handleExportClick() {
    // Reset per-export state
    capturedResponses = [];
    humanMessages = [];
    conversationData = null;
    interceptorActive = true;

    try {
      setButtonLoading("Fetching…");
      conversationData = await fetchConversationData();
      const timestamps = getMessageTimestamps(conversationData);
      if (conversationData)
        console.log(`📅 Got timestamps for ${timestamps.size} human messages`);

      const humanBtns = getCopyButtons(false);
      const claudeBtns = getCopyButtons(true);
      if (!humanBtns.length && !claudeBtns.length)
        throw new Error("No copy buttons found!");

      // Phase 1 – human messages
      setButtonLoading("Copying…");
      currentCapture = humanMessages;
      await triggerCopyButtons(humanBtns);
      await waitForCaptures(humanMessages, humanBtns.length);

      // Phase 2 – Claude responses
      currentCapture = capturedResponses;
      await triggerCopyButtons(claudeBtns);
      await waitForCaptures(capturedResponses, claudeBtns.length);

      interceptorActive = false;
      if (!humanMessages.length && !capturedResponses.length)
        throw new Error("No messages captured!");

      const md = buildMarkdown(timestamps);
      const filename = `${getConversationTitle()}.md`;
      downloadMarkdown(md, filename);
      setButtonLoading(`✅ Saved!`);
      console.log(`🎉 Exported → ${filename}`);
    } catch (err) {
      interceptorActive = false;
      setButtonLoading(`❌ ${err.message}`);
      console.error("Export failed:", err);
    } finally {
      setTimeout(resetButton, 2500);
    }
  }

  // ── Inject button ─────────────────────────────────────────────────────────

  function injectExportButton() {
    if (document.getElementById("claude-export-btn")) return;

    const actionsBar = document.querySelector(SELECTORS.actionsBar);
    if (!actionsBar) {
      setTimeout(injectExportButton, 500);
      return;
    }

    const shareBtn = actionsBar.querySelector(SELECTORS.shareButton);
    const exportBtn = document.createElement("button");
    exportBtn.id = "claude-export-btn";
    exportBtn.type = "button";
    if (shareBtn) exportBtn.className = shareBtn.className;
    exportBtn.title = "Export conversation as Markdown";
    exportBtn.innerHTML = `${EXPORT_ICON}Export`;
    exportBtn.addEventListener("click", handleExportClick);

    shareBtn
      ? actionsBar.insertBefore(exportBtn, shareBtn)
      : actionsBar.appendChild(exportBtn);
    console.log("✅ Export button injected");
  }

  injectExportButton();
}

setupClaudeExporter();
