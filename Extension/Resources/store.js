// Remembers the media data Instagram has already loaded in this tab.
(() => {
  const { collect, parseResponse, pictureKey } = globalThis.InstantSaveMedia;
  const LIMIT = 1500; // entries of each kind; the oldest go first
  const media = new Map(); // by id
  const reels = new Map(); // Stories and Highlights, by "highlight:<id>", user id or @username

  const users = new Map(); // profiles, by username
  const shares = new Map(); // posts sent in chats, by their preview picture

  function put(map, key, value) {
    map.delete(key);
    map.set(key, value);
    if (map.size > LIMIT) map.delete(map.keys().next().value);
  }

  function add(text) {
    for (const node of parseResponse(text)) {
      collect(node, (id, item) => put(media, id, item), (key, reel) => put(reels, key, reel), (name, user) => put(users, name, { ...users.get(name), ...user }), (key, target) => put(shares, key, target));
    }
  }

  document.addEventListener("instantsave:data", (event) => {
    if (typeof event.detail === "string") setTimeout(() => add(event.detail), 0);
  });

  const read = new WeakSet();
  /** Data embedded in the page's HTML, read only when it's needed. */
  function addEmbedded() {
    for (const script of document.querySelectorAll('script[type="application/json"]')) {
      if (read.has(script)) continue;
      read.add(script);
      if (/"(?:video_versions|image_versions2|hd_profile_pic_url_info|target_url)"/.test(script.textContent)) add(script.textContent);
    }
  }

  function lookup(map, key) {
    if (!map.has(key)) addEmbedded();
    return map.get(key) || null;
  }

  globalThis.InstantSaveStore = {
    media: (id) => lookup(media, id),
    reel: (key) => lookup(reels, key),
    user: (name) => lookup(users, name),
    share: (picture) => lookup(shares, pictureKey(picture)),
  };
})();
