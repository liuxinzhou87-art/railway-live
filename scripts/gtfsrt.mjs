// Minimal GTFS-Realtime TripUpdate parser (no dependencies).
// Only the fields needed by Railway Live are decoded:
//   FeedMessage.header.timestamp
//   FeedMessage.entity[].trip_update.{trip, stop_time_update[], delay}
// Protobuf wire format reference: https://protobuf.dev/programming-guides/encoding/

function readVarint(buf, pos) {
  let value = 0n;
  let shift = 0n;
  for (;;) {
    if (pos >= buf.length) throw new Error('protobuf: truncated varint');
    const b = buf[pos++];
    value |= BigInt(b & 0x7f) << shift;
    if (b < 0x80) break;
    shift += 7n;
    if (shift > 70n) throw new Error('protobuf: varint too long');
  }
  return [value, pos];
}

function* fields(buf, start = 0, end = buf.length) {
  let pos = start;
  while (pos < end) {
    let tag, wire, len, value;
    [tag, pos] = readVarint(buf, pos);
    const field = Number(tag >> 3n);
    wire = Number(tag & 7n);
    if (wire === 0) {
      [value, pos] = readVarint(buf, pos);
      yield { field, wire, value };
    } else if (wire === 1) {
      if (pos + 8 > end) throw new Error('protobuf: truncated fixed64');
      yield { field, wire, data: buf.subarray(pos, pos + 8) };
      pos += 8;
    } else if (wire === 2) {
      [len, pos] = readVarint(buf, pos);
      const n = Number(len);
      if (pos + n > end) throw new Error('protobuf: truncated length-delimited field');
      yield { field, wire, data: buf.subarray(pos, pos + n) };
      pos += n;
    } else if (wire === 5) {
      if (pos + 4 > end) throw new Error('protobuf: truncated fixed32');
      yield { field, wire, data: buf.subarray(pos, pos + 4) };
      pos += 4;
    } else {
      throw new Error(`protobuf: unsupported wire type ${wire}`);
    }
  }
}

const asInt32 = (v) => Number(BigInt.asIntN(32, v));

function decodeStopTimeEvent(buf) {
  const out = {};
  for (const f of fields(buf)) {
    if (f.field === 1) out.delay = asInt32(f.value);      // seconds
    else if (f.field === 2) out.time = Number(BigInt.asIntN(64, f.value));
    else if (f.field === 3) out.uncertainty = asInt32(f.value);
  }
  return out;
}

function decodeStopTimeUpdate(buf) {
  const out = { stop_sequence: null, arrival: null, departure: null, schedule_relationship: 0 };
  for (const f of fields(buf)) {
    if (f.field === 1) out.stop_sequence = Number(f.value);
    else if (f.field === 2) out.arrival = decodeStopTimeEvent(f.data);
    else if (f.field === 3) out.departure = decodeStopTimeEvent(f.data);
    else if (f.field === 4) out.stop_id = Buffer.from(f.data).toString('utf8');
    else if (f.field === 5) out.schedule_relationship = Number(f.value);
  }
  return out;
}

function decodeTripDescriptor(buf) {
  const out = {};
  for (const f of fields(buf)) {
    if (f.field === 1) out.trip_id = Buffer.from(f.data).toString('utf8');
    else if (f.field === 3) out.start_date = Buffer.from(f.data).toString('utf8');
    else if (f.field === 4) out.schedule_relationship = Number(f.value);
    else if (f.field === 5) out.route_id = Buffer.from(f.data).toString('utf8');
  }
  return out;
}

function decodeTripUpdate(buf) {
  const out = { trip: {}, stop_time_update: [], delay: null, timestamp: null };
  for (const f of fields(buf)) {
    if (f.field === 1) out.trip = decodeTripDescriptor(f.data);
    else if (f.field === 2) out.stop_time_update.push(decodeStopTimeUpdate(f.data));
    else if (f.field === 4) out.timestamp = Number(BigInt.asIntN(64, f.value));
    else if (f.field === 5) out.delay = asInt32(f.value);
  }
  return out;
}

/**
 * Parse a GTFS-Realtime FeedMessage.
 * @param {Uint8Array} buf
 * @returns {{ timestamp: number, entities: Array<{id?: string, tripUpdate?: object}> }}
 */
export function parseTripUpdates(buf) {
  let timestamp = 0;
  const entities = [];
  for (const f of fields(buf)) {
    if (f.field === 1) {
      for (const h of fields(f.data)) {
        if (h.field === 3) timestamp = Number(BigInt.asIntN(64, h.value));
      }
    } else if (f.field === 2) {
      const entity = {};
      for (const e of fields(f.data)) {
        if (e.field === 1) entity.id = Buffer.from(e.data).toString('utf8');
        else if (e.field === 3) entity.tripUpdate = decodeTripUpdate(e.data);
      }
      if (entity.tripUpdate) entities.push(entity);
    }
  }
  return { timestamp, entities };
}
