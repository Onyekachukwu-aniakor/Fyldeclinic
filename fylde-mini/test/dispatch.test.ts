import { describe, expect, it } from "vitest";
import { nextDispatchDate } from "../src/lib/dispatch";

const XMAS = [
  "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28",
  "2026-12-31", "2027-01-01", "2027-01-02",
];

describe("nextDispatchDate (Part 2)", () => {
  it("same day when approved on a weekday morning (winter, GMT)", () => {
    expect(nextDispatchDate(new Date("2027-01-11T09:00:00Z"))).toBe("2027-01-11");
  });
  it("next day when approved in the afternoon", () => {
    expect(nextDispatchDate(new Date("2027-01-11T12:30:00Z"))).toBe("2027-01-12");
  });
  it("Friday afternoon goes out on Monday", () => {
    expect(nextDispatchDate(new Date("2027-01-15T13:00:00Z"))).toBe("2027-01-18");
  });
  it("weekend approvals go out on Monday", () => {
    expect(nextDispatchDate(new Date("2027-01-16T09:00:00Z"))).toBe("2027-01-18");
  });
  it("skips closure dates", () => {
    expect(nextDispatchDate(new Date("2026-12-22T13:00:00Z"), XMAS)).toBe("2026-12-29");
  });
  // Add your own tests below (summer time, exactly 12:00, ...).

  describe("midday cutoff", () => {
    it("12:00:00 exactly is too late (winter)", () => {
      expect(nextDispatchDate(new Date("2027-01-11T12:00:00Z"))).toBe("2027-01-12");
    });
    it("11:59:59.999 still goes the same day (winter)", () => {
      expect(nextDispatchDate(new Date("2027-01-11T11:59:59.999Z"))).toBe("2027-01-11");
    });
  });

  describe("summer time (BST = UTC+1)", () => {
    it("10:59Z is 11:59 BST, so same day", () => {
      expect(nextDispatchDate(new Date("2027-07-12T10:59:00Z"))).toBe("2027-07-12");
    });
    it("11:00Z is 12:00 BST, so next day", () => {
      expect(nextDispatchDate(new Date("2027-07-12T11:00:00Z"))).toBe("2027-07-13");
    });
    it("Sunday 23:30Z is already Monday 00:30 in the UK", () => {
      expect(nextDispatchDate(new Date("2027-07-11T23:30:00Z"))).toBe("2027-07-12");
    });
    it("Friday 23:30Z is Saturday in the UK, so Monday", () => {
      expect(nextDispatchDate(new Date("2027-07-16T23:30:00Z"))).toBe("2027-07-19");
    });
  });

  describe("clock-change weeks", () => {
    it("Friday before clocks go forward is still GMT", () => {
      expect(nextDispatchDate(new Date("2027-03-26T11:30:00Z"))).toBe("2027-03-26");
    });
    it("Monday after clocks go forward is BST", () => {
      expect(nextDispatchDate(new Date("2027-03-29T11:30:00Z"))).toBe("2027-03-30");
    });
    it("Monday after clocks go back is GMT again", () => {
      expect(nextDispatchDate(new Date("2027-11-01T11:30:00Z"))).toBe("2027-11-01");
    });
  });

  describe("closures", () => {
    it("a closed morning is not a same-day dispatch", () => {
      expect(nextDispatchDate(new Date("2026-12-24T09:00:00Z"), XMAS)).toBe("2026-12-29");
    });
    it("Friday afternoon before a bank-holiday Monday goes on Tuesday", () => {
      expect(nextDispatchDate(new Date("2027-05-28T12:00:00Z"), ["2027-05-31"])).toBe("2027-06-01");
    });
    it("crosses the year boundary", () => {
      expect(nextDispatchDate(new Date("2026-12-30T13:00:00Z"), XMAS)).toBe("2027-01-04");
    });
    it("ignores closures that do not affect the result", () => {
      expect(nextDispatchDate(new Date("2027-01-11T09:00:00Z"), XMAS)).toBe("2027-01-11");
    });
  });

  it("rejects an invalid date", () => {
    expect(() => nextDispatchDate(new Date("not a date"))).toThrow(RangeError);
  });
});
