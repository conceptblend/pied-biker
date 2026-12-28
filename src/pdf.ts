import { inflateSync } from "node:zlib";

export interface PdfTextChunk {
  text: string;
  /** Horizontal position of the start of the text in PDF page coordinates. */
  x: number;
  /** Vertical baseline position in PDF page coordinates (increases upwards). */
  y: number;
  /** Approximate advance width of the text in page coordinates. */
  width: number;
  /** Effective font size in page coordinates. */
  fontSize: number;
}

export interface PdfPage {
  /** 1-based page number in page-tree order. */
  pageNumber: number;
  width: number;
  height: number;
  chunks: PdfTextChunk[];
}

type PdfValue =
  | { kind: "number"; value: number }
  | { kind: "name"; value: string }
  | { kind: "string"; bytes: Uint8Array }
  | { kind: "array"; items: PdfValue[] }
  | { kind: "dict"; map: Map<string, PdfValue> }
  | { kind: "bool"; value: boolean }
  | { kind: "null" }
  | { kind: "ref"; num: number; gen: number };

interface PdfObject {
  num: number;
  gen: number;
  value: PdfValue;
  stream?: Uint8Array;
}

interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function invalid(message: string): never {
  throw new Error(`Invalid PDF: ${message}`);
}

function bytesToLatin1(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
    "latin1",
  );
}

function isWhitespaceCode(code: number): boolean {
  return (
    code === 0 ||
    code === 9 ||
    code === 10 ||
    code === 12 ||
    code === 13 ||
    code === 32
  );
}

function isDelimiter(code: number): boolean {
  return (
    code === 0x28 || // (
    code === 0x29 || // )
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x5b || // [
    code === 0x5d || // ]
    code === 0x7b || // {
    code === 0x7d || // }
    code === 0x2f || // /
    code === 0x25 // %
  );
}

class Lexer {
  pos: number;

  constructor(
    readonly text: string,
    pos = 0,
  ) {
    this.pos = pos;
  }

  skipWhitespace(): void {
    const { text } = this;
    while (this.pos < text.length) {
      const ch = text.charCodeAt(this.pos);
      if (isWhitespaceCode(ch)) {
        this.pos++;
      } else if (ch === 0x25) {
        // Comment until end of line.
        this.pos++;
        while (
          this.pos < text.length &&
          text.charCodeAt(this.pos) !== 10 &&
          text.charCodeAt(this.pos) !== 13
        ) {
          this.pos++;
        }
      } else {
        break;
      }
    }
  }

  readName(): string {
    const { text } = this;
    if (text[this.pos] !== "/") invalid("expected name");
    this.pos++;
    let result = "";
    while (this.pos < text.length) {
      const code = text.charCodeAt(this.pos);
      if (isWhitespaceCode(code) || isDelimiter(code)) break;
      if (code === 0x23) {
        // #xx escape
        const hex = text.slice(this.pos + 1, this.pos + 3);
        if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
          result += String.fromCharCode(parseInt(hex, 16));
          this.pos += 3;
          continue;
        }
      }
      result += text[this.pos];
      this.pos++;
    }
    return result;
  }

  readLiteralString(): Uint8Array {
    const { text } = this;
    if (text[this.pos] !== "(") invalid("expected literal string");
    this.pos++;
    const out: number[] = [];
    let depth = 1;
    while (this.pos < text.length) {
      const ch = text[this.pos++];
      if (ch === "\\") {
        if (this.pos >= text.length) invalid("unterminated string escape");
        const next = text[this.pos++];
        switch (next) {
          case "n":
            out.push(10);
            break;
          case "r":
            out.push(13);
            break;
          case "t":
            out.push(9);
            break;
          case "b":
            out.push(8);
            break;
          case "f":
            out.push(12);
            break;
          case "(":
          case ")":
          case "\\":
            out.push(next.charCodeAt(0));
            break;
          case "\r":
            if (text[this.pos] === "\n") this.pos++;
            break;
          case "\n":
            break;
          default:
            if (next >= "0" && next <= "7") {
              let oct = next;
              while (
                oct.length < 3 &&
                this.pos < text.length &&
                text[this.pos] >= "0" &&
                text[this.pos] <= "7"
              ) {
                oct += text[this.pos++];
              }
              out.push(parseInt(oct, 8) & 0xff);
            } else {
              out.push(next.charCodeAt(0) & 0xff);
            }
            break;
        }
        continue;
      }
      if (ch === "(") {
        depth++;
        out.push(0x28);
        continue;
      }
      if (ch === ")") {
        depth--;
        if (depth === 0) return Uint8Array.from(out);
        out.push(0x29);
        continue;
      }
      out.push(ch.charCodeAt(0) & 0xff);
    }
    return invalid("unterminated literal string");
  }

  readHexString(): Uint8Array {
    const { text } = this;
    if (text[this.pos] !== "<") invalid("expected hex string");
    this.pos++;
    let hex = "";
    while (this.pos < text.length) {
      const ch = text[this.pos++];
      if (ch === ">") {
        if (hex.length % 2 !== 0) hex += "0";
        const out = new Uint8Array(hex.length / 2);
        for (let i = 0; i < out.length; i++) {
          out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        }
        return out;
      }
      if (isWhitespaceCode(ch.charCodeAt(0))) continue;
      if (!/[0-9A-Fa-f]/.test(ch)) {
        invalid("invalid character in hex string");
      }
      hex += ch;
    }
    return invalid("unterminated hex string");
  }

  tryReadNumber(): number | undefined {
    const { text } = this;
    const rest = text.slice(this.pos, this.pos + 64);
    const match = /^[+-]?(?:\d+\.?\d*|\.\d+)/.exec(rest);
    if (!match) return undefined;
    this.pos += match[0].length;
    return Number(match[0]);
  }

  readBareToken(): string {
    const { text } = this;
    const start = this.pos;
    while (this.pos < text.length) {
      const code = text.charCodeAt(this.pos);
      if (isWhitespaceCode(code) || isDelimiter(code)) break;
      this.pos++;
    }
    return text.slice(start, this.pos);
  }

  parsePdfValue(): PdfValue {
    this.skipWhitespace();
    const { text } = this;
    if (this.pos >= text.length) return invalid("unexpected end of file");
    const ch = text[this.pos];

    if (ch === "/") return { kind: "name", value: this.readName() };
    if (ch === "(") return { kind: "string", bytes: this.readLiteralString() };
    if (ch === "[") {
      this.pos++;
      const items: PdfValue[] = [];
      for (;;) {
        this.skipWhitespace();
        if (this.pos >= text.length) return invalid("unterminated array");
        if (text[this.pos] === "]") {
          this.pos++;
          return { kind: "array", items };
        }
        items.push(this.parsePdfValue());
      }
    }
    if (ch === "<") {
      if (text[this.pos + 1] === "<") {
        this.pos += 2;
        const map = new Map<string, PdfValue>();
        for (;;) {
          this.skipWhitespace();
          if (this.pos >= text.length) return invalid("unterminated dictionary");
          if (text[this.pos] === ">" && text[this.pos + 1] === ">") {
            this.pos += 2;
            return { kind: "dict", map };
          }
          if (text[this.pos] !== "/") invalid("dictionary key is not a name");
          const key = this.readName();
          const value = this.parsePdfValue();
          map.set(key, value);
        }
      }
      return { kind: "string", bytes: this.readHexString() };
    }
    if (ch === "]" || ch === ">" || ch === ")" || ch === "}") {
      return invalid(`unexpected delimiter ${ch}`);
    }

    const number = this.tryReadNumber();
    if (number !== undefined) {
      // Look ahead for an indirect reference: `num gen R`.
      if (Number.isInteger(number)) {
        const save = this.pos;
        this.skipWhitespace();
        const genRest = text.slice(this.pos, this.pos + 32);
        const genMatch = /^\d+/.exec(genRest);
        if (genMatch) {
          let p = this.pos + genMatch[0].length;
          while (p < text.length && isWhitespaceCode(text.charCodeAt(p))) p++;
          if (text[p] === "R") {
            const after = p + 1;
            if (
              after >= text.length ||
              isWhitespaceCode(text.charCodeAt(after)) ||
              isDelimiter(text.charCodeAt(after))
            ) {
              this.pos = after;
              return {
                kind: "ref",
                num: number,
                gen: Number(genMatch[0]),
              };
            }
          }
        }
        this.pos = save;
      }
      return { kind: "number", value: number };
    }

    const token = this.readBareToken();
    if (token === "true") return { kind: "bool", value: true };
    if (token === "false") return { kind: "bool", value: false };
    if (token === "null") return { kind: "null" };
    if (token === "") return invalid(`unexpected character ${ch}`);
    return invalid(`unexpected token "${token}"`);
  }
}

type ContentToken =
  | { kind: "number"; value: number }
  | { kind: "name"; value: string }
  | { kind: "string"; bytes: Uint8Array }
  | { kind: "array"; items: ContentToken[] }
  | { kind: "dict" }
  | { kind: "operator"; value: string };

class ContentLexer {
  pos: number;
  private readonly valueLexer: Lexer;

  constructor(
    readonly text: string,
    pos = 0,
  ) {
    this.pos = pos;
    this.valueLexer = new Lexer(text, pos);
  }

  private sync(): void {
    this.valueLexer.pos = this.pos;
  }

  private done(): void {
    this.pos = this.valueLexer.pos;
  }

  next(): ContentToken | null {
    this.sync();
    this.valueLexer.skipWhitespace();
    this.pos = this.valueLexer.pos;
    if (this.pos >= this.text.length) return null;
    const ch = this.text[this.pos];

    if (ch === "(") {
      this.sync();
      const bytes = this.valueLexer.readLiteralString();
      this.done();
      return { kind: "string", bytes };
    }
    if (ch === "<") {
      if (this.text[this.pos + 1] === "<") {
        this.sync();
        this.valueLexer.parsePdfValue();
        this.done();
        return { kind: "dict" };
      }
      this.sync();
      const bytes = this.valueLexer.readHexString();
      this.done();
      return { kind: "string", bytes };
    }
    if (ch === "/") {
      this.sync();
      const value = this.valueLexer.readName();
      this.done();
      return { kind: "name", value };
    }
    if (ch === "[") {
      this.pos++;
      const items: ContentToken[] = [];
      for (;;) {
        this.sync();
        this.valueLexer.skipWhitespace();
        this.pos = this.valueLexer.pos;
        if (this.pos >= this.text.length) invalid("unterminated content array");
        if (this.text[this.pos] === "]") {
          this.pos++;
          break;
        }
        const token = this.next();
        if (token === null) invalid("unterminated content array");
        items.push(token);
      }
      return { kind: "array", items };
    }
    if (ch === "'" || ch === '"') {
      this.pos++;
      return { kind: "operator", value: ch };
    }
    if (ch === "]") {
      this.pos++;
      return { kind: "operator", value: "]" };
    }

    this.sync();
    const number = this.valueLexer.tryReadNumber();
    if (number !== undefined) {
      this.done();
      return { kind: "number", value: number };
    }

    this.sync();
    const bare = this.valueLexer.readBareToken();
    this.done();
    if (bare === "") {
      // Unknown single character; treat as one-character operator.
      this.pos++;
      return { kind: "operator", value: ch };
    }
    return { kind: "operator", value: bare };
  }
}

function nameOf(value: PdfValue | undefined): string | undefined {
  return value?.kind === "name" ? value.value : undefined;
}

function numberOf(value: PdfValue | undefined): number | undefined {
  return value?.kind === "number" ? value.value : undefined;
}

function multiply(m1: Matrix, m2: Matrix): Matrix {
  // Returns a matrix equivalent to applying m1 first, then m2.
  return {
    a: m2.a * m1.a + m2.c * m1.b,
    b: m2.b * m1.a + m2.d * m1.b,
    c: m2.a * m1.c + m2.c * m1.d,
    d: m2.b * m1.c + m2.d * m1.d,
    e: m2.a * m1.e + m2.c * m1.f + m2.e,
    f: m2.b * m1.e + m2.d * m1.f + m2.f,
  };
}

function applyMatrix(m: Matrix, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.c * y + m.e,
    y: m.b * x + m.d * y + m.f,
  };
}

function translateMatrix(tx: number, ty: number): Matrix {
  return { ...IDENTITY, e: tx, f: ty };
}

interface FontInfo {
  codeBytes: number;
  cmap?: Map<number, string>;
  widths: Map<number, number>;
  defaultWidth: number;
}

interface ResourceTable {
  fonts: Map<string, PdfValue>;
  xobjects: Map<string, PdfObject>;
}

interface GraphicsState {
  ctm: Matrix;
  font: FontInfo;
  fontSize: number;
  charSpacing: number;
  wordSpacing: number;
  horizontalScale: number;
  leading: number;
  textRise: number;
  tm: Matrix;
  tlm: Matrix;
}

const FALLBACK_FONT: FontInfo = {
  codeBytes: 1,
  widths: new Map(),
  defaultWidth: 500,
};

function decodeUtf16Hex(hex: string): string {
  let clean = hex.replace(/\s+/g, "");
  if (clean.length % 2 !== 0) clean = `0${clean}`;
  if (clean.length % 4 !== 0) clean = `${clean}00`;
  const units: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    units.push(parseInt(clean.slice(i, i + 4), 16));
  }
  return String.fromCharCode(...units);
}

function parseCMap(text: string): Map<number, string> {
  const map = new Map<number, string>();

  const bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  for (const block of text.matchAll(bfcharRe)) {
    const hexes = [...block[1].matchAll(/<([0-9A-Fa-f]+)>/g)].map(
      (m) => m[1],
    );
    if (hexes.length % 2 !== 0) invalid("malformed bfchar block in ToUnicode CMap");
    for (let i = 0; i < hexes.length; i += 2) {
      const code = parseInt(hexes[i], 16);
      map.set(code, decodeUtf16Hex(hexes[i + 1]));
    }
  }

  const bfrangeRe =
    /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g;
  let rangeMatch: RegExpExecArray | null;
  // Only inspect bfrange blocks to avoid picking up codespace ranges.
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = block[1];
    bfrangeRe.lastIndex = 0;
    while ((rangeMatch = bfrangeRe.exec(body)) !== null) {
      const start = parseInt(rangeMatch[1], 16);
      const end = parseInt(rangeMatch[2], 16);
      if (end < start || end - start > 0xffff) {
        invalid("invalid bfrange in ToUnicode CMap");
      }
      if (rangeMatch[3] !== undefined) {
        const clean = rangeMatch[3].replace(/\s+/g, "");
        const units: number[] = [];
        const padded = clean.length % 4 === 0 ? clean : `${clean}00`;
        for (let i = 0; i < padded.length; i += 4) {
          units.push(parseInt(padded.slice(i, i + 4), 16));
        }
        if (units.length === 0) continue;
        for (let code = start; code <= end; code++) {
          const copy = units.slice();
          copy[copy.length - 1] += code - start;
          map.set(
            code,
            String.fromCharCode(...copy.map((u) => u & 0xffff)),
          );
        }
      } else {
        const dsts = [...(rangeMatch[4] ?? "").matchAll(/<([0-9A-Fa-f]+)>/g)].map(
          (m) => m[1],
        );
        for (let i = 0; i < dsts.length && start + i <= end; i++) {
          const clean = dsts[i];
          const units: number[] = [];
          for (let p = 0; p < clean.length; p += 4) {
            units.push(parseInt(clean.slice(p, p + 4).padEnd(4, "0"), 16));
          }
          map.set(start + i, String.fromCharCode(...units));
        }
      }
    }
  }
  return map;
}

function parsePdf(pdf: Uint8Array): {
  objects: Map<number, PdfObject>;
  resolve: (value: PdfValue | undefined) => PdfValue | undefined;
  getObject: (value: PdfValue | undefined) => PdfObject | undefined;
  resolveDict: (value: PdfValue | undefined) => Map<string, PdfValue> | undefined;
  decodeStream: (obj: PdfObject) => Uint8Array;
} {
  if (!(pdf instanceof Uint8Array) || pdf.length < 8) {
    invalid("missing %PDF- header");
  }
  const preview = bytesToLatin1(pdf.subarray(0, Math.min(pdf.length, 1024)));
  if (!preview.includes("%PDF-")) {
    invalid("missing %PDF- header");
  }
  if (pdf.length < 32) invalid("truncated file");

  const text = bytesToLatin1(pdf);
  const objects = new Map<number, PdfObject>();
  const headerRe = /(\d+)\s+(\d+)\s+obj\b/g;
  let searchFrom = 0;

  for (;;) {
    headerRe.lastIndex = searchFrom;
    const match = headerRe.exec(text);
    if (!match) break;
    const lexer = new Lexer(text, match.index + match[0].length);
    const value = lexer.parsePdfValue();
    lexer.skipWhitespace();

    let stream: Uint8Array | undefined;
    let endPos: number;
    if (
      text.startsWith("stream", lexer.pos) &&
      (lexer.pos + 6 >= text.length ||
        isWhitespaceCode(text.charCodeAt(lexer.pos + 6)) ||
        isDelimiter(text.charCodeAt(lexer.pos + 6)))
    ) {
      let p = lexer.pos + 6;
      if (text[p] === "\r" && text[p + 1] === "\n") p += 2;
      else if (text[p] === "\r" || text[p] === "\n") p += 1;
      const dataStart = p;

      let length: number | null = null;
      if (value.kind === "dict") {
        const lengthVal = value.map.get("Length");
        if (lengthVal?.kind === "number") {
          length = lengthVal.value;
        } else if (lengthVal?.kind === "ref") {
          const lengthObj = objects.get(lengthVal.num);
          if (lengthObj?.value.kind === "number") {
            length = lengthObj.value.value;
          }
        }
      }

      let dataEnd: number | null = null;
      if (
        length !== null &&
        Number.isInteger(length) &&
        length >= 0 &&
        dataStart + length <= pdf.length
      ) {
        let check = dataStart + length;
        while (
          check < text.length &&
          isWhitespaceCode(text.charCodeAt(check))
        ) {
          check++;
        }
        if (text.startsWith("endstream", check)) {
          dataEnd = dataStart + length;
        }
      }
      if (dataEnd === null) {
        const endstream = text.indexOf("endstream", dataStart);
        if (endstream < 0) invalid("stream without endstream");
        let end = endstream;
        if (end > dataStart && text[end - 1] === "\n") end--;
        if (end > dataStart && text[end - 1] === "\r") end--;
        dataEnd = end;
      }
      stream = pdf.subarray(dataStart, dataEnd);
      const endstream = text.indexOf("endstream", dataEnd);
      const after = endstream < 0 ? dataEnd : endstream + 9;
      const endobj = text.indexOf("endobj", after);
      endPos = endobj < 0 ? after : endobj + 6;
    } else {
      const endobj = text.indexOf("endobj", lexer.pos);
      if (endobj < 0) invalid("object without endobj");
      endPos = endobj + 6;
    }

    const num = Number(match[1]);
    objects.set(num, {
      num,
      gen: Number(match[2]),
      value,
      stream,
    });
    searchFrom = endPos;
  }

  if (objects.size === 0) invalid("no PDF objects found");

  function resolve(value: PdfValue | undefined): PdfValue | undefined {
    let current = value;
    let hops = 0;
    while (current?.kind === "ref") {
      if (++hops > 64) invalid("reference cycle");
      const obj = objects.get(current.num);
      if (!obj) invalid(`missing object ${current.num}`);
      current = obj.value;
    }
    return current;
  }

  function getObject(value: PdfValue | undefined): PdfObject | undefined {
    let current = value;
    let hops = 0;
    while (current?.kind === "ref") {
      if (++hops > 64) invalid("reference cycle");
      const obj = objects.get(current.num);
      if (!obj) invalid(`missing object ${current.num}`);
      if (obj.value.kind === "ref") {
        current = obj.value;
        continue;
      }
      return obj;
    }
    return undefined;
  }

  function resolveDict(
    value: PdfValue | undefined,
  ): Map<string, PdfValue> | undefined {
    const resolved = resolve(value);
    return resolved?.kind === "dict" ? resolved.map : undefined;
  }

  function decodeStream(obj: PdfObject): Uint8Array {
    if (!obj.stream) invalid(`object ${obj.num} is not a stream`);
    const dict = obj.value.kind === "dict" ? obj.value.map : undefined;
    const filterVal = resolve(dict?.get("Filter"));
    const filters: string[] = [];
    if (filterVal?.kind === "name") {
      filters.push(filterVal.value);
    } else if (filterVal?.kind === "array") {
      for (const item of filterVal.items) {
        const resolved = resolve(item);
        if (resolved?.kind === "name") filters.push(resolved.value);
        else invalid("non-name stream filter");
      }
    } else if (filterVal !== undefined && filterVal.kind !== "null") {
      invalid("invalid stream filter");
    }

    let data = obj.stream;
    for (const filter of filters) {
      if (filter === "FlateDecode" || filter === "Fl") {
        try {
          data = new Uint8Array(inflateSync(data));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          invalid(`failed to inflate stream: ${message}`);
        }
      } else {
        throw new Error(`Unsupported PDF: stream filter ${filter}`);
      }
    }
    return data;
  }

  // Expand compressed object streams (/ObjStm) if present.
  for (const obj of Array.from(objects.values())) {
    if (obj.value.kind !== "dict") continue;
    if (nameOf(resolve(obj.value.map.get("Type"))) !== "ObjStm") continue;
    if (!obj.stream) continue;
    const decoded = bytesToLatin1(decodeStream(obj));
    const n = numberOf(resolve(obj.value.map.get("N")));
    const first = numberOf(resolve(obj.value.map.get("First")));
    if (n === undefined || first === undefined) {
      invalid("malformed object stream dictionary");
    }
    const header = decoded.slice(0, first);
    const nums = header.match(/[+-]?\d+/g)?.map(Number) ?? [];
    if (nums.length < n * 2) invalid("truncated object stream header");
    for (let i = 0; i < n; i++) {
      const objNum = nums[i * 2];
      const offset = nums[i * 2 + 1];
      const parser = new Lexer(decoded, first + offset);
      const value = parser.parsePdfValue();
      if (objects.has(objNum) && objects.get(objNum)?.stream !== undefined) {
        // Existing top-level stream objects win; otherwise replace.
      } else {
        objects.set(objNum, { num: objNum, gen: 0, value });
      }
    }
  }

  return {
    objects,
    resolve,
    getObject,
    resolveDict,
    decodeStream,
  };
}

interface FontWidthData {
  widths: Map<number, number>;
  defaultWidth: number;
}

function readWidths(
  fontDict: Map<string, PdfValue>,
  resolve: (v: PdfValue | undefined) => PdfValue | undefined,
): FontWidthData {
  const widths = new Map<number, number>();
  let defaultWidth = 500;

  const subtype = nameOf(resolve(fontDict.get("Subtype")));
  if (subtype === "Type0") {
    const descendants = resolve(fontDict.get("DescendantFonts"));
    if (descendants?.kind === "array" && descendants.items.length > 0) {
      const cidVal = resolve(descendants.items[0]);
      if (cidVal?.kind === "dict") {
        const dw = numberOf(resolve(cidVal.map.get("DW")));
        if (dw !== undefined) defaultWidth = dw;
        const wVal = resolve(cidVal.map.get("W"));
        if (wVal?.kind === "array") {
          const items = wVal.items;
          let i = 0;
          while (i + 1 < items.length) {
            const first = numberOf(resolve(items[i]));
            if (first === undefined) break;
            i++;
            const next = resolve(items[i]);
            if (next?.kind === "array") {
              for (let j = 0; j < next.items.length; j++) {
                const width = numberOf(resolve(next.items[j]));
                if (width !== undefined) widths.set(first + j, width);
              }
              i++;
            } else {
              const last = numberOf(next);
              if (last === undefined || i + 1 >= items.length) break;
              const width = numberOf(resolve(items[i + 1]));
              if (width !== undefined) {
                for (let code = first; code <= last; code++) {
                  widths.set(code, width);
                }
              }
              i += 2;
            }
          }
        }
      }
    }
  } else {
    const first = numberOf(resolve(fontDict.get("FirstChar")));
    const vals = resolve(fontDict.get("Widths"));
    if (first !== undefined && vals?.kind === "array") {
      for (let i = 0; i < vals.items.length; i++) {
        const width = numberOf(resolve(vals.items[i]));
        if (width !== undefined) widths.set(first + i, width);
      }
    }
    const descriptor = resolve(fontDict.get("FontDescriptor"));
    if (descriptor?.kind === "dict") {
      const missing = numberOf(resolve(descriptor.map.get("MissingWidth")));
      if (missing !== undefined) defaultWidth = missing;
    }
  }

  return { widths, defaultWidth };
}

function loadFont(
  fontValue: PdfValue,
  resolve: (v: PdfValue | undefined) => PdfValue | undefined,
  getObject: (v: PdfValue | undefined) => PdfObject | undefined,
  decodeStream: (obj: PdfObject) => Uint8Array,
  cache: Map<unknown, FontInfo>,
): FontInfo {
  const key = fontValue.kind === "ref" ? `ref:${fontValue.num}` : fontValue;
  const cached = cache.get(key);
  if (cached) return cached;

  const dict = (() => {
    const resolved = resolve(fontValue);
    return resolved?.kind === "dict" ? resolved.map : undefined;
  })();
  if (!dict) {
    cache.set(key, FALLBACK_FONT);
    return FALLBACK_FONT;
  }

  const subtype = nameOf(resolve(dict.get("Subtype")));
  const encoding = resolve(dict.get("Encoding"));
  const encodingName =
    encoding?.kind === "name" ? encoding.value : undefined;
  const codeBytes =
    subtype === "Type0" || encodingName?.startsWith("Identity")
      ? 2
      : 1;

  let cmap: Map<number, string> | undefined;
  const toUnicode = getObject(dict.get("ToUnicode"));
  if (toUnicode?.stream) {
    cmap = parseCMap(bytesToLatin1(decodeStream(toUnicode)));
  }

  const widthData = readWidths(dict, resolve);
  const info: FontInfo = {
    codeBytes,
    cmap,
    widths: widthData.widths,
    defaultWidth: widthData.defaultWidth,
  };
  cache.set(key, info);
  return info;
}

function decodeFontString(
  bytes: Uint8Array,
  font: FontInfo,
): { text: string; codes: number[] } {
  const codes: number[] = [];
  if (font.codeBytes === 2) {
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      codes.push((bytes[i] << 8) | bytes[i + 1]);
    }
    if (bytes.length % 2 === 1) {
      codes.push(bytes[bytes.length - 1]);
    }
  } else {
    for (const byte of bytes) codes.push(byte);
  }

  if (!font.cmap) {
    let text = "";
    for (const code of codes) {
      text += code <= 0xff ? String.fromCharCode(code) : "";
    }
    return { text, codes };
  }

  let text = "";
  for (const code of codes) {
    const mapped = font.cmap.get(code);
    if (mapped !== undefined) {
      text += mapped;
    } else if (code === 0) {
      // Ignore undefined NUL padding.
    }
  }
  return { text, codes };
}

function createResourceTable(
  resourcesVal: PdfValue | undefined,
  resolve: (v: PdfValue | undefined) => PdfValue | undefined,
  getObject: (v: PdfValue | undefined) => PdfObject | undefined,
): ResourceTable {
  const fonts = new Map<string, PdfValue>();
  const xobjects = new Map<string, PdfObject>();
  const resolved = resolve(resourcesVal);
  if (resolved?.kind !== "dict") return { fonts, xobjects };

  const fontDict = resolve(resolved.map.get("Font"));
  if (fontDict?.kind === "dict") {
    for (const [name, value] of fontDict.map) fonts.set(name, value);
  }
  const xObjectDict = resolve(resolved.map.get("XObject"));
  if (xObjectDict?.kind === "dict") {
    for (const [name, value] of xObjectDict.map) {
      const obj = getObject(value);
      if (obj) xobjects.set(name, obj);
    }
  }
  return { fonts, xobjects };
}

function matrixFromArray(value: PdfValue | undefined, resolve: (v: PdfValue | undefined) => PdfValue | undefined): { width: number; height: number } {
  const resolved = resolve(value);
  if (resolved?.kind !== "array" || resolved.items.length < 4) {
    return { width: 612, height: 792 };
  }
  const nums = resolved.items.map((item) => numberOf(resolve(item)));
  if (nums.some((n) => n === undefined)) return { width: 612, height: 792 };
  const [x1, y1, x2, y2] = nums as number[];
  return { width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

export function extractPdfPages(pdf: Uint8Array): PdfPage[] {
  const parsed = parsePdf(pdf);
  const { objects, resolve, getObject, resolveDict, decodeStream } = parsed;

  // Find the document catalog and its page tree.
  let catalog: Map<string, PdfValue> | undefined;
  for (const obj of objects.values()) {
    if (obj.value.kind !== "dict") continue;
    const type = nameOf(resolve(obj.value.map.get("Type")));
    if (type === "Catalog") {
      catalog = obj.value.map;
      break;
    }
  }
  let pagesRoot = catalog?.get("Pages");
  if (!pagesRoot) {
    for (const obj of objects.values()) {
      if (obj.value.kind !== "dict") continue;
      const type = nameOf(resolve(obj.value.map.get("Type")));
      if (type === "Pages" && !obj.value.map.has("Parent")) {
        pagesRoot = { kind: "ref", num: obj.num, gen: obj.gen };
        break;
      }
    }
  }
  if (!pagesRoot) invalid("missing page tree");

  interface PageSpec {
    contents: PdfValue | undefined;
    resources: PdfValue | undefined;
    mediaBox: PdfValue | undefined;
  }
  const pageSpecs: PageSpec[] = [];
  const visited = new Set<number>();

  const walk = (
    value: PdfValue | undefined,
    inheritedResources: PdfValue | undefined,
    inheritedMediaBox: PdfValue | undefined,
  ): void => {
    if (value?.kind === "ref") {
      if (visited.has(value.num)) return;
      visited.add(value.num);
    }
    const obj = getObject(value);
    if (!obj) {
      const resolved = resolve(value);
      if (resolved?.kind !== "dict") invalid("page tree entry is not a dictionary");
      walkDict(resolved.map, inheritedResources, inheritedMediaBox);
      return;
    }
    if (obj.value.kind !== "dict") invalid("page tree entry is not a dictionary");
    walkDict(obj.value.map, inheritedResources, inheritedMediaBox);
  };

  const walkDict = (
    dict: Map<string, PdfValue>,
    inheritedResources: PdfValue | undefined,
    inheritedMediaBox: PdfValue | undefined,
  ): void => {
    const resources = dict.get("Resources") ?? inheritedResources;
    const mediaBox = dict.get("MediaBox") ?? inheritedMediaBox;
    const type = nameOf(resolve(dict.get("Type")));
    const kids = resolve(dict.get("Kids"));
    if (type === "Pages" || kids?.kind === "array") {
      if (kids?.kind !== "array") invalid("/Pages object without /Kids");
      for (const kid of kids.items) walk(kid, resources, mediaBox);
      return;
    }
    pageSpecs.push({
      contents: dict.get("Contents"),
      resources,
      mediaBox,
    });
  };

  walk(pagesRoot, undefined, undefined);
  if (pageSpecs.length === 0) invalid("no pages found");

  const fontCache = new Map<unknown, FontInfo>();
  const pages: PdfPage[] = [];
  const baseContext = {
    resolve,
    getObject,
    resolveDict,
    decodeStream,
    fontCache,
    depth: 0,
  };

  for (let i = 0; i < pageSpecs.length; i++) {
    const spec = pageSpecs[i];
    const { width, height } = matrixFromArray(spec.mediaBox, resolve);
    const resources = createResourceTable(spec.resources, resolve, getObject);
    const chunks: PdfTextChunk[] = [];

    // Collect page content streams.
    const contentStreams: Uint8Array[] = [];
    const contentsVal = spec.contents;
    if (contentsVal) {
      const resolvedContents = resolve(contentsVal);
      if (resolvedContents?.kind === "array") {
        for (const item of resolvedContents.items) {
          const obj = getObject(item);
          if (obj?.stream) contentStreams.push(decodeStream(obj));
        }
      } else {
        const obj = getObject(contentsVal);
        if (obj?.stream) contentStreams.push(decodeStream(obj));
      }
    }

    // Minimal graphics-state stack with q/Q support across one page.
    const stack: GraphicsState[] = [];
    let state: GraphicsState = {
      ctm: IDENTITY,
      font: FALLBACK_FONT,
      fontSize: 0,
      charSpacing: 0,
      wordSpacing: 0,
      horizontalScale: 100,
      leading: 0,
      textRise: 0,
      tm: IDENTITY,
      tlm: IDENTITY,
    };

    const stateHolder: StateHolder = {
      get current(): GraphicsState {
        return state;
      },
      set current(value: GraphicsState) {
        state = value;
      },
      stack,
    };

    for (const streamBytes of contentStreams) {
      const streamText = bytesToLatin1(streamBytes);
      parseContentStreamUnified(
        streamText,
        stateHolder,
        resources,
        chunks,
        baseContext,
      );
    }

    pages.push({
      pageNumber: i + 1,
      width,
      height,
      chunks,
    });
  }

  return pages;
}

type ContentContext = {
  resolve: (v: PdfValue | undefined) => PdfValue | undefined;
  getObject: (v: PdfValue | undefined) => PdfObject | undefined;
  resolveDict: (v: PdfValue | undefined) => Map<string, PdfValue> | undefined;
  decodeStream: (obj: PdfObject) => Uint8Array;
  fontCache: Map<unknown, FontInfo>;
  depth: number;
};

type StateHolder = {
  current: GraphicsState;
  stack: GraphicsState[];
};

function parseContentStreamUnified(
  text: string,
  holder: StateHolder,
  resources: ResourceTable,
  pageChunks: PdfTextChunk[],
  context: ContentContext,
): void {
  const lexer = new ContentLexer(text);
  let operands: ContentToken[] = [];
  let state = holder.current;

  const showBytes = (
    parts: Array<{ bytes: Uint8Array } | { kern: number }>,
  ): void => {
    const combined = multiply(state.tm, state.ctm);
    const start = applyMatrix(combined, 0, state.textRise);
    const scale = Math.hypot(combined.c, combined.d);
    const effectiveFontSize = state.fontSize * (scale > 0 ? scale : 1);

    let chunkText = "";
    let advance = 0;
    const horizontalScale = state.horizontalScale / 100;
    for (const part of parts) {
      if ("kern" in part) {
        advance -= (part.kern / 1000) * state.fontSize * horizontalScale;
        continue;
      }
      const decoded = decodeFontString(part.bytes, state.font);
      chunkText += decoded.text;
      for (const code of decoded.codes) {
        const width = state.font.widths.get(code) ?? state.font.defaultWidth;
        let tx = (width / 1000) * state.fontSize;
        if (code === 0x20) tx += state.wordSpacing;
        tx += state.charSpacing;
        tx *= horizontalScale;
        advance += tx;
      }
    }

    const nextTm = multiply(translateMatrix(advance, 0), state.tm);
    if (chunkText.length > 0) {
      const end = applyMatrix(multiply(nextTm, state.ctm), 0, 0);
      pageChunks.push({
        text: chunkText,
        x: start.x,
        y: start.y,
        width: end.x - start.x,
        fontSize: effectiveFontSize,
      });
    }
    state.tm = nextTm;
  };

  const newLine = (): void => {
    state.tlm = multiply(translateMatrix(0, -state.leading), state.tlm);
    state.tm = state.tlm;
  };

  for (;;) {
    const token = lexer.next();
    if (token === null) break;
    if (token.kind !== "operator") {
      operands.push(token);
      continue;
    }

    const op = token.value;
    const nums = operands
      .filter(
        (v): v is { kind: "number"; value: number } => v.kind === "number",
      )
      .map((v) => v.value);

    switch (op) {
      case "q":
        holder.stack.push({ ...state });
        break;
      case "Q":
        if (holder.stack.length > 0) {
          state = holder.stack.pop()!;
        }
        break;
      case "cm":
        if (nums.length >= 6) {
          const m: Matrix = {
            a: nums[nums.length - 6],
            b: nums[nums.length - 5],
            c: nums[nums.length - 4],
            d: nums[nums.length - 3],
            e: nums[nums.length - 2],
            f: nums[nums.length - 1],
          };
          state.ctm = multiply(m, state.ctm);
        }
        break;
      case "BT":
        state.tm = IDENTITY;
        state.tlm = IDENTITY;
        break;
      case "ET":
        break;
      case "Tf": {
        const nameToken = operands.find(
          (v): v is { kind: "name"; value: string } => v.kind === "name",
        );
        if (nameToken) {
          const fontValue = resources.fonts.get(nameToken.value);
          state.font = fontValue
            ? loadFont(
                fontValue,
                context.resolve,
                context.getObject,
                context.decodeStream,
                context.fontCache,
              )
            : FALLBACK_FONT;
        }
        if (nums.length >= 1) state.fontSize = nums[nums.length - 1];
        break;
      }
      case "Tm":
        if (nums.length >= 6) {
          const m: Matrix = {
            a: nums[nums.length - 6],
            b: nums[nums.length - 5],
            c: nums[nums.length - 4],
            d: nums[nums.length - 3],
            e: nums[nums.length - 2],
            f: nums[nums.length - 1],
          };
          state.tm = m;
          state.tlm = m;
        }
        break;
      case "Td":
        if (nums.length >= 2) {
          state.tlm = multiply(
            translateMatrix(nums[nums.length - 2], nums[nums.length - 1]),
            state.tlm,
          );
          state.tm = state.tlm;
        }
        break;
      case "TD":
        if (nums.length >= 2) {
          const tx = nums[nums.length - 2];
          const ty = nums[nums.length - 1];
          state.leading = -ty;
          state.tlm = multiply(translateMatrix(tx, ty), state.tlm);
          state.tm = state.tlm;
        }
        break;
      case "T*":
        newLine();
        break;
      case "TL":
        if (nums.length >= 1) state.leading = nums[nums.length - 1];
        break;
      case "Tc":
        if (nums.length >= 1) state.charSpacing = nums[nums.length - 1];
        break;
      case "Tw":
        if (nums.length >= 1) state.wordSpacing = nums[nums.length - 1];
        break;
      case "Tz":
        if (nums.length >= 1) state.horizontalScale = nums[nums.length - 1];
        break;
      case "Ts":
        if (nums.length >= 1) state.textRise = nums[nums.length - 1];
        break;
      case "Tj": {
        const str = operands.find(
          (v): v is { kind: "string"; bytes: Uint8Array } =>
            v.kind === "string",
        );
        if (str) showBytes([{ bytes: str.bytes }]);
        break;
      }
      case "TJ": {
        const arr = operands.find(
          (v): v is { kind: "array"; items: ContentToken[] } =>
            v.kind === "array",
        );
        if (arr) {
          const parts: Array<{ bytes: Uint8Array } | { kern: number }> = [];
          for (const item of arr.items) {
            if (item.kind === "string") parts.push({ bytes: item.bytes });
            else if (item.kind === "number") parts.push({ kern: item.value });
          }
          showBytes(parts);
        }
        break;
      }
      case "'": {
        const str = operands.find(
          (v): v is { kind: "string"; bytes: Uint8Array } =>
            v.kind === "string",
        );
        newLine();
        if (str) showBytes([{ bytes: str.bytes }]);
        break;
      }
      case '"': {
        if (nums.length >= 2) {
          state.wordSpacing = nums[nums.length - 2];
          state.charSpacing = nums[nums.length - 1];
        }
        const str = operands.find(
          (v): v is { kind: "string"; bytes: Uint8Array } =>
            v.kind === "string",
        );
        newLine();
        if (str) showBytes([{ bytes: str.bytes }]);
        break;
      }
      case "Do": {
        const nameToken = operands.find(
          (v): v is { kind: "name"; value: string } => v.kind === "name",
        );
        if (nameToken) {
          const xobj = resources.xobjects.get(nameToken.value);
          if (xobj && xobj.stream && context.depth < 32) {
            const dict =
              xobj.value.kind === "dict" ? xobj.value.map : undefined;
            if (
              dict &&
              nameOf(context.resolve(dict.get("Subtype"))) === "Form"
            ) {
              const matrixVal = context.resolve(dict.get("Matrix"));
              let formMatrix: Matrix = IDENTITY;
              if (
                matrixVal?.kind === "array" &&
                matrixVal.items.length >= 6
              ) {
                const vals = matrixVal.items.map((item) =>
                  numberOf(context.resolve(item)),
                );
                if (vals.every((v): v is number => v !== undefined)) {
                  formMatrix = {
                    a: vals[0],
                    b: vals[1],
                    c: vals[2],
                    d: vals[3],
                    e: vals[4],
                    f: vals[5],
                  };
                }
              }
              let formResources = resources;
              const ownResources = context.resolveDict(dict.get("Resources"));
              if (ownResources) {
                formResources = createResourceTable(
                  { kind: "dict", map: ownResources },
                  context.resolve,
                  context.getObject,
                );
              }
              const formState: GraphicsState = {
                ...state,
                ctm: multiply(formMatrix, state.ctm),
              };
              const streamText = bytesToLatin1(context.decodeStream(xobj));
              parseContentStreamUnified(
                streamText,
                { current: formState, stack: [] },
                formResources,
                pageChunks,
                { ...context, depth: context.depth + 1 },
              );
            }
          }
        }
        break;
      }
      default:
        break;
    }

    holder.current = state;
    operands = [];
  }
}
