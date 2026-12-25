
const EMPLOYEE_KEY = "pharmacy_employees_v1";

let employees = [];

const form = document.getElementById("employeeForm");
const nameInput = document.getElementById("employeeName");
const roleInput = document.getElementById("employeeRole");
const shiftInput = document.getElementById("employeeShift");
const phoneInput = document.getElementById("employeePhone");
const searchInput = document.getElementById("employeeSearch");
const employeeList = document.getElementById("employeeList");
const employeeTotal = document.getElementById("employeeTotal");

const config = window.ARIANET_CONFIG;

if (!config?.url || !config?.anonKey || !window.supabase) {
    alert("تنظیمات اتصال آریانت کامل نیست.");
    throw new Error("Arianet configuration missing");
}

const db = window.supabase.createClient(
    config.url,
    config.anonKey
);

function normalizeText(value) {
    return String(value || "")
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک");
}

function saveEmployees() {
    localStorage.setItem(EMPLOYEE_KEY, JSON.stringify(employees));
}

function renderEmployees() {
    const term = normalizeText(searchInput.value.trim());

    const filtered = employees.filter(employee =>
        normalizeText(employee.name).includes(term) ||
        normalizeText(employee.role).includes(term) ||
        normalizeText(employee.phone).includes(term) ||
        normalizeText(employee.username).includes(term)
    );

    employeeTotal.textContent =
        employees.length.toLocaleString("fa-IR");

    employeeList.innerHTML = "";

    if (!filtered.length) {
        employeeList.textContent =
            "کارمندی برای نمایش وجود ندارد.";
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
        role.textContent = employee.role || "سایر";

        heading.append(title, role);

        const details = document.createElement("p");
        details.textContent =
            "نام کاربری: " + (employee.username || "ثبت نشده") +
            " | شیفت: " + (employee.shift || "چرخشی") +
            " | تماس: " + (employee.phone || "ثبت نشده");

        const actions = document.createElement("div");
        actions.className = "task-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "ویرایش";
        editButton.onclick = () => editEmployee(employee);

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "حذف";
        deleteButton.onclick = () => deleteEmployee(employee);

        actions.append(editButton, deleteButton);
        card.append(heading, details, actions);
        employeeList.appendChild(card);
    });
}

async function loadEmployees() {
    const { data: sessionData, error: sessionError } =
        await db.auth.getSession();

    if (sessionError || !sessionData.session) {
        alert("ابتدا باید وارد حساب مدیر شوید.");
        return;
    }

    const { data, error } = await db
        .from("pharmacy_employees")
        .select("*")
        .order("id", { ascending: false });

    if (error) {
        console.error(error);
        alert("دریافت فهرست کارکنان ناموفق بود.");
        return;
    }

    employees = data || [];
    renderEmployees();
}

async function createEmployee(event) {
    event.preventDefault();

    const name = nameInput.value.trim();
    const username = prompt("نام کاربری کارمند را وارد کنید:");
    if (username === null) return;

    const password = prompt("رمز عبور کارمند را وارد کنید:");
    if (password === null) return;

    if (!name || !username.trim() || password.length < 6) {
        alert("نام، نام کاربری و رمز حداقل ۶ کاراکتری لازم است.");
        return;
    }

    const { data: sessionData } = await db.auth.getSession();

    if (!sessionData.session) {
        alert("ابتدا وارد حساب مدیر شوید.");
        return;
    }

    const response = await fetch(
        config.url + "/functions/v1/create-employee-account",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "apikey": config.anonKey,
                "Authorization":
                    "Bearer " + sessionData.session.access_token
            },
            body: JSON.stringify({
                name,
                username: username.trim().toLowerCase(),
                password,
                role: roleInput.value,
                shift: shiftInput.value,
                phone: phoneInput.value.trim()
            })
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        console.error(result);
        alert(result.error || "ساخت حساب کارمند ناموفق بود.");
        return;
    }

    alert("حساب کارمند با موفقیت ساخته شد.");

    form.reset();
    await loadEmployees();
}

async function editEmployee(employee) {
    const name = prompt("نام کارمند:", employee.name);
    if (name === null) return;

    const role = prompt("سمت:", employee.role);
    if (role === null) return;

    const shift = prompt("شیفت:", employee.shift);
    if (shift === null) return;

    const phone = prompt("شماره تماس:", employee.phone || "");
    if (phone === null) return;

    const { error } = await db
        .from("pharmacy_employees")
        .update({
            name: name.trim(),
            role: role.trim(),
            shift: shift.trim(),
            phone: phone.trim()
        })
        .eq("id", employee.id);

    if (error) {
        console.error(error);
        alert("ویرایش انجام نشد.");
        return;
    }

    await loadEmployees();
}

async function deleteEmployee(employee) {
    if (!confirm("آیا از حذف این کارمند مطمئن هستید؟")) return;

    // حذف فقط رکورد کارمند؛ حساب Auth حذف نمی‌شود.
    const { error } = await db
        .from("pharmacy_employees")
        .delete()
        .eq("id", employee.id);

    if (error) {
        console.error(error);
        alert("حذف کارمند انجام نشد.");
        return;
    }

    await loadEmployees();
}

form.addEventListener("submit", createEmployee);
searchInput.addEventListener("input", renderEmployees);

loadEmployees();
