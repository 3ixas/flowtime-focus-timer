// Simulated devices for History sync's property tests (#44): each device has
// its own local store and clock (set a little off from the others), goes
// offline and online, and makes random changes the way the app makes them:
// timer taps, History edits, tags and settings. A run ends with every device
// online, syncing until nothing changes, and then checks that everything
// converged, no Session was lost and every delete won.
//
// The running Session syncs too (#45): a Focus started online asks the
// server first, the server refuses a second running Session, and a device
// it refused answers the question of which to keep. After every step the
// server holds at most one running Session, and at the end every device
// shows the same one, or none.
import { IDBFactory } from "fake-indexeddb";
import fc from "fast-check";
import { expect } from "vitest";
import {
  actionsFor,
  answerCheckIn,
  applyAction,
  type BreakRatio,
  type CheckInMinutes,
  currentSession,
  deriveState,
  type Session,
  setNote,
} from "@/lib/session/engine";
import { addSession, changeFocusEnd, deleteSession } from "@/lib/session/history";
import { createTag, renameTag, setTags, type Tag } from "@/lib/session/tags";
import { openLocalStore, type LocalStore } from "@/lib/store/local-store";
import { loadTags, removeTag, saveTag } from "@/lib/store/tag-store";
import {
  type Fields,
  type RemoteRecord,
  sameFields,
  serverMerge,
  sessionRecord,
  settingsRecord,
  type SyncRecord,
  tagRecord,
} from "@/lib/sync/merge";
import { type Open, readConflict, resolveConflict, running, syncOnce, type Transport } from "@/lib/sync/sync";

export const ACCOUNT = "11111111-1111-4111-8111-111111111111";
const T0 = Date.parse("2026-12-10T08:00:00Z");
const MINUTE = 60_000;

export type Op =
  | { kind: "timer"; device: number; pick: number }
  | { kind: "note"; device: number; pick: number; text: string }
  | { kind: "end"; device: number; pick: number; minutes: number }
  | { kind: "delete"; device: number; pick: number }
  | { kind: "add"; device: number; hoursAgo: number }
  | { kind: "tag"; device: number; name: string }
  | { kind: "rename"; device: number; pick: number; name: string }
  | { kind: "untag"; device: number; pick: number }
  | { kind: "tagSession"; device: number; pick: number; tags: number[] }
  | { kind: "settings"; device: number; ratio: BreakRatio; mark: CheckInMinutes; chime: boolean; which: number }
  | { kind: "network"; device: number; online: boolean }
  | { kind: "sync"; device: number }
  | { kind: "choose"; device: number; keep: "that" | "this" }
  | { kind: "wait"; minutes: number };

const NAMES = ["Deep work", "deep work", "Email", "Reading", "Writing"];

export function opArbitrary(devices: number): fc.Arbitrary<Op> {
  const device = fc.nat(devices - 1);
  const pick = fc.nat(50);
  return fc.oneof(
    { weight: 6, arbitrary: fc.record({ kind: fc.constant("timer" as const), device, pick }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("note" as const), device, pick, text: fc.constantFrom("", "Drafted", "Tired", "Good") }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("end" as const), device, pick, minutes: fc.integer({ min: -40, max: 40 }) }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant("delete" as const), device, pick }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant("add" as const), device, hoursAgo: fc.integer({ min: 2, max: 400 }) }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("tag" as const), device, name: fc.constantFrom(...NAMES) }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant("rename" as const), device, pick, name: fc.constantFrom(...NAMES) }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant("untag" as const), device, pick }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("tagSession" as const), device, pick, tags: fc.array(fc.nat(10), { maxLength: 3 }) }) },
    {
      weight: 1,
      arbitrary: fc.record({
        kind: fc.constant("settings" as const),
        device,
        ratio: fc.constantFrom<BreakRatio>(3, 4, 5, 6),
        mark: fc.constantFrom<CheckInMinutes>(60, 90, 120, 180),
        chime: fc.boolean(),
        which: fc.nat(2),
      }),
    },
    { weight: 3, arbitrary: fc.record({ kind: fc.constant("network" as const), device, online: fc.boolean() }) },
    { weight: 4, arbitrary: fc.record({ kind: fc.constant("sync" as const), device }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("choose" as const), device, keep: fc.constantFrom<"that" | "this">("that", "this") }) },
    { weight: 3, arbitrary: fc.record({ kind: fc.constant("wait" as const), minutes: fc.integer({ min: 1, max: 240 }) }) },
  );
}

/** A server for the simulation: what the devices push and pull through. */
export interface Server {
  transport(online: () => boolean): Transport;
  /** Everything it holds. */
  records(): Promise<RemoteRecord[]>;
}

/** Through the network: a copy, never the sender's objects. */
const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const runs = (kind: string, { fields }: Fields) => kind === "session" && fields.endedAt == null && fields.deletedAt == null;

/**
 * The server's rules in memory (`serverMerge`), as `push_records` applies
 * them in SQL: a record whose merge would leave a second Session running is
 * tried again after the rest of the push, then refused.
 */
export function fakeServer(): Server {
  const held = new Map<string, RemoteRecord>();
  let seq = 0;
  /** Merges one record; false, writing nothing, when it would leave two Sessions running. */
  const take = (record: SyncRecord) => {
    const key = `${record.kind}:${record.id}`;
    const before = held.get(key);
    const merged = serverMerge(before ?? null, record);
    if (before && sameFields(merged, before)) return true;
    const another = [...held.values()].some((row) => row.id !== record.id && runs(row.kind, row));
    if (runs(record.kind, merged) && another) return false;
    held.set(key, { kind: record.kind, id: record.id, ...merged, seq: ++seq });
    return true;
  };
  return {
    transport(online) {
      return {
        async push(records) {
          if (!online()) throw new Error("offline");
          const waiting = wire(records).filter((record) => !take(record));
          return waiting.filter((record) => !take(record)).map((record) => record.id);
        },
        async pull(after, limit) {
          if (!online()) throw new Error("offline");
          return wire([...held.values()].filter((row) => row.seq > after).sort((a, b) => a.seq - b.seq).slice(0, limit));
        },
      };
    },
    async records() {
      return wire([...held.values()]);
    },
  };
}

interface Device {
  store: LocalStore;
  open: Open;
  online: boolean;
  /** How far this device's clock is off. */
  skew: number;
  transport: Transport;
}

const fieldsOf = ({ fields, stamps }: Fields) => ({ fields, stamps });
const byId = <T extends { id: string }>(records: readonly T[]) => new Map(records.map((record) => [record.id, record]));

/**
 * Runs the operations on fresh devices against `server`, then brings every
 * device online and syncs until nothing changes, and checks the outcome.
 */
export async function simulate(ops: readonly Op[], server: Server, skews: readonly number[]): Promise<void> {
  globalThis.indexedDB = new IDBFactory();
  let time = T0;
  const devices: Device[] = skews.map((skew, index) => {
    const store = openLocalStore(`device-${index}`);
    const device: Device = { store, open: () => store.database!(), online: true, skew, transport: undefined! };
    device.transport = server.transport(() => device.online);
    return device;
  });
  const closed = new Set<string>();
  const deletedSessions = new Set<string>();
  const deletedTags = new Set<string>();
  const note = async () => {
    for (const device of devices) {
      for (const session of await device.store.loadSessions()) {
        if (!running(session)) closed.add(session.id);
        if (session.deletedAt !== null) deletedSessions.add(session.id);
      }
    }
    // One Session runs per person: the server never holds two.
    const runningOnServer = (await server.records()).filter((row) => runs(row.kind, row));
    expect(runningOnServer.length, "two Sessions running on the server").toBeLessThanOrEqual(1);
  };
  const sync = (device: Device, now: number) =>
    syncOnce(device.open, device.transport, ACCOUNT, now).catch((error: Error) => {
      if (error.message !== "offline") throw error;
      return false;
    });

  for (const op of ops) {
    if (op.kind === "wait") {
      time += op.minutes * MINUTE;
      continue;
    }
    time += 7_000;
    const device = devices[op.device];
    const now = time + device.skew;
    const { store } = device;
    const sessions = await store.loadSessions();
    const settings = await store.loadSettings();
    const ended = sessions.filter((session) => session.focusEnd !== null && session.deletedAt === null);
    const chosen = (pick: number) => (ended.length ? ended[pick % ended.length] : null);
    switch (op.kind) {
      case "timer": {
        // The question of which Focus to keep covers the timer: it is answered first.
        if (await readConflict(device.open)) {
          await resolveConflict(device.open, op.pick % 2 ? "this" : "that", now);
          break;
        }
        let state = deriveState(sessions, settings, now);
        let writes: Session[] | null;
        if (state.kind === "focus" && (state.checkIn === "due" || state.checkIn === "forgotten")) {
          writes = answerCheckIn(sessions, settings, now, state.checkIn === "due" ? { kind: "keepGoing" } : { kind: "keep" });
        } else {
          const { primary, quiet, other } = actionsFor(state);
          const actions = [primary, quiet, ...other].filter((action) => action !== null);
          const action = actions[op.pick % actions.length];
          let current = sessions;
          if ((action === "startFocus" || action === "backToFocus") && device.online) {
            // Starting a Focus online asks the server first: one running on
            // another device shows instead.
            await sync(device, now);
            if (await readConflict(device.open)) break;
            current = await store.loadSessions();
            state = deriveState(current, settings, now);
          }
          writes = applyAction(action, current, settings, now, () => crypto.randomUUID());
          if (writes) await store.commit(currentSession(current), writes);
          break;
        }
        if (writes) await store.commit(currentSession(sessions), writes);
        break;
      }
      case "note": {
        const session = chosen(op.pick);
        const write = session && setNote(sessions, session.id, op.text, now);
        if (write) await store.edit(session, write);
        break;
      }
      case "end": {
        const session = chosen(op.pick);
        const write = session && changeFocusEnd(sessions, session.id, Date.parse(session.focusEnd!) + op.minutes * MINUTE, now);
        if (write) await store.edit(session, write);
        break;
      }
      case "delete": {
        const session = chosen(op.pick);
        const write = session && deleteSession(sessions, session.id, now);
        if (write) await store.edit(session, write);
        break;
      }
      case "add": {
        const start = now - op.hoursAgo * 60 * MINUTE;
        const added = addSession(sessions, settings, crypto.randomUUID(), start, start + 30 * MINUTE, now);
        if ("session" in added) await store.edit(null, added.session);
        break;
      }
      case "tag": {
        const made = createTag(await loadTags(store), crypto.randomUUID(), op.name, now);
        if ("tag" in made) await saveTag(store, made.tag);
        break;
      }
      case "rename": {
        const tags = (await loadTags(store)).filter((tag) => tag.deletedAt === null);
        const tag = tags.length ? tags[op.pick % tags.length] : null;
        const renamed = tag && renameTag(tags, tag.id, op.name, now);
        if (renamed && "tag" in renamed && renamed.tag) await saveTag(store, renamed.tag);
        break;
      }
      case "untag": {
        const tags = (await loadTags(store)).filter((tag) => tag.deletedAt === null);
        const tag = tags.length ? tags[op.pick % tags.length] : null;
        if (tag) {
          await removeTag(store, tag.id, now);
          deletedTags.add(tag.id);
        }
        break;
      }
      case "tagSession": {
        const session = chosen(op.pick);
        const tags = await loadTags(store);
        const ids = op.tags.flatMap((index) => (tags.length ? [tags[index % tags.length].id] : []));
        const write = session && setTags(sessions, tags, session.id, ids, now);
        if (write) await store.edit(session, write);
        break;
      }
      case "settings": {
        const change = [{ breakRatio: op.ratio }, { checkInMinutes: op.mark }, { chime: op.chime }][op.which];
        await store.saveSettings(change, now);
        break;
      }
      case "network":
        device.online = op.online;
        break;
      case "sync":
        await sync(device, now);
        break;
      case "choose":
        await resolveConflict(device.open, op.keep, now);
        break;
    }
    await note();
  }

  // Everyone online: sync round after round until a whole round changes
  // nothing, on any device or on the server. A device asked which Focus to
  // keep answers with the default.
  for (const device of devices) device.online = true;
  for (let round = 0; ; round++) {
    expect(round, "sync didn't settle").toBeLessThan(10);
    const before = JSON.stringify(await server.records());
    let changed = false;
    for (const device of devices) {
      time += 1_000;
      if (await syncOnce(device.open, device.transport, ACCOUNT, time + device.skew)) changed = true;
      if (await resolveConflict(device.open, "that", time + device.skew)) changed = true;
    }
    const waiting = await Promise.all(devices.map(async (device) => (await device.open()).count("outbox")));
    const after = JSON.stringify(await server.records());
    if (!changed && before === after && waiting.every((count) => count === 0)) break;
  }
  await note();

  // Converged: every device holds what the server holds, the running Session included.
  const remote = await heldBy(server);
  const runningOn = new Set<string | null>();
  for (const [index, device] of devices.entries()) {
    const sessions = await device.store.loadSessions();
    runningOn.add(currentSession(sessions)?.id ?? null);
    expect(sessions.filter(running).length, `device ${index} runs two Sessions`).toBeLessThanOrEqual(1);
    const tags = await loadTags(device.store);
    expect(byId(sessions.map(sessionRecord)), `device ${index}'s Sessions`).toEqual(remote.session);
    expect(byId(tags.map(tagRecord)), `device ${index}'s tags`).toEqual(remote.tag);
    const settings = await device.store.loadSettings();
    const held = remote.settings.values().next().value;
    if (held) expect(settingsRecord(settings).fields, `device ${index}'s settings`).toEqual(held.fields);
    else expect(settings, `device ${index}'s settings`).toEqual(await devices[0].store.loadSettings());

    const ids = new Set((await device.store.loadSessions()).map((session) => session.id));
    // No Session lost: every Session closed anywhere is on every device.
    for (const id of closed) expect(ids.has(id), `device ${index} lost Session ${id}`).toBe(true);
    // Deletes win.
    for (const session of await device.store.loadSessions()) {
      if (deletedSessions.has(session.id)) expect(session.deletedAt, `Session ${session.id} came back`).not.toBeNull();
    }
    const tagsById = byId(tags);
    for (const id of deletedTags) expect(tagsById.get(id)?.deletedAt ?? null, `tag ${id} came back`).not.toBeNull();
    // In storage too: no Session keeps a deleted tag, and no two live tags share a name.
    const gone = new Set(tags.filter((tag) => tag.deletedAt !== null).map((tag) => tag.id));
    for (const session of sessions) {
      if (session.deletedAt === null) expect(session.tagIds.filter((id) => gone.has(id))).toEqual([]);
    }
    const names = tags.filter((tag: Tag) => tag.deletedAt === null).map((tag) => tag.name.toLocaleLowerCase());
    expect(new Set(names).size).toBe(names.length);
  }
  // Every device shows the same running Session, or none.
  expect(runningOn.size, "devices show different running Sessions").toBe(1);
}

async function heldBy(server: Server) {
  const records = await server.records();
  const of = (kind: SyncRecord["kind"]) =>
    new Map(records.filter((record) => record.kind === kind).map((record) => [record.id, { kind, id: record.id, ...fieldsOf(record) }]));
  return { session: of("session"), tag: of("tag"), settings: of("settings") };
}
