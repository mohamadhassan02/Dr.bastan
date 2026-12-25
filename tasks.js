const STORAGE_KEY = "pharmacy_tasks_v1";
const PHARMACY_ID = 1;

const PROJECT_URL =
    window.ARIANET_CONFIG?.url ||
    "https://a4igcvsgy0i47oxreurz.baas.arianet.app";

const ANON_KEY = window.ARIANET_CONFIG?.anonKey;

if (!ANON_KEY || !window.supabase) {
    alert("تنظیمات اتصال به آریانت پیدا نشد.");
    throw new Error("Arianet configuration missing");
}

const client = window.supabase.createClient(
    PROJECT_URL,
    ANON_KEY
);

const $ = id => document.getElementById(id);

const form = $("taskForm");
const formSection = $("taskFormSection");
const titleInput = $("taskTitle");
const descriptionInput = $("taskDescription");
const typeInput = $("taskType");
const priorityInput = $("taskPriority");
const dateInput = $("taskDate");
const personInput = $("taskPerson");
const taskList = $("taskList");
const filterStatus = $("filterStatus");
const filterType = $("filterType");
const taskSearch = $("taskSearch");

let tasks = [];
let isManager = false;
let employeeId = null;
let employeeProfile = null;

let permissions = {
    can_view: false,
    can_create: false,
    can_update: false,
    can_delete: false
};

const defaultTasks = [
    ["بررسی حضور و غیاب کارکنان", "روزانه"],
    ["بررسی برنامه شیفت‌های ۲۴ ساعته", "روزانه"],
    ["دریافت گزارش تحویل شیفت قبل", "روزانه"],
    ["بررسی کمبودهای اعلام‌شده توسط کارکنان", "روزانه"],
    ["بررسی داروهای نزدیک به تاریخ انقضا", "روزانه"],
    ["بررسی نظافت و نظم داروخانه", "روزانه"],
    ["بررسی وضعیت صندوق و مغایرت‌های احتمالی", "روزانه"],
    ["پیگیری نسخه‌ها و مشکلات بیمه", "روزانه"],
    ["بررسی وظایف انجام‌نشده کارکنان", "روزانه"],
    ["برنامه‌ریزی کارهای روز بعد", "روزانه"],

    ["بررسی عملکرد و نظم کارکنان", "هفتگی"],
    ["بررسی و تنظیم برنامه شیفت هفته آینده", "هفتگی"],
    ["پیگیری سفارش‌های تأمین دارو", "هفتگی"],
    ["بازرسی یخچال‌های دارویی و تجهیزات", "هفتگی"],
    ["بررسی نظافت عمیق و بهداشت داروخانه", "هفتگی"],
    ["برگزاری جلسه کوتاه با کارکنان", "هفتگی"],
    ["بررسی شکایت‌ها و پیشنهادهای مشتریان", "هفتگی"],
    ["پیگیری وظایف هفتگی عقب‌افتاده", "هفتگی"],

    ["بررسی ساعت کاری و حقوق کارکنان", "ماهانه"],
    ["بررسی اضافه‌کاری و مرخصی‌ها", "ماهانه"],
    ["بررسی هزینه‌ها و درآمدهای ثبت‌شده", "ماهانه"],
    ["پیگیری داروهای تاریخ‌گذشته و تعیین تکلیف آن‌ها", "ماهانه"],
    ["ارزیابی عملکرد تأمین‌کنندگان", "ماهانه"],
    ["بررسی وضعیت تجهیزات و تاریخ سرویس آن‌ها", "ماهانه"],
    ["بررسی مجوزها و تعهدات اداری داروخانه", "ماهانه"],
    ["تنظیم برنامه ماه آینده", "ماهانه"],
    ["ارزیابی کلی عملکرد داروخانه", "ماهانه"]
];

function today() {
    const d = new Date();
    const offset = d.getTimezoneOffset();

    return new Date(d.getTime() - offset * 60000)
        .toISOString()
        .slice(0, 10);
}

function showError(message) {
    alert(message);
}

function can(action) {
    return isManager || permissions[`can_${action}`] === true;
}

function normalizeTask(row) {
    return {
        id: row.id,
        title: row.title,
        description: row.description || "",
        type: row.type || "یک‌بار",
        priority: row.priority || "عادی",
        date: row.due_date || today(),
        person: row.person || "",
        done: row.done === true
    };
}

// تشخیص مدیر و کارمند از تابع واقعی پروژه
async function resolveUserRole() {

    const { data, error } = await client.auth.getSession();

    if (error || !data.session) {
        location.replace("./index.html");
        throw new Error("نشست کاربر پیدا نشد.");
    }

    const session = data.session;

    const response = await fetch(
        PROJECT_URL + "/functions/v1/resolve-login-role",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "apikey": ANON_KEY,
                "Authorization": "Bearer " + session.access_token
            },
            body: JSON.stringify({})
        }
    );

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error("پاسخ سرور معتبر نیست.");
    }

    if (!response.ok) {
        throw new Error(
            result.error || "بررسی دسترسی ناموفق بود."
        );
    }

    if (result.role === "manager") {
        isManager = true;
        $("backLink").href = "./dashboard.html";
        $("backLink").textContent = "بازگشت به پنل مدیریت";
        return;
    }

    if (
        result.role === "employee" &&
        result.profile &&
        result.profile.id
    ) {
        isManager = false;
        employeeProfile = result.profile;
        employeeId = result.profile.id;

        $("backLink").href = "./employee-dashboard.html";
        $("backLink").textContent = "بازگشت به پنل کارمند";

        return;
    }

    throw new Error("نقش کاربر معتبر نیست.");
}

// دریافت مجوزهای کارمند
async function loadPermissions() {

    if (isManager) return;

    const { data, error } = await client
        .from("pharmacy_employee_permissions")
        .select(
            "can_view, can_create, can_update, can_delete"
        )
        .eq("pharmacy_id", PHARMACY_ID)
        .eq("employee_id", employeeId)
        .eq("module", "tasks")
        .maybeSingle();

    if (error) throw error;

    permissions = data || {
        can_view: false,
        can_create: false,
        can_update: false,
        can_delete: false
    };
}

// دریافت وظایف از دیتابیس
async function loadTasks() {

    if (!can("view")) {
        tasks = [];
        renderTasks();
        return;
    }

    const { data, error } = await client
        .from("pharmacy_tasks")
        .select("*")
        .eq("pharmacy_id", PHARMACY_ID)
        .order("created_at", { ascending: false });

    if (error) throw error;

    tasks = (data || []).map(normalizeTask);

    renderTasks();
}

// انتقال وظایف قدیمی مرورگر به دیتابیس
async function migrateOldTasks() {

    const migrationKey =
        `pharmacy_tasks_migrated_${PHARMACY_ID}`;

    if (
        localStorage.getItem(migrationKey) === "true"
    ) {
        return;
    }

    let oldTasks = [];

    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        oldTasks = saved ? JSON.parse(saved) : [];
    } catch {
        oldTasks = [];
    }

    if (!Array.isArray(oldTasks)) {
        oldTasks = [];
    }

    const { data, error } = await client
        .from("pharmacy_tasks")
        .select("title")
        .eq("pharmacy_id", PHARMACY_ID);

    if (error) throw error;

    const existingTitles = new Set(
        (data || []).map(item => item.title)
    );

    const imported = oldTasks
        .filter(task =>
            task.title &&
            !existingTitles.has(task.title)
        )
        .map(task => ({
            pharmacy_id: PHARMACY_ID,
            title: task.title,
            description: task.description || "",
            type: task.type || "یک‌بار",
            priority: task.priority || "عادی",
            due_date: task.date || today(),
            person: task.person || "",
            done: task.done === true
        }));

    if (imported.length > 0) {

        const { error: insertError } = await client
            .from("pharmacy_tasks")
            .insert(imported);

        if (insertError) throw insertError;
    }

    localStorage.setItem(migrationKey, "true");
}

// اضافه کردن وظایف پیش‌فرض
async function addDefaultTasks() {

    if (!isManager) return;

    const { data, error } = await client
        .from("pharmacy_tasks")
        .select("title")
        .eq("pharmacy_id", PHARMACY_ID);

    if (error) throw error;

    const existingTitles = new Set(
        (data || []).map(item => item.title)
    );

    const newTasks = defaultTasks
        .filter(item => !existingTitles.has(item[0]))
        .map(item => ({
            pharmacy_id: PHARMACY_ID,
            title: item[0],
            description: "وظیفه پیش‌فرض مدیریت داروخانه",
            type: item[1],
            priority: "عادی",
            due_date: today(),
            person: "",
            done: false
        }));

    if (newTasks.length === 0) return;

    const { error: insertError } = await client
        .from("pharmacy_tasks")
        .insert(newTasks);

    if (insertError) throw insertError;
}

// ثبت وظیفه جدید
async function createTask(task) {

    const payload = {
        pharmacy_id: PHARMACY_ID,
        title: task.title,
        description: task.description,
        type: task.type,
        priority: task.priority,
        due_date: task.date || null,
        person: task.person,
        done: false
    };

    const { data, error } = await client
        .from("pharmacy_tasks")
        .insert(payload)
        .select()
        .single();

    if (error) throw error;

    return normalizeTask(data);
}

// ویرایش وظیفه
async function updateTask(task) {

    const payload = {
        title: task.title,
        description: task.description,
        type: task.type,
        priority: task.priority,
        due_date: task.date || null,
        person: task.person,
        done: task.done
    };

    const { data, error } = await client
        .from("pharmacy_tasks")
        .update(payload)
        .eq("id", task.id)
        .eq("pharmacy_id", PHARMACY_ID)
        .select()
        .single();

    if (error) throw error;

    if (!data) {
        throw new Error("وظیفه ویرایش نشد.");
    }

    return normalizeTask(data);
}

// حذف وظیفه
async function removeTask(id) {

    const { data, error } = await client
        .from("pharmacy_tasks")
        .delete()
        .eq("id", id)
        .eq("pharmacy_id", PHARMACY_ID)
        .select();

    if (error) throw error;

    if (!data || data.length === 0) {
        throw new Error("وظیفه حذف نشد یا اجازه حذف ندارید.");
    }
}

function toPersianDate(date) {

    if (!date) return "بدون تاریخ";

    const parts = date.split("-").map(Number);

    return new Intl.DateTimeFormat("fa-IR", {
        dateStyle: "medium",
        calendar: "persian"
    }).format(
        new Date(parts[0], parts[1] - 1, parts[2])
    );
}

function updateSummary() {

    $("total").textContent =
        tasks.length.toLocaleString("fa-IR");

    $("done").textContent =
        tasks.filter(task => task.done)
            .length.toLocaleString("fa-IR");

    $("remaining").textContent =
        tasks.filter(task => !task.done)
            .length.toLocaleString("fa-IR");
}

// نمایش وظایف
function renderTasks() {

    if (!can("view")) {

        taskList.innerHTML =
            '<p class="empty">شما اجازه مشاهده وظایف را ندارید.</p>';

        updateSummary();
        return;
    }

    const status = filterStatus.value;
    const type = filterType.value;
    const searchTerm = taskSearch.value.trim().toLowerCase();

    const filtered = tasks.filter(task => {

        const statusMatch =
            status === "all" ||
            (status === "done" && task.done) ||
            (status === "pending" && !task.done);

        const typeMatch =
            type === "all" || task.type === type;

        const searchMatch =
            (task.title || "").toLowerCase().includes(searchTerm) ||
            (task.person || "").toLowerCase().includes(searchTerm);

        return statusMatch && typeMatch && searchMatch;
    });

    taskList.innerHTML = "";

    if (filtered.length === 0) {

        taskList.innerHTML =
            '<p class="empty">وظیفه‌ای برای نمایش وجود ندارد.</p>';

        updateSummary();
        return;
    }

    filtered.forEach(task => {

        const overdue =
            !task.done && task.date && task.date < today();

        const card = document.createElement("div");

        card.className =
            "task-card" +
            (overdue ? " overdue" : "") +
            (task.done ? " completed" : "");

        const heading = document.createElement("div");
        heading.className = "task-heading";

        const title = document.createElement("h3");
        title.textContent = task.title;

        const statusText = document.createElement("span");

        statusText.textContent = task.done
            ? "انجام‌شده"
            : overdue ? "عقب‌افتاده" : "در انتظار";

        heading.append(title, statusText);

        const description = document.createElement("p");

        description.textContent =
            task.description || "بدون توضیحات";

        const details = document.createElement("p");

        details.textContent =
            `دوره: ${task.type} | اولویت: ${task.priority} | تاریخ: ${toPersianDate(task.date)} | مسئول: ${task.person || "تعیین نشده"}`;

        const actions = document.createElement("div");
        actions.className = "task-actions";

        if (can("update")) {

            const doneButton = document.createElement("button");

            doneButton.type = "button";
            doneButton.textContent = task.done
                ? "بازگرداندن"
                : "انجام شد";

            doneButton.addEventListener("click", async () => {

                doneButton.disabled = true;

                try {

                    const saved = await updateTask({
                        ...task,
                        done: !task.done
                    });

                    tasks = tasks.map(item =>
                        item.id === saved.id ? saved : item
                    );

                    renderTasks();

                } catch (error) {

                    doneButton.disabled = false;

                    showError(
                        error.message || "خطا در تغییر وضعیت وظیفه"
                    );
                }
            });

            actions.appendChild(doneButton);

            const editButton = document.createElement("button");

            editButton.type = "button";
            editButton.textContent = "ویرایش";

            editButton.addEventListener("click", () => {
                editTask(task.id);
            });

            actions.appendChild(editButton);
        }

        if (can("delete")) {

            const deleteButton = document.createElement("button");

            deleteButton.type = "button";
            deleteButton.textContent = "حذف";

            deleteButton.addEventListener("click", async () => {

                if (
                    !confirm("آیا از حذف این وظیفه مطمئن هستید؟")
                ) {
                    return;
                }

                deleteButton.disabled = true;

                try {

                    await removeTask(task.id);

                    tasks = tasks.filter(item =>
                        item.id !== task.id
                    );

                    renderTasks();

                } catch (error) {

                    deleteButton.disabled = false;

                    showError(
                        error.message || "خطا در حذف وظیفه"
                    );
                }
            });

            actions.appendChild(deleteButton);
        }

        card.append(
            heading,
            description,
            details,
            actions
        );

        taskList.appendChild(card);
    });

    updateSummary();
}

// ویرایش وظیفه
async function editTask(id) {

    if (!can("update")) {
        showError("اجازه ویرایش ندارید.");
        return;
    }

    const task = tasks.find(item => item.id === id);

    if (!task) return;

    const newTitle = prompt("عنوان وظیفه:", task.title);

    if (newTitle === null) return;

    if (!newTitle.trim()) {
        alert("عنوان وظیفه نمی‌تواند خالی باشد.");
        return;
    }

    const newDescription = prompt(
        "توضیحات وظیفه:",
        task.description || ""
    );

    if (newDescription === null) return;

    const newType = prompt(
        "نوع وظیفه: روزانه، هفتگی، ماهانه، یک‌بار",
        task.type
    );

    if (newType === null) return;

    if (
        !["روزانه", "هفتگی", "ماهانه", "یک‌بار"]
            .includes(newType.trim())
    ) {
        alert("نوع وظیفه معتبر نیست.");
        return;
    }

    const newPriority = prompt(
        "اولویت: عادی، مهم، فوری",
        task.priority
    );

    if (newPriority === null) return;

    if (
        !["عادی", "مهم", "فوری"]
            .includes(newPriority.trim())
    ) {
        alert("اولویت معتبر نیست.");
        return;
    }

    const newDate = prompt(
        "تاریخ میلادی YYYY-MM-DD:",
        task.date
    );

    if (newDate === null) return;

    const datePattern = /^\d{4}-\d{2}-\d{2}$/;

    if (!datePattern.test(newDate.trim())) {
        alert("فرمت تاریخ صحیح نیست.");
        return;
    }

    const parsedDate =
        new Date(newDate.trim() + "T00:00:00");

    if (
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== newDate.trim()
    ) {
        alert("تاریخ واردشده معتبر نیست.");
        return;
    }

    const newPerson = prompt(
        "مسئول انجام:",
        task.person || ""
    );

    if (newPerson === null) return;

    const updated = {
        ...task,
        title: newTitle.trim(),
        description: newDescription.trim(),
        type: newType.trim(),
        priority: newPriority.trim(),
        date: newDate.trim(),
        person: newPerson.trim()
    };

    try {

        const saved = await updateTask(updated);

        tasks = tasks.map(item =>
            item.id === saved.id ? saved : item
        );

        renderTasks();

        alert("وظیفه با موفقیت ویرایش شد.");

    } catch (error) {

        showError(
            error.message || "خطا در ویرایش وظیفه"
        );
    }
}

// ثبت وظیفه
form.addEventListener("submit", async event => {

    event.preventDefault();

    if (!can("create")) {
        showError("شما اجازه ثبت وظیفه ندارید.");
        return;
    }

    const title = titleInput.value.trim();

    if (!title) {
        alert("لطفاً عنوان وظیفه را وارد کنید.");
        return;
    }

    const task = {
        title,
        description: descriptionInput.value.trim(),
        type: typeInput.value,
        priority: priorityInput.value,
        date: dateInput.value,
        person: personInput.value.trim()
    };

    const submitButton =
        form.querySelector('button[type="submit"]');

    submitButton.disabled = true;

    try {

        const saved = await createTask(task);

        tasks.unshift(saved);

        form.reset();
        dateInput.value = today();

        renderTasks();

        alert("وظیفه با موفقیت ثبت شد.");

    } catch (error) {

        showError(
            error.message || "خطا در ثبت وظیفه"
        );

    } finally {

        submitButton.disabled = false;
    }
});

// فیلترها
filterStatus.addEventListener("change", renderTasks);
filterType.addEventListener("change", renderTasks);
taskSearch.addEventListener("input", renderTasks);

// شروع برنامه
async function initializeTasks() {

    try {

        dateInput.value = today();

        await resolveUserRole();

        await loadPermissions();

        if (!can("view")) {

            formSection.style.display = "none";

            renderTasks();

            showError(
                "مدیر هنوز اجازه مشاهده وظایف را برای شما فعال نکرده است."
            );

            return;
        }

        // فقط مدیر اطلاعات قبلی را منتقل و وظایف پیش‌فرض را اضافه می‌کند
        if (isManager) {

            await migrateOldTasks();

            await addDefaultTasks();
        }

        // کنترل فرم ثبت وظیفه
        if (!can("create")) {
            formSection.style.display = "none";
        }

        await loadTasks();

    } catch (error) {

        console.error("Tasks initialization error:", error);

        taskList.innerHTML =
            '<p class="empty">بارگذاری وظایف با خطا مواجه شد.</p>';

        showError(
            error.message || "خطا در بارگذاری صفحه وظایف"
        );
    }
}

initializeTasks();
