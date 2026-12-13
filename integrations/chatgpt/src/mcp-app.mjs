import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps";
import { z } from "zod";
import { VALID_TASK_STATUSES } from "./taskboard-adapter.mjs";

const TaskStatusEnum = z.enum([
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
  "canceled",
]);

export function createMcpApp({ adapter, boardHtml, currentUser = "chatgpt-user" }) {
  const server = new McpServer(
    {
      name: "codex-taskboard",
      version: "1.0.0",
    },
    {
      instructions:
        "Codex Taskboard MCP Server. Manage tasks, status, and comments within authorized projects. "
        + "Native execution and automated task dispatch occur locally on the user's Mac; "
        + "this interface provides review and management.",
    },
  );

  const BOARD_RESOURCE_URI = "ui://taskboard/board.html";

  // Register Ext-Apps UI Resource
  server.registerResource(
    "taskboard-board-ui",
    BOARD_RESOURCE_URI,
    {
      mimeType: RESOURCE_MIME_TYPE,
      description: "Interactive Kanban board UI for Codex Taskboard",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: RESOURCE_MIME_TYPE,
          text: boardHtml,
        },
      ],
    }),
  );

  // 1. open_taskboard (with global and thread entrypoints)
  server.registerTool(
    "open_taskboard",
    {
      title: "Open Taskboard",
      description:
        "Opens the Taskboard interactive Kanban UI in ChatGPT and retrieves authorized projects and tasks.",
      inputSchema: {
        projectId: z
          .string()
          .optional()
          .describe("Optional project ID to display initially. Defaults to first authorized project."),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: {
        ui: {
          resourceUri: BOARD_RESOURCE_URI,
          visibility: ["app", "model"],
        },
        "openai/ui": {
          entrypoints: [{ type: "global" }, { type: "thread" }],
        },
      },
    },
    async ({ projectId }) => {
      const projects = await adapter.listProjects();
      const currentProjectId = projectId || projects[0]?.id || "local";
      const tasks = await adapter.listTasks({ projectId: currentProjectId });

      return {
        content: [
          {
            type: "text",
            text: `Opened Codex Taskboard (${projects.length} authorized project(s)). Active project: '${currentProjectId}' with ${tasks.length} task(s).`,
          },
        ],
        structuredContent: {
          projects,
          currentProjectId,
          tasks,
        },
      };
    },
  );

  // 2. list_taskboard_projects
  server.registerTool(
    "list_taskboard_projects",
    {
      title: "List Taskboard projects",
      description: "Lists authorized projects in Codex Taskboard.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: {
        ui: {
          visibility: ["app", "model"],
        },
      },
    },
    async () => {
      const projects = await adapter.listProjects();
      return {
        content: [
          {
            type: "text",
            text: `Found ${projects.length} authorized Taskboard project(s): ${projects.map((p) => p.name).join(", ")}.`,
          },
        ],
        structuredContent: { projects },
      };
    },
  );

  // 3. list_taskboard_tasks
  server.registerTool(
    "list_taskboard_tasks",
    {
      title: "List Taskboard tasks",
      description: "Lists tasks in authorized Taskboard projects, optionally filtered by status.",
      inputSchema: {
        projectId: z.string().optional().describe("ID of the project to list tasks for."),
        status: TaskStatusEnum.optional().describe("Filter tasks by status."),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: {
        ui: {
          visibility: ["app", "model"],
        },
      },
    },
    async ({ projectId, status }) => {
      const tasks = await adapter.listTasks({ projectId, status });
      return {
        content: [
          {
            type: "text",
            text: `Found ${tasks.length} task(s)${status ? ` with status '${status}'` : ""}${projectId ? ` in project '${projectId}'` : ""}.`,
          },
        ],
        structuredContent: { tasks },
      };
    },
  );

  // 4. get_taskboard_task
  server.registerTool(
    "get_taskboard_task",
    {
      title: "Get Taskboard task",
      description: "Retrieves complete details, current version, and thread bindings for a Taskboard task.",
      inputSchema: {
        taskId: z.string().describe("Task ID to retrieve."),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: {
        ui: {
          visibility: ["app", "model"],
        },
      },
    },
    async ({ taskId }) => {
      const task = await adapter.getTask(taskId);
      return {
        content: [
          {
            type: "text",
            text: `Task [${task.id}] "${task.title}" (Status: ${task.status}, Version: v${task.version}).`,
          },
        ],
        structuredContent: { task },
      };
    },
  );

  // 5. list_taskboard_comments
  server.registerTool(
    "list_taskboard_comments",
    {
      title: "List Taskboard comments",
      description: "Lists all comments recorded on a Taskboard task.",
      inputSchema: {
        taskId: z.string().describe("Task ID to list comments for."),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: {
        ui: {
          visibility: ["app", "model"],
        },
      },
    },
    async ({ taskId }) => {
      const comments = await adapter.listComments(taskId);
      return {
        content: [
          {
            type: "text",
            text: `Task [${taskId}] has ${comments.length} comment(s).`,
          },
        ],
        structuredContent: { comments },
      };
    },
  );

  // 6. add_taskboard_comment
  server.registerTool(
    "add_taskboard_comment",
    {
      title: "Add Taskboard comment",
      description: "Adds a new comment to a Taskboard task with explicit readback verification.",
      inputSchema: {
        taskId: z.string().describe("Task ID to add the comment to."),
        body: z.string().min(1).describe("Comment text body."),
      },
      annotations: {
        readOnlyHint: false,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: {
        ui: {
          visibility: ["app", "model"],
        },
      },
    },
    async ({ taskId, body }) => {
      const comment = await adapter.addComment(taskId, body);
      return {
        content: [
          {
            type: "text",
            text: `Added comment to [${taskId}] (ID: ${comment.id}): "${comment.body}".`,
          },
        ],
        structuredContent: { comment },
      };
    },
  );

  // 7. set_taskboard_task_status
  server.registerTool(
    "set_taskboard_task_status",
    {
      title: "Set Taskboard task status",
      description:
        "Updates the status of a Taskboard task with optimistic version locking and explicit readback, preserving original thread bindings.",
      inputSchema: {
        taskId: z.string().describe("Task ID to update."),
        status: TaskStatusEnum.describe("New task status."),
        expectedVersion: z
          .number()
          .int()
          .describe("Expected version of the task before update (prevents concurrent overwrite)."),
      },
      annotations: {
        readOnlyHint: false,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: {
        ui: {
          visibility: ["app", "model"],
        },
      },
    },
    async ({ taskId, status, expectedVersion }) => {
      const task = await adapter.setTaskStatus({
        taskId,
        status,
        expectedVersion,
      });

      return {
        content: [
          {
            type: "text",
            text: `Updated task [${task.id}] status to '${task.status}' (new version: v${task.version}).`,
          },
        ],
        structuredContent: { task },
      };
    },
  );

  return server;
}
