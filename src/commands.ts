// Command policy and wire data cross the CLI trust boundary.
interface Invocation {
  readonly id: string;
  readonly executable: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
}

export type TestFormat = 'native' | 'tap' | 'junit';
export type CommandSpec = Invocation &
  (
    | { readonly kind: 'check' }
    | { readonly kind: 'test'; readonly format: TestFormat; readonly expectedTests: number }
  );
export type Declaration = string | CommandSpec;
export const commandName = (spec: Declaration): string =>
  typeof spec === 'string' ? spec : spec.id;
export const maxBytes = 1024 * 1024;

export function requireFact(value: boolean, reason: string): asserts value {
  if (!value) throw new Error(reason);
}
export const record = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const validString = (value: unknown): value is string =>
  typeof value === 'string' && !value.includes('\0') && Buffer.from(value).toString() === value;
const argv = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(validString);
const positive = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= limit;

export const decodeSpec = (input: unknown): CommandSpec => {
  requireFact(record(input), 'Expected an executable and argument array');
  const { id, kind, executable, args, timeoutMs, format, expectedTests } = input;
  requireFact(validString(id) && /^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(id), 'Invalid command id');
  requireFact(
    validString(executable) && executable.trim() !== '' && argv(args),
    'Invalid command executable or arguments'
  );
  requireFact(positive(timeoutMs, 120000), 'Expected timeoutMs from 1 to 120000');
  const common = { id, executable, args: [...args], timeoutMs };
  const keys = Object.keys(input).length;
  if (kind === 'check' && keys === 5) return { ...common, kind };
  requireFact(
    kind === 'test' &&
      keys === 7 &&
      positive(expectedTests, 100000) &&
      (format === 'native' || format === 'tap' || format === 'junit'),
    'Invalid required test contract'
  );
  return { ...common, kind, format, expectedTests };
};

export const decodeCommands = (input: unknown): readonly CommandSpec[] => {
  requireFact(
    Array.isArray(input) && input.length > 0 && input.length <= 16,
    'Declare 1 to 16 required commands'
  );
  const commands = input.map(decodeSpec);
  requireFact(new Set(commands.map(commandName)).size === commands.length, 'Duplicate command id');
  requireFact(
    commands.some((c) => c.kind === 'test'),
    'A structured policy requires a test producer'
  );
  return commands;
};
