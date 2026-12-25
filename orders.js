const ORDER_KEY = "pharmacy_orders_v1";

let orders = [];

try {
    const saved = localStorage.getItem(ORDER_KEY);
    orders = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(orders)) orders = [];
} catch {
    orders = [];
}

const form = document.getElementById("orderForm");
const nameInput = document.getElementById("medicineName");
const quantityInput = document.getElementById("medicineQuantity");
const supplierInput = document.getElementById("medicineSupplier");

const waitingList = document.getElementById("waitingList");
const orderedList = document.getElementById("orderedList");

const waitingCount = document.getElementById("waitingCount");
const orderedCount = document.getElementById("orderedCount");

const waitingTab = document.getElementById("waitingTab");
const orderedTab = document.getElementById("orderedTab");

const waitingContent = document.getElementById("waitingContent");
const orderedContent = document.getElementById("orderedContent");

function saveOrders() {
    localStorage.setItem(ORDER_KEY, JSON.stringify(orders));
}

function showTab(tab) {
    const isWaiting = tab === "waiting";

    waitingContent.hidden = !isWaiting;
    orderedContent.hidden = isWaiting;

    waitingTab.classList.toggle("active", isWaiting);
    orderedTab.classList.toggle("active", !isWaiting);
}

waitingTab.addEventListener("click", () => showTab("waiting"));
orderedTab.addEventListener("click", () => showTab("ordered"));

function renderOrders() {
    const waiting = orders.filter(item => item.status === "waiting");
    const ordered = orders.filter(item => item.status === "ordered");

    waitingCount.textContent = waiting.length.toLocaleString("fa-IR");
    orderedCount.textContent = ordered.length.toLocaleString("fa-IR");

    waitingList.innerHTML = "";
    orderedList.innerHTML = "";

    if (waiting.length === 0) {
        waitingList.innerHTML =
            '<p class="empty">دارویی در انتظار سفارش نیست.</p>';
    }

    if (ordered.length === 0) {
        orderedList.innerHTML =
            '<p class="empty">هنوز دارویی سفارش داده نشده است.</p>';
    }

    waiting.forEach(item => {
        waitingList.appendChild(createCard(item));
    });

    ordered.forEach(item => {
        orderedList.appendChild(createCard(item));
    });
}

function createCard(item) {
    const card = document.createElement("div");
    card.className = "medicine-card";

    if (item.status === "ordered") {
        card.classList.add("ordered");
    }

    const heading = document.createElement("div");
    heading.className = "task-heading";

    const title = document.createElement("h3");
    title.textContent = item.name;

    const badge = document.createElement("span");
    badge.className = "order-badge";
    badge.textContent =
        item.status === "ordered" ? "سفارش داده‌شده" : "در انتظار سفارش";

    heading.append(title, badge);

    const details = document.createElement("p");
    details.textContent =
        "تعداد: " + item.quantity.toLocaleString("fa-IR") +
        " | تأمین‌کننده: " + (item.supplier || "ثبت نشده");

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const changeButton = document.createElement("button");
    changeButton.type = "button";
    changeButton.textContent =
        item.status === "waiting" ? "ثبت سفارش" : "بازگشت به کسری";

    changeButton.addEventListener("click", () => {
        item.status = item.status === "waiting" ? "ordered" : "waiting";
        saveOrders();
        renderOrders();
    });

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.textContent = "ویرایش";

    editButton.addEventListener("click", () => editOrder(item.id));

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "حذف";

    deleteButton.addEventListener("click", () => {
        if (confirm("آیا از حذف این دارو مطمئن هستی؟")) {
            orders = orders.filter(order => order.id !== item.id);
            saveOrders();
            renderOrders();
        }
    });

    actions.append(changeButton, editButton, deleteButton);
    card.append(heading, details, actions);

    addSwipe(card, item);

    return card;
}

function addSwipe(card, item) {
    let startX = 0;
    let startY = 0;
    let dragging = false;

    card.addEventListener("touchstart", event => {
        const touch = event.touches[0];
        startX = touch.clientX;
        startY = touch.clientY;
        dragging = true;
    }, { passive: true });

    card.addEventListener("touchend", event => {
        if (!dragging) return;
        dragging = false;

        const touch = event.changedTouches[0];
        const diffX = touch.clientX - startX;
        const diffY = touch.clientY - startY;

        if (Math.abs(diffX) < 70 || Math.abs(diffX) < Math.abs(diffY)) {
            return;
        }

        // در صفحه راست‌به‌چپ:
        // کشیدن به چپ یعنی سفارش داده‌شده
        // کشیدن به راست یعنی در انتظار سفارش

        if (diffX < -70 && item.status === "waiting") {
            item.status = "ordered";
            saveOrders();
            renderOrders();
            showTab("waiting");
        } else if (diffX > 70 && item.status === "ordered") {
            item.status = "waiting";
            saveOrders();
            renderOrders();
            showTab("ordered");
        }
    }, { passive: true });
}

function editOrder(id) {
    const item = orders.find(order => order.id === id);
    if (!item) return;

    const name = prompt("نام دارو:", item.name);
    if (name === null) return;

    if (!name.trim()) {
        alert("نام دارو نمی‌تواند خالی باشد.");
        return;
    }

    const quantity = prompt("تعداد موردنیاز:", item.quantity);
    if (quantity === null) return;

    if (!Number.isInteger(Number(quantity)) || Number(quantity) < 1) {
        alert("تعداد باید عدد صحیح و بیشتر از صفر باشد.");
        return;
    }

    const supplier = prompt("شرکت تأمین‌کننده:", item.supplier || "");
    if (supplier === null) return;

    item.name = name.trim();
    item.quantity = Number(quantity);
    item.supplier = supplier.trim();

    saveOrders();
    renderOrders();
}

form.addEventListener("submit", event => {
    event.preventDefault();

    const name = nameInput.value.trim();
    const quantity = Number(quantityInput.value);

    if (!name || !Number.isInteger(quantity) || quantity < 1) {
        alert("نام دارو و تعداد معتبر را وارد کن.");
        return;
    }

    orders.unshift({
        id: Date.now(),
        name,
        quantity,
        supplier: supplierInput.value.trim(),
        status: "waiting"
    });

    saveOrders();
    form.reset();
    quantityInput.value = 1;

    showTab("waiting");
    renderOrders();
});

renderOrders();
