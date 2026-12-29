
let supabaseClient;
let currentUser = null;
let pharmacyId = null;
let orders = [];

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

function showError(message) {
    alert(message);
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

async function initialize() {
    try {
        const config = window.ARIANET_CONFIG;

        if (!config || !config.url || !config.anonKey) {
            throw new Error("تنظیمات اتصال آریانِت پیدا نشد.");
        }

        supabaseClient = window.supabase.createClient(
            config.url,
            config.anonKey,
            {
                auth: {
                    persistSession: true,
                    autoRefreshToken: true,
                    detectSessionInUrl: true
                }
            }
        );

        const { data: sessionData, error: sessionError } =
            await supabaseClient.auth.getSession();

        if (sessionError) throw sessionError;

        currentUser = sessionData.session?.user;

        if (!currentUser) {
            throw new Error("ابتدا وارد حساب کاربری شو.");
        }

        // ابتدا عضویت مدیر یا کارمند را پیدا می‌کنیم
        const { data: membership, error: memberError } =
            await supabaseClient
                .from("pharmacy_members")
                .select("pharmacy_id")
                .eq("user_id", currentUser.id)
                .limit(1)
                .maybeSingle();

        if (memberError) throw memberError;

        if (membership) {
            pharmacyId = membership.pharmacy_id;
        } else {
            // در صورت نبود عضویت، پروفایل کارمند بررسی می‌شود
            const { data: employee, error: employeeError } =
                await supabaseClient
                    .from("pharmacy_employees")
                    .select("pharmacy_id")
                    .eq("auth_user_id", currentUser.id)
                    .eq("is_active", true)
                    .limit(1)
                    .maybeSingle();

            if (employeeError) throw employeeError;

            if (!employee) {
                throw new Error("داروخانه‌ای برای این حساب پیدا نشد.");
            }

            pharmacyId = employee.pharmacy_id;
        }

        await loadOrders();

        form.addEventListener("submit", addOrder);

    } catch (error) {
        console.error("Orders initialization:", error);
        showError("خطا در اتصال به دیتابیس:\n" + error.message);
    }
}

async function loadOrders() {
    const { data, error } = await supabaseClient
        .from("pharmacy_orders")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .order("created_at", { ascending: false });

    if (error) throw error;

    orders = data || [];
    renderOrders();
}

function renderOrders() {
    const waiting = orders.filter(item => item.status === "waiting");
    const ordered = orders.filter(item => item.status === "ordered");

    waitingCount.textContent = waiting.length.toLocaleString("fa-IR");
    orderedCount.textContent = ordered.length.toLocaleString("fa-IR");

    waitingList.innerHTML = "";
    orderedList.innerHTML = "";

    if (!waiting.length) {
        waitingList.innerHTML =
            '<p class="empty">دارویی در انتظار سفارش نیست.</p>';
    }

    if (!ordered.length) {
        orderedList.innerHTML =
            '<p class="empty">هنوز دارویی سفارش داده نشده است.</p>';
    }

    waiting.forEach(item => waitingList.appendChild(createCard(item)));
    ordered.forEach(item => orderedList.appendChild(createCard(item)));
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
        item.status === "ordered"
            ? "سفارش داده‌شده"
            : "در انتظار سفارش";

    heading.append(title, badge);

    const details = document.createElement("p");
    details.textContent =
        "تعداد: " + Number(item.quantity).toLocaleString("fa-IR") +
        " | تأمین‌کننده: " + (item.supplier || "ثبت نشده");

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const changeButton = document.createElement("button");
    changeButton.type = "button";
    changeButton.textContent =
        item.status === "waiting" ? "ثبت سفارش" : "بازگشت به کسری";

    changeButton.addEventListener("click", async () => {
        await updateOrder(item.id, {
            status: item.status === "waiting" ? "ordered" : "waiting"
        });
    });

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.textContent = "ویرایش";
    editButton.addEventListener("click", () => editOrder(item));

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "حذف";

    deleteButton.addEventListener("click", async () => {
        if (confirm("آیا از حذف این دارو مطمئنی؟")) {
            await deleteOrder(item.id);
        }
    });

    actions.append(changeButton, editButton, deleteButton);
    card.append(heading, details, actions);

    addSwipe(card, item);

    return card;
}

async function addOrder(event) {
    event.preventDefault();

    const name = nameInput.value.trim();
    const quantity = Number(quantityInput.value);
    const supplier = supplierInput.value.trim();

    if (!name || !Number.isInteger(quantity) || quantity < 1) {
        showError("نام دارو و تعداد معتبر را وارد کن.");
        return;
    }

    const { data, error } = await supabaseClient
        .from("pharmacy_orders")
        .insert({
            pharmacy_id: pharmacyId,
            created_by: currentUser.id,
            name,
            quantity,
            supplier: supplier || null,
            status: "waiting"
        })
        .select()
        .single();

    if (error) {
        console.error(error);
        showError("ثبت سفارش انجام نشد:\n" + error.message);
        return;
    }

    orders.unshift(data);
    form.reset();
    quantityInput.value = 1;

    showTab("waiting");
    renderOrders();
}

async function updateOrder(id, changes) {
    const { data, error } = await supabaseClient
        .from("pharmacy_orders")
        .update({
            ...changes,
            updated_at: new Date().toISOString()
        })
        .eq("id", id)
        .eq("pharmacy_id", pharmacyId)
        .select()
        .single();

    if (error) {
        console.error(error);
        showError("ویرایش سفارش انجام نشد:\n" + error.message);
        return;
    }

    orders = orders.map(item => item.id === id ? data : item);
    renderOrders();
}

async function editOrder(item) {
    const name = prompt("نام دارو:", item.name);
    if (name === null) return;

    if (!name.trim()) {
        showError("نام دارو نمی‌تواند خالی باشد.");
        return;
    }

    const quantity = prompt("تعداد موردنیاز:", item.quantity);
    if (quantity === null) return;

    if (!Number.isInteger(Number(quantity)) || Number(quantity) < 1) {
        showError("تعداد باید عدد صحیح و بیشتر از صفر باشد.");
        return;
    }

    const supplier = prompt("شرکت تأمین‌کننده:", item.supplier || "");
    if (supplier === null) return;

    await updateOrder(item.id, {
        name: name.trim(),
        quantity: Number(quantity),
        supplier: supplier.trim() || null
    });
}

async function deleteOrder(id) {
    const { error } = await supabaseClient
        .from("pharmacy_orders")
        .delete()
        .eq("id", id)
        .eq("pharmacy_id", pharmacyId);

    if (error) {
        console.error(error);
        showError("حذف سفارش انجام نشد:\n" + error.message);
        return;
    }

    orders = orders.filter(item => item.id !== id);
    renderOrders();
}

function addSwipe(card, item) {
    let startX = 0;
    let startY = 0;

    card.addEventListener("touchstart", event => {
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
    }, { passive: true });

    card.addEventListener("touchend", async event => {
        const touch = event.changedTouches[0];
        const diffX = touch.clientX - startX;
        const diffY = touch.clientY - startY;

        if (Math.abs(diffX) < 70 ||
            Math.abs(diffX) < Math.abs(diffY)) return;

        if (diffX < -70 && item.status === "waiting") {
            await updateOrder(item.id, { status: "ordered" });
            showTab("waiting");
        } else if (diffX > 70 && item.status === "ordered") {
            await updateOrder(item.id, { status: "waiting" });
            showTab("ordered");
        }
    }, { passive: true });
}

initialize();
