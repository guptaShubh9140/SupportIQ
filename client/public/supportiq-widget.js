(() => {
  const script = document.currentScript;
  const workspace = script?.dataset.workspace;
  if (!script || !workspace || !/^[a-f0-9]{24}$/i.test(workspace)) return;
  const url = new URL("/chat.html", script.src);
  url.searchParams.set("workspace", workspace);

  function mount() {
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483600;display:block";
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      button { background:#6846e9;color:white;cursor:pointer;display:flex;gap:9px;align-items:center;
        border:0;border-radius:32px;padding:15px 20px;font:600 15px/1.3 system-ui;box-shadow:0 6px 24px #38259240 }
      button:hover {background:#5638cf}
      iframe { display:block; width:min(384px,calc(100vw - 32px));height:min(600px,calc(100dvh - 32px));
        border:0;border-radius:20px;background:white;box-shadow:0 14px 60px #15122d35 }
      [hidden] {display:none}
    `;
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", "Open support chat");
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-13 8l-5 1 1-5A9 9 0 1 1 21 12Z"/><path d="M8 12h.1m3.9 0h.1m3.9 0h.1"/></svg>Chat with us';
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "Support chat";
    frame.referrerPolicy = "origin";
    root.append(style, button, frame);
    document.body.append(host);
    button.onclick = () => {
      if (!frame.hasAttribute("src")) frame.src = url.href;
      button.hidden = true;
      frame.hidden = false;
      button.setAttribute("aria-expanded", "true");
      frame.focus();
    };
    // The embedding page never receives messages, session credentials or ticket data.
    window.addEventListener("message", event => {
      if (event.origin !== url.origin || event.source !== frame.contentWindow || event.data !== "supportiq:close") return;
      frame.hidden = true;
      button.hidden = false;
      button.setAttribute("aria-expanded", "false");
      button.focus();
    });
  }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
})();
