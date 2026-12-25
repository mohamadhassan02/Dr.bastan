const EMPLOYEE_KEY = "pharmacy_employees_v1";

let employees = [];

try {
    const saved = localStorage.getItem(EMPLOYEE_KEY);
    employees = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(employees)) employees = [];
} catch {
    employees = [];
}

const form = document.getElementById("employeeForm");
const nameInput = document.getElementById("employeeName");
const roleInput = document.getElementById("employeeRole");
const shiftInput = document.getElementById("employeeShift");
const phoneInput = document.getElementById("employeePhone");
const searchInput = document.getElementById("employeeSearch");
const employeeList = document.getElementById("employeeList");
const employeeTotal = document.getElementById("employeeTotal");

function saveEmployees() {
    localStorage.setItem(EMPLOYEE_KEY, JSON.stringify(employees));
}

function normalizeText(value) {
    return String(value || "")
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک");
}

function renderEmployees() {
    const searchTerm = normalizeText(searchInput.value.trim());

    const filtered = employees.filter(employee =>
        normalizeText(employee.name).includes(searchTerm) ||
        normalizeText(employee.role).includes(searchTerm) ||
        normalizeText(employee.phone).includes(searchTerm)
    );

    employeeTotal.textContent = employees.length.toLocaleString("fa-IR");
    employeeList.innerHTML = "";

    if (filtered.length === 0) {
        employeeList.innerHTML =
            '<p class="empty">کارمندی برای نمایش وجود ندارد.</p>';
        return;
    }

    filtered.forEach(employee => {
        const card = document.createElement("div");
        card.className = "task-card";

        const heading = document.createElement("div");
        heading.className = "task-heading";

        const title = document.createElement("h3");
        title.textContent = employee.name;

        const role = document.createElement("span");
        role.textContent = employee.role;

        heading.append(title, role);

        const details = document.createElement("p");
        details.textContent =
            "شیفت: " + employee.shift +
            " | شماره تماس: " + (employee.phone || "ثبت نشده");

        const actions = document.createElement("div");
        actions.className = "task-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "ویرایش";

        editButton.addEventListener("click", () => {
            editEmployee(employee.id);
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "حذف";

        deleteButton.addEventListener("click", () => {
            if (confirm("آیا از حذف این کارمند مطمئن هستید؟")) {
                employees = employees.filter(
                    item => item.id !== employee.id
                );
                saveEmployees();
                renderEmployees();
            }
        });

        actions.append(editButton, deleteButton);
        card.append(heading, details, actions);
        employeeList.appendChild(card);
    });
}

function editEmployee(id) {
    const employee = employees.find(item => item.id === id);
    if (!employee) return;

    const newName = prompt("نام و نام خانوادگی:", employee.name);
    if (newName === null) return;

    if (!newName.trim()) {
        alert("نام کارمند نمی‌تواند خالی باشد.");
        return;
    }

    const newRole = prompt(
        "سمت کارمند:",
        employee.role
    );
    if (newRole === null) return;

    const newShift = prompt(
        "شیفت کاری (صبح، عصر، شب، چرخشی):",
        employee.shift
    );
    if (newShift === null) return;

    if (!["صبح", "عصر", "شب", "چرخشی"].includes(newShift.trim())) {
        alert("شیفت واردشده معتبر نیست.");
        return;
    }

    const newPhone = prompt(
        "شماره تماس:",
        employee.phone
    );
    if (newPhone === null) return;

    employee.name = newName.trim();
    employee.role = newRole.trim() || "سایر";
    employee.shift = newShift.trim();
    employee.phone = newPhone.trim();

    saveEmployees();
    renderEmployees();

    alert("اطلاعات کارمند ویرایش شد.");
}

form.addEventListener("submit", event => {
    event.preventDefault();

    const name = nameInput.value.trim();

    if (!name) {
        alert("نام کارمند را وارد کن.");
        return;
    }

    employees.unshift({
        id: Date.now(),
        name,
        role: roleInput.value,
        shift: shiftInput.value,
        phone: phoneInput.value.trim()
    });

    saveEmployees();
    form.reset();
    renderEmployees();
});

searchInput.addEventListener("input", renderEmployees);

renderEmployees();
