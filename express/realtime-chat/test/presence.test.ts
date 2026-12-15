import { describe, expect, it } from "vitest";
import { Presence } from "../src/realtime/presence.js";

const ada = { id: 1, name: "Ada" };
const bob = { id: 2, name: "Bob" };

describe("Presence", () => {
  it("announces a user's first tab only, and the last tab leaving", () => {
    const p = new Presence();
    expect(p.join(10, ada, "s1")).toBe(true);
    expect(p.join(10, ada, "s2")).toBe(false);
    expect(p.count(10)).toBe(1);
    expect(p.leave(10, ada.id, "s1")).toBe(false);
    expect(p.leave(10, ada.id, "s2")).toBe(true);
    expect(p.count(10)).toBe(0);
  });

  it("cleans up every room when a socket disconnects", () => {
    const p = new Presence();
    p.join(10, ada, "s1");
    p.join(11, ada, "s1");
    p.join(11, bob, "s2");
    expect(p.leaveAll(ada.id, "s1")).toEqual([10, 11]);
    expect(p.members(11)).toEqual([bob]);
    expect(p.isIn(11, "s1")).toBe(false);
  });
});
