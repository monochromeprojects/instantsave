// Runs in the page itself: passes a copy of the media data Instagram loads to the extension's own scripts.
(() => {
  const forward = (text) => {
    if (typeof text !== "string" || !/"(?:video_versions|image_versions2|hd_profile_pic_url_info|target_url)"/.test(text)) return;
    document.dispatchEvent(new CustomEvent("instantsave:data", { detail: text }));
  };
  const relevant = (url) => /\/(?:graphql|api|ajax)\//.test(String(url));

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (relevant(url)) {
      this.addEventListener("load", () => {
        try {
          if (this.responseType === "" || this.responseType === "text") forward(this.responseText);
          else if (this.responseType === "json") forward(JSON.stringify(this.response));
        } catch {}
      }, { once: true });
    }
    return open.apply(this, arguments);
  };

  const originalFetch = window.fetch;
  window.fetch = function (input) {
    const result = originalFetch.apply(this, arguments);
    if (relevant((input && input.url) || input)) {
      result.then((response) => response.clone().text()).then(forward).catch(() => {});
    }
    return result;
  };

  // MARK: Posts sent in chats

  // Messages that arrive live don't come through the requests above, but Instagram's components hold their
  // data. The extension asks with an event on the message's picture; the answer is the address of the post.
  const POST_URL = /^(?:https:\/\/(?:www\.)?instagram\.com)?\/(?:[\w.]+\/)?(?:p|reels?|tv)\/[\w-]+/;
  const SKIPPED = new Set(["return", "child", "sibling", "alternate", "stateNode", "_owner", "queue", "environment", "__fragmentOwner"]);
  const pathOf = (url) => new URL(url, location.origin).pathname;

  /** Looks through a component's own data, nearest first, for a shared post. */
  function sharedPost(fiber, picture, isInMessage) {
    const queue = [fiber.memoizedProps, fiber.memoizedState, fiber.updateQueue && fiber.updateQueue.memoCache];
    const seen = new Set();
    for (let i = 0; i < queue.length && i < 3000; i++) {
      const value = queue[i];
      if (!value || typeof value !== "object" || seen.has(value) || value instanceof Node || value === window) continue;
      seen.add(value);
      const preview = value.preview_image || value.xmaPreviewImage;
      if (typeof value.target_url === "string" && POST_URL.test(value.target_url)) {
        if (preview && preview.url ? pathOf(preview.url) === pathOf(picture) : isInMessage) return value.target_url;
        continue;
      }
      for (const key of Object.keys(value)) {
        if (SKIPPED.has(key)) continue;
        const child = value[key];
        if (isInMessage && typeof child === "string" && POST_URL.test(child)) return child;
        if (child && typeof child === "object") queue.push(child);
      }
    }
    return null;
  }

  document.addEventListener("instantsave:ask", (event) => {
    const image = event.target;
    let row = image;
    for (let i = 0; i < Number(event.detail) && row.parentElement; i++) row = row.parentElement;
    let answer = null;
    try {
      const key = Object.keys(image).find((name) => name.startsWith("__reactFiber$"));
      let isInMessage = true;
      for (let fiber = image[key], i = 0; fiber && i < 80 && !answer; fiber = fiber.return, i++) {
        // Past the message, other messages' data comes into reach: from there the picture has to match.
        if (fiber.stateNode instanceof Element && (fiber.stateNode === row || !row.contains(fiber.stateNode))) isInMessage = false;
        answer = sharedPost(fiber, image.currentSrc || image.src, isInMessage);
      }
    } catch {}
    if (answer) image.dispatchEvent(new CustomEvent("instantsave:answer", { detail: answer }));
  }, true);
})();
