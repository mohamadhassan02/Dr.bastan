
const EMPLOYEE_KEY = "pharmacy_employees_v1";
const PHARMACY_ID = 1;

let employees = [];
let permissionsByEmployee = {};

const MODULES = [
    { key: "tasks", label: "وظایف" },
    { key: "orders", label: "سفارشات دارو" },
    { key: "expiry", label: "انقضای داروها" },
    { key: "notes", label: "یادداشت‌ها" }
];

const ACTIONS = [
    { key: "can_view", label: "مشاهده" },
    { key: "can_create", label: "ثبت" },
    { key: "can_update", label: "ویرایش" },
    { key: "can_delete", label: "حذف" }
];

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

function getEmployeePermissions(employeeId) {
    return permissionsByEmployee[employeeId] || [];
}

function getPermission(employeeId, module, action) {
    const rows = getEmployeePermissions(employeeId);

    const row = rows.find(item => item.module === module);

    return row ? row[action] === true : false;
}

function createPermissionPanel(employee) {
    const panel = document.createElement("div");
    panel.className = "employee-permissions";
    panel.style.cssText = `
        display:none;
        margin-top:15px;
        padding:15px;
        border:1px solid #ddd;
        border-radius:12px;
        background:#f8fafc;
    `;

    const title = document.createElement("h3");
    title.textContent = "مدیریت دسترسی " + employee.name;
    panel.appendChild(title);

    const description = document.createElement("p");
    description.textContent =
        "مجوزهای موردنظر این کارمند را انتخاب کنید.";
    panel.appendChild(description);

    const table = document.createElement("div");
    table.style.cssText = `
        display:grid;
        grid-template-columns:repeat(auto-fit,minmax(130px,1fr));
        gap:10px;
    `;

    MODULES.forEach(module => {
        const moduleBox = document.createElement("div");
        moduleBox.style.cssText = `
            background:white;
            padding:10px;
            border:1px solid #e2e8f0;
            border-radius:10px;
        `;

        const heading = document.createElement("strong");
        heading.textContent = module.label;
        moduleBox.appendChild(heading);

        ACTIONS.forEach(action => {
            const label = document.createElement("label");
            label.style.cssText = `
                display:flex;
                align-items:center;
                gap:7px;
                margin-top:9px;
                font-size:14px;
                cursor:pointer;
            `;

            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.dataset.module = module.key;
            checkbox.dataset.action = action.key;

            checkbox.checked = getPermission(
                employee.id,
                module.key,
                action.key
            );

            label.append(checkbox, document.createTextNode(action.label));
            moduleBox.appendChild(label);
        });

        table.appendChild(moduleBox);
    });

    panel.appendChild(table);

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.textContent = "ذخیره دسترسی‌ها";
    saveButton.style.marginTop = "15px";

    saveButton.onclick = () =>
        saveEmployeePermissions(employee, panel, saveButton);

    panel.appendChild(saveButton);

    return panel;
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

        const permissionButton = document.createElement("button");
        permissionButton.type = "button";
        permissionButton.textContent = "مدیریت دسترسی";

        const permissionPanel = createPermissionPanel(employee);

        permissionButton.onclick = () => {
            const isOpen = permissionPanel.style.display !== "none";

            permissionPanel.style.display =
                isOpen ? "none" : "block";

            permissionButton.textContent =
                isOpen ? "مدیریت دسترسی" : "بستن دسترسی‌ها";
        };

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "حذف";
        deleteButton.onclick = () => deleteEmployee(employee);

        actions.append(
            editButton,
            permissionButton,
            deleteButton
        );

        card.append(
            heading,
            details,
            actions,
            permissionPanel
        );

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
        .eq("pharmacy_id", PHARMACY_ID)
        .order("id", { ascending: false });

    if (error) {
        console.error(error);
        alert("دریافت فهرست کارکنان ناموفق بود.");
        return;
    }

    employees = data || [];

    const { data: permissionData, error: permissionError } =
        await db
            .from("pharmacy_employee_permissions")
            .select("*")
            .eq("pharmacy_id", PHARMACY_ID);

    if (permissionError) {
        console.error("خطا در دریافت دسترسی‌ها:", permissionError);

        alert(
            "فهرست کارکنان دریافت شد، اما دریافت دسترسی‌ها ناموفق بود. " +
            "دسترسی‌های دیتابیس را بررسی کنید."
        );

        permissionsByEmployee = {};
    } else {
        permissionsByEmployee = {};

        (permissionData || []).forEach(permission => {
            if (!permissionsByEmployee[permission.employee_id]) {
                permissionsByEmployee[permission.employee_id] = [];
            }

            permissionsByEmployee[permission.employee_id].push(permission);
        });
    }

    renderEmployees();
}

async function createEmployee(event) {
    event.preventDefault();

    const name = nameInput.value.trim();

    if (!name) {
        alert("نام کارمند را وارد کنید.");
        return;
    }

    const username = prompt("نام کاربری کارمند:");
    if (username === null) return;

    const normalizedUsername = username.trim().toLowerCase();

    if (!/^[a-z0-9._-]{3,30}$/.test(normalizedUsername)) {
        alert("نام کاربری باید ۳ تا ۳۰ کاراکتر انگلیسی، عدد یا نقطه باشد.");
        return;
    }

    const password = prompt("رمز عبور کارمند:");
    if (password === null) return;

    if (password.length < 6) {
        alert("رمز عبور باید حداقل ۶ کاراکتر باشد.");
        return;
    }

    const { data: sessionData, error: sessionError } =
        await db.auth.getSession();

    if (sessionError || !sessionData.session) {
        alert("ابتدا وارد حساب مدیر شوید.");
        return;
    }

    try {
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
                    pharmacy_id: PHARMACY_ID,
                    name,
                    username: normalizedUsername,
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

        alert(
            "حساب کارمند ساخته شد.\nنام کاربری: " +
            normalizedUsername
        );

        form.reset();
        await loadEmployees();

    } catch (error) {
        console.error(error);
        alert("ارتباط با سرور برقرار نشد.");
    }
}

async function editEmployee(employee) {
    const name = prompt("نام کارمند:", employee.name);
    if (name === null) return;

    const role = prompt("سمت:", employee.role);
    if (role === null) return;

    const shift = prompt("شیفت:", employee.shift);
    if (shift === null) return;

    const phone = prompt(
        "شماره تماس:",
        employee.phone || ""
    );
    if (phone === null) return;

    const { error } = await db
        .from("pharmacy_employees")
        .update({
            name: name.trim(),
            role: role.trim(),
            shift: shift.trim(),
            phone: phone.trim()
        })
        .eq("id", employee.id)
        .eq("pharmacy_id", PHARMACY_ID);

    if (error) {
        console.error(error);
        alert("ویرایش انجام نشد.");
        return;
    }

    alert("اطلاعات ویرایش شد.");
    await loadEmployees();
}

async function deleteEmployee(employee) {
    if (!confirm("آیا از حذف این کارمند مطمئن هستید؟")) {
        return;
    }

    const { error } = await db
        .from("pharmacy_employees")
        .delete()
        .eq("id", employee.id)
        .eq("pharmacy_id", PHARMACY_ID);

    if (error) {
        console.error(error);
        alert("حذف کارمند انجام نشد.");
        return;
    }

    alert("رکورد کارمند حذف شد.");
    await loadEmployees();
}

async function saveEmployeePermissions(employee, panel, button) {
    button.disabled = true;
    button.textContent = "در حال ذخیره...";

    try {
        const { data: sessionData, error: sessionError } =
            await db.auth.getSession();

        if (sessionError || !sessionData.session) {
            throw new Error("نشست کاربری معتبر نیست. دوباره وارد شوید.");
        }

        const existingRows = getEmployeePermissions(employee.id);

        for (const module of MODULES) {
            const row = {
                pharmacy_id: PHARMACY_ID,
                employee_id: employee.id,
                module: module.key
            };

            ACTIONS.forEach(action => {
                const checkbox = panel.querySelector(
                    `input[data-module="${module.key}"][data-action="${action.key}"]`
                );

                row[action.key] = checkbox ? checkbox.checked : false;
            });

            const existing = existingRows.find(
                item => item.module === module.key
            );

            let result;

            if (existing) {
                result = await db
                    .from("pharmacy_employee_permissions")
                    .update({
                        can_view: row.can_view,
                        can_create: row.can_create,
                        can_update: row.can_update,
                        can_delete: row.can_delete
                    })
                    .eq("id", existing.id)
                    .eq("pharmacy_id", PHARMACY_ID)
                    .eq("employee_id", employee.id);
            } else {
                result = await db
                    .from("pharmacy_employee_permissions")
                    .insert(row);
            }

            if (result.error) {
                throw result.error;
            }
        }

        alert("دسترسی‌های " + employee.name + " ذخیره شد.");
        await loadEmployees();

    } catch (error) {
        console.error("خطا در ذخیره دسترسی‌ها:", error);

        alert(
            "ذخیره دسترسی‌ها ناموفق بود.\n" +
            (error.message || "خطای نامشخص") +
            "\n\nسیاست‌های RLS جدول pharmacy_employee_permissions را بررسی کنید."
        );

    } finally {
        button.disabled = false;
        button.textContent = "ذخیره دسترسی‌ها";
    }
}

form.addEventListener("submit", createEmployee);
searchInput.addEventListener("input", renderEmployees);

loadEmployees();
