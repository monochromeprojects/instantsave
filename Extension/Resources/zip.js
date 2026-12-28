// A small ZIP writer (no compression: photos and videos are compressed already). No DOM access.
(function (root) {
  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });

  function crc32(bytes) {
    let crc = -1;
    for (let i = 0; i < bytes.length; i++) crc = TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return (crc ^ -1) >>> 0;
  }

  /** Writes [size in bytes, value] pairs, little-endian. */
  function record(fields) {
    const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
    let at = 0;
    for (const [size, value] of fields) {
      if (size === 2) view.setUint16(at, value, true);
      else view.setUint32(at, value, true);
      at += size;
    }
    return new Uint8Array(view.buffer);
  }

  class ZipWriter {
    parts = [];
    directory = [];
    size = 0;

    get count() {
      return this.directory.length;
    }

    /** `bytes` is a Uint8Array, `date` a Date. */
    add(name, bytes, date) {
      const path = new TextEncoder().encode(name);
      const year = Math.max(1980, date.getFullYear());
      const shared = [
        [2, 20], [2, 0x0800], [2, 0], // version, UTF-8 names, stored
        [2, (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)],
        [2, ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()],
        [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, path.length], [2, 0],
      ];
      this.directory.push(record([[4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, this.size]]), path);
      const header = record([[4, 0x04034b50], ...shared]);
      this.parts.push(header, path, new Blob([bytes])); // a Blob, so the browser can keep it out of memory
      this.size += header.length + path.length + bytes.length;
    }

    blob() {
      const entries = this.directory.length / 2;
      const length = this.directory.reduce((sum, part) => sum + part.length, 0);
      const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, entries], [2, entries], [4, length], [4, this.size], [2, 0]]);
      return new Blob([...this.parts, ...this.directory, end], { type: "application/zip" });
    }
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { ZipWriter, crc32 };
  else root.InstantSaveZip = { ZipWriter };
})(globalThis);
