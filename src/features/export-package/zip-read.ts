/**
 * Hardened STORE-only ZIP reader for `.sbproj` import (P11B, D040).
 *
 * Accepts exactly what zip-store.ts writes (method 0, no ZIP64, no
 * encryption) and refuses anything else BEFORE any data is used: bad
 * signatures, inconsistent directory/local headers, CRC mismatches, path
 * traversal, absolute or backslash names, duplicate names, too many entries
 * or too many bytes. Errors are explicit; nothing is partially returned.
 *
 * Pure TypeScript (no browser API), unit-testable in Node.
 */
import { crc32 } from "./zip-store";

export interface ZipReadLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
}

export const SBPROJ_ZIP_LIMITS: ZipReadLimits = {
  maxEntries: 2048,
  maxEntryBytes: 32 * 1024 * 1024,
  maxTotalBytes: 512 * 1024 * 1024,
};

export class ZipReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipReadError";
  }
}

const EOCD = 0x06054b50;
const CDH = 0x02014b50;
const LFH = 0x04034b50;

function view(bytes: Uint8Array) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const need = (offset: number, length: number) => {
    if (offset < 0 || offset + length > bytes.byteLength)
      throw new ZipReadError("文件已截断或结构损坏");
  };
  return {
    u16: (offset: number) => (need(offset, 2), data.getUint16(offset, true)),
    u32: (offset: number) => (need(offset, 4), data.getUint32(offset, true)),
    slice: (offset: number, length: number) => (
      need(offset, length),
      bytes.subarray(offset, offset + length)
    ),
  };
}

export function isSafeEntryName(name: string): boolean {
  if (name.length === 0 || name.length > 255) return false;
  if (name.startsWith("/") || name.includes("\\") || /^[a-zA-Z]:/.test(name)) return false;
  if (/[\u0000-\u001f]/.test(name)) return false;
  return name.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

export function readStoreZipEntries(
  bytes: Uint8Array,
  limits: ZipReadLimits = SBPROJ_ZIP_LIMITS,
): Map<string, Uint8Array> {
  const read = view(bytes);
  // EOCD: last 22 bytes when there is no archive comment (the writer emits none),
  // otherwise search the maximum comment window.
  let eocd = -1;
  for (
    let offset = bytes.byteLength - 22;
    offset >= Math.max(0, bytes.byteLength - 22 - 0xffff);
    offset -= 1
  ) {
    if (read.u32(offset) === EOCD) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new ZipReadError("不是有效的工程文件（找不到 ZIP 目录）");
  if (eocd + 22 + read.u16(eocd + 20) !== bytes.byteLength)
    throw new ZipReadError("ZIP 注释长度或文件结尾不一致");
  if (read.u16(eocd + 4) !== 0 || read.u16(eocd + 6) !== 0)
    throw new ZipReadError("不支持分卷 ZIP");
  const count = read.u16(eocd + 10);
  if (count !== read.u16(eocd + 8)) throw new ZipReadError("ZIP 目录条目数不一致");
  if (count > limits.maxEntries)
    throw new ZipReadError(`工程文件条目过多（>${limits.maxEntries}）`);
  const directorySize = read.u32(eocd + 12);
  const directoryOffset = read.u32(eocd + 16);
  if (directoryOffset + directorySize !== eocd) throw new ZipReadError("ZIP 目录位置不一致");

  const entries = new Map<string, Uint8Array>();
  let total = 0;
  let position = directoryOffset;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (let index = 0; index < count; index += 1) {
    if (read.u32(position) !== CDH) throw new ZipReadError("ZIP 目录条目损坏");
    const flags = read.u16(position + 8);
    const method = read.u16(position + 10);
    const crc = read.u32(position + 16);
    const compressed = read.u32(position + 20);
    const size = read.u32(position + 24);
    const nameLength = read.u16(position + 28);
    const extraLength = read.u16(position + 30);
    const commentLength = read.u16(position + 32);
    const disk = read.u16(position + 34);
    const localOffset = read.u32(position + 42);
    let name: string;
    try {
      name = decoder.decode(read.slice(position + 46, nameLength));
    } catch {
      throw new ZipReadError("条目名称不是有效 UTF-8");
    }
    position += 46 + nameLength + extraLength + commentLength;
    if (flags & 0x0001) throw new ZipReadError("不支持加密条目");
    if (flags & ~0x0800) throw new ZipReadError("不支持的 ZIP 标志");
    if (disk !== 0) throw new ZipReadError("不支持分卷 ZIP");
    if (method !== 0 || compressed !== size) throw new ZipReadError(`不支持的压缩方式：${name}`);
    if (compressed === 0xffffffff || localOffset === 0xffffffff)
      throw new ZipReadError("不支持 ZIP64");
    if (!isSafeEntryName(name)) throw new ZipReadError(`不安全的条目路径：${name}`);
    if (entries.has(name)) throw new ZipReadError(`重复的条目：${name}`);
    if (size > limits.maxEntryBytes) throw new ZipReadError(`条目过大：${name}`);
    total += size;
    if (total > limits.maxTotalBytes) throw new ZipReadError("工程文件解包后过大");
    if (read.u32(localOffset) !== LFH) throw new ZipReadError(`条目头损坏：${name}`);
    const localNameLength = read.u16(localOffset + 26);
    const localExtraLength = read.u16(localOffset + 28);
    if (
      read.u16(localOffset + 6) !== flags ||
      read.u16(localOffset + 8) !== method ||
      read.u32(localOffset + 14) !== crc ||
      read.u32(localOffset + 18) !== size ||
      read.u32(localOffset + 22) !== size
    )
      throw new ZipReadError(`条目头与目录不一致：${name}`);
    const localName = decoder.decode(read.slice(localOffset + 30, localNameLength));
    if (localName !== name) throw new ZipReadError(`条目名称不一致：${name}`);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    if (dataOffset + size > directoryOffset) throw new ZipReadError(`条目越过数据区：${name}`);
    const data = read.slice(dataOffset, size);
    if (crc32(data) >>> 0 !== crc >>> 0) throw new ZipReadError(`校验失败：${name}`);
    entries.set(name, data.slice());
  }
  if (position !== eocd) throw new ZipReadError("ZIP 目录长度不一致");
  return entries;
}
