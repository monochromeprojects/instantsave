const test = require("node:test");
const assert = require("node:assert/strict");
const m = require("../Extension/Resources/media.js");

test("shortcode to media id (real public Reel)", () => {
  assert.equal(m.shortcodeToId("DhgAGfrB7ln"), "4062247310212970855");
  assert.equal(m.shortcodeToId("DhgAGfrB7ln" + "x".repeat(28)), "4062247310212970855");
});

test("paths", () => {
  const post = { kind: "post", code: "DhgAGfrB7ln", id: "4062247310212970855" };
  for (const p of ["/p/DhgAGfrB7ln/", "/reel/DhgAGfrB7ln/", "/reels/DhgAGfrB7ln/", "/tv/DhgAGfrB7ln", "/instagram/reel/DhgAGfrB7ln/", "/p/DhgAGfrB7ln/c/123/"]) {
    assert.deepEqual(m.parsePath(p), post, p);
  }
  assert.deepEqual(m.parsePath("/stories/liz/123456/"), { kind: "story", user: "liz", id: "123456" });
  assert.deepEqual(m.parsePath("/stories/liz/"), { kind: "story", user: "liz", id: null });
  assert.deepEqual(m.parsePath("/stories/highlights/789/"), { kind: "highlight", id: "789" });
  for (const p of ["/", "/reels/", "/liz/", "/liz/reels/", "/reels/audio/123/", "/explore/"]) assert.equal(m.parsePath(p), null, p);
});

const img = (n) => ({ image_versions2: { candidates: [{ url: `big${n}`, width: 1080 }, { url: `small${n}`, width: 320 }] } });

test("files: photo, video, carousel, story", () => {
  const user = { username: "liz" };
  assert.deepEqual(m.filesOf({ user, code: "A", ...img(1) }), [{ url: "big1", isVideo: false, thumb: "small1", takenAt: null, name: "liz_A" }]);
  const video = { ...img(2), video_versions: [{ url: "lo", width: 480 }, { url: "hi", width: 720 }] };
  assert.equal(m.filesOf({ user, code: "B", ...video })[0].url, "hi");
  assert.equal(m.filesOf({ user, code: "B", video_versions: [{ url: "first" }, { url: "second" }] })[0].url, "first");
  const carousel = m.filesOf({ user, code: "C", ...img(0), carousel_media: [img(1), video] });
  assert.deepEqual(carousel.map((f) => [f.url, f.name, f.isVideo]), [["big1", "liz_C_1", false], ["hi", "liz_C_2", true]]);
  assert.equal(m.filesOf({ user, id: "99_1", ...img(1) }, { story: true })[0].name, "liz_story_99");
});

test("collects complete media, Stories and Highlights", () => {
  const media = {}, reels = {};
  const run = (node) => m.collect(node, (id, x) => (media[id] = x), (key, x) => (reels[key] = x));
  const user = { pk: "5", username: "liz" };
  run({ data: { edges: [
    { node: { id: "highlight:55", user, items: [{ pk: "1", ...img(1) }, { pk: "2", media_type: 2, video_versions: [{ url: "v" }] }] } },
    { node: { id: "5", reel_type: "user_reel", user, items: [{ pk: "3", ...img(3) }] } },
    { node: { id: "66", reel_type: "highlight_reel", user, items: [{ pk: "4", ...img(4) }] } },
    { node: { id: "7", user, items: null } },
    { node: { pk: "10", code: "OK", user, ...img(5) } },
    { node: { pk: "11", code: "PREVIEW", user, media_type: 8, ...img(6) } },
    { node: { pk: "12", code: "NOVIDEO", user, media_type: 2, ...img(7) } },
  ] } });
  assert.deepEqual(Object.keys(reels).sort(), ["5", "@liz", "highlight:55", "highlight:66"]);
  assert.deepEqual(Object.keys(media).sort(), ["1", "10", "2", "3", "4"]);
  assert.equal(m.filesOf(media["2"], { story: true })[0].name, "liz_story_2");
});

test("response formats, hosts and extensions", () => {
  assert.deepEqual(m.parseResponse('for (;;);{"a":1}'), [{ a: 1 }]);
  assert.deepEqual(m.parseResponse('{"a":1}\n{"b":2}\n'), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(m.parseResponse("<html>"), []);
  assert.ok(m.isMediaURL("https://scontent.cdninstagram.com/v/x.jpg"));
  assert.ok(m.isMediaURL("https://instagram.fgua1-3.fna.fbcdn.net/x.mp4"));
  for (const bad of ["https://evil.com/x", "http://scontent.cdninstagram.com/x", "https://fbcdn.net.evil.com/x", "blob:https://x"]) assert.ok(!m.isMediaURL(bad), bad);
  assert.equal(m.extensionFor("image/webp", false), "webp");
  assert.equal(m.extensionFor("", true), "mp4");
});

test("profiles", () => {
  for (const p of ["/liz/", "/liz", "/liz.a_1/reels/", "/liz/saved/", "/liz/tagged/"]) assert.ok(m.profileOf(p), p);
  for (const p of ["/", "/explore/", "/reels/", "/direct/inbox/", "/p/ABC/", "/liz/reel/ABC/", "/accounts/edit/", "/stories/liz/"]) assert.equal(m.profileOf(p), null, p);
  const users = {};
  m.collect({ data: { user: { username: "liz", hd_profile_pic_url_info: { url: "hd" } } } }, () => {}, () => {}, (name, user) => (users[name] = user));
  assert.equal(users.liz.hd_profile_pic_url_info.url, "hd");
});

test("ZIP opens with the system's unzip", async () => {
  const { ZipWriter, crc32 } = require("../Extension/Resources/zip.js");
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const { execFileSync } = require("node:child_process");
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const zip = new ZipWriter();
  zip.add("liz/uno.jpg", new Uint8Array(70000).fill(7), new Date(2026, 11, 28, 12, 30, 10));
  zip.add("liz/ñ (nt).mp4", new TextEncoder().encode("hola"), new Date(2020, 0, 2));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "instantsave-"));
  try {
    const file = path.join(dir, "t.zip");
    fs.writeFileSync(file, Buffer.from(await zip.blob().arrayBuffer()));
    assert.match(execFileSync("unzip", ["-t", file], { encoding: "utf8" }), /No errors detected/);
    execFileSync("ditto", ["-x", "-k", file, dir]);
    assert.equal(fs.readFileSync(path.join(dir, "liz/ñ (nt).mp4"), "utf8"), "hola");
    assert.equal(fs.statSync(path.join(dir, "liz/uno.jpg")).mtime.getFullYear(), 2026);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("posts shared in chats", () => {
  const shares = {};
  const xma = (target_url, url) => ({ content: { xma: { target_url, preview_image: { url } } } });
  m.collect([
    xma("https://www.instagram.com/reel/DhgAGfrB7ln/?id=1_2", "https://x.cdninstagram.com/a.jpg?sig=1"),
    xma("/p/DhgAGfrB7ln/", "https://x.cdninstagram.com/b.jpg"),
    xma("https://www.instagram.com/liz/", "https://x.cdninstagram.com/c.jpg"),
    xma("https://evil.com/p/DhgAGfrB7ln/", "https://x.cdninstagram.com/d.jpg"),
  ], () => {}, () => {}, () => {}, (key, target) => (shares[key] = target.id));
  assert.deepEqual(shares, { "/a.jpg": "4062247310212970855", "/b.jpg": "4062247310212970855" });
  assert.equal(m.pictureKey("https://y.cdninstagram.com/a.jpg?sig=2"), "/a.jpg");
});
