export interface HealthPayload {
  status: "ok";
  service: "jobpilot-web";
  timestamp: string;
}

export function getHealthPayload(now: Date = new Date()): HealthPayload {
  return {
    status: "ok",
    service: "jobpilot-web",
    timestamp: now.toISOString(),
  };
}
