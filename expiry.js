const EXPIRY_KEY = "pharmacy_expiry_v1";

let medicines = [];

try {
    const saved = localStorage.getItem(EXPIRY_KEY);
    medicines = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(medicines)) medicines = [];
} catch {
    medicines = [];
}

const form = document.getElementById("expiryForm");
const nameInput = document.getElementById("medicineName");
const dateInput = document.getElementById("medicineExpiry");
const warningInput = document.getElementById("warningDays");
const searchInput = document.getElementById("expirySearch");
const expiryList = document.getElementById("expiryList");

const totalElement = document.getElementById("expiryTotal");
const warningElement = document.getElementById("expiryWarning");
const expiredElement = document.getElementById("expiryExpired");

function saveMedicines() {
    localStorage.setItem(EXPIRY_KEY, JSON.stringify(medicines));
}

function normalizeText(value) {
    return String(value || "")
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک");
}

function getDaysLeft(dateString) {
    const parts = dateString.split("-").map(Number);
    const expiryDate = Date.UTC(parts[0], parts[1] - 1, parts[2]);

    const now = new Date();
    const today = Date.UTC(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
    );

    return Math.ceil((expiryDate - today) / 86400000);
}

function toPersianDate(dateString) {
    const parts = dateString.split("-").map(Number);

    return new Intl.DateTimeFormat("fa-IR", {
        dateStyle: "medium",
        calendar: "persian"
    }).format(new Date(parts[0], parts[1] - 1, parts[2]));
}

function renderMedicines() {
    const searchTerm = normalizeText(searchInput.value.trim());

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

    totalElement.textContent = medicines.length.toLocaleString("fa-IR");
    warningElement.textContent = warningCount.toLocaleString("fa-IR");
    expiredElement.textContent = expiredCount.toLocaleString("fa-IR");

    expiryList.innerHTML = "";

    if (filtered.length === 0) {
        expiryList.innerHTML =
            '<p class="empty">دارویی برای نمایش وجود ندارد.</p>';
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
            "تاریخ انقضا: " + toPersianDate(medicine.expiry) +
            " | " + remainingText +
            " | هشدار: " + medicine.warningDays + " روز قبل";

        const actions = document.createElement("div");
        actions.className = "task-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "ویرایش";

        editButton.addEventListener("click", () => {
            editMedicine(medicine.id);
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "حذف";

        deleteButton.addEventListener("click", () => {
            if (confirm("آیا از حذف این دارو مطمئن هستید؟")) {
                medicines = medicines.filter(
                    item => item.id !== medicine.id
                );
                saveMedicines();
                renderMedicines();
            }
        });

        actions.append(editButton, deleteButton);
        card.append(heading, details, actions);
        expiryList.appendChild(card);
    });
}

function editMedicine(id) {
    const medicine = medicines.find(item => item.id === id);
    if (!medicine) return;

    const newName = prompt("نام دارو:", medicine.name);
    if (newName === null) return;

    if (!newName.trim()) {
        alert("نام دارو نمی‌تواند خالی باشد.");
        return;
    }

    const newDate = prompt(
        "تاریخ انقضا با فرمت میلادی YYYY-MM-DD:",
        medicine.expiry
    );

    if (newDate === null) return;

    if (!isValidDate(newDate.trim())) {
        alert("تاریخ واردشده معتبر نیست.");
        return;
    }

    const newWarning = prompt(
        "هشدار چند روز قبل؟ (۳۰، ۶۰، ۹۰ یا ۱۸۰)",
        medicine.warningDays
    );

    if (newWarning === null) return;

    if (![30, 60, 90, 180].includes(Number(newWarning))) {
        alert("تعداد روز هشدار معتبر نیست.");
        return;
    }

    medicine.name = newName.trim();
    medicine.expiry = newDate.trim();
    medicine.warningDays = Number(newWarning);

    saveMedicines();
    renderMedicines();

    alert("اطلاعات دارو ویرایش شد.");
}

function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

    const parts = value.split("-").map(Number);
    const date = new Date(parts[0], parts[1] - 1, parts[2]);

    return date.getFullYear() === parts[0] &&
        date.getMonth() === parts[1] - 1 &&
        date.getDate() === parts[2];
}

form.addEventListener("submit", event => {
    event.preventDefault();

    const name = nameInput.value.trim();
    const expiry = dateInput.value;

    if (!name || !isValidDate(expiry)) {
        alert("نام دارو و تاریخ انقضای معتبر را وارد کن.");
        return;
    }

    medicines.unshift({
        id: Date.now(),
        name,
        expiry,
        warningDays: Number(warningInput.value)
    });

    saveMedicines();
    form.reset();
    renderMedicines();
});

searchInput.addEventListener("input", renderMedicines);

renderMedicines();
