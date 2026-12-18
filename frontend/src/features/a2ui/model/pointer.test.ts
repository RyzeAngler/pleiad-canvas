import { expect, it } from "vitest";
import { readPointer, writePointer } from "@/features/a2ui/model/pointer";

it("reads escaped keys and immutably updates a nested array element", () => {
  const before = { "a/b": { "~key": [{ answer: false }] }, other: { preserved: true } };
  expect(readPointer(before, "")).toBe(before);
  expect(readPointer(before, "/a~1b/~0key/0/answer")).toBe(false);
  expect(readPointer(before, "/a~1b/~0key/00")).toBeUndefined();
  const after = writePointer(before, "/a~1b/~0key/0/answer", true);
  expect(readPointer(after, "/a~1b/~0key/0/answer")).toBe(true);
  expect(readPointer(before, "/a~1b/~0key/0/answer")).toBe(false);
  expect(after.other).toBe(before.other);
  expect(writePointer(before, "", { answer: true })).toEqual({ answer: true });
});

it("rejects reserved object keys and malformed escape sequences", () => {
  expect(() => writePointer({}, "/__proto__/answer", true)).toThrow(TypeError);
  expect(() => writePointer({}, "/a/constructor/prototype", true)).toThrow(TypeError);
  expect(() => readPointer({}, "/invalid~2")).toThrow(TypeError);
  expect(readPointer({}, "/constructor")).toBeUndefined();
});
