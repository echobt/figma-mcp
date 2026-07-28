/**
 * Build a minimal ZIP archive (stored compression only) for tests.
 */

export interface ZipFileEntry {
  name: string;
  data: Uint8Array;
}

function u16(n: number): Uint8Array {
  const b = new Uint8Array(2);
  b[0] = n & 0xff;
  b[1] = (n >>> 8) & 0xff;
  return b;
}

function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  b[0] = n & 0xff;
  b[1] = (n >>> 8) & 0xff;
  b[2] = (n >>> 16) & 0xff;
  b[3] = (n >>> 24) & 0xff;
  return b;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/**
 * Build a ZIP with method=0 (stored) entries.
 * CRC32 is written as 0 (acceptable for our reader which trusts CD sizes).
 */
export function buildStoredZip(files: ZipFileEntry[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = new TextEncoder().encode(file.name);
    const localHeader = concat([
      u32(0x04034b50), // local file header signature
      u16(20), // version needed
      u16(0), // flags
      u16(0), // compression method = stored
      u16(0), // mod time
      u16(0), // mod date
      u32(0), // crc32
      u32(file.data.length), // compressed size
      u32(file.data.length), // uncompressed size
      u16(nameBytes.length),
      u16(0), // extra length
      nameBytes,
      file.data,
    ]);

    const centralHeader = concat([
      u32(0x02014b50), // central directory signature
      u16(20), // version made by
      u16(20), // version needed
      u16(0), // flags
      u16(0), // method stored
      u16(0), // mod time
      u16(0), // mod date
      u32(0), // crc32
      u32(file.data.length),
      u32(file.data.length),
      u16(nameBytes.length),
      u16(0), // extra
      u16(0), // comment
      u16(0), // disk start
      u16(0), // int attrs
      u32(0), // ext attrs
      u32(offset), // local header offset
      nameBytes,
    ]);

    localParts.push(localHeader);
    centralParts.push(centralHeader);
    offset += localHeader.length;
  }

  const centralDir = concat(centralParts);
  const centralOffset = offset;
  const eocd = concat([
    u32(0x06054b50),
    u16(0), // disk number
    u16(0), // disk with CD
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(centralOffset),
    u16(0), // comment length
  ]);

  return concat([...localParts, centralDir, eocd]);
}
