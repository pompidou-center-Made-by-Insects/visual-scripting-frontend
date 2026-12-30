/**
 * A deep copy by a JSON round trip. Faithful for what the Script model holds
 * (plain JSON data: fields, Nodes, wires), and for nothing else.
 */
export function jsonCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
