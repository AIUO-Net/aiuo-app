/** An address as someone typed it. Chinese keyboards often write its punctuation in full width, which looks almost the same. */
export const typedAddress = (text: string): string => text.trim()
  .replace(/[\uff01-\uff5e]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
  .replace(/\u3002/g, ".")
  .replace(/\/+$/, "");
