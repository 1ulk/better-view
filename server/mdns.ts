/**
 * Just enough multicast DNS to find cameras on the local network.
 *
 * Garmin cameras advertise `_garmin-virb._tcp.local` (the string is in
 * libgecko.so). We send one PTR query from an ordinary UDP port, which makes
 * responders answer us directly ("legacy unicast", RFC 6762 §6.7), then read
 * the SRV and A records out of the replies.
 */
import dgram from 'node:dgram';

export const VIRB_SERVICE = '_garmin-virb._tcp.local';

const MDNS_ADDRESS = '224.0.0.251';
const MDNS_PORT = 5353;

const RecordType = { A: 1, PTR: 12, TXT: 16, SRV: 33 } as const;

export interface DnsRecord {
  name: string;
  type: number;
  /** PTR target, A address, or `host:port` for SRV. */
  data: string;
}

export interface DiscoveredCamera {
  name: string;
  address: string;
  port: number;
}

function encodeName(name: string): Buffer {
  const labels = name.split('.').filter(Boolean);
  return Buffer.concat([
    ...labels.map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])),
    Buffer.from([0]),
  ]);
}

/** A DNS query packet asking for PTR records of `service`. */
export function buildPtrQuery(service: string = VIRB_SERVICE): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(1, 4); // one question
  const question = Buffer.alloc(4);
  question.writeUInt16BE(RecordType.PTR, 0);
  question.writeUInt16BE(1, 2); // class IN
  return Buffer.concat([header, encodeName(service), question]);
}

/** Read a possibly-compressed name starting at `offset`. Returns the name and where it ends. */
function readName(packet: Buffer, offset: number): [string, number] {
  const labels: string[] = [];
  let position = offset;
  let end: number | undefined;
  for (let jumps = 0; jumps < 64; jumps++) {
    const length = packet[position];
    if (length === undefined) throw new RangeError('Name runs past the end of the packet');
    if (length === 0) return [labels.join('.'), end ?? position + 1];
    if ((length & 0xc0) === 0xc0) {
      // Compression pointer: the rest of the name lives elsewhere in the packet.
      end ??= position + 2;
      position = packet.readUInt16BE(position) & 0x3fff;
      continue;
    }
    labels.push(packet.toString('utf8', position + 1, position + 1 + length));
    position += 1 + length;
  }
  throw new RangeError('Too many compression pointers');
}

/** Pull the answer, authority and additional records out of a DNS response. */
export function parseDnsResponse(packet: Buffer): DnsRecord[] {
  const questions = packet.readUInt16BE(4);
  const recordCount = packet.readUInt16BE(6) + packet.readUInt16BE(8) + packet.readUInt16BE(10);
  let offset = 12;
  for (let i = 0; i < questions; i++) offset = readName(packet, offset)[1] + 4;

  const records: DnsRecord[] = [];
  for (let i = 0; i < recordCount; i++) {
    const [name, afterName] = readName(packet, offset);
    const type = packet.readUInt16BE(afterName);
    const length = packet.readUInt16BE(afterName + 8);
    const dataStart = afterName + 10;
    offset = dataStart + length;

    if (type === RecordType.A) {
      records.push({ name, type, data: [...packet.subarray(dataStart, dataStart + 4)].join('.') });
    } else if (type === RecordType.PTR) {
      records.push({ name, type, data: readName(packet, dataStart)[0] });
    } else if (type === RecordType.SRV) {
      const port = packet.readUInt16BE(dataStart + 4);
      records.push({ name, type, data: `${readName(packet, dataStart + 6)[0]}:${port}` });
    }
  }
  return records;
}

/** Combine PTR → SRV → A records into cameras. */
export function camerasFromRecords(records: DnsRecord[], service: string = VIRB_SERVICE): DiscoveredCamera[] {
  const addressOf = new Map(records.filter((r) => r.type === RecordType.A).map((r) => [r.name, r.data]));
  const srvOf = new Map(records.filter((r) => r.type === RecordType.SRV).map((r) => [r.name, r.data]));
  const cameras: DiscoveredCamera[] = [];
  for (const ptr of records.filter((r) => r.type === RecordType.PTR && r.name === service)) {
    const srv = srvOf.get(ptr.data);
    if (!srv) continue;
    const [host, port] = srv.split(':') as [string, string];
    const address = addressOf.get(host);
    if (!address) continue;
    cameras.push({ name: ptr.data.replace(`.${service}`, ''), address, port: Number(port) });
  }
  return cameras;
}

/** Ask the network for cameras and collect answers for `timeoutMs`. */
export function discoverCameras(timeoutMs = 2000): Promise<DiscoveredCamera[]> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const records: DnsRecord[] = [];
    socket.on('message', (packet) => {
      try {
        records.push(...parseDnsResponse(packet));
      } catch {
        // Ignore malformed replies from other devices.
      }
    });
    let finished = false;
    socket.on('error', () => finish());
    const finish = () => {
      if (finished) return;
      finished = true;
      socket.close();
      const unique = new Map(camerasFromRecords(records).map((camera) => [camera.address, camera]));
      resolve([...unique.values()]);
    };
    socket.bind(0, () => {
      socket.send(buildPtrQuery(), MDNS_PORT, MDNS_ADDRESS);
      setTimeout(finish, timeoutMs);
    });
  });
}
