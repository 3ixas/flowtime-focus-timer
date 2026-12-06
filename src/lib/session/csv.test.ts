import { describe, expect, it } from "vitest";
import { csvField, csvFileName, sessionsCsv } from "./csv";
import type { Session } from "./engine";

// TZ is Europe/London (vitest.config.ts): December is GMT.
const iso = (local: string) => new Date(local).toISOString();

function session(id: string, start: string, end: string | null, extra: Partial<Session> = {}): Session {
  return {
    id,
    focusStart: iso(start),
    focusEnd: end && iso(end),
    breakRatio: 5,
    breakStart: null,
    breakPlannedEnd: null,
    breakEnd: null,
    endedAt: null,
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds: [],
    origin: "timer",
    updatedAt: {},
    deletedAt: null,
    lastSeenAt: end ? iso(end) : iso(start),
    ...extra,
  };
}

const NOW = Date.parse("2026-12-06T16:00");
const lines = (csv: string) => csv.replace(/^\uFEFF/, "").split("\r\n");

describe("csvField", () => {
  it("leaves a plain field as it is", () => {
    expect(csvField("Draft the review")).toBe("Draft the review");
    expect(csvField("")).toBe("");
  });

  it("quotes a field with a comma, a quote or a line break, doubling any quote", () => {
    expect(csvField("Review, then send")).toBe('"Review, then send"');
    expect(csvField('The "hard" part')).toBe('"The ""hard"" part"');
    expect(csvField("First\nSecond")).toBe('"First\nSecond"');
    expect(csvField("First\r\nSecond")).toBe('"First\r\nSecond"');
  });
});

describe("sessionsCsv", () => {
  it("names tags, writes an unknown tag as its id and leaves a deleted one out", () => {
    const sessions = [session("a", "2026-12-06T09:00", "2026-12-06T09:30", { tagIds: ["t1", "gone", "t9"] })];
    const names: Record<string, string | null> = { t1: "Writing, deep", gone: null };
    expect(lines(sessionsCsv(sessions, NOW, (id) => names[id]))[1]).toMatch(/,"t9; Writing, deep"$/);
  });

  it("writes every ended Session oldest first, with its Focus, Break, Intention, Note and tags", () => {
    const sessions = [
      session("b", "2026-12-06T10:20", "2026-12-06T11:25", { intention: "Write, edit", tagIds: ["t1", "t2"] }),
      session("a", "2026-12-06T09:00", "2026-12-06T09:47:30", {
        breakStart: iso("2026-12-06T09:47:30"),
        breakPlannedEnd: iso("2026-12-06T09:57:30"),
        breakEnd: iso("2026-12-06T09:56"),
        note: 'Tired by the "end"\nbut fine',
      }),
    ];
    const names: Record<string, string> = { t1: "Writing", t2: "Deep" };
    expect(lines(sessionsCsv(sessions, NOW, (id) => names[id]))).toEqual([
      "Date,Focus start,Focus end,Focus minutes,Break start,Break end,Break minutes,Intention,Note,Tags",
      '2026-12-06,2026-12-06 09:00,2026-12-06 09:47,47.5,2026-12-06 09:47,2026-12-06 09:56,8.5,,"Tired by the ""end""\nbut fine",',
      '2026-12-06,2026-12-06 10:20,2026-12-06 11:25,65,,,,"Write, edit",,Deep; Writing',
      "",
    ]);
  });

  it("starts with a byte-order mark and ends rows with CRLF", () => {
    const csv = sessionsCsv([], NOW);
    expect(csv).toBe("\uFEFFDate,Focus start,Focus end,Focus minutes,Break start,Break end,Break minutes,Intention,Note,Tags\r\n");
  });

  it("leaves out the running Focus and deleted Sessions", () => {
    const sessions = [
      session("gone", "2026-12-06T08:00", "2026-12-06T08:30", { deletedAt: iso("2026-12-06T09:00") }),
      session("running", "2026-12-06T15:00", null),
    ];
    expect(lines(sessionsCsv(sessions, NOW))).toHaveLength(2);
  });

  it("gives a running Break its start only, and one that ran out its planned end", () => {
    const running = session("r", "2026-12-06T15:00", "2026-12-06T15:50", {
      breakStart: iso("2026-12-06T15:50"),
      breakPlannedEnd: iso("2026-12-06T16:00:01"),
    });
    const ranOut = session("o", "2026-12-06T13:00", "2026-12-06T13:50", {
      breakStart: iso("2026-12-06T13:50"),
      breakPlannedEnd: iso("2026-12-06T14:00"),
    });
    const [, first, second] = lines(sessionsCsv([running, ranOut], NOW));
    expect(first).toBe("2026-12-06,2026-12-06 13:00,2026-12-06 13:50,50,2026-12-06 13:50,2026-12-06 14:00,10,,,");
    expect(second).toBe("2026-12-06,2026-12-06 15:00,2026-12-06 15:50,50,2026-12-06 15:50,,,,,");
  });

  it("dates a Session across midnight by its start day", () => {
    const late = session("l", "2026-12-05T23:45", "2026-12-06T00:15");
    expect(lines(sessionsCsv([late], NOW))[1]).toBe("2026-12-05,2026-12-05 23:45,2026-12-06 00:15,30,,,,,,");
  });

  it("names tags by id until they can be named", () => {
    const tagged = session("t", "2026-12-06T09:00", "2026-12-06T09:30", { tagIds: ["t1", "t2"] });
    expect(lines(sessionsCsv([tagged], NOW))[1].endsWith(",t1; t2")).toBe(true);
    expect(lines(sessionsCsv([tagged], NOW, (id) => (id === "t1" ? "Writing" : undefined)))[1].endsWith(",t2; Writing")).toBe(true);
  });
});

it("names the file for the local day", () => {
  expect(csvFileName(Date.parse("2026-12-06T23:59"))).toBe("flowtime-2026-12-06.csv");
});
