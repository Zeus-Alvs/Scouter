import { describe, expect, it } from "vitest";
import { getHealthPayload } from "@/lib/health";

describe("getHealthPayload", () => {
  it("returns ok status with ISO timestamp", () => {
    const fixedDate = new Date("2026-12-03T12:00:00.000Z");
    const payload = getHealthPayload(fixedDate);

    expect(payload).toEqual({
      status: "ok",
      service: "jobpilot-web",
      timestamp: "2026-12-03T12:00:00.000Z",
    });
  });
});
