import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const VALID_TASK_STATUSES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
  "canceled",
];

function areThreadBindingsEqual(a, b) {
  if (a === b) return true;
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.threadId === b.threadId &&
    a.codexProjectId === b.codexProjectId &&
    a.codexProjectKind === b.codexProjectKind &&
    a.codexHostId === b.codexHostId &&
    a.workspacePath === b.workspacePath
  );
}

export function createTaskboardAdapter(options = {}) {
  function getAllowedProjectIds() {
    const raw = options.allowedProjectIds
      ?? (process.env.ALLOWED_PROJECT_IDS
        ? process.env.ALLOWED_PROJECT_IDS.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined);

    if (!raw || (Array.isArray(raw) && raw.length === 0)) {
      throw new Error(
        "No authorized projects configured. Please configure ALLOWED_PROJECT_IDS (e.g. ALLOWED_PROJECT_IDS=local).",
      );
    }
    return new Set(Array.isArray(raw) ? raw : [raw]);
  }

  const descriptorPath = options.runtimeFile
    ?? process.env.CODEX_TASKBOARD_RUNTIME_FILE
    ?? path.join(os.homedir(), "Library/Application Support/Codex Taskboard/launcher-runtime.json");

  async function resolveBaseUrl() {
    if (options.baseUrl || process.env.CODEX_TASKBOARD_URL) {
      const explicitUrl = options.baseUrl || process.env.CODEX_TASKBOARD_URL;
      const parsed = new URL(explicitUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("CODEX_TASKBOARD_URL must use http or https");
      }
      return explicitUrl.replace(/\/$/, "");
    }

    try {
      const content = await readFile(descriptorPath, "utf8");
      const descriptor = JSON.parse(content);
      if (descriptor?.version === 1 && typeof descriptor.url === "string") {
        return descriptor.url.replace(/\/$/, "");
      }
      throw new Error("Invalid descriptor structure (expected version 1 and url string)");
    } catch {
      throw new Error(
        "Codex Taskboard launcher runtime is unavailable at configured descriptor. Ensure the app is running.",
      );
    }
  }

  async function request(method, pathname, body) {
    const baseUrl = await resolveBaseUrl();
    const cleanPath = pathname.replace(/^\//, "");
    const targetUrl = new URL(cleanPath, `${baseUrl}/`);

    const headers = {
      accept: "application/json",
      "x-taskboard-client": "chatgpt-integration",
    };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
    }

    let response;
    try {
      response = await fetch(targetUrl, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      throw new Error(`Cannot connect to local Taskboard service: ${error.message}`);
    }

    if (!response.ok) {
      let errorPayload = null;
      try {
        errorPayload = await response.json();
      } catch {
        // non-json body
      }

      if (response.status === 409 && errorPayload?.code === "VERSION_CONFLICT") {
        const err = new Error(
          `Version conflict: expected version ${errorPayload.details?.expectedVersion}, but current version is ${errorPayload.details?.actualVersion}. Please refresh and try again.`,
        );
        err.code = "VERSION_CONFLICT";
        err.details = errorPayload.details;
        throw err;
      }

      const message = errorPayload?.message || errorPayload?.error || `Taskboard API error (${response.status})`;
      const err = new Error(message);
      err.code = errorPayload?.code || `HTTP_${response.status}`;
      err.status = response.status;
      throw err;
    }

    if (response.status === 204) return null;
    return response.json();
  }

  return {
    async listProjects() {
      const allowed = getAllowedProjectIds();
      const data = await request("GET", "/api/projects");
      const projects = (data?.projects ?? []).filter((p) => allowed.has(p.id));
      return projects.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
      }));
    },

    async listTasks({ projectId, status } = {}) {
      const allowed = getAllowedProjectIds();
      if (projectId && !allowed.has(projectId)) {
        throw new Error(`Project '${projectId}' is not in the authorized allowlist.`);
      }

      if (status && !VALID_TASK_STATUSES.includes(status)) {
        throw new Error(`Invalid status '${status}'. Must be one of: ${VALID_TASK_STATUSES.join(", ")}`);
      }

      const targetProjects = projectId ? [projectId] : Array.from(allowed);
      const allTasks = [];

      for (const pid of targetProjects) {
        const params = new URLSearchParams();
        params.set("projectId", pid);
        if (status) params.set("status", status);

        const data = await request("GET", `/api/tasks?${params.toString()}`);
        const tasks = (data?.tasks ?? []).filter((t) => allowed.has(t.projectId));
        allTasks.push(...tasks);
      }

      return allTasks.map((t) => ({
        id: t.id,
        projectId: t.projectId,
        title: t.title,
        status: t.status,
        priority: t.priority,
        version: t.version,
        assignee: t.assignee,
        commentCount: t.commentCount ?? 0,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      }));
    },

    async getTask(taskId) {
      if (!taskId || typeof taskId !== "string") {
        throw new Error("taskId is required");
      }
      const allowed = getAllowedProjectIds();
      const data = await request("GET", `/api/tasks/${encodeURIComponent(taskId)}`);
      const task = data?.task;
      if (!task) throw new Error(`Task '${taskId}' not found`);

      if (!allowed.has(task.projectId)) {
        throw new Error(`Task '${taskId}' belongs to project '${task.projectId}' which is not in the authorized allowlist.`);
      }

      return {
        id: task.id,
        projectId: task.projectId,
        title: task.title,
        description: task.description,
        status: task.status,
        priority: task.priority,
        version: task.version,
        assignee: task.assignee,
        threadId: task.threadId,
        threadBinding: task.threadBinding ?? null,
        agentSession: task.agentSession ?? null,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      };
    },

    async listComments(taskId) {
      await this.getTask(taskId);
      const allComments = [];
      let cursor = null;

      do {
        const query = cursor ? `?after=${encodeURIComponent(cursor)}` : "";
        const data = await request("GET", `/api/tasks/${encodeURIComponent(taskId)}/comments${query}`);
        const pageComments = data?.comments ?? [];
        allComments.push(...pageComments);
        cursor = data?.nextCursor ?? null;
      } while (cursor);

      return allComments.map((c) => ({
        id: c.id,
        taskId: c.taskId,
        body: c.body ?? "",
        author: c.actor?.name || c.actor?.id || "user",
        createdAt: c.createdAt,
      }));
    },

    async addComment(taskId, body) {
      if (!taskId || typeof taskId !== "string") {
        throw new Error("taskId is required");
      }
      if (!body || typeof body !== "string" || !body.trim()) {
        throw new Error("'body' is required and cannot be empty");
      }
      const cleanBody = body.trim();
      await this.getTask(taskId);

      const createPayload = {
        body: cleanBody,
      };

      const postResult = await request("POST", `/api/tasks/${encodeURIComponent(taskId)}/comments`, createPayload);
      const createdId = postResult?.comment?.id;

      if (!createdId) {
        throw new Error(`Comment submission did not return a valid comment ID for task '${taskId}'`);
      }

      // Explicit cursor traversal to confirm exact createdId and matching body
      let savedComment = null;
      let cursor = null;

      do {
        const query = cursor ? `?after=${encodeURIComponent(cursor)}` : "";
        const page = await request("GET", `/api/tasks/${encodeURIComponent(taskId)}/comments${query}`);
        const comments = page?.comments ?? [];
        const found = comments.find((c) => c.id === createdId);
        if (found) {
          if (found.body === cleanBody) {
            savedComment = found;
          } else {
            throw new Error(
              `Comment was submitted (ID: '${createdId}') but readback body mismatched. Expected "${cleanBody}", got "${found.body}". Do not resubmit automatically.`,
            );
          }
          break;
        }
        cursor = page?.nextCursor ?? null;
      } while (cursor);

      if (!savedComment) {
        throw new Error(
          `Comment was submitted (ID: '${createdId}') but could not be confirmed in readback. Do not resubmit automatically.`,
        );
      }

      return {
        id: savedComment.id,
        taskId: savedComment.taskId,
        body: savedComment.body,
        author: savedComment.actor?.name || savedComment.actor?.id || "user",
        createdAt: savedComment.createdAt,
      };
    },

    async setTaskStatus({ taskId, status, expectedVersion }) {
      if (!taskId || typeof taskId !== "string") {
        throw new Error("taskId is required");
      }
      if (!status || !VALID_TASK_STATUSES.includes(status)) {
        throw new Error(`Invalid status '${status}'. Must be one of: ${VALID_TASK_STATUSES.join(", ")}`);
      }
      if (typeof expectedVersion !== "number" || !Number.isInteger(expectedVersion)) {
        throw new Error("expectedVersion is required and must be an integer");
      }

      // 1. Fetch current task to check version and preserve bindings
      const current = await this.getTask(taskId);

      // 2. Reject immediately if current version does not match expectedVersion
      if (current.version !== expectedVersion) {
        throw new Error(
          `Pre-condition failed: current task version is v${current.version}, but expectedVersion is v${expectedVersion}. Update rejected before submission.`,
        );
      }

      const movePayload = {
        version: expectedVersion,
        status,
        threadId: current.threadId ?? undefined,
        threadBinding: current.threadBinding ?? undefined,
        agentSession: current.agentSession ?? undefined,
      };

      await request("POST", `/api/tasks/${encodeURIComponent(taskId)}/move`, movePayload);

      // 3. Explicit readback of actual saved task data from database
      const readback = await request("GET", `/api/tasks/${encodeURIComponent(taskId)}`);
      const updated = readback?.task;
      if (!updated) {
        throw new Error(`Task status was written but readback verification failed for task '${taskId}'`);
      }

      // 4. Verify status, incremented version, and original 5-field threadBinding
      const bindingsMatch = areThreadBindingsEqual(current.threadBinding, updated.threadBinding);
      const statusMatch = updated.status === status;
      const versionMatch = updated.version === expectedVersion + 1;

      if (!statusMatch || !versionMatch || !bindingsMatch) {
        throw new Error(
          `Task status was written to the server, but readback mismatch occurred for task '${taskId}'. `
          + `Status (expected: '${status}', actual: '${updated.status}'). `
          + `Version (expected: v${expectedVersion + 1}, actual: v${updated.version}). `
          + `Thread binding match: ${bindingsMatch}.`,
        );
      }

      return {
        id: updated.id,
        projectId: updated.projectId,
        title: updated.title,
        status: updated.status,
        version: updated.version,
        threadBinding: updated.threadBinding ?? null,
        updatedAt: updated.updatedAt,
      };
    },
  };
}
