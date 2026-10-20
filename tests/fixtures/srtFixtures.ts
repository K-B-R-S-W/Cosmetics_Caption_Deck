import { MAX_SRT_BYTES } from "@/lib/captions/srt";

const utf8 = (value: string) => new TextEncoder().encode(value);

function utf16Le(value: string): Uint8Array {
  const bytes = new Uint8Array(2 + value.length * 2);
  bytes[0] = 0xff;
  bytes[1] = 0xfe;
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    bytes[2 + index * 2] = codeUnit & 0xff;
    bytes[3 + index * 2] = codeUnit >> 8;
  }
  return bytes;
}

export const SRT_FIXTURES = {
  sinhalaWithJoiners: utf8(
    "1\n00:00:00,000 --> 00:00:01,000\nක්‍රීම\u200D සහ සිංහල\u200Cපාඨය\n",
  ),
  mixedSinhalaEnglishEmojiBomCrlf: utf8(
    "\uFEFF1\r\n00:00:00.000 --> 00:00:01.000\r\nසිංහල English 😀\r\n",
  ),
  overlappingSub300PastDuration: utf8(
    "1\n00:00:00,000 --> 00:00:00,700\nFirst\n\n" +
      "2\n00:00:00,500 --> 00:00:00,650\nShort overlap\n\n" +
      "3\n00:00:01,900 --> 00:00:02,500\nPast duration\n",
  ),
  utf16: utf16Le("1\r\n00:00:00,000 --> 00:00:01,000\r\nUTF-16\r\n"),
  empty: new Uint8Array(),
  oversized: new Uint8Array(MAX_SRT_BYTES + 1),
} as const;
