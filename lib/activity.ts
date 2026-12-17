import { run } from "./db";
import { nowISO } from "./utils";
import type { SessionUser } from "./types";

export function logActivity(
  user: SessionUser | null,
  action: string,
  entity: string,
  entityId: string | number = "",
  detail: string = "",
): void {
  run(
    "INSERT INTO activity_logs (user_id, user_name, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    user?.id ?? null,
    user?.name ?? "System",
    action,
    entity,
    String(entityId),
    detail,
    nowISO(),
  );
}
