const CONFIG = window.ARIANET_CONFIG;

let db = null;
let currentUser = null;
let pharmacyId = null;

let templates = [];
let employees = [];
let assignments = [];

const $ = (id) => document.getElementById(id);

function showMessage(message, type = "error") {
  const box = $("messageBox");
  box.textContent = message;
  box.className = `message ${type}`;
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function clearMessage() {
  const box = $("messageBox");
  box.textContent = "";
  box.className = "message";
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function toPersianNumber(value) {
  return Number(value || 0).toLocaleString("fa-IR");
}

function setLoading(button, loading, loadingText = "در حال ثبت...") {
  if (!button.dataset.originalText) {
    button.dataset.originalText = button.textContent;
  }

  button.disabled = loading;
  button.textContent = loading
    ? loadingText
    : button.dataset.originalText;
}

async function initialize() {
  try {
    if (!CONFIG || !CONFIG.url || !CONFIG.anonKey) {
      throw new Error("تنظیمات اتصال به آریانِت پیدا نشد.");
    }

    db = window.supabase.createClient(
      CONFIG.url,
      CONFIG.anonKey
    );

    const { data: sessionData, error: sessionError } =
      await db.auth.getSession();

    if (sessionError) throw sessionError;

    const session = sessionData.session;

    if (!session) {
      window.location.href = "./index.html";
      return;
    }

    currentUser = session.user;

    await loadManagerMembership();
    await loadEmployees();
    await loadTemplates();
    await loadAssignments();

    setupEvents();
    renderAssignments();

    $("pharmacyInfo").textContent =
      `شناسه داروخانه: ${pharmacyId}`;

  } catch (error) {
    console.error("Tasks initialization error:", error);

    showMessage(
      error.message || "بارگذاری صفحه با خطا مواجه شد."
    );
  }
}

/* شناسایی داروخانه مدیر از روی عضویت واقعی */
async function loadManagerMembership() {
  const { data, error } = await db
    .from("pharmacy_members")
    .select("pharmacy_id, role")
    .eq("user_id", currentUser.id)
    .eq("role", "manager")
    .limit(1);

  if (error) throw error;

  if (!data || data.length === 0) {
    throw new Error(
      "برای این حساب، عضویت مدیر داروخانه پیدا نشد. با حساب مدیر وارد شوید."
    );
  }

  pharmacyId = data[0].pharmacy_id;
}

/* دریافت کارمندان فعال داروخانه */
async function loadEmployees() {
  const { data, error } = await db
    .from("pharmacy_employees")
    .select("id, name, username, role, is_active")
    .eq("pharmacy_id", pharmacyId)
    .eq("is_active", true)
    .order("name");

  if (error) throw error;

  employees = data || [];

  const select = $("employeeSelect");
  const filter = $("employeeFilter");

  select.innerHTML = '<option value="">انتخاب کارمند</option>';
  filter.innerHTML = '<option value="all">همه کارمندان</option>';

  employees.forEach((employee) => {
    const option = document.createElement("option");
    option.value = employee.id;
    option.textContent =
      `${employee.name} — ${employee.username || "بدون نام کاربری"}`;

    select.appendChild(option);

    const filterOption = document.createElement("option");
    filterOption.value = employee.id;
    filterOption.textContent = employee.name;

    filter.appendChild(filterOption);
  });

  if (employees.length === 0) {
    showMessage(
      "هنوز کارمند فعالی برای این داروخانه ثبت نشده است."
    );
  }
}

/* دریافت ۲۰۰ الگوی آماده از جدول اصلی */
async function loadTemplates() {
  const { data, error } = await db
    .from("pharmacy_task_templates")
    .select("id, title, description, category, frequency, priority, sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw error;

  templates = data || [];

  const select = $("templateSelect");
  select.innerHTML = "";

  const emptyOption = document.createElement("option");
  emptyOption.value = "";
  emptyOption.textContent = "انتخاب الگوی وظیفه";
  select.appendChild(emptyOption);

  const customOption = document.createElement("option");
  customOption.value = "custom";
  customOption.textContent = "ثبت وظیفه دلخواه";
  select.appendChild(customOption);

  templates.forEach((template) => {
    const option = document.createElement("option");
    option.value = template.id;
    option.textContent =
      `${template.title} (${template.category})`;

    select.appendChild(option);
  });

  if (templates.length === 0) {
    showMessage("هیچ الگوی فعالی در جدول الگوهای وظایف پیدا نشد.");
  }
}

/* دریافت وظایف تخصیص‌یافته همین داروخانه */
async function loadAssignments() {
  const { data, error } = await db
    .from("pharmacy_task_assignments")
    .select("*")
    .eq("pharmacy_id", pharmacyId)
    .order("created_at", { ascending: false });

  if (error) throw error;

  assignments = data || [];
}

/* انتخاب الگو و پر کردن خودکار فرم */
function handleTemplateChange() {
  const selected = $("templateSelect").value;

  if (!selected || selected === "custom") {
    $("taskTitle").value = "";
    $("taskDescription").value = "";
    $("taskCategory").value = "";
    $("taskFrequency").value = "یک‌بار";
    $("taskPriority").value = "عادی";
    return;
  }

  const template = templates.find(
    (item) => String(item.id) === String(selected)
  );

  if (!template) return;

  $("taskTitle").value = template.title || "";
  $("taskDescription").value = template.description || "";
  $("taskCategory").value = template.category || "";
  $("taskFrequency").value = template.frequency || "یک‌بار";
  $("taskPriority").value = template.priority || "عادی";
}

/* ثبت وظیفه جدید */
async function createAssignment(event) {
  event.preventDefault();
  clearMessage();

  const button = $("saveTaskBtn");

  const employeeId = Number($("employeeSelect").value);
  const selectedTemplate = $("templateSelect").value;

  const title = $("taskTitle").value.trim();
  const description = $("taskDescription").value.trim();
  const category = $("taskCategory").value.trim();
  const frequency = $("taskFrequency").value;
  const priority = $("taskPriority").value;
  const dueDate = $("dueDate").value || null;

  if (!selectedTemplate) {
    showMessage("لطفاً یک الگو انتخاب کنید یا وظیفه دلخواه را انتخاب کنید.");
    return;
  }

  if (!employeeId || !employees.some(
    (employee) => Number(employee.id) === employeeId
  )) {
    showMessage("لطفاً یک کارمند معتبر انتخاب کنید.");
    return;
  }

  if (!title) {
    showMessage("عنوان وظیفه را وارد کنید.");
    return;
  }

  if (!frequency || !priority) {
    showMessage("تکرار و اولویت وظیفه را مشخص کنید.");
    return;
  }

  const templateId =
    selectedTemplate === "custom"
      ? null
      : Number(selectedTemplate);

  if (templateId && !templates.some(
    (template) => Number(template.id) === templateId
  )) {
    showMessage("الگوی انتخاب‌شده معتبر نیست.");
    return;
  }

  const payload = {
    pharmacy_id: pharmacyId,
    template_id: templateId,
    employee_id: employeeId,
    title,
    description: description || null,
    category: category || null,
    frequency,
    priority,
    due_date: dueDate,
    created_by: currentUser.id
  };

  try {
    setLoading(button, true);

    const { error } = await db
      .from("pharmacy_task_assignments")
      .insert(payload);

    if (error) throw error;

    $("taskForm").reset();

    showMessage(
      "وظیفه با موفقیت به کارمند تخصیص داده شد.",
      "success"
    );

    await loadAssignments();
    renderAssignments();

  } catch (error) {
    console.error("Create assignment error:", error);

    showMessage(
      error.message || "ثبت وظیفه انجام نشد."
    );
  } finally {
    setLoading(button, false);
  }
}

/* تغییر وضعیت انجام وظیفه */
async function toggleAssignment(id, currentDone) {
  clearMessage();

  try {
    const updateData = {
      done: !currentDone,
      completed_at: !currentDone
        ? new Date().toISOString()
        : null
    };

    const { error } = await db
      .from("pharmacy_task_assignments")
      .update(updateData)
      .eq("id", id)
      .eq("pharmacy_id", pharmacyId);

    if (error) throw error;

    await loadAssignments();
    renderAssignments();

    showMessage(
      currentDone
        ? "وظیفه به وضعیت انجام‌نشده برگشت."
        : "وظیفه به‌عنوان انجام‌شده ثبت شد.",
      "success"
    );

  } catch (error) {
    console.error("Update assignment error:", error);

    showMessage(
      error.message || "تغییر وضعیت وظیفه انجام نشد."
    );
  }
}

/* حذف وظیفه */
async function deleteAssignment(id) {
  const confirmed = window.confirm(
    "آیا از حذف این وظیفه مطمئن هستید؟"
  );

  if (!confirmed) return;

  clearMessage();

  try {
    const { error } = await db
      .from("pharmacy_task_assignments")
      .delete()
      .eq("id", id)
      .eq("pharmacy_id", pharmacyId);

    if (error) throw error;

    await loadAssignments();
    renderAssignments();

    showMessage("وظیفه حذف شد.", "success");

  } catch (error) {
    console.error("Delete assignment error:", error);

    showMessage(
      error.message || "حذف وظیفه انجام نشد."
    );
  }
}

/* نمایش کارت‌های وظایف */
function renderAssignments() {
  const list = $("taskList");

  const status = $("statusFilter").value;
  const employeeFilter = $("employeeFilter").value;
  const search = $("searchInput").value.trim().toLowerCase();

  const employeeMap = new Map(
    employees.map((employee) => [
      String(employee.id),
      employee.name
    ])
  );

  const filtered = assignments.filter((task) => {
    if (status === "done" && !task.done) return false;
    if (status === "pending" && task.done) return false;

    if (
      employeeFilter !== "all" &&
      String(task.employee_id) !== employeeFilter
    ) {
      return false;
    }

    if (
      search &&
      !String(task.title || "").toLowerCase().includes(search)
    ) {
      return false;
    }

    return true;
  });

  const total = assignments.length;
  const done = assignments.filter((task) => task.done).length;
  const remaining = total - done;

  $("totalCount").textContent = toPersianNumber(total);
  $("doneCount").textContent = toPersianNumber(done);
  $("remainingCount").textContent = toPersianNumber(remaining);

  if (filtered.length === 0) {
    list.innerHTML = `
      <div class="empty">
        هنوز وظیفه‌ای با این فیلتر پیدا نشده است.
      </div>
    `;
    return;
  }

  list.innerHTML = filtered.map((task) => {
    const employeeName =
      employeeMap.get(String(task.employee_id)) ||
      "کارمند حذف‌شده یا غیرفعال";

    const dueDate = task.due_date
      ? escapeHTML(task.due_date)
      : "تعیین نشده";

    const statusClass = task.done ? "done" : "";
    const statusText = task.done ? "انجام‌شده" : "در انتظار انجام";

    return `
      <article class="task-card ${task.done ? "completed" : ""}">
        <div class="task-head">
          <div>
            <div class="task-title">
              ${escapeHTML(task.title)}
            </div>

            <div class="task-meta">
              مسئول: ${escapeHTML(employeeName)}<br>
              دسته‌بندی: ${escapeHTML(task.category || "بدون دسته‌بندی")}<br>
              تکرار: ${escapeHTML(task.frequency)}<br>
              اولویت: ${escapeHTML(task.priority)}<br>
              مهلت: ${dueDate}
            </div>
          </div>

          <span class="status ${statusClass}">
            ${statusText}
          </span>
        </div>

        ${
          task.description
            ? `<div class="task-description">
                ${escapeHTML(task.description)}
              </div>`
            : ""
        }

        <div class="task-actions">
          <button
            class="${task.done ? "secondary" : "primary"}"
            data-action="toggle"
            data-id="${Number(task.id)}"
            data-done="${Boolean(task.done)}">
            ${task.done ? "بازگرداندن به انجام‌نشده" : "ثبت انجام وظیفه"}
          </button>

          <button
            class="danger"
            data-action="delete"
            data-id="${Number(task.id)}">
            حذف وظیفه
          </button>
        </div>
      </article>
    `;
  }).join("");
}

/* اتصال رویدادهای صفحه */
function setupEvents() {
  $("taskForm").addEventListener("submit", createAssignment);

  $("templateSelect").addEventListener(
    "change",
    handleTemplateChange
  );

  $("statusFilter").addEventListener(
    "change",
    renderAssignments
  );

  $("employeeFilter").addEventListener(
    "change",
    renderAssignments
  );

  $("searchInput").addEventListener(
    "input",
    renderAssignments
  );

  $("taskList").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const id = Number(button.dataset.id);

    if (!Number.isInteger(id) || id <= 0) return;

    if (button.dataset.action === "toggle") {
      toggleAssignment(
        id,
        button.dataset.done === "true"
      );
    }

    if (button.dataset.action === "delete") {
      deleteAssignment(id);
    }
  });

  $("resetFormBtn").addEventListener("click", () => {
    setTimeout(() => {
      clearMessage();
    }, 0);
  });
}

document.addEventListener("DOMContentLoaded", initialize);
