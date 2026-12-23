// SPDX-License-Identifier: AGPL-3.0-only
import type { NotificationService } from "@quarterstack/core";
import { describe, expect, it } from "vitest";
import { NOTIFICATIONS } from "../src/tokens";
import { agent, readyApp } from "./helpers";

describe("snippets, focus block and standup", () => {
  it("keeps snippets to their owner", async () => {
    const { app } = await readyApp("open");
    const ana = agent(app);
    await ana.register("ana@example.org");
    const made = (await ana.post("/api/v1/snippets", { title: "logs", command: "docker compose logs -f" }).expect(201)).body;
    await ana.post("/api/v1/snippets", { title: " ", command: "x" }).expect(422);
    await ana.post("/api/v1/snippets", { title: "a", command: "x", projectId: "nope" }).expect(422);
    const other = agent(app);
    await other.register("other@example.org");
    expect((await other.get("/api/v1/snippets").expect(200)).body.items).toEqual([]);
    await other.del(`/api/v1/snippets/${made.id}`).expect(404);
    await ana.patch(`/api/v1/snippets/${made.id}`, { title: "logs", command: "docker logs -f qs" }).expect(200);
    expect((await ana.get("/api/v1/snippets")).body.items[0].command).toBe("docker logs -f qs");
    await ana.del(`/api/v1/snippets/${made.id}`).expect(204);
    await app.close();
  });

  it("holds e-mails during a focus block and sends them when it ends", async () => {
    const mails: unknown[] = [];
    const { app } = await readyApp("first-user", { deps: { mailer: { send: async (m) => void mails.push(m) } } });
    const ana = agent(app);
    const user = (await ana.register("ana@example.org")).body.user;
    await ana.put("/api/v1/focus", { minutes: 2 }).expect(422);
    expect((await ana.put("/api/v1/focus", { minutes: 30 }).expect(200)).body.until).toBeTruthy();
    await ana.patch("/api/v1/notifications/preferences", { category: "assigned", channel: "email", enabled: true }).expect(200);
    const notifications = app.get<NotificationService>(NOTIFICATIONS, { strict: false });
    await notifications.notify(user.id, { category: "assigned", title: "Yours", body: "Look", dedupKey: "x1" });
    await notifications.releaseHeld();
    expect(mails).toHaveLength(0);
    expect((await ana.get("/api/v1/focus").expect(200)).body.held).toBe(1);
    await ana.put("/api/v1/focus", { minutes: null }).expect(200);
    expect(mails).toHaveLength(1);
    await notifications.releaseHeld();
    expect(mails).toHaveLength(1);
    await app.close();
  });

  it("sums up what was done", async () => {
    const { app } = await readyApp();
    const ana = agent(app);
    await ana.register("ana@example.org");
    const project = (await ana.post("/api/v1/projects", { name: "P" })).body;
    const task = (await ana.post("/api/v1/tasks", { projectId: project.id, title: "Ship it" })).body;
    await ana.patch(`/api/v1/tasks/${task.id}`, { status: "done" }).expect(200);
    const standup = (await ana.get("/api/v1/reports/standup?since=24h").expect(200)).body;
    expect(standup.done).toEqual(["Ship it"]);
    expect(standup.text).toContain("Ship it");
    await ana.get("/api/v1/reports/standup?since=1y").expect(422);
    await app.close();
  });
});
