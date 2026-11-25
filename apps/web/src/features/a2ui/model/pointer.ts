const invalidWriteKeys = new Set(["__proto__", "prototype", "constructor"]);
const arrayIndex = /^(0|[1-9][0-9]*)$/;

export function pointerTokens(pointer: string): string[] {
  if (pointer === "") return [];
  if (!pointer.startsWith("/") || /~(?![01])/.test(pointer)) {
    throw new TypeError("无效的 JSON Pointer");
  }
  return pointer.slice(1).split("/").map((token) =>
    token.replaceAll("~1", "/").replaceAll("~0", "~"));
}

export function readPointer(document: unknown, pointer: string): unknown {
  return pointerTokens(pointer).reduce<unknown>((node, key) => {
    if (Array.isArray(node)) return arrayIndex.test(key) ? node[Number(key)] : undefined;
    return node !== null && typeof node === "object" && Object.hasOwn(node, key)
      ? (node as Record<string, unknown>)[key] : undefined;
  }, document);
}

export function writePointer(document: Record<string, unknown>, pointer: string, value: unknown): Record<string, unknown> {
  const tokens = pointerTokens(pointer);
  if (!tokens.length) {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      throw new TypeError("数据模型根节点需要对象");
    return value as Record<string, unknown>;
  }
  if (tokens.some((token) => invalidWriteKeys.has(token))) {
    throw new TypeError("无效的数据绑定");
  }
  function write(node: unknown, index: number): unknown {
    if (index === tokens.length) return value;
    const key = tokens[index];
    if (Array.isArray(node)) {
      const position = Number(key);
      if (!arrayIndex.test(key) || position >= node.length)
        throw new RangeError("数据绑定的数组下标无效");
      return node.map((item, offset) => offset === position ? write(item, index + 1) : item);
    }
    if (node !== undefined && (node === null || typeof node !== "object"))
      throw new TypeError("数据绑定需要对象路径");
    const object = (node ?? {}) as Record<string, unknown>;
    return { ...object, [key]: write(Object.hasOwn(object, key) ? object[key] : undefined, index + 1) };
  }
  return write(document, 0) as Record<string, unknown>;
}
