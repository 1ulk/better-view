/**
 * Encode and decode `GDI.Proto.Smart.Smart`, the envelope inside every
 * Protobuf Request/Response (5043/5044).
 *
 * `Smart` is an empty message with one proto2 *extension* per service
 * (core_service = 13, wifi_setup_service = 11, …). The schemas are the .proto
 * files rebuilt from the APK by `tools/extract-protos.mjs`.
 *
 * In app code a Smart message is a plain object keyed by service name:
 *     { core_service: { feature_capabilities_request: { client_version: 1 } } }
 */
import protobuf from 'protobufjs';

const protoSources = import.meta.glob('../../protocol/proto/*.proto', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const EXTENSION_PREFIX = '.GDI.Proto.Smart.';

/** Enum values as names, 64-bit integers as strings, and only the fields that were sent. */
const TO_OBJECT_OPTIONS: protobuf.IConversionOptions = { enums: String, longs: String, defaults: false };

export type SmartMessage = Record<string, Record<string, unknown>>;

let cachedRoot: protobuf.Root | undefined;

/** Parse every reconstructed .proto file into one protobufjs root (done once, lazily). */
export function protoRoot(): protobuf.Root {
  if (!cachedRoot) {
    const root = new protobuf.Root();
    for (const source of Object.values(protoSources)) {
      protobuf.parse(source, root, { keepCase: true });
    }
    root.resolveAll();
    cachedRoot = root;
  }
  return cachedRoot;
}

function smartType(): protobuf.Type {
  return protoRoot().lookupType('GDI.Proto.Smart.Smart');
}

/** Names of every service that can appear in a Smart message, e.g. "core_service". */
export function smartServiceNames(): string[] {
  return Object.keys(smartType().fields).map((name) => name.slice(EXTENSION_PREFIX.length));
}

export function encodeSmart(message: SmartMessage): Uint8Array {
  const type = smartType();
  // protobufjs silently drops unknown keys, which would turn a typo into an empty request.
  for (const service of Object.keys(message)) {
    if (!type.fields[EXTENSION_PREFIX + service]) throw new Error(`Unknown Smart service "${service}"`);
  }
  const withExtensionNames = Object.fromEntries(
    Object.entries(message).map(([service, body]) => [EXTENSION_PREFIX + service, body]),
  );
  return encodeWithType(type, withExtensionNames, 'Smart message');
}

export function decodeSmart(data: Uint8Array): SmartMessage {
  const type = smartType();
  const decoded = type.toObject(type.decode(data), TO_OBJECT_OPTIONS);
  return Object.fromEntries(
    Object.entries(decoded).map(([name, body]) => [name.slice(EXTENSION_PREFIX.length), body]),
  ) as SmartMessage;
}

/** Encode any message from the reconstructed schemas, e.g. `encodeProto('fitness.WifiSetupAgent', …)`. */
export function encodeProto(typeName: string, value: Record<string, unknown>): Uint8Array {
  return encodeWithType(protoRoot().lookupType(typeName), value, typeName);
}

/** `fromObject` converts enum names and nested objects; `verify` checks the result. */
function encodeWithType(type: protobuf.Type, value: Record<string, unknown>, label: string): Uint8Array {
  const message = type.fromObject(value);
  const problem = type.verify(message);
  if (problem) throw new Error(`Invalid ${label}: ${problem}`);
  return type.encode(message).finish();
}

export function decodeProto<T = Record<string, unknown>>(typeName: string, data: Uint8Array): T {
  const type = protoRoot().lookupType(typeName);
  return type.toObject(type.decode(data), TO_OBJECT_OPTIONS) as T;
}

/** One-line summary such as "core_service.feature_capabilities_response". */
export function describeSmart(message: SmartMessage): string {
  const parts = Object.entries(message).flatMap(([service, body]) => {
    const inner = Object.keys(body ?? {});
    return inner.length ? inner.map((name) => `${service}.${name}`) : [service];
  });
  return parts.join(', ') || '(empty)';
}
