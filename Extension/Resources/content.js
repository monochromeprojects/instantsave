(() => {
  const { parsePath, postAt, profileOf, filesOf, isMediaURL, extensionFor } = globalThis.InstantSaveMedia;
  const store = globalThis.InstantSaveStore;
  const { ZipWriter } = globalThis.InstantSaveZip;
  const APP_ID = "936619743392459"; // Instagram's own public web app id
  const MIN_SIDE = 200; // ignore avatars and thumbnails
  const HOST = "data-instantsave";

  // MARK: Instagram data

  class SaveError extends Error {}

  async function api(path) {
    const response = await fetch(path, { headers: { "X-IG-App-ID": APP_ID }, credentials: "include" });
    const isJSON = (response.headers.get("content-type") || "").includes("json");
    const body = isJSON ? await response.json() : null;
    if (response.status === 401 || response.status === 403 || (body && body.require_login)) {
      throw new SaveError("Log in to Instagram first");
    }
    if (response.status === 429) throw new SaveError("Instagram says slow down. Try again in a few minutes");
    if (!response.ok || !body) throw new SaveError(`Instagram didn't return this one (${response.status})`);
    return body;
  }

  const reelFiles = (reel) => reel.items.flatMap((item) => filesOf({ ...item, user: reel.user || item.user }, { story: true }));

  async function fetchReel(reelId) {
    const data = await api(`/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(reelId)}`);
    const reel = (data.reels && data.reels[reelId]) || (data.reels_media && data.reels_media[0]);
    if (!reel || !reel.items) throw new SaveError("Reload the page and try again");
    return reel;
  }

  // Instagram has already loaded what's on screen, so use that first and ask its API only if it's missing.
  async function filesFor(target) {
    if (target.kind === "highlight") {
      const key = `highlight:${target.id}`;
      return reelFiles(store.reel(key) || (await fetchReel(key)));
    }
    if (target.kind === "story" && !target.id) {
      const known = store.reel(`@${target.user}`);
      if (known) return reelFiles(known);
      const profile = await api(`/api/v1/users/web_profile_info/?username=${encodeURIComponent(target.user)}`);
      return reelFiles(await fetchReel(profile.data.user.id));
    }
    let media = store.media(target.id);
    if (!media) {
      try {
        [media] = (await api(`/api/v1/media/${target.id}/info/`)).items;
      } catch (error) {
        // A chat only loads a preview. Opening the post makes Instagram load the rest.
        throw target.isShared ? new SaveError("Open it once, then try again") : error;
      }
    }
    return filesOf(media, { story: target.kind === "story" });
  }

  async function fetchFile(file) {
    if (!isMediaURL(file.url)) throw new SaveError("This file isn't on Instagram's servers");
    const response = await fetch(file.url);
    if (!response.ok) throw new SaveError("The file link expired. Reload the page");
    const blob = await response.blob();
    return { blob, name: `${file.name}.${extensionFor(blob.type, file.isVideo)}` };
  }

  function saveBlob(blob, name) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.style.display = "none";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }

  async function download(file) {
    const { blob, name } = await fetchFile(file);
    saveBlob(blob, name);
  }

  // MARK: Whole profiles

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const profilePicture = () => [...document.querySelectorAll("header img")].find((image) => image.getBoundingClientRect().width >= 70);

  async function profilePictureFile(username) {
    const best = (user) => user && user.hd_profile_pic_url_info && user.hd_profile_pic_url_info.url;
    let url = best(store.user(username));
    try {
      if (!url) {
        const { user } = (await api(`/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`)).data;
        url = user.profile_pic_url_hd;
        url = best((await api(`/api/v1/users/${user.id}/info/`)).user) || url;
      }
    } catch {}
    if (!url && profilePicture()) url = profilePicture().src; // small, but better than nothing
    if (!url) throw new SaveError("Couldn't find the profile picture");
    return { url, isVideo: false, name: `${username}_profile` };
  }

  /** Every post through Instagram's API, a page at a time and unhurried. */
  async function listPosts(username, job) {
    const posts = new Map();
    let cursor = "";
    do {
      let page;
      try {
        page = await api(`/api/v1/feed/user/${encodeURIComponent(username)}/username/?count=33${cursor && `&max_id=${encodeURIComponent(cursor)}`}`);
      } catch (error) {
        if (!posts.size) throw error;
        job.isPartial = true;
        break;
      }
      for (const media of page.items || []) posts.set(String(media.pk), async () => filesOf(media));
      cursor = page.more_available ? page.next_max_id : "";
      job.report(`Found ${posts.size} posts`);
      if (cursor) await pause(1200);
    } while (cursor && !job.isStopped);
    return posts;
  }

  /** If the API refuses: scroll the grid to its end and use what Instagram loads. */
  async function scrollPosts(username, job) {
    if (location.pathname.replace(/\/$/, "") !== `/${username}`) throw new SaveError("Open the posts tab and try again");
    const posts = new Map();
    const start = scrollY;
    for (let idle = 0; idle < 5 && !job.isStopped && profileOf(location.pathname) === username; ) {
      const before = posts.size;
      for (const link of document.querySelectorAll(POST_LINK)) {
        const target = targetOf(link);
        if (target && isTile(link)) posts.set(target.id, () => filesFor(target));
      }
      job.report(`Found ${posts.size} posts`);
      idle = posts.size > before ? 0 : idle + 1;
      scrollTo(0, document.documentElement.scrollHeight);
      await pause(900);
    }
    scrollTo(0, start);
    return posts;
  }

  const ZIP_LIMIT = 400 * 1024 * 1024; // start another ZIP after this much, to go easy on memory

  async function savePosts(username, job) {
    let posts;
    try {
      posts = await listPosts(username, job);
      if (!posts.size) throw new SaveError("No posts to save");
    } catch (error) {
      posts = await scrollPosts(username, job);
      if (!posts.size) throw error;
    }

    let zip = new ZipWriter();
    let volume = 0;
    let saved = 0;
    let done = 0;
    const finish = (isLast) => {
      if (!zip.count) return;
      volume += 1;
      saveBlob(zip.blob(), `${username}${isLast && volume === 1 ? "" : `_${volume}`}.zip`);
      zip = new ZipWriter();
    };
    const queue = [...posts.values()];
    const worker = async () => {
      while (queue.length && !job.isStopped) {
        const load = queue.shift();
        try {
          const fetched = [];
          for (const file of await load()) {
            const result = await fetchFile(file).catch(() => pause(1500).then(() => fetchFile(file)));
            fetched.push([`${username}/${result.name}`, new Uint8Array(await result.blob.arrayBuffer()), file.takenAt ? new Date(file.takenAt * 1000) : new Date()]);
          }
          for (const entry of fetched) zip.add(...entry);
          if (fetched.length) saved += 1;
          if (zip.size > ZIP_LIMIT) finish(false);
        } catch (error) {
          console.warn("insta(nt)save: skipped a post:", error);
        }
        done += 1;
        job.report(`${done} of ${posts.size} posts`);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (!saved) throw new SaveError(job.isStopped ? "Stopped" : "Couldn't save any posts. Try again later");
    finish(true);
    if (job.isStopped) return `Stopped. Saved ${saved} posts`;
    if (job.isPartial) return `Instagram stopped sharing after ${saved} posts`;
    return saved === posts.size ? `Saved ${saved} posts` : `Saved ${saved} of ${posts.size} posts`;
  }

  let queued = false;
  let isRetired = false;
  const schedule = () => {
    if (queued || isRetired) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!isRetired) update();
    });
  };
  // MARK: Look

  // Drawn for this extension to sit beside Instagram's 24-point, 2-point-stroke icons.
  const ICON = {
    idle: '<path d="M12 3v12.5M6.5 10.5l5.5 5.5 5.5-5.5M4 21h16"/>',
    done: '<path d="m4.5 12.5 5 5 10-11"/>',
    error: '<path d="M12 4v10.5M12 19.5v.01"/>',
    stop: '<path d="M7 7h10v10H7z" fill="currentColor"/>',
  };

  /** Apple's continuous corner as a CSS shape: curvature eases in and out (G2) instead of jumping like border-radius. */
  function continuousCorners(radius) {
    const at = (n) => `${(n * radius).toFixed(3)}px`;
    const far = (n) => `calc(100% - ${at(n)})`;
    // One corner: control points as [distance along the first edge, distance from it].
    const curves = [
      [[1.08849, 0], [0.86841, 0], [0.63149, 0.07491]],
      [[0.37282, 0.16906], [0.16906, 0.37282], [0.07491, 0.63149]],
      [[0, 0.86841], [0, 1.08849], [0, 1.52866]],
    ];
    const corners = [
      { start: `${far(1.52866)} 0px`, map: ([a, b]) => `${far(a)} ${at(b)}` },
      { start: `100% ${far(1.52866)}`, map: ([a, b]) => `${far(b)} ${far(a)}` },
      { start: `${at(1.52866)} 100%`, map: ([a, b]) => `${at(a)} ${far(b)}` },
      { start: `0px ${at(1.52866)}`, map: ([a, b]) => `${at(b)} ${at(a)}` },
    ];
    const steps = corners.flatMap(({ start, map }) => [
      `line to ${start}`,
      ...curves.map(([c1, c2, end]) => `curve to ${map(end)} with ${map(c1)} / ${map(c2)}`),
    ]);
    return `border-radius: ${radius}px; clip-path: shape(from ${at(1.52866)} 0px, ${steps.join(", ")}, close);`;
  }

  const BUTTON_STYLE = `
    :host { all: initial; display: flex; flex: none; justify-content: center; align-items: center; }
    :host(.floating) { position: absolute; z-index: 2147483645; color: #fff; filter: drop-shadow(0 0 3px rgb(0 0 0 / .45)); }
    :host(.tile) { position: absolute; z-index: 10; color: #000; }
    :host([hidden]) { display: none; }
    button { all: unset; box-sizing: border-box; width: 40px; height: 40px; padding: 8px; cursor: pointer; color: inherit; }
    button:hover { opacity: .6; }
    button:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }
    svg { display: block; width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    :host(.tile) button, :host(.profile) button { display: grid; place-items: center; width: var(--size); height: var(--size); padding: 0; background: var(--fill); }
    :host(.tile) button { --fill: #fff; border-radius: 50%; }
    :host(.tile) button:hover { opacity: 1; --fill: #e4e4e6; }
    :host(.tile) svg { width: 21px; height: 21px; }
    :host(.chat) button { display: grid; place-items: center; width: var(--width); height: var(--size); padding: 0; }
    :host(.chat) svg { width: var(--icon); height: var(--icon); }
    :host(.profile) button { ${continuousCorners(12)} }
    :host(.profile) button:hover { opacity: .8; }
    .busy svg { animation: pulse .8s ease-in-out infinite alternate; }
    @keyframes pulse { to { opacity: .25; } }
    @media (prefers-reduced-motion: reduce) { .busy svg { animation: none; opacity: .5; } }
  `;

  const POPUP_STYLE = `
    :host { all: initial; position: fixed; z-index: 2147483646; font: 500 13px -apple-system, system-ui, sans-serif; color: #fff; }
    button { all: unset; box-sizing: border-box; cursor: pointer; }
    .note, .picker { background: rgb(38 38 40 / .82); -webkit-backdrop-filter: blur(24px) saturate(1.6); backdrop-filter: blur(24px) saturate(1.6); }
    .note { padding: 8px 13px; white-space: nowrap; ${continuousCorners(10)} }
    .picker { width: 204px; box-sizing: border-box; padding: 12px; ${continuousCorners(20)} }
    .all { display: block; width: 180px; height: 36px; line-height: 36px; text-align: center; color: #000; background: #fff; ${continuousCorners(10)} }
    .all + .all { margin-top: 8px; }
    .grid { display: grid; grid-template-columns: repeat(3, 56px); grid-auto-rows: 56px; gap: 6px; margin-top: 8px; max-height: 272px; overflow-y: auto; scrollbar-width: none; }
    .item { position: relative; width: 56px; height: 56px; overflow: hidden; background: rgb(255 255 255 / .15); ${continuousCorners(12)} }
    .item img { display: block; width: 56px; height: 56px; object-fit: cover; }
    .item span { position: absolute; left: 7px; bottom: 5px; font-size: 11px; line-height: 13px; -webkit-text-stroke: 3px rgb(0 0 0 / .4); paint-order: stroke fill; stroke-linejoin: round; }
    .all:hover, .item:hover { opacity: .8; }
    button:focus-visible { outline: 2px solid #0a84ff; outline-offset: -3px; }
  `;

  /** Keeps Instagram from also reacting to a click (opening the post, skipping the Story). */
  function isolate(host) {
    host.addEventListener("click", (event) => event.preventDefault()); // buttons on tiles are inside links
    for (const type of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "keydown", "keyup"]) {
      host.addEventListener(type, (event) => event.stopPropagation());
    }
  }

  function makeHost(style, markup) {
    const host = document.createElement("div");
    host.setAttribute(HOST, "");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${style}</style>${markup}`;
    isolate(host);
    return { host, root };
  }

  /** What a popup belongs to. The Stories of one person share a key, so the picker stays while they play. */
  const keyOf = (target) => (target ? `${target.kind}:${target.kind === "story" ? target.user : target.id}` : "");

  // MARK: Popup (one for the page: a short note, or the picker)

  const popup = {
    ...makeHost(POPUP_STYLE, '<div class="content" role="status"></div>'),
    owner: null,
    key: "",

    show(owner, key, element) {
      this.owner = owner;
      this.key = key;
      this.root.querySelector(".content").replaceChildren(element);
      document.body.append(this.host);
      this.place();
    },

    close(owner = this.owner) {
      if (!this.owner || owner !== this.owner) return;
      this.owner = null;
      this.host.remove();
    },

    note(owner, key, text) {
      const label = document.createElement("div");
      label.className = "note";
      label.textContent = text;
      this.show(owner, key, label);
    },

    /** Above the button if it fits, else below; always inside the window. */
    place() {
      if (!this.owner) return;
      const anchor = this.owner.anchorRect();
      const { width, height } = this.host.getBoundingClientRect();
      const clamp = (value, max) => Math.max(8, Math.min(value, max - 8));
      const above = anchor.top - height - 6;
      this.host.style.left = `${clamp(anchor.right - width, innerWidth - width)}px`;
      this.host.style.top = `${clamp(above >= 8 ? above : anchor.bottom + 6, innerHeight - height)}px`;
    },

    /** Closes when its post or Story is no longer the one on screen. */
    check() {
      if (!this.owner) return;
      if (this.owner.isAnchored()) {
        // still there
      } else if (!this.owner.host.isConnected || this.owner.host.hidden) {
        // Instagram may have redrawn the same Story's buttons.
        const twin = allButtons().find((button) => keyOf(button.getTarget()) === this.key);
        if (!twin) return this.close();
        this.owner = twin;
      }
      if (keyOf(this.owner.getTarget()) !== this.key) return this.close();
      this.place();
    },
  };

  // MARK: Button

  class SaveButton {
    constructor(getTarget) {
      this.getTarget = getTarget;
      Object.assign(this, makeHost(BUTTON_STYLE, '<button aria-label="Save with insta(nt)save" title="Download"><svg viewBox="0 0 24 24" aria-hidden="true"></svg></button>'));
      this.button = this.root.querySelector("button");
      this.button.addEventListener("click", () => this.run());
      this.setState("idle");
    }

    isAnchored() {
      return this.host.isConnected && !this.host.hidden;
    }

    anchorRect() {
      return this.host.getBoundingClientRect();
    }

    setState(state) {
      clearTimeout(this.timer);
      this.state = state;
      this.button.classList.toggle("busy", state === "busy");
      this.root.querySelector("svg").innerHTML = ICON[state] || ICON.idle;
      schedule();
      if (state === "done") this.timer = setTimeout(() => this.setState("idle"), 1800);
      if (state === "error") this.timer = setTimeout(() => (popup.close(this), this.setState("idle")), 4500);
    }

    fail(key, text) {
      this.setState("error");
      popup.note(this, key, text);
    }

    async run() {
      if (this.state === "busy") return;
      const target = this.getTarget();
      const key = keyOf(target);
      if (popup.owner && popup.key === key) return popup.close();
      popup.close();
      if (!target) return this.fail(key, "Open a Reel, post or Story");
      await this.attempt(key, async () => {
        const files = await filesFor(target);
        if (!files.length) throw new SaveError("Nothing to save here");
        if (files.length === 1) return this.save(key, files);
        this.setState("idle");
        if (keyOf(this.getTarget()) === key) popup.show(this, key, this.picker(key, files));
      });
    }

    async attempt(key, work) {
      this.setState("busy");
      try {
        await work();
      } catch (error) {
        if (!(error instanceof SaveError)) console.error("insta(nt)save:", error);
        this.fail(key, error instanceof SaveError ? error.message : "Couldn't save. Try again");
      }
    }

    async save(key, files) {
      for (const [i, file] of files.entries()) {
        if (files.length > 1 && keyOf(this.getTarget()) === key) popup.note(this, key, `${i + 1} of ${files.length}`);
        await download(file);
        if (i < files.length - 1) await new Promise((resolve) => setTimeout(resolve, 500)); // Safari drops back-to-back downloads
      }
      popup.close(this);
      this.setState("done");
    }

    picker(key, files) {
      const start = (chosen) => {
        popup.close();
        this.attempt(key, () => this.save(key, chosen));
      };
      const picker = document.createElement("div");
      picker.className = "picker";
      const all = document.createElement("button");
      all.className = "all";
      all.textContent = `Save all ${files.length}`;
      all.addEventListener("click", () => start(files));
      const grid = document.createElement("div");
      grid.className = "grid";
      files.forEach((file, i) => {
        const item = document.createElement("button");
        item.className = "item";
        item.setAttribute("aria-label", `Save ${file.isVideo ? "video" : "photo"} ${i + 1}`);
        if (file.thumb) {
          const image = document.createElement("img");
          image.alt = "";
          image.src = file.thumb;
          item.append(image);
        }
        const number = document.createElement("span");
        number.textContent = file.isVideo ? `▶ ${i + 1}` : `${i + 1}`;
        item.append(number);
        item.addEventListener("click", () => start([file]));
        grid.append(item);
      });
      picker.append(all, grid);
      return picker;
    }
  }

  /** Beside a chat message. Its row goes away with the pointer, so popups hold on to the message's picture. */
  class ChatButton extends SaveButton {
    constructor(image, target) {
      super(() => target);
      this.image = image;
      this.offset = { x: 0, y: 0 };
    }

    isAnchored() {
      return this.image.isConnected && isVisible(this.image.getBoundingClientRect());
    }

    anchorRect() {
      const image = this.image.getBoundingClientRect();
      if (this.host.isConnected) {
        const rect = super.anchorRect();
        this.offset = { x: rect.left - image.left, y: rect.top - image.top, width: rect.width, height: rect.height };
      }
      return new DOMRect(image.left + this.offset.x, image.top + this.offset.y, this.offset.width, this.offset.height);
    }
  }

  let job = null; // the "all posts" download, one at a time

  class ProfileButton extends SaveButton {
    async run() {
      const target = this.getTarget();
      if (!target) return;
      const key = keyOf(target);
      if (job) {
        job.isStopped = true;
        return this.tell(key, job.key === key ? "Stopping…" : `Stopping ${job.username}'s posts…`);
      }
      if (popup.owner && popup.key === key) return popup.close();
      const { username } = target;
      const known = store.user(username);
      const count = known && known.media_count;
      const menu = document.createElement("div");
      menu.className = "picker";
      const add = (text, action) => {
        const option = document.createElement("button");
        option.className = "all";
        option.textContent = text;
        option.addEventListener("click", () => {
          popup.close();
          action();
        });
        menu.append(option);
      };
      add("Profile picture", () => this.attempt(key, async () => this.save(key, [await profilePictureFile(username)])));
      if (count !== 0) add(count > 1 ? `All ${count.toLocaleString()} posts` : "All posts", () => this.saveAll(key, username));
      popup.show(this, key, menu);
    }

    tell(key, text) {
      const button = this.host.isConnected ? this : allButtons().find((other) => other instanceof ProfileButton);
      if (button && keyOf(button.getTarget()) === key) popup.note(button, key, text);
    }

    async saveAll(key, username) {
      job = { key, username, isStopped: false, isPartial: false, report: (text) => this.tell(key, `${text} · click ■ to stop`) };
      this.setState("stop");
      job.report("Looking for posts");
      try {
        const summary = await savePosts(username, job);
        this.setState("done");
        this.tell(key, summary);
        setTimeout(() => popup.close(this), 5000);
      } catch (error) {
        if (!(error instanceof SaveError)) console.error("insta(nt)save:", error);
        this.setState("error");
        this.tell(key, error instanceof SaveError ? error.message : "Couldn't save. Try again");
      } finally {
        job = null;
      }
    }
  }

  // MARK: Finding Instagram's own buttons

  // Matched by their drawing, because Instagram translates the labels.
  const SAVE_ICON = 'svg polygon[points^="20 21 12 13.44"], svg path[d^="M20 22a.999"], svg[aria-label="Save"]';
  const SHARE_ICON = 'svg path[d^="M13.973 20.046"], svg polygon[points^="11.698 20.334"], svg[aria-label="Share"]';

  const COMMENT_ICON = 'svg path[d^="M20.656 17.008"], svg[aria-label="Comment"]';

  const POST_LINK = 'a[href*="/p/"], a[href*="/reel/"], a[href*="/tv/"]';

  const svgOf = (node) => node.closest("svg");
  const controlOf = (svg) => svg.closest('[role="button"], button') || svg.parentElement;
  const isVisible = (rect) => rect.width > 0 && rect.height > 0;

  /** Climbs from a control to the piece of its row or column that has siblings. */
  function slotOf(control) {
    let node = control;
    for (let i = 0; i < 6 && node.parentElement; i++) {
      const siblings = [...node.parentElement.children].filter((child) => !child.hasAttribute(HOST));
      if (siblings.length > 1) return node;
      node = node.parentElement;
    }
    return control;
  }

  function postIn(node) {
    for (const link of node.querySelectorAll(POST_LINK)) {
      const target = targetOf(link);
      if (target) return target;
    }
    return null;
  }

  /** The post a link opens, or null. */
  function targetOf(link) {
    const target = parsePath(new URL(link.href, location.origin).pathname);
    return target && target.kind === "post" ? target : null;
  }

  function postFor(control) {
    const article = control.closest("article");
    if (article) return postIn(article);
    const page = parsePath(location.pathname);
    if (page) return page.kind === "post" ? page : null;
    let node = control;
    for (let i = 0; i < 12 && node.parentElement; i++) {
      node = node.parentElement;
      if (node.matches("main, body")) return null;
      const target = postIn(node);
      if (target) return target;
    }
    return null;
  }

  /** Whatever sits where Save always is, in case Instagram redraws its Save icon. */
  function saveIconNear(share) {
    const control = controlOf(share);
    if (control.closest("a, nav")) return null;
    const section = share.closest("section");
    if (section && section.getBoundingClientRect().height < 120) {
      const last = [...section.querySelectorAll("svg")].filter((svg) => !svg.closest(`[${HOST}]`)).at(-1);
      return section.querySelector(COMMENT_ICON) && last !== share ? last : null;
    }
    const slot = slotOf(control);
    if (!slot.parentElement || !slot.parentElement.querySelector(COMMENT_ICON)) return null;
    let next = slot.nextElementSibling;
    if (next && next.hasAttribute(HOST)) next = next.nextElementSibling;
    return next && next.querySelector("svg");
  }

  // MARK: Placement

  const mounted = new Set();
  let floating = null; // the button inside a Story (or post) that has no Share or Save to sit beside

  const allButtons = () => [...mounted, floating].filter((button) => button && button.host.isConnected && !button.host.hidden);

  const buttonsFor = new WeakMap(); // Instagram's Save or Share control -> the button beside it

  /** True if the button for this control is already at this spot. */
  function isPlaced(control, spot) {
    if (!spot || !spot.hasAttribute(HOST)) return false;
    const here = [...mounted].find((button) => button.host === spot);
    const own = buttonsFor.get(control);
    if (own && own !== here) own.host.remove();
    if (here) {
      here.control = control; // Instagram may have redrawn its own button
      buttonsFor.set(control, here);
    }
    return true;
  }

  /** One button for each control. If Instagram fills in the row around it later, the same button moves. */
  function mount(insert, icon, getTarget) {
    const control = controlOf(icon);
    const button = buttonsFor.get(control) || new SaveButton(getTarget);
    button.control = control;
    buttonsFor.set(control, button);
    button.host.style.color = getComputedStyle(icon).color;
    mounted.add(button);
    insert(button.host);
    return button;
  }

  /** True if there's a button beside this Save, new or not. */
  function mountBySave(icon) {
    const control = controlOf(icon);
    if (control.closest('a, nav, [role="tablist"]')) return false; // the Saved tab on profiles
    if (!isVisible(control.getBoundingClientRect()) || !postFor(control)) return false;
    const slot = slotOf(control);
    const target = () => postFor(control);
    const box = control.getBoundingClientRect();
    const neighbour = slot.previousElementSibling && slot.previousElementSibling.hasAttribute(HOST) ? slot.previousElementSibling.previousElementSibling : slot.previousElementSibling;
    const neighbourBox = neighbour && neighbour.getBoundingClientRect();
    const isColumn = Boolean(neighbourBox && isVisible(neighbourBox) && neighbourBox.bottom <= box.top + 4);
    const padding = parseFloat(getComputedStyle(control).paddingLeft) || 0;

    if (isColumn) {
      if (isPlaced(control, slot.previousElementSibling)) return true;
      mount((host) => {
        const { marginTop, marginBottom } = getComputedStyle(slot);
        const extra = padding ? 0 : 8; // the button's own padding, when Instagram's icons have none
        host.style.margin = `calc(${marginTop} - ${extra}px) 0 calc(${marginBottom} - ${extra}px)`;
        slot.before(host);
      }, icon, target);
      return true;
    }
    if (isPlaced(control, control.previousElementSibling)) return true;
    mount((host) => {
      // Save sits alone at the right end of the row, so share its place instead of adding a grid column.
      const parent = control.parentElement;
      if (!getComputedStyle(parent).display.includes("flex")) {
        parent.style.display = "flex";
        parent.style.alignItems = "center";
        parent.style.justifyContent = "flex-end";
      }
      host.style.margin = padding ? "0" : "-8px 8px -8px 0";
      control.before(host);
    }, icon, target);
    return true;
  }

  /** Instagram's Messages icon is the same drawing, so Share also has to be on the lower half of the Story (or just below it). */
  function isStoryShare(control) {
    const box = control.getBoundingClientRect();
    const media = mainMedia();
    if (!media || !isVisible(box) || control.closest('a, nav, [role="navigation"]')) return false;
    const x = box.left + box.width / 2;
    return x > media.rect.left && x < media.rect.right && box.top > media.rect.top + media.rect.height / 2 && box.top < media.rect.bottom + 120;
  }

  /** The last icon after the reply field: Share, or Like when the Story can't be shared. */
  function lastReplyIcon() {
    for (const field of document.querySelectorAll('textarea, [contenteditable="true"]')) {
      const box = field.getBoundingClientRect();
      if (!isVisible(box)) continue;
      const scale = box.width / field.offsetWidth || 1; // Stories grow into place
      let last = null;
      for (let node = field.parentElement; node && node !== document.body; node = node.parentElement) {
        const row = node.getBoundingClientRect();
        if (row.height > 120 * scale || row.width > box.width * 2.5) break;
        for (const svg of node.querySelectorAll("svg")) {
          const rect = svg.getBoundingClientRect();
          const middle = rect.top + rect.height / 2;
          const isInRow = middle > box.top - box.height / 2 && middle < box.bottom + box.height / 2;
          if (svg.closest(`[${HOST}]`) || !isVisible(rect) || !isInRow || rect.left < box.right - 1) continue;
          if (!last || rect.left > last.left) last = { svg, left: rect.left };
        }
      }
      if (last) return last.svg;
    }
    return null;
  }

  const ROW_WAIT = 1000;
  const aloneSince = new WeakMap(); // Share control -> when it was first seen without the rest of its row

  /** One button for the Story on screen, after the given icon. */
  function mountInStory(icon) {
    const control = controlOf(icon);
    let slot = slotOf(control);
    if (slot.getBoundingClientRect().width > control.getBoundingClientRect().width * 2) {
      // While a Story loads, Share shows up before the reply field and Like, so give them a moment.
      const now = performance.now();
      if (!aloneSince.has(control)) {
        aloneSince.set(control, now);
        setTimeout(schedule, ROW_WAIT + 20);
      }
      if (now - aloneSince.get(control) < ROW_WAIT) return true;
      slot = control;
      control.parentElement.style.display = "flex";
    }
    for (const button of mounted) {
      if (!button.isStory || button.control === control) continue;
      if (button.host.parentElement && button.host.parentElement.contains(control)) {
        button.control = control; // Share showed up after Like, or was redrawn
        buttonsFor.set(control, button);
      } else {
        button.host.remove();
        mounted.delete(button);
      }
    }
    if (isPlaced(control, slot.nextElementSibling)) return true;
    const padding = parseFloat(getComputedStyle(control).paddingLeft) || 0;
    const button = mount((host) => {
      host.style.margin = padding ? "0" : "-8px -8px -8px 8px";
      slot.after(host);
    }, icon, () => parsePath(location.pathname));
    button.isStory = true;
    return true;
  }

  // MARK: Tiles (posts in a profile, Explore or Saved grid)

  const tiles = new WeakMap(); // link -> button
  const shownTiles = new Set();
  let activeTile = null;

  function isTile(link) {
    const rect = link.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 120) return false;
    const article = link.closest("article");
    return !(article && article.querySelector(SAVE_ICON));
  }

  /** The tile under the pointer, also when it's on something Instagram puts over the link (Boost). */
  function tileAt(node) {
    const link = node.closest("a[href]");
    if (link) return link.matches(POST_LINK) && targetOf(link) && isTile(link) ? link : null;
    for (let i = 0; i < 8 && node; i++, node = node.parentElement) {
      const links = node.querySelectorAll(POST_LINK);
      if (links.length > 1) return null;
      if (links.length === 1) {
        const outer = node.getBoundingClientRect();
        const inner = links[0].getBoundingClientRect();
        return outer.width <= inner.width * 1.05 && outer.height <= inner.height * 1.05 && targetOf(links[0]) && isTile(links[0]) ? links[0] : null;
      }
    }
    return null;
  }

  function hover(node) {
    if (!(node instanceof Element) || node === popup.host) return;
    hovered = node;
    updateChat();
    const link = location.pathname.startsWith("/direct/") ? null : tileAt(node);
    if (link === activeTile) return;
    activeTile = link;
    if (link) {
      let button = tiles.get(link);
      if (!button) {
        button = new SaveButton(() => targetOf(link));
        button.host.className = "tile";
        tiles.set(link, button);
      }
      if (button.host.parentNode !== link) link.append(button.host);
      button.host.hidden = false;
      mounted.add(button);
      shownTiles.add(link);
    }
    updateTiles();
  }

  /**
   * Boost, found by how it looks because its markup changes: a button-sized element with a label
   * where the download button would go. It can be inside the link or beside it, with or without a role.
   */
  function boostOn(link, tile) {
    let cell = link;
    for (let parent = link.parentElement; parent; parent = parent.parentElement) {
      const rect = parent.getBoundingClientRect();
      if (rect.width > tile.width * 1.05 || rect.height > tile.height * 1.05) break;
      cell = parent;
    }
    const x = tile.left + tile.width / 2;
    const y = tile.bottom - 47;
    const found = new Set([...cell.querySelectorAll("*"), ...document.elementsFromPoint(x, y)]);
    let boost = null;
    for (const element of found) {
      if (element.hasAttribute(HOST) || !element.textContent.trim()) continue;
      const rect = element.getBoundingClientRect();
      if (rect.height < 26 || rect.height > 60 || rect.width < 40 || rect.width > tile.width * 0.85) continue;
      if (rect.left > x || rect.right < x || rect.top > y + 23 || rect.bottom < y - 23) continue;
      const look = getComputedStyle(element);
      if (look.display === "inline") continue; // can't be moved
      const isPainted = !/^(?:transparent|rgba\(.*, 0\))$/.test(look.backgroundColor);
      if (!boost || (isPainted && !boost.isPainted) || (isPainted === boost.isPainted && rect.width > boost.rect.width)) boost = { element, rect, isPainted };
    }
    return boost && boost.element;
  }

  /** Boost buttons moved aside: link → { element, shift }. */
  const movedBoosts = new Map();

  function putBoostBack(link) {
    const moved = movedBoosts.get(link);
    if (moved) moved.element.style.translate = "";
    movedBoosts.delete(link);
  }

  /**
   * On your own posts, Boost and the download button are one centered row, 8 points apart
   * (or the button goes above Boost when the row doesn't fit). On everyone else's it's centered alone.
   */
  function placeTile(link, { host }) {
    const tile = link.getBoundingClientRect();
    const box = (host.offsetParent || link).getBoundingClientRect();
    let moved = movedBoosts.get(link);
    if (moved && !moved.element.getClientRects().length) {
      putBoostBack(link);
      moved = null;
    }
    const element = moved ? moved.element : boostOn(link, tile);
    const boost = element && element.getBoundingClientRect();
    const size = boost ? boost.height : 46;
    let left = tile.left + (tile.width - size) / 2;
    let top = tile.bottom - 24 - size;
    if (boost) {
      const row = boost.width + 8 + size;
      if (row + 16 <= tile.width) {
        const start = tile.left + (tile.width - row) / 2;
        const shift = (moved ? moved.shift : 0) + start - boost.left;
        element.style.translate = `${shift}px`;
        movedBoosts.set(link, { element, shift });
        left = start + boost.width + 8;
        top = boost.top;
      } else {
        putBoostBack(link);
        top = boost.top - 8 - size;
      }
    }
    host.style.setProperty("--size", `${size}px`);
    host.style.left = `${left - box.left}px`;
    host.style.top = `${top - box.top}px`;
  }

  function updateTiles() {
    for (const link of shownTiles) {
      const button = tiles.get(link);
      if (link === activeTile && link.isConnected) placeTile(link, button);
      else if ((button.state === "idle" && popup.owner !== button) || !link.isConnected) {
        button.host.hidden = true;
        putBoostBack(link);
        shownTiles.delete(link);
      }
    }
  }

  // MARK: Chats (React, Reply and More beside a message, while the pointer is on it)

  const chatButtons = new WeakMap(); // the message's picture -> button
  let hovered = null;

  /** Asks capture.js, which can see the data behind Instagram's messages. */
  function askPage(image, levels) {
    let answer = null;
    const listen = (event) => (answer = event.detail);
    image.addEventListener("instantsave:answer", listen);
    image.dispatchEvent(new CustomEvent("instantsave:ask", { detail: String(levels) }));
    image.removeEventListener("instantsave:answer", listen);
    return typeof answer === "string" ? postAt(answer) : null;
  }

  /** The small buttons beside the message a node is in, if it has one picture: { image, controls (nearest first), levels }. */
  function messageAt(node) {
    for (let i = 0, row = node; i < 14 && row && row !== document.body; i++, row = row.parentElement) {
      if (row.getBoundingClientRect().height > innerHeight * 1.5) return null;
      const buttons = [...row.querySelectorAll('[role="button"], button')]
        .map((control) => ({ control, rect: control.getBoundingClientRect() }))
        .filter(({ control, rect }) => rect.width >= 12 && rect.width <= 44 && rect.height >= 12 && rect.height <= 44 && control.querySelector("svg") && !control.closest(`[${HOST}]`))
        .filter(({ control }, _, all) => !all.some((other) => other.control !== control && other.control.contains(control))); // one of each when they're nested
      if (buttons.length < 2) continue;
      // The first piece of the page with the message and its buttons. Further up are other messages.
      const images = [...row.querySelectorAll("img")].filter((image) => {
        const { width, height } = image.getBoundingClientRect();
        return width >= 100 && height >= 80;
      });
      if (images.length !== 1) return null;
      const [image] = images;
      const rect = image.getBoundingClientRect();
      const beside = buttons
        .map((button) => ({ ...button, isRight: button.rect.left >= rect.right, gap: Math.max(button.rect.left - rect.right, rect.left - button.rect.right), y: button.rect.top + button.rect.height / 2 }))
        .filter(({ gap, y }) => gap >= 0 && gap < 160 && y > rect.top - 60 && y < rect.bottom + 60)
        .sort((a, b) => a.gap - b.gap);
      const controls = beside.filter(({ isRight, y }) => isRight === beside[0].isRight && Math.abs(y - beside[0].y) < 5).map(({ control }) => control);
      if (controls.length < 2 || controls.length > 4 || controls.some((control) => control.querySelector(`${SHARE_ICON}, ${SAVE_ICON}, ${COMMENT_ICON}`))) return null;
      let levels = 0;
      for (let up = image; up !== row; up = up.parentElement) levels += 1;
      return { image, controls, levels };
    }
    return null;
  }

  /** Between React, which is nearest the message, and Reply. */
  function updateChat() {
    const message = hovered && hovered.isConnected && !hovered.closest("article") && messageAt(hovered);
    if (!message) return;
    const { image, controls: [react, reply], levels } = message;
    let button = chatButtons.get(image);
    if (!button || button.source !== image.src) {
      const target = store.share(image.src) || askPage(image, levels);
      if (!target) return;
      button = new ChatButton(image, { ...target, isShared: true });
      button.source = image.src;
      button.host.className = "chat";
      chatButtons.set(image, button);
    }
    let parent = react.parentElement;
    while (!parent.contains(reply)) parent = parent.parentElement;
    const slotIn = (control) => [...parent.children].find((child) => child.contains(control));
    const first = slotIn(react);
    const second = slotIn(reply);
    const isAfter = Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    const { host } = button;
    if (host.parentElement === parent && (isAfter ? first.nextElementSibling : first.previousElementSibling) === host) return;
    for (const other of parent.querySelectorAll(`:scope > [${HOST}]`)) other.remove();
    const icon = reply.querySelector("svg");
    const box = second.getBoundingClientRect();
    host.style.setProperty("--width", `${box.width}px`);
    host.style.setProperty("--size", `${reply.getBoundingClientRect().height}px`);
    host.style.setProperty("--icon", `${icon.getBoundingClientRect().width}px`);
    host.style.color = getComputedStyle(icon).color;
    host.style.margin = getComputedStyle(second).margin;
    host.style.alignSelf = "center";
    if (!getComputedStyle(parent).display.includes("flex")) Object.assign(host.style, { display: "inline-flex", verticalAlign: "middle" });
    parent.style.minWidth = "max-content"; // room for one more
    mounted.add(button);
    if (isAfter) first.after(host);
    else first.before(host);
  }

  // MARK: Profile button

  let profileButton = null;

  /** The element that paints a button's background: itself, or something inside it just as big. */
  function painted(control) {
    const rect = control.getBoundingClientRect();
    return [control, ...control.querySelectorAll("div, span")].slice(0, 6).find((element) => {
      const box = element.getBoundingClientRect();
      return box.height >= rect.height - 2 && !/^(?:transparent|rgba\(.*, 0\))$/.test(getComputedStyle(element).backgroundColor);
    });
  }

  /** The last button in the profile's row: View archive on yours, Message (or Follow) on others'. */
  function lastProfileControl() {
    const picture = profilePicture();
    const tabs = document.querySelector('[role="tablist"]');
    if (!picture) return null;
    const { top } = picture.getBoundingClientRect();
    const bottom = tabs ? tabs.getBoundingClientRect().top : top + 700;
    const controls = [];
    for (const control of document.querySelectorAll('main a, main button, main [role="button"], header a, header button, header [role="button"]')) {
      if (control.closest("li, nav") || control.contains(picture)) continue;
      const rect = control.getBoundingClientRect();
      if (rect.height < 28 || rect.height > 52 || rect.width < 70 || rect.top < top || rect.bottom > bottom) continue;
      const overPicture = rect.left < picture.getBoundingClientRect().right && rect.top < picture.getBoundingClientRect().bottom;
      if (overPicture || !control.textContent.trim() || !painted(control)) continue;
      controls.push({ control, rect });
    }
    if (!controls.length) return null;
    const archive = controls.find(({ control }) => (control.getAttribute("href") || "").startsWith("/archive/"));
    const row = (archive || controls[0]).rect.top;
    return controls.filter(({ rect }) => Math.abs(rect.top - row) < 6).sort((a, b) => b.rect.right - a.rect.right)[0].control;
  }

  function updateProfile() {
    const username = profileOf(location.pathname);
    if (profileButton && profileButton.host.isConnected) {
      profileButton.host.hidden = !username;
      if (username) return;
    }
    const control = username && lastProfileControl();
    if (!control) return;
    const slot = slotOf(control);
    const parent = slot.parentElement;
    const rect = control.getBoundingClientRect();
    const look = getComputedStyle(painted(control));
    const before = slot.previousElementSibling && slot.previousElementSibling.getBoundingClientRect();
    const gap = before && Math.abs(before.top - rect.top) < 6 ? Math.max(0, rect.left - before.right) : 8;
    const layout = getComputedStyle(parent);
    if (layout.display.includes("grid")) parent.style.gridTemplateColumns = `repeat(${parent.children.length}, 1fr) auto`;
    else if (!layout.display.includes("flex")) parent.style.display = "flex";

    profileButton = new ProfileButton(() => {
      const name = profileOf(location.pathname);
      return name && { kind: "profile", id: name, username: name };
    });
    const { host } = profileButton;
    host.className = "profile";
    host.style.setProperty("--size", `${rect.height}px`);
    host.style.setProperty("--fill", look.backgroundColor);
    host.style.color = getComputedStyle(control).color;
    host.style.marginLeft = `${Math.max(0, gap - (parseFloat(layout.columnGap) || 0))}px`;
    if (job) profileButton.setState("stop");
    mounted.add(profileButton);
    slot.after(host);
  }

  /** Area of an element's rectangle that is inside the window. */
  function visibleArea(rect) {
    const width = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0);
    const height = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
    return width > 0 && height > 0 ? width * height : 0;
  }

  function mainMedia() {
    let best = null;
    for (const element of document.querySelectorAll("video, img")) {
      const rect = element.getBoundingClientRect();
      if (rect.width < MIN_SIDE || rect.height < MIN_SIDE) continue;
      const area = visibleArea(rect);
      if (area > 0 && (!best || area > best.area)) best = { element, rect, area };
    }
    return best;
  }

  /** Without a button row (your own Stories, some Highlights), use the picture's bottom right corner. */
  /** The Story card around a photo or video: the outermost element of about its size that can hold the button. */
  function cardOf({ element, rect }) {
    let card = null;
    let outermost = element.parentElement;
    for (let node = outermost; node && node !== document.body; node = node.parentElement) {
      const box = node.getBoundingClientRect();
      if (box.width > rect.width * 1.15 || box.height > rect.height * 1.6) break;
      if (!isVisible(box)) continue;
      outermost = node;
      if (getComputedStyle(node).position !== "static") card = node;
    }
    if (!card) (card = outermost).style.position = "relative";
    return card;
  }

  let floatingKey = "";
  let leaving = null; // the card of the Story just left, while it slides away
  let leavingUntil = 0;
  let lastLeft = 0;

  /** Lives inside the card, so it slides and scales with it. True while the card moves. */
  function placeFloating(key) {
    if (key !== floatingKey) {
      leaving = floating && floating.host.parentElement;
      leavingUntil = performance.now() + 600;
      if (floating) floating.host.remove();
      floating = null; // a new Story gets a new button: no ✓ left over from the last one
      floatingKey = key;
    }
    const media = key && mainMedia();
    if (!media) {
      if (floating) floating.host.remove();
      return false;
    }
    const isSwitching = performance.now() < leavingUntil;
    const isMoving = Math.abs(media.rect.left - lastLeft) > 0.5;
    lastLeft = media.rect.left;
    const card = floating && floating.host.isConnected && floating.host.parentElement.contains(media.element) ? floating.host.parentElement : cardOf(media);
    const scale = card.getBoundingClientRect().width / card.offsetWidth || 1;
    // The Story that leaves is already a small card, blown up to shrink into place, and would blow up the button too.
    if (isSwitching && (card === leaving || scale > 1.02)) return true;

    if (!floating) {
      floating = new SaveButton(() => parsePath(location.pathname));
      floating.host.className = "floating";
    }
    if (floating.host.parentElement !== card) card.append(floating.host);
    const box = card.getBoundingClientRect();
    const hasReplyBar = [...document.querySelectorAll('textarea, [contenteditable="true"]')].some((field) => {
      const rect = field.getBoundingClientRect();
      return isVisible(rect) && rect.top > box.top && rect.left < box.right && rect.right > box.left;
    });
    const hiddenBelow = Math.max(0, box.bottom - innerHeight) / scale;
    floating.host.style.right = "12px";
    floating.host.style.bottom = `${Math.round(hiddenBelow + (hasReplyBar ? 76 : 12))}px`;
    return isSwitching || isMoving;
  }

  function update() {
    for (const button of mounted) if (!button.host.isConnected) mounted.delete(button);

    const page = parsePath(location.pathname);
    const inStory = Boolean(page && page.kind !== "post");
    const shares = [...new Set([...document.querySelectorAll(SHARE_ICON)].map(svgOf))];
    let placed = false;
    // Instagram keeps parts of the page between screens, so take back buttons whose Story or post is gone.
    for (const button of mounted) {
      if (button.isStory ? !inStory : button.host.className === "" && !button.getTarget()) {
        button.host.remove();
        mounted.delete(button);
      }
    }
    if (inStory) {
      const icon = lastReplyIcon() || shares.find((share) => !share.closest("article") && isStoryShare(controlOf(share)));
      placed = Boolean(icon && mountInStory(icon));
    } else if (!location.pathname.includes("/audio/")) {
      const saves = new Set([...document.querySelectorAll(SAVE_ICON)].map(svgOf));
      for (const share of shares) {
        const save = saveIconNear(share);
        if (save) saves.add(save);
      }
      for (const icon of saves) if (mountBySave(icon) && keyOf(postFor(controlOf(icon))) === keyOf(page)) placed = true;
      placed ||= [...mounted].some((button) => button.host.className === "" && keyOf(button.getTarget()) === keyOf(page));
    }
    // A button left over from a control that Instagram has replaced.
    for (const button of mounted) {
      if (!button.control || button.control.isConnected) continue;
      button.host.remove();
      mounted.delete(button);
    }
    const isMoving = placeFloating(page && !placed ? keyOf(page) : "");
    updateTiles();
    updateChat();
    updateProfile();
    popup.check();
    if (isMoving) schedule();
  }

  function saveVisible() {
    update();
    const page = keyOf(parsePath(location.pathname));
    const middle = innerHeight / 2;
    const distance = (button) => {
      const rect = button.host.getBoundingClientRect();
      return Math.abs(rect.top - middle) + (page && keyOf(button.getTarget()) !== page ? 1e6 : 0);
    };
    const [nearest] = allButtons().sort((a, b) => distance(a) - distance(b));
    if (nearest) nearest.run();
  }

  // MARK: Keeping up with the page

  // Safari runs this script again in open tabs when the extension is updated, so the newest copy takes over.
  const START = "instantsave:start";
  document.dispatchEvent(new Event(START));
  for (const host of document.querySelectorAll(`[${HOST}]`)) host.remove();
  const life = new AbortController();
  const { signal } = life;
  document.addEventListener(START, () => {
    isRetired = true;
    life.abort();
    observer.disconnect();
    clearInterval(timer);
    popup.close();
    for (const link of [...movedBoosts.keys()]) putBoostBack(link);
    for (const button of [...mounted, floating]) if (button) button.host.remove();
  }, { once: true });

  const observer = new MutationObserver((records) => {
    if (records.some((record) => !(record.target.hasAttribute && record.target.hasAttribute(HOST)))) schedule();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  addEventListener("scroll", () => (popup.owner || activeTile || floating) && schedule(), { capture: true, passive: true, signal });
  addEventListener("resize", schedule, { signal });
  addEventListener("popstate", schedule, { signal });
  addEventListener("pointerover", (event) => hover(event.target), { capture: true, passive: true, signal });
  addEventListener("focusin", (event) => hover(event.target), { capture: true, signal });
  addEventListener("pointerdown", (event) => {
    if (popup.owner && !event.composedPath().some((node) => node === popup.host || node === popup.owner.host)) popup.close();
  }, { capture: true, signal });
  addEventListener("keydown", (event) => event.key === "Escape" && popup.close(), { capture: true, signal });
  const timer = setInterval(schedule, 1000); // for the few changes that add or remove nothing
  schedule();

  if (globalThis.browser && browser.runtime) {
    browser.runtime.onMessage.addListener((message) => {
      if (message && message.type === "save-visible" && !isRetired) saveVisible();
    });
  }
})();
