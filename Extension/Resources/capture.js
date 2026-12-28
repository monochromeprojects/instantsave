// Runs in the page itself: passes a copy of the media data Instagram loads to the extension's own scripts.
(() => {
  const forward = (text) => {
    if (typeof text !== "string" || !/"(?:video_versions|image_versions2|hd_profile_pic_url_info)"/.test(text)) return;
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
})();
