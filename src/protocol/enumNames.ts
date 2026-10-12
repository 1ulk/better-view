/**
 * Turn a `{ Name: value }` constant object into a value → name lookup,
 * falling back to "Unknown(value)" for values the table doesn't know.
 */
export function nameLookup(table: Record<string, number>): (value: number) => string {
  const names = new Map(Object.entries(table).map(([name, value]) => [value, name]));
  return (value) => names.get(value) ?? `Unknown(${value})`;
}
