import { App } from "@modelcontextprotocol/ext-apps";

const app = new App(
  { name: "codex-taskboard-ui", version: "1.0.0" },
  {},
);

let projects = [];
let currentProjectId = "";
let tasks = [];
let activeTask = null;
let initialLoaded = false;

const showToast = (msg) => {
  const toast = document.querySelector("#toast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 3200);
};

const setSyncStatus = (text) => {
  const el = document.querySelector("#sync-status");
  if (el) el.textContent = text;
};

const escapeHtml = (str) => {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

// Set ontoolresult handler BEFORE app.connect() to avoid missing initial notifications
app.ontoolresult = (params) => {
  if (params?.structuredContent?.tasks || params?.structuredContent?.projects) {
    initialLoaded = true;
    if (params.structuredContent.projects) {
      projects = params.structuredContent.projects;
      currentProjectId = params.structuredContent.currentProjectId || projects[0]?.id || "";
      renderProjects();
    }
    if (params.structuredContent.tasks) {
      tasks = params.structuredContent.tasks;
      renderBoard();
    }
    setSyncStatus("Synced");
  }
};

app.ontoolinput = (params) => {
  if (params?.arguments?.projectId) {
    currentProjectId = params.arguments.projectId;
  }
};

async function callTool(name, args = {}) {
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res.isError) {
      const errText = res.content?.map((c) => c.text).filter(Boolean).join("\n") || "Tool returned error";
      showToast("Error: " + errText);
      throw new Error(errText);
    }
    return res.structuredContent ?? res;
  } catch (error) {
    showToast("Error: " + (error?.message || String(error)));
    throw error;
  }
}

const renderProjects = () => {
  const select = document.querySelector("#project-select");
  if (!select) return;
  select.innerHTML = "";
  projects.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name;
    if (p.id === currentProjectId) opt.selected = true;
    select.appendChild(opt);
  });
};

const renderBoard = () => {
  const columns = {
    backlog: document.querySelector("#col-backlog"),
    todo: document.querySelector("#col-todo"),
    in_progress: document.querySelector("#col-in_progress"),
    in_review: document.querySelector("#col-in_review"),
    blocked: document.querySelector("#col-blocked"),
    done: document.querySelector("#col-done"),
    canceled: document.querySelector("#col-canceled"),
  };

  const counts = {
    backlog: 0,
    todo: 0,
    in_progress: 0,
    in_review: 0,
    blocked: 0,
    done: 0,
    canceled: 0,
  };

  Object.values(columns).forEach((el) => {
    if (el) el.innerHTML = "";
  });

  tasks.forEach((task) => {
    const col = columns[task.status] || columns.todo;
    if (counts[task.status] !== undefined) counts[task.status]++;

    const card = document.createElement("div");
    card.className = "card";
    card.onclick = () => openTaskModal(task.id);

    card.innerHTML = `
      <div class="card-header">
        <span class="card-id">${escapeHtml(task.id)}</span>
        <span class="card-version">v${task.version ?? 1}</span>
      </div>
      <div class="card-title">${escapeHtml(task.title)}</div>
      <div class="card-footer">
        <span class="priority-badge priority-${escapeHtml(task.priority || "medium")}">${escapeHtml(task.priority || "medium")}</span>
        <div class="card-meta">
          ${task.commentCount > 0 ? `<span>💬 ${task.commentCount}</span>` : ""}
          ${task.assignee ? `<span>👤 ${escapeHtml(task.assignee)}</span>` : ""}
        </div>
      </div>
    `;

    if (col) col.appendChild(card);
  });

  Object.entries(counts).forEach(([status, count]) => {
    const el = document.querySelector(`#count-${status}`);
    if (el) el.textContent = count;
  });
};

const loadBoardData = async () => {
  setSyncStatus("Syncing...");
  try {
    const data = await callTool("open_taskboard", { projectId: currentProjectId || undefined });
    if (data?.projects) {
      projects = data.projects;
      currentProjectId = data.currentProjectId || (projects[0]?.id ?? "");
      renderProjects();
    }
    if (data?.tasks) {
      tasks = data.tasks;
      renderBoard();
    }
    setSyncStatus("Synced");
  } catch {
    setSyncStatus("Sync failed");
  }
};

const refreshTasks = async () => {
  setSyncStatus("Refreshing...");
  try {
    const data = await callTool("list_taskboard_tasks", { projectId: currentProjectId });
    if (data?.tasks) {
      tasks = data.tasks;
      renderBoard();
    }
    setSyncStatus("Synced");
  } catch {
    setSyncStatus("Sync failed");
  }
};

const openTaskModal = async (taskId) => {
  try {
    const taskData = await callTool("get_taskboard_task", { taskId });
    const commentsData = await callTool("list_taskboard_comments", { taskId });

    activeTask = taskData.task;
    const comments = commentsData.comments || [];

    document.querySelector("#modal-task-id").textContent = activeTask.id;
    document.querySelector("#modal-task-title").textContent = activeTask.title;
    document.querySelector("#modal-priority").textContent = activeTask.priority || "Medium";
    document.querySelector("#modal-assignee").textContent = activeTask.assignee || "Unassigned";
    document.querySelector("#modal-version").textContent = `v${activeTask.version}`;
    document.querySelector("#modal-description").textContent = activeTask.description || "No description provided.";
    document.querySelector("#modal-status-select").value = activeTask.status;

    const bindingText = activeTask.threadBinding
      ? `${activeTask.threadBinding.codexProjectKind || "local"} (${activeTask.threadBinding.threadId ? activeTask.threadBinding.threadId.slice(0, 8) + "..." : "bound"})`
      : (activeTask.threadId ? `Thread ${activeTask.threadId.slice(0, 8)}...` : "None");
    document.querySelector("#modal-binding").textContent = bindingText;

    renderComments(comments);
    document.querySelector("#task-modal").classList.add("open");
  } catch {
    showToast("Failed to load task details");
  }
};

const renderComments = (comments) => {
  const list = document.querySelector("#modal-comments-list");
  document.querySelector("#modal-comments-count").textContent = comments.length;
  list.innerHTML = "";

  if (comments.length === 0) {
    list.innerHTML = `<div style="color: var(--text-muted); font-size: 12px; font-style: italic;">No comments yet.</div>`;
    return;
  }

  comments.forEach((c) => {
    const item = document.createElement("div");
    item.className = "comment-item";
    item.innerHTML = `
      <div class="comment-header">
        <span class="comment-author">${escapeHtml(c.author || "User")}</span>
        <span>${c.createdAt ? new Date(c.createdAt).toLocaleDateString() : ""}</span>
      </div>
      <div class="comment-body-text">${escapeHtml(c.body || "")}</div>
    `;
    list.appendChild(item);
  });
};

const closeModal = () => {
  document.querySelector("#task-modal").classList.remove("open");
  activeTask = null;
};

document.querySelector("#project-select")?.addEventListener("change", (e) => {
  currentProjectId = e.target.value;
  refreshTasks();
});

document.querySelector("#refresh-btn")?.addEventListener("click", refreshTasks);
document.querySelector("#modal-close-btn")?.addEventListener("click", closeModal);
document.querySelector("#task-modal")?.addEventListener("click", (e) => {
  if (e.target.id === "task-modal") closeModal();
});

document.querySelector("#modal-update-status-btn")?.addEventListener("click", async () => {
  if (!activeTask) return;
  const newStatus = document.querySelector("#modal-status-select").value;
  if (newStatus === activeTask.status) {
    showToast("Status unchanged");
    return;
  }

  const btn = document.querySelector("#modal-update-status-btn");
  btn.disabled = true;
  btn.textContent = "Updating...";

  try {
    await callTool("set_taskboard_task_status", {
      taskId: activeTask.id,
      status: newStatus,
      expectedVersion: activeTask.version,
    });
    showToast(`Status updated to ${newStatus}`);
    closeModal();
    await refreshTasks();
  } catch (err) {
    showToast("Update failed: " + (err.message || String(err)));
  } finally {
    btn.disabled = false;
    btn.textContent = "Update Status";
  }
});

document.querySelector("#add-comment-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeTask) return;
  const input = document.querySelector("#comment-input");
  const body = input.value.trim();
  if (!body) return;

  const btn = document.querySelector("#submit-comment-btn");
  btn.disabled = true;

  try {
    await callTool("add_taskboard_comment", {
      taskId: activeTask.id,
      body,
    });
    input.value = "";
    showToast("Comment added");
    const commentsData = await callTool("list_taskboard_comments", { taskId: activeTask.id });
    renderComments(commentsData.comments || []);
  } catch (err) {
    showToast("Failed to add comment: " + (err.message || String(err)));
  } finally {
    btn.disabled = false;
  }
});

// Initialize connection to MCP Host via ext-apps SDK
async function init() {
  try {
    await app.connect();
    // After handshake, fetch initial board if ontoolresult has not already populated it
    if (!initialLoaded) {
      await loadBoardData();
    }
  } catch (err) {
    console.warn("MCP App connect note:", err?.message || err);
    // If running in an environment without host postMessage handshake, attempt direct initial load
    if (!initialLoaded) {
      await loadBoardData();
    }
  }
}

init();
