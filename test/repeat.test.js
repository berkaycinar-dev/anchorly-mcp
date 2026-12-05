import { describe, expect, it } from "vitest";
import {
  addDays,
  createOccurrenceId,
  generateOccurrences,
} from "../src/repeat.js";

const GROUP = "5f0c1a2e-8a4b-4c1d-9e2f-3a4b5c6d7e8f";

describe("repeat", () => {
  it("makes the same occurrence ids as the web app", () => {
    // Values from createOccurrenceId in the web app's src/lib/id.js.
    expect(createOccurrenceId(GROUP, "2026-12-11")).toBe(
      "3119541c-2516-59f8-81c6-30f0d5c95d14",
    );
    expect(createOccurrenceId(GROUP, "2027-01-01")).toBe(
      "9b8d6cf9-924c-573e-a5b0-ae56ec712591",
    );
  });

  it("adds days across months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-28", 7)).toBe("2026-04-04");
  });

  it("makes copies after the base date up to 120 days from today", () => {
    const copies = generateOccurrences(
      {
        id: "00000000-0000-4000-8000-000000000001",
        title: "Standup",
        date: "2026-12-04",
        repeat: "daily",
        repeatGroupId: GROUP,
        completed: true,
        completedAt: "2026-12-04",
        steps: [{ id: GROUP, text: "Notes", done: true }],
        attachments: [],
        createdAt: "ignored",
      },
      "2026-12-04",
    );

    expect(copies).toHaveLength(120);
    expect(copies[0]).toEqual({
      id: createOccurrenceId(GROUP, "2026-12-05"),
      title: "Standup",
      date: "2026-12-05",
      repeat: "daily",
      repeatGroupId: GROUP,
      completed: false,
      completedAt: null,
      order: Date.UTC(2026, 11, 5),
      steps: [{ id: GROUP, text: "Notes", done: false }],
    });
    expect(copies.at(-1).date).toBe("2027-04-03");
  });

  it("makes nothing for tasks that do not repeat or have no date", () => {
    const base = { date: "2026-12-04", repeatGroupId: GROUP, steps: [] };

    expect(
      generateOccurrences({ ...base, repeat: "none" }, "2026-12-04"),
    ).toEqual([]);
    expect(
      generateOccurrences({ ...base, repeat: "daily", date: "" }, "2026-12-04"),
    ).toEqual([]);
  });
});
