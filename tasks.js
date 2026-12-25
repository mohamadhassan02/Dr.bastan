
const STORAGE_KEY = "pharmacy_tasks_v1";

const today = () => {
    const d = new Date();
    const offset = d.getTimezoneOffset();
    return new Date(d.getTime() - offset * 60000)
        .toISOString().slice(0, 10);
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

let tasks = [];

try {
    const saved = localStorage.getItem(STORAGE_KEY);
    tasks = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(tasks)) tasks = [];
} catch {
    tasks = [];
}

function saveTasks() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

if (!localStorage.getItem(STORAGE_KEY)) {
    tasks = defaultTasks.map((item, index) => ({
        id: Date.now() + index,
        title: item[0],
        description: "وظیفه پیش‌فرض مدیریت داروخانه",
        type: item[1],
        priority: "عادی",
        date: today(),
        person: "",
        done: false
    }));
    saveTasks();
}

const form = document.getElementById("taskForm");
const titleInput = document.getElementById("taskTitle");
const descriptionInput = document.getElementById("taskDescription");
const typeInput = document.getElementById("taskType");
const priorityInput = document.getElementById("taskPriority");
const dateInput = document.getElementById("taskDate");
const personInput = document.getElementById("taskPerson");
const taskList = document.getElementById("taskList");
const filterStatus = document.getElementById("filterStatus");
const filterType = document.getElementById("filterType");
const taskSearch = document.getElementById("taskSearch");

dateInput.value = today();

function toPersianDate(date) {
    if (!date) return "بدون تاریخ";

    const parts = date.split("-").map(Number);

    return new Intl.DateTimeFormat("fa-IR", {
        dateStyle: "medium",
        calendar: "persian"
    }).format(new Date(parts[0], parts[1] - 1, parts[2]));
}

function updateSummary() {
    document.getElementById("total").textContent =
        tasks.length.toLocaleString("fa-IR");

    document.getElementById("done").textContent =
        tasks.filter(task => task.done).length.toLocaleString("fa-IR");

    document.getElementById("remaining").textContent =
        tasks.filter(task => !task.done).length.toLocaleString("fa-IR");
}

function renderTasks() {
    const status = filterStatus.value;
    const type = filterType.value;

    const filtered = tasks.filter(task => {
        const statusMatch =
            status === "all" ||
            (status === "done" && task.done) ||
            (status === "pending" && !task.done);

        const typeMatch =
            type === "all" || task.type === type;

        return statusMatch && typeMatch;
    });

    taskList.innerHTML = "";

    if (filtered.length === 0) {
        taskList.innerHTML =
            '<p class="empty">وظیفه‌ای برای نمایش وجود ندارد.</p>';
        updateSummary();
        return;
    }

    filtered.forEach(task => {
        const overdue = !task.done && task.date < today();

        const card = document.createElement("div");
        card.className = "task-card" +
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

        const doneButton = document.createElement("button");
        doneButton.type = "button";
        doneButton.textContent = task.done
            ? "بازگرداندن"
            : "انجام شد";

        doneButton.addEventListener("click", () => {
            task.done = !task.done;
            saveTasks();
            renderTasks();
        });

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "ویرایش";

        editButton.addEventListener("click", () => {
            editTask(task.id);
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "حذف";

        deleteButton.addEventListener("click", () => {
            if (confirm("آیا از حذف این وظیفه مطمئن هستید؟")) {
                tasks = tasks.filter(item => item.id !== task.id);
                saveTasks();
                renderTasks();
            }
        });

        actions.append(doneButton, editButton, deleteButton);

        card.append(heading, description, details, actions);

        taskList.appendChild(card);
    });

    updateSummary();
}

function editTask(id) {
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

    if (!["روزانه", "هفتگی", "ماهانه", "یک‌بار"].includes(newType.trim())) {
        alert("نوع وظیفه معتبر نیست.");
        return;
    }

    const newPriority = prompt(
        "اولویت: عادی، مهم، فوری",
        task.priority
    );
    if (newPriority === null) return;

    if (!["عادی", "مهم", "فوری"].includes(newPriority.trim())) {
        alert("اولویت معتبر نیست.");
        return;
    }

    const newDate = prompt(
        "تاریخ انجام با فرمت میلادی YYYY-MM-DD:",
        task.date
    );
    if (newDate === null) return;

    const datePattern = /^\d{4}-\d{2}-\d{2}$/;

    if (!datePattern.test(newDate.trim())) {
        alert("فرمت تاریخ صحیح نیست.");
        return;
    }

    const parsedDate = new Date(newDate.trim() + "T00:00:00");

    if (Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== newDate.trim()) {
        alert("تاریخ واردشده معتبر نیست.");
        return;
    }

    const newPerson = prompt(
        "مسئول انجام:",
        task.person || ""
    );
    if (newPerson === null) return;

    task.title = newTitle.trim();
    task.description = newDescription.trim();
    task.type = newType.trim();
    task.priority = newPriority.trim();
    task.date = newDate.trim();
    task.person = newPerson.trim();

    saveTasks();
    renderTasks();

    alert("وظیفه با موفقیت ویرایش شد.");
}

form.addEventListener("submit", event => {
    event.preventDefault();

    const title = titleInput.value.trim();

    if (!title) {
        alert("لطفاً عنوان وظیفه را وارد کنید.");
        return;
    }

    tasks.unshift({
        id: Date.now(),
        title,
        description: descriptionInput.value.trim(),
        type: typeInput.value,
        priority: priorityInput.value,
        date: dateInput.value,
        person: personInput.value.trim(),
        done: false
    });

    saveTasks();
    form.reset();
    dateInput.value = today();

    renderTasks();
});

filterStatus.addEventListener("change", renderTasks);
filterType.addEventListener("change", renderTasks);
function addDefaultTasks() {
    const existingTitles = tasks.map(task => task.title);

    const newTasks = defaultTasks
        .filter(item => !existingTitles.includes(item[0]))
        .map((item, index) => ({
            id: Date.now() + index,
            title: item[0],
            description: "وظیفه پیش‌فرض مدیریت داروخانه",
            type: item[1],
            priority: "عادی",
            date: today(),
            person: "",
            done: false
        }));

    tasks.push(...newTasks);

    saveTasks();
    renderTasks();

    alert(newTasks.length
        ? "وظایف پیش‌فرض اضافه شدند."
        : "تمام وظایف پیش‌فرض از قبل وجود دارند.");
}

addDefaultTasks();

renderTasks();
