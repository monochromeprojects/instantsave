// A tiny stand-in for instagram.com: node tests/mock-server.cjs, then open http://localhost:4599/
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const res = path.join(__dirname, "../Extension/Resources");
const pic = (n) => `http://localhost:4599/pic.svg?${n}`;
const image = (n) => ({ image_versions2: { candidates: [{ url: pic(n), width: 1080 }, { url: pic(n), width: 320 }] } });
const video = (n) => ({ ...image(n), video_versions: [{ url: "http://localhost:4599/clip.mp4", width: 720 }] });
const user = { username: "mock" };
const { shortcodeToId } = require("../Extension/Resources/media.js");
const media = {
  [shortcodeToId("PHOTO")]: { code: "PHOTO", user, ...image(1) },
  [shortcodeToId("REEL")]: { code: "REEL", user, ...video(2) },
  [shortcodeToId("CAROUSEL")]: { code: "CAROUSEL", user, carousel_media: Array.from({ length: 14 }, (_, i) => (i % 3 ? image(i + 3) : video(i + 3))) },
  777: { pk: "777", user, ...video(7) },
};
// Instagram's own icon drawings and nesting, so the button lands where it would on the real site.
const svg = (inner) => `<svg fill="currentColor" height="24" width="24" viewBox="0 0 24 24">${inner}</svg>`;
const stroke = 'fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2"';
const icon = {
  like: svg(`<path d="M12 21C5 15 2 12 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4-3 7-10 13Z" ${stroke}/>`),
  comment: svg(`<path d="M20.656 17.008a9.993 9.993 0 1 0-3.59 3.615L22 22Z" ${stroke}/>`),
  share: svg(`<path d="M13.973 20.046 21.77 6.928C22.8 5.195 21.55 3 19.535 3H4.466C2.138 3 .984 5.825 2.646 7.456l4.842 4.752 1.723 7.121c.548 2.266 3.571 2.721 4.762.717Z" ${stroke}/>`),
  save: svg(`<polygon points="20 21 12 13.44 4 21 4 3 20 3 20 21" ${stroke}/>`),
  saved: svg('<path d="M4 2h16v20l-8-7-8 7Z"/>'), // a drawing the extension doesn't know
  more: svg('<circle cx="12" cy="12" r="1.5"/><circle cx="6" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/>'),
};
const control = (name, pad = 8) => `<div role="button" tabindex="0" style="display:flex;padding:${pad}px;cursor:pointer"><div>${icon[name]}</div></div>`;
const bar = (save, pad) => `<section class="bar"><div style="display:flex"><span>${control("like", pad)}</span><span>${control("comment", pad)}</span><div>${control("share", pad)}</div></div><div style="margin-left:auto">${control(save, pad)}</div></section>`;
const article = (code, n, save = "save", pad = 8) => `<article><header>mock</header><img src="${pic(n)}" width="470" height="470">${bar(save, pad)}<a href="/p/${code}/">2 h</a><p>caption</p></article>`;
const reel = (n) => `<div class="reel"><img src="${pic(n)}" width="380" height="640"><div class="column">${["like", "comment", "share", "save", "more"].map((name) => `<div style="margin-bottom:16px">${control(name, 0)}</div>`).join("")}</div></div>`;
const story = (n, reply) => `<div class="story"><div style="position:relative"><img src="${pic(n)}" width="400" height="710">${reply ? `<div class="reply"><textarea placeholder="Reply"></textarea><div>${control("like")}</div><div>${control("share")}</div></div>` : ""}</div></div>`;
const nav = `<nav style="position:fixed;left:10px;top:10px"><a href="/direct/">${icon.share}</a><a href="/n/">${icon.like}</a></nav>`;
// Profiles: /me/ is your own (Edit profile, View archive, Boost), any other name is someone else's.
const codes = ["PHOTO", "REEL", "CAROUSEL"];
const tab = (name, href) => `<a href="${href}" role="tab" style="padding:10px 60px">${icon[name]}</a>`;
const wide = (text, attributes) => `<a role="link" ${attributes} style="flex:1;height:44px;border-radius:12px;background:#25292e;display:grid;place-items:center;text-decoration:none">${text}</a>`;
// Ways Instagram could build Boost: /me/?boost=inside puts a plain element in the link, and so on.
const boosts = {
  button: (link) => `${link}</a><div class="boost"><div role="button">Boost reel</div></div>`,
  inside: (link) => `${link}<div class="boost"><div>Boost reel</div></div></a>`,
  plain: (link) => `${link}</a><div class="boost"><div>Boost reel</div></div>`,
  quiet: (link) => `${link}<div class="boost" style="pointer-events:none"><div>Boost reel</div></div></a>`,
  wide: (link) => `${link}</a><div class="boost" role="button"><div>Boost reel</div></div>`,
};
const tile = (code, n, boost) => `<div class="cell">${(boosts[boost] || ((link) => `${link}</a>`))(`<a href="/me/reel/${code}/" role="link"><div><img src="${pic(n)}"></div>`)}</div>`;
const profile = (name, boost) => {
  const mine = name === "me";
  const buttons = mine ? wide("Edit profile", 'href="/accounts/edit/"') + wide("View archive", 'href="/archive/stories/"') : wide("Following", 'role="button"') + wide("Message", 'role="button"');
  return `<style>header{height:auto}.cell{position:relative;width:310px;height:414px}.cell img{width:310px;height:414px;object-fit:cover}.boost{position:absolute;inset:auto 0 24px;display:none;place-items:center}.cell:hover .boost,.cell.hover .boost{display:grid}.boost div{background:#fff;color:#000;border-radius:23px;height:46px;width:100px;display:grid;place-items:center;font-weight:600}</style>
  <main style="width:938px"><header><img src="${pic(9)}" width="150" height="150" style="border-radius:50%"><div style="display:flex;gap:8px;width:680px;margin:24px 0">${buttons}</div></header>
  <div role="tablist" style="display:flex">${tab("like", `/${name}/`)}${tab("save", `/${name}/saved/`)}</div>
  <div style="display:flex;gap:4px">${codes.map((code, n) => tile(code, n + 1, mine && boost)).join("")}</div></main>
  <script>const x = new XMLHttpRequest(); x.open("POST", "/graphql/query?user=${name}"); x.send();</script>`;
};
// A chat: React, Reply and More are only there while the pointer is on a message, like on the real site.
// /direct/t/1/ loads the messages' data; ?live leaves it only in the components, as for a message that just arrived.
const shared = [["REEL", 2, "reel"], ["CAROUSEL", 3, "p"], ["PHOTO", 1, "p"]];
const xma = ([code, n, kind]) => ({ __typename: "SlideMessagePortraitXMA", preview_image: { url: `http://localhost:4599/chat/${n}/pic.svg?${n}` }, target_url: `https://www.instagram.com/${kind}/${code}/?id=1_2` });
const chat = () => `<style>.log{width:700px}.row{display:flex;align-items:center;gap:8px;margin:10px 0}.mine{flex-direction:row-reverse}.bubble{width:200px;border-radius:20px;overflow:hidden;background:#1c1c1e}.tools{display:flex}.mine .tools{flex-direction:row-reverse}.tools [role=button]{display:flex}.tools [role=button] [role=button]{padding:4px}.tools svg{width:16px;height:16px}</style>
  <div class="log" role="grid">${[...shared.map(([, n], i) => `<div class="row ${i === 2 ? "mine" : ""}" data-n="${i}"><div class="bubble" role="button"><b>mock</b><img src="http://localhost:4599/chat/${n}/pic.svg?${n}" width="200" height="${i ? 200 : 300}"></div></div>`), `<div class="row" data-n="3"><div class="bubble">Just text</div></div>`, `<div class="row" data-n="4"><div class="bubble"><img src="${pic(5)}" width="200" height="200"></div></div>`].join("")}</div>
  <script>
    const data = ${JSON.stringify(shared.map(xma))};
    for (const row of document.querySelectorAll(".row")) {
      const list = { memoizedProps: { messages: data }, stateNode: document.querySelector(".log"), return: null };
      const message = { memoizedProps: {}, stateNode: row, return: list };
      const content = { memoizedProps: {}, memoizedState: { memoizedState: { data: data[row.dataset.n] || { text: "no post" } }, next: null }, stateNode: null, return: message };
      if (new URLSearchParams(location.search).has("live")) for (const image of row.querySelectorAll("img")) image.__reactFiber$mock = { memoizedProps: { src: image.src }, stateNode: image, return: content };
      const tools = document.createElement("div");
      tools.className = "tools";
      tools.innerHTML = ${JSON.stringify(["like", "saved", "more"].map((name) => `<div role="button"><div role="button">${icon[name]}</div></div>`).join(""))};
      row.addEventListener("pointerover", () => row.append(tools));
      row.addEventListener("pointerleave", () => tools.remove());
    }
    if (!new URLSearchParams(location.search).has("live")) { const x = new XMLHttpRequest(); x.open("POST", "/api/graphql?chat"); x.send(); }
  </script>`;
// Two Highlights that slide and scale like Instagram's: next() moves to the second one.
const slides = `<style>.stage{position:relative;width:1200px;height:800px;overflow:hidden}.card{position:absolute;top:45px;left:400px;width:400px;height:710px;transition:transform .5s linear}.side{transform:translateX(480px) scale(.4)}.gone{transform:translateX(-480px) scale(.4)}</style>
  <div class="stage"><section class="card" id="a"><div><img src="${pic(7)}" width="400" height="710"></div></section><section class="card side" id="b"><div><img src="${pic(8)}" width="400" height="710"></div></section></div>
  <script>addEventListener("next", () => { history.pushState({}, "", "/stories/highlights/56/"); a.classList.add("gone"); b.classList.remove("side"); document.body.append(document.createElement("i")); });</script>`;
// Stories of two people, built like Instagram's: small cards wait at the sides, so the one that leaves starts out blown up.
// next() and back() change the person. Only the first one's Stories can be shared; the second one's picture loads late.
const personBar = (names) => `<div class="reply"><div style="flex:1;display:flex"><textarea placeholder="Reply" style="flex:1;width:0"></textarea>${icon.more}</div>${names.map((name) => `<div><span>${control(name)}</span></div>`).join("")}</div>`;
const people = `<style>.stage{position:relative;width:1200px;height:800px;overflow:hidden}.card{position:absolute;top:45px;left:400px;width:400px;height:710px;background:#000}.card img{width:100%;height:100%;position:absolute}.small{top:258px;width:160px;height:284px}</style>
  <div class="stage"><section class="card" id="a"><img src="${pic(7)}">${personBar(["like", "share"])}</section><section class="card small" id="b" style="left:900px"><img src="${pic(8)}"></section></div>
  <script>
    const bars = { a: ${JSON.stringify(personBar(["like", "share"]))}, b: ${JSON.stringify(personBar(["like"]))} };
    const grow = (card, from, to) => card.animate([{ transform: from }, { transform: to }], { duration: 450, easing: "ease-out" });
    const go = (shown, gone, side, path) => {
      history.pushState({}, "", path);
      gone.querySelector(".reply").remove();
      gone.className = "card small"; gone.style.left = side + "px";
      grow(gone, "translateX(" + (520 - side) + "px) scale(2.5)", "none");
      shown.className = "card"; shown.style.left = "";
      const image = shown.querySelector("img"); image.remove(); setTimeout(() => shown.prepend(image), 300);
      if (!new URLSearchParams(first).has("nobar")) shown.insertAdjacentHTML("beforeend", bars[shown.id]);
      grow(shown, "translateX(" + (520 - side) * -1 + "px) scale(.4)", "none");
    };
    const first = location.search;
    addEventListener("next", () => go(b, a, 140, "/stories/other/5/"));
    addEventListener("back", () => go(a, b, 900, "/stories/mock/777/"));
  </script>`;
// A profile's side bar stays on the page for a moment while a Story opens: Messages is the same drawing as Share.
const sideBar = `<div id="side" style="position:fixed;left:20px;top:200px;display:flex;flex-direction:column;gap:30px"><div><div role="button">${icon.like}</div></div><div><div role="button">${icon.share}</div></div><div><a href="/direct/inbox/">${icon.share}</a></div></div>`;
// BARE=1 leaves the scripts out, for a harness that injects them the way Safari does.
const strip = (html) => (process.env.BARE ? html.replace(/<script src=.*?<\/script>/g, "") : html);
const page = (body) => strip(`<!doctype html><meta charset=utf-8><style>body{font:14px system-ui;margin:0;display:grid;justify-items:center;gap:30px;background:#0c1014;color:#f5f5f5}article{width:470px}header{height:50px}a{color:inherit}.bar{display:grid;grid-template-columns:1fr 1fr;align-items:center}.reel{display:flex;gap:16px;align-items:flex-end;height:100vh}.column{display:flex;flex-direction:column;align-items:center}.reply{position:absolute;inset:auto 12px 12px;display:flex;align-items:center}textarea{flex:1;height:40px}.story{background:#111;width:100vw;height:100vh;display:grid;place-items:center}</style><script src="/capture.js"></script><script src="/media.js"></script><script src="/store.js"></script><script src="/zip.js"></script>${body}<script src="/content.js"></script>`);
http.createServer((q, r) => {
  const url = new URL(q.url, "http://x");
  const send = (type, body, status = 200) => { r.writeHead(status, { "content-type": type }); r.end(body); };
  const json = (body, status) => send("application/json", JSON.stringify(body), status);
  const p = url.pathname;
  let m;
  if (/^\/(capture|media|store|zip|content)\.js$/.test(p)) {
    // The real check only allows Instagram's servers; let this one through too.
    const code = fs.readFileSync(path.join(res, p), "utf8").replace("return protocol ===", 'return hostname === "localhost" || protocol ===');
    return send("text/javascript", code);
  }
  if (p.endsWith("/pic.svg")) return send("image/svg+xml", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="hsl(${+url.search.slice(1) * 47},45%,60%)"/></svg>`);
  if (p === "/clip.mp4") return send("video/mp4", Buffer.alloc(2048));
  if ((m = p.match(/^\/api\/v1\/media\/(\d+)\/info/))) return media[m[1]] ? json({ items: [media[m[1]]] }) : json({ require_login: true }, 401);
  if (p.startsWith("/api/v1/users/web_profile_info")) return json({ data: { user: { id: "42" } } });
  // Instagram refuses this one for Highlights, so the extension has to use what the page loaded.
  if (p.startsWith("/api/v1/feed/reels_media")) return send("text/html", "<html></html>", 404);
  if ((m = p.match(/^\/api\/v1\/feed\/user\/(\w+)\/username/))) {
    if (m[1] === "refused") return json({ status: "fail" }, 400);
    const last = url.searchParams.has("max_id");
    const items = Object.entries(media).slice(last ? 2 : 0, last ? 3 : 2).map(([pk, item]) => ({ pk, taken_at: 1735500000, ...item }));
    return json({ items, more_available: !last, next_max_id: last ? null : "next" });
  }
  if (p === "/graphql/query" && url.searchParams.has("user")) {
    return json({ data: { user: { username: url.searchParams.get("user"), media_count: 3, hd_profile_pic_url_info: { url: pic(9) } }, posts: Object.entries(media).slice(0, 4).map(([pk, item]) => ({ node: { pk, ...item } })) } });
  }
  if (p === "/api/graphql") return json({ data: { messages: shared.map((share) => ({ id: "mid.1", content: { __typename: "SlideMessageXMAContent", xma: xma(share) } })) } });
  if (p.startsWith("/direct/")) return send("text/html", page(chat()));
  if (p === "/graphql/query") {
    const items = [{ pk: "777", ...video(7) }, { pk: "778", ...image(8) }];
    const node = (id, reel_type) => ({ node: { id, reel_type, user, items } });
    return json({ data: { xdt_api__v1__feed__reels_media__connection: { edges: [node("highlight:55", "highlight_reel"), node("42", "user_reel")] } } });
  }
  if (p === "/stories/highlights/55/" && url.searchParams.has("slides")) return send("text/html", page(slides + '<script>const x = new XMLHttpRequest(); x.open("POST", "/graphql/query"); x.send();</script>'));
  if (p === "/stories/mock/" && url.searchParams.has("people")) return send("text/html", page(people));
  // A Story that wasn't loaded yet: open() shows it with Share alone, and the rest of the reply bar 100 ms later (never with ?alone).
  if (p === "/stories/mock/" && url.searchParams.has("opening")) return send("text/html", page('<div id="root"></div><script>addEventListener("open", () => { root.innerHTML = ' + JSON.stringify(story(7, true)) + '; const bar = document.querySelector(".reply"), rest = [...bar.children].slice(0, 2); bar.style.justifyContent = "flex-end"; for (const part of rest) part.remove(); if (!location.search.includes("alone")) setTimeout(() => bar.prepend(...rest), 100); });</script>'));
  // Share arrives after the rest of the reply bar.
  if (p === "/stories/mock/" && url.searchParams.has("sharelast")) return send("text/html", page(story(7, true) + '<script>const part = document.querySelector(".reply").lastElementChild; part.remove(); setTimeout(() => document.querySelector(".reply").append(part), 1500);</script>'));
  if (p === "/stories/mock/" && url.searchParams.has("side")) return send("text/html", page(sideBar + story(7, true) + '<script>const x = new XMLHttpRequest(); x.open("POST", "/graphql/query"); x.send();</script>'));
  // The reply bar fills in a moment after Share shows up.
  if (p === "/stories/mock/" && url.searchParams.has("late")) return send("text/html", page(story(7, true) + '<script>const bar = document.querySelector(".reply"), rest = [...bar.children].slice(0, 2); for (const part of rest) part.remove(); setTimeout(() => bar.prepend(...rest), 700); const x = new XMLHttpRequest(); x.open("POST", "/graphql/query"); x.send();</script>'));
  // Instagram redraws the whole reply bar, for example when the next Story of the same person starts.
  if (p === "/stories/mock/" && url.searchParams.has("redraw")) return send("text/html", page(story(7, true) + '<script>setTimeout(() => { const bar = document.querySelector(".reply"); for (const part of [...bar.children]) if (!part.hasAttribute("data-instantsave")) part.replaceWith(part.cloneNode(true)); }, 700);</script>'));
  if (p.startsWith("/stories/")) return send("text/html", page(story(7, !p.includes("highlights")) + '<script>const x = new XMLHttpRequest(); x.open("POST", "/graphql/query"); x.send();</script>'));
  if (p === "/reels/REEL/" && url.searchParams.has("late")) return send("text/html", page(nav + reel(2) + '<script>const column = document.querySelector(".column"), rest = [...column.children].filter((_, i) => i !== 3); for (const part of rest) part.remove(); setTimeout(() => { column.prepend(...rest.slice(0, 3)); column.append(rest[3]); }, 700);</script>'));
  if (p.startsWith("/reels/")) return send("text/html", page(nav + reel(2)));
  if ((m = p.match(/^\/(me|other|refused)\//))) return send("text/html", page(profile(m[1], url.searchParams.get("boost") || "button")));
  if (p === "/") return send("text/html", page(nav + `<main>${article("PHOTO", 1) + article("CAROUSEL", 3, "save", 0) + article("REEL", 2, "saved")}</main>`));
  send("text/html", page(`<img src="${pic(2)}" width="400" height="600">`));
}).listen(4599, "127.0.0.1", () => console.log("http://localhost:4599"));
