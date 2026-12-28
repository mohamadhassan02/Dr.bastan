
const EXPIRY_KEY = "pharmacy_expiry_v1";
const PHARMACY_ID = 1;

let medicines = [];
let currentUser = null;
let pharmacyId = PHARMACY_ID;
let employeeId = null;
let userRole = null;
let permissions = {
    can_view: false,
    can_create: false,
    can_update: false,
    can_delete: false
};

let client = null;

const form = document.getElementById("expiryForm");
const nameInput = document.getElementById("medicineName");
const dateInput = document.getElementById("medicineExpiry");
const warningInput = document.getElementById("warningDays");
const searchInput = document.getElementById("expirySearch");
const expiryList = document.getElementById("expiryList");

const totalElement = document.getElementById("expiryTotal");
const warningElement = document.getElementById("expiryWarning");
const expiredElement = document.getElementById("expiryExpired");

function showMessage(message) {
    alert(message);
}

function normalizeText(value) {
    return String(value || "")
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک");
}

function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const parts = value.split("-").map(Number);
    const date = new Date(
        parts[0],
        parts[1] - 1,
        parts[2]
    );

    return (
        date.getFullYear() === parts[0] &&
        date.getMonth() === parts[1] - 1 &&
        date.getDate() === parts[2]
    );
}

function getDaysLeft(dateString) {
    if (!isValidDate(dateString)) return 0;

    const parts = dateString.split("-").map(Number);

    const expiryDate = Date.UTC(
        parts[0],
        parts[1] - 1,
        parts[2]
    );

    const now = new Date();

    const today = Date.UTC(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
    );

    return Math.round(
        (expiryDate - today) / 86400000
    );
}

function toPersianDate(dateString) {
    if (!isValidDate(dateString)) return dateString;

    const parts = dateString.split("-").map(Number);

    return new Intl.DateTimeFormat("fa-IR", {
        dateStyle: "medium",
        calendar: "persian"
    }).format(
        new Date(parts[0], parts[1] - 1, parts[2])
    );
}

function setFormAccess() {
    const allowed = permissions.can_create;

    Array.from(form.elements).forEach(element => {
        element.disabled = !allowed;
    });

    const submitButton = form.querySelector(
        'button[type="submit"]'
    );

    if (submitButton) {
        submitButton.textContent = allowed
            ? "ثبت دارو"
            : "اجازه ثبت دارو ندارید";
    }
}

function showLoading(message = "در حال دریافت اطلاعات...") {
    expiryList.textContent = "";

    const paragraph = document.createElement("p");
    paragraph.className = "empty";
    paragraph.textContent = message;

    expiryList.appendChild(paragraph);
}

function showNoAccess() {
    expiryList.textContent = "";

    const paragraph = document.createElement("p");
    paragraph.className = "empty";
    paragraph.textContent =
        "شما اجازه مشاهده اطلاعات انقضای داروها را ندارید.";

    expiryList.appendChild(paragraph);

    form.style.display = "none";
}

async function initializeExpiry() {
    try {
        if (!window.supabase || !window.ARIANET_CONFIG) {
            throw new Error(
                "کتابخانه یا تنظیمات آریانِت بارگذاری نشده است."
            );
        }

        const config = window.ARIANET_CONFIG;

        if (!config.url || !config.anonKey) {
            throw new Error(
                "آدرس یا کلید عمومی آریانِت تنظیم نشده است."
            );
        }

        client = window.supabase.createClient(
            config.url,
            config.anonKey
        );

        const {
            data: sessionData,
            error: sessionError
        } = await client.auth.getSession();

        if (sessionError) throw sessionError;

        currentUser = sessionData.session?.user;

        if (!currentUser) {
            showMessage("ابتدا وارد حساب کاربری خود شوید.");
            window.location.href = "index.html";
            return;
        }

        await resolveUserAccess();

        if (!permissions.can_view) {
            showNoAccess();
            return;
        }

        setFormAccess();
        await loadMedicines();

    } catch (error) {
        console.error("Expiry initialization error:", error);

        showLoading(
            "خطا در اتصال: " +
            (error.message || "خطای نامشخص")
        );
    }
}

async function resolveUserAccess() {
    // بررسی عضویت مدیر داروخانه
    const {
        data: managerMembership,
        error: managerError
    } = await client
        .from("pharmacy_members")
        .select("pharmacy_id, role")
        .eq("user_id", currentUser.id)
        .eq("role", "manager")
        .maybeSingle();

    if (managerError) throw managerError;

    if (managerMembership) {
        userRole = "manager";
        pharmacyId = managerMembership.pharmacy_id;

        permissions = {
            can_view: true,
            can_create: true,
            can_update: true,
            can_delete: true
        };

        return;
    }

    // بررسی حساب کارمند
    const {
        data: employee,
        error: employeeError
    } = await client
        .from("pharmacy_employees")
        .select("id, pharmacy_id, is_active")
        .eq("auth_user_id", currentUser.id)
        .maybeSingle();

    if (employeeError) throw employeeError;

    if (!employee || employee.is_active === false) {
        throw new Error(
            "پروفایل فعال کارمندی برای این حساب پیدا نشد."
        );
    }

    employeeId = employee.id;
    pharmacyId = employee.pharmacy_id;
    userRole = "employee";

    const {
        data: permission,
        error: permissionError
    } = await client
        .from("pharmacy_employee_permissions")
        .select(
            "can_view, can_create, can_update, can_delete"
        )
        .eq("pharmacy_id", pharmacyId)
        .eq("employee_id", employeeId)
        .eq("module", "expiry")
        .maybeSingle();

    if (permissionError) throw permissionError;

    permissions = permission || {
        can_view: false,
        can_create: false,
        can_update: false,
        can_delete: false
    };
}

async function loadMedicines() {
    showLoading();

    const {
        data,
        error
    } = await client
        .from("pharmacy_expiry")
        .select(
            "id, pharmacy_id, name, expiry_date, warning_days, created_at"
        )
        .eq("pharmacy_id", pharmacyId)
        .order("expiry_date", { ascending: true });

    if (error) {
        console.error("Load medicines error:", error);
        showLoading("خطا در دریافت اطلاعات داروها: " + error.message);
        return;
    }

    medicines = (data || []).map(item => ({
        id: item.id,
        name: item.name,
        expiry: item.expiry_date,
        warningDays: item.warning_days
    }));

    renderMedicines();
}

function renderMedicines() {
    if (!permissions.can_view) return;

    const searchTerm = normalizeText(
        searchInput.value.trim()
    );

    const filtered = medicines.filter(medicine =>
        normalizeText(medicine.name).includes(searchTerm)
    );

    let warningCount = 0;
    let expiredCount = 0;

    medicines.forEach(medicine => {
        const days = getDaysLeft(medicine.expiry);

        if (days < 0) {
            expiredCount++;
        } else if (days <= Number(medicine.warningDays)) {
            warningCount++;
        }
    });

    totalElement.textContent =
        medicines.length.toLocaleString("fa-IR");

    warningElement.textContent =
        warningCount.toLocaleString("fa-IR");

    expiredElement.textContent =
        expiredCount.toLocaleString("fa-IR");

    expiryList.textContent = "";

    if (filtered.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty";
        empty.textContent =
            "دارویی برای نمایش وجود ندارد.";

        expiryList.appendChild(empty);
        return;
    }

    filtered.forEach(medicine => {
        const days = getDaysLeft(medicine.expiry);

        const card = document.createElement("div");
        card.className = "task-card";

        if (days < 0) {
            card.classList.add("overdue");
        }

        const heading = document.createElement("div");
        heading.className = "task-heading";

        const title = document.createElement("h3");
        title.textContent = medicine.name;

        const status = document.createElement("span");

        if (days < 0) {
            status.textContent = "منقضی شده";
        } else if (days === 0) {
            status.textContent = "امروز منقضی می‌شود";
        } else if (days <= Number(medicine.warningDays)) {
            status.textContent = "نزدیک به انقضا";
        } else {
            status.textContent = "دارای اعتبار";
        }

        heading.append(title, status);

        const details = document.createElement("p");

        let remainingText;

        if (days < 0) {
            remainingText = "تاریخ انقضا گذشته است.";
        } else if (days === 0) {
            remainingText = "امروز آخرین روز اعتبار است.";
        } else {
            remainingText =
                "روزهای باقی‌مانده: " +
                days.toLocaleString("fa-IR");
        }

        details.textContent =
            "تاریخ انقضا: " +
            toPersianDate(medicine.expiry) +
            " | " +
            remainingText +
            " | هشدار: " +
            medicine.warningDays +
            " روز قبل";

        const actions = document.createElement("div");
        actions.className = "task-actions";

        if (permissions.can_update) {
            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.textContent = "ویرایش";

            editButton.addEventListener("click", () => {
                editMedicine(medicine.id);
            });

            actions.appendChild(editButton);
        }

        if (permissions.can_delete) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.textContent = "حذف";

            deleteButton.addEventListener("click", () => {
                deleteMedicine(medicine.id);
            });

            actions.appendChild(deleteButton);
        }

        card.append(heading, details);

        if (actions.children.length > 0) {
            card.appendChild(actions);
        }

        expiryList.appendChild(card);
    });
}

async function editMedicine(id) {
    if (!permissions.can_update) {
        showMessage("شما اجازه ویرایش ندارید.");
        return;
    }

    const medicine = medicines.find(item => item.id === id);
    if (!medicine) return;

    const newName = prompt("نام دارو:", medicine.name);
    if (newName === null) return;

    if (!newName.trim()) {
        showMessage("نام دارو نمی‌تواند خالی باشد.");
        return;
    }

    const newDate = prompt(
        "تاریخ انقضا با فرمت میلادی YYYY-MM-DD:",
        medicine.expiry
    );

    if (newDate === null) return;

    if (!isValidDate(newDate.trim())) {
        showMessage("تاریخ واردشده معتبر نیست.");
        return;
    }

    const newWarning = prompt(
        "هشدار چند روز قبل؟ (۳۰، ۶۰، ۹۰ یا ۱۸۰)",
        medicine.warningDays
    );

    if (newWarning === null) return;

    const warningDays = Number(newWarning);

    if (![30, 60, 90, 180].includes(warningDays)) {
        showMessage("تعداد روز هشدار معتبر نیست.");
        return;
    }

    const {
        error
    } = await client
        .from("pharmacy_expiry")
        .update({
            name: newName.trim(),
            expiry_date: newDate.trim(),
            warning_days: warningDays
        })
        .eq("id", id)
        .eq("pharmacy_id", pharmacyId);

    if (error) {
        console.error("Update medicine error:", error);
        showMessage("خطا در ویرایش دارو: " + error.message);
        return;
    }

    showMessage("اطلاعات دارو ویرایش شد.");
    await loadMedicines();
}

async function deleteMedicine(id) {
    if (!permissions.can_delete) {
        showMessage("شما اجازه حذف ندارید.");
        return;
    }

    if (!confirm("آیا از حذف این دارو مطمئن هستید؟")) {
        return;
    }

    const {
        error
    } = await client
        .from("pharmacy_expiry")
        .delete()
        .eq("id", id)
        .eq("pharmacy_id", pharmacyId);

    if (error) {
        console.error("Delete medicine error:", error);
        showMessage("خطا در حذف دارو: " + error.message);
        return;
    }

    showMessage("دارو حذف شد.");
    await loadMedicines();
}

form.addEventListener("submit", async event => {
    event.preventDefault();

    if (!permissions.can_create) {
        showMessage("شما اجازه ثبت دارو ندارید.");
        return;
    }

    const name = nameInput.value.trim();
    const expiry = dateInput.value;
    const warningDays = Number(warningInput.value);

    if (!name || !isValidDate(expiry)) {
        showMessage(
            "نام دارو و تاریخ انقضای معتبر را وارد کنید."
        );
        return;
    }

    if (![30, 60, 90, 180].includes(warningDays)) {
        showMessage("تعداد روز هشدار معتبر نیست.");
        return;
    }

    const submitButton = form.querySelector(
        'button[type="submit"]'
    );

    if (submitButton) submitButton.disabled = true;

    try {
        const {
            error
        } = await client
            .from("pharmacy_expiry")
            .insert({
                pharmacy_id: pharmacyId,
                created_by: currentUser.id,
                name: name,
                expiry_date: expiry,
                warning_days: warningDays
            });

        if (error) throw error;

        form.reset();
        warningInput.value = "30";

        showMessage("دارو با موفقیت ثبت شد.");

        await loadMedicines();

    } catch (error) {
        console.error("Insert medicine error:", error);
        showMessage("خطا در ثبت دارو: " + error.message);

    } finally {
        if (submitButton) {
            submitButton.disabled = !permissions.can_create;
        }
    }
});

searchInput.addEventListener("input", renderMedicines);

// شروع برنامه
initializeExpiry();
