// Pure helpers: Instagram URLs and media data. No DOM access, so Node can test them.
(function (root) {
  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

  /** Instagram shortcodes are the media id written in base 64. */
  function shortcodeToId(code) {
    // Private posts carry 28 extra characters after the real shortcode.
    const short = code.length > 28 ? code.slice(0, -28) : code;
    let id = 0n;
    for (const char of short) id = id * 64n + BigInt(ALPHABET.indexOf(char));
    return id.toString();
  }

  /** What an instagram.com path points at, or null. */
  function parsePath(path) {
    let m = path.match(/^\/stories\/highlights\/(\d+)/);
    if (m) return { kind: "highlight", id: m[1] };
    m = path.match(/^\/stories\/([^/]+)(?:\/(\d+))?/);
    if (m) return { kind: "story", user: m[1], id: m[2] || null };
    m = path.match(/^\/(?:[^/]+\/)?(?:p|reels?|tv)\/([\w-]+)/);
    if (m && m[1] !== "audio") return { kind: "post", code: m[1], id: shortcodeToId(m[1]) };
    return null;
  }

  const NOT_PROFILES = new Set(["p", "reel", "reels", "tv", "stories", "explore", "direct", "accounts", "archive", "about", "legal", "developer", "notifications", "your_activity", "web", "emails", "challenge", "session", "api", "ajax", "graphql", "threads", "ads"]);

  /** The username if a path is someone's profile (any of its tabs), or null. */
  function profileOf(path) {
    const m = path.match(/^\/([\w.]+)\/?(?:(?:reels|tagged|saved|reposts)\/?)?$/);
    return m && !NOT_PROFILES.has(m[1]) ? m[1] : null;
  }

  const widest = (list) =>
    (list || []).reduce((best, v) => (!best || (v.width || 0) > (best.width || 0) ? v : best), null);

  /** The files in one media object: one for a photo or video, several for a carousel. */
  function filesOf(media, { story = false } = {}) {
    const user = (media.user && media.user.username) || "instagram";
    const id = media.pk || String(media.id || "").split("_")[0];
    const base = `${user}_${story ? `story_${id}` : media.code || id}`;
    const parts = media.carousel_media && media.carousel_media.length ? media.carousel_media : [media];
    return parts
      .map((part, i) => {
        const images = (part.image_versions2 && part.image_versions2.candidates) || [];
        const video = widest(part.video_versions);
        const source = video || widest(images);
        if (!source) return null;
        const small = images.length ? images[images.length - 1] : null;
        return {
          url: source.url,
          isVideo: Boolean(video),
          thumb: small && small.url,
          takenAt: part.taken_at || media.taken_at || null,
          name: parts.length > 1 ? `${base}_${i + 1}` : base,
        };
      })
      .filter(Boolean);
  }

  /** True when a media object has everything needed to save it (some lists only carry previews). */
  function isComplete(media) {
    if (media.media_type === 8 || (media.carousel_media && media.carousel_media.length)) {
      return Boolean(media.carousel_media && media.carousel_media.length) && media.carousel_media.every(isComplete);
    }
    if (media.media_type === 2) return Boolean(media.video_versions && media.video_versions.length);
    return Boolean(media.video_versions || (media.image_versions2 && media.image_versions2.candidates));
  }

  const idOf = (node) => String(node.pk || node.id || "").split("_")[0];

  /** The part of a picture's address that stays the same when Instagram signs it again. */
  function pictureKey(url) {
    try {
      return new URL(url).pathname;
    } catch {
      return "";
    }
  }

  /** The post an instagram.com address opens, or null. */
  function postAt(url) {
    try {
      const { hostname, pathname } = new URL(url, "https://www.instagram.com");
      const target = /(?:^|\.)instagram\.com$/.test(hostname) ? parsePath(pathname) : null;
      return target && target.kind === "post" ? target : null;
    } catch {
      return null;
    }
  }

  /** Walks Instagram data and reports complete media objects, Stories, Highlights, profiles and posts shared in chats. */
  function collect(node, onMedia, onReel, onUser = () => {}, onShare = () => {}) {
    if (!node || typeof node !== "object") return;
    if (typeof node.target_url === "string") {
      const preview = node.preview_image || node.xmaPreviewImage;
      const target = preview && preview.url && postAt(node.target_url);
      if (target) onShare(pictureKey(preview.url), target);
    }
    if (node.username && node.hd_profile_pic_url_info) onUser(node.username, node);
    if (Array.isArray(node.items) && node.items.length && node.id && node.items.every((i) => i && isComplete(i))) {
      const id = String(node.id);
      const isHighlight = id.startsWith("highlight:") || node.reel_type === "highlight_reel";
      if (isHighlight) onReel(id.startsWith("highlight:") ? id : `highlight:${id}`, node);
      else {
        onReel(id, node);
        if (node.user && node.user.username) onReel(`@${node.user.username}`, node);
      }
      for (const item of node.items) onMedia(idOf(item), { ...item, user: node.user || item.user });
      return;
    }
    if ((node.image_versions2 || node.video_versions || node.carousel_media) && /^\d+$/.test(idOf(node))) {
      if (isComplete(node) && (node.code || node.user)) onMedia(idOf(node), node);
    }
    for (const key in node) collect(node[key], onMedia, onReel, onUser, onShare);
  }

  /** Instagram responses can be plain JSON, guarded with "for (;;);", or one JSON object per line. */
  function parseResponse(text) {
    const body = text.replace(/^for \(;;\);/, "");
    try {
      return [JSON.parse(body)];
    } catch {}
    return body.split("\n").flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  }

  /** Files are only ever fetched from Instagram's own media servers. */
  function isMediaURL(url) {
    try {
      const { protocol, hostname } = new URL(url);
      return protocol === "https:" && /\.(?:cdninstagram\.com|fbcdn\.net)$/.test(hostname);
    } catch {
      return false;
    }
  }

  function extensionFor(mime, isVideo) {
    const known = { "video/mp4": "mp4", "video/quicktime": "mov", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/avif": "avif" };
    return known[(mime || "").split(";")[0]] || (isVideo ? "mp4" : "jpg");
  }

  const api = { shortcodeToId, parsePath, postAt, pictureKey, profileOf, filesOf, isComplete, collect, parseResponse, isMediaURL, extensionFor };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.InstantSaveMedia = api;
})(globalThis);
