

(() => {
"use strict";

const $ = id => document.getElementById(id);
const CONFIG = window.ARIANET_CONFIG;

// تا زمان راه‌اندازی دیتابیس انبار، این گزینه false باقی بماند.
const INVENTORY_ENABLED = false;

let db;
let pharmacyId;
let currentUser;

let orders = [];
let deliveryHistory = [];
let activeFilter = "pending";

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function number(value) {
    return Number(value || 0).toLocaleString("fa-IR");
}

function dateText(value) {
    if (!value) return "—";
    const d = new Date(value);
    return Number.isNaN(d.getTime())
        ? "—"
        : d.toLocaleDateString("fa-IR");
}

function dateTimeText(value) {
    if (!value) return "—";
    const d = new Date(value);
    return Number.isNaN(d.getTime())
        ? "—"
        : d.toLocaleString("fa-IR");
}

function normalize(value) {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک");
}

function showMessage(message, error = false) {
    const el = $("connectionStatus");
    el.textContent = message;
    el.style.background = error ? "#fdeaea" : "#eef5f1";
    el.style.color = error ? "#b33a3a" : "#24744d";
}

async function findPharmacy() {
    const member = await db
        .from("pharmacy_members")
        .select("pharmacy_id")
        .eq("user_id", currentUser.id)
        .limit(1);

    if (member.error) throw member.error;
    if (member.data?.length) return member.data[0].pharmacy_id;

    const employee = await db
        .from("pharmacy_employees")
        .select("pharmacy_id")
        .eq("auth_user_id", currentUser.id)
        .eq("is_active", true)
        .limit(1);

    if (employee.error) throw employee.error;
    if (employee.data?.length) return employee.data[0].pharmacy_id;

    throw new Error("داروخانه‌ای برای حساب کاربری پیدا نشد.");
}

// دریافت سفارش‌ها و اقلام
async function loadOrders() {
    const result = await db
        .from("pharmacy_purchase_orders")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .order("created_at", { ascending: false })
        .limit(200);

    if (result.error) throw result.error;

    const loaded = [];

    for (const order of (result.data || [])) {
        const itemsResult = await db
            .from("pharmacy_order_items")
            .select("*")
            .eq("purchase_order_id", order.id)
            .eq("pharmacy_id", pharmacyId)
            .order("id", { ascending: true });

        if (itemsResult.error) throw itemsResult.error;

        const items = itemsResult.data || [];

        const itemIds = items.map(item => item.id);
        const totals = {};

        if (itemIds.length) {
            const historyResult = await db
                .from("pharmacy_delivery_items")
                .select("order_item_id, received_quantity, offer_received_quantity")
                .eq("pharmacy_id", pharmacyId)
                .in("order_item_id", itemIds);

            if (historyResult.error) throw historyResult.error;

            for (const row of (historyResult.data || [])) {
                const key = String(row.order_item_id);

                if (!totals[key]) {
                    totals[key] = { received: 0, offer: 0 };
                }

                totals[key].received += Number(row.received_quantity || 0);
                totals[key].offer += Number(row.offer_received_quantity || 0);
            }
        }

        const calculatedItems = items.map(item => {
            const total = totals[String(item.id)] || {
                received: 0,
                offer: 0
            };

            const ordered = Number(item.quantity || 0);
            const remaining = Math.max(0, ordered - total.received);

            return {
                ...item,
                received_total: total.received,
                offer_total: total.offer,
                remaining,
                item_status: remaining === 0 ? "delivered" :
                    total.received > 0 ? "partial" : "pending"
            };
        });

        const allDelivered = calculatedItems.length > 0 &&
            calculatedItems.every(item => item.remaining === 0);

        const hasPartial = calculatedItems.some(item =>
            item.received_total > 0 && item.remaining > 0
        );

        let deliveryStatus = "pending";

        if (allDelivered) deliveryStatus = "delivered";
        else if (hasPartial) deliveryStatus = "partial";

        loaded.push({
            ...order,
            items: calculatedItems,
            delivery_status: deliveryStatus
        });
    }

    orders = loaded;
    renderStats();
    renderOrders();
}

// تاریخچه تحویل
async function loadHistory() {
    const result = await db
        .from("pharmacy_deliveries")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .order("delivered_at", { ascending: false })
        .limit(100);

    if (result.error) throw result.error;

    const rows = [];

    for (const delivery of (result.data || [])) {
        const itemsResult = await db
            .from("pharmacy_delivery_items")
            .select("*")
            .eq("delivery_id", delivery.id)
            .eq("pharmacy_id", pharmacyId);

        if (itemsResult.error) throw itemsResult.error;

        const order = orders.find(item =>
            Number(item.id) === Number(delivery.purchase_order_id)
        );

        rows.push({
            ...delivery,
            items: itemsResult.data || [],
            supplier_name: order?.supplier_name || "شرکت پخش"
        });
    }

    deliveryHistory = rows;
    renderHistory();
}

function renderStats() {
    const pending = orders.filter(o =>
        o.delivery_status === "pending"
    ).length;

    const delivered = orders.filter(o =>
        o.delivery_status === "delivered"
    ).length;

    const partial = orders.filter(o =>
        o.delivery_status === "partial"
    ).length;

    const today = new Date().toDateString();

    const todayCount = deliveryHistory.filter(item =>
        new Date(item.delivered_at).toDateString() === today
    ).length;

    $("pendingCount").textContent = number(pending);
    $("deliveredCount").textContent = number(delivered);
    $("partialCount").textContent = number(partial);
    $("todayCount").textContent = number(todayCount);

    document.querySelectorAll("[data-filter]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.filter === activeFilter
        );
    });
}

function getFilteredOrders() {
    const search = normalize($("searchInput").value);
    const status = $("statusFilter").value;

    return orders.filter(order => {
        const statusMatch =
            status === "all" || order.delivery_status === status;

        const filterMatch =
            activeFilter === "all" ||
            activeFilter === "today" ||
            order.delivery_status === activeFilter;

        const text = normalize(
            order.supplier_name + " " +
            order.items.map(i => i.medicine_name).join(" ")
        );

        return statusMatch && filterMatch && text.includes(search);
    });
}

function renderOrders() {
    const list = $("ordersList");
    const filtered = getFilteredOrders();

    $("resultCount").textContent =
        number(filtered.length) + " فاکتور";

    if (!filtered.length) {
        list.innerHTML =
            '<p class="empty">فاکتوری با این مشخصات پیدا نشد.</p>';
        return;
    }

    list.innerHTML = filtered.map(order => {
        const badge = order.delivery_status === "delivered"
            ? '<span class="tag success">تحویل کامل</span>'
            : order.delivery_status === "partial"
                ? '<span class="tag warning">تحویل ناقص</span>'
                : '<span class="tag">در انتظار تحویل</span>';

        return `
            <article class="order-card" data-order-id="${Number(order.id)}">

                <div class="order-heading">
                    <h3>فاکتور شماره ${number(order.id)}</h3>
                    ${badge}
                </div>

                <p><strong>شرکت پخش:</strong>
                    ${escapeHTML(order.supplier_name || "—")}
                </p>

                <div class="order-meta">
                    <span>تاریخ سفارش: ${dateText(order.created_at)}</span>
                    <span>تعداد اقلام: ${number(order.items.length)}</span>
                </div>

                <details class="order-details">
                    <summary>مشاهده اقلام و ثبت تحویل</summary>

                    ${order.items.map(item => `
                        <div class="medicine-row"
                            data-delivery-item="${Number(item.id)}">

                            <h4>${escapeHTML(item.medicine_name)}</h4>

                            <div class="medicine-info">
                                <span>دوز: ${escapeHTML(item.dosage || "—")}</span>
                                <span>سفارش: ${number(item.quantity)}</span>
                                <span>دریافت‌شده: ${number(item.received_total)}</span>
                                <span>باقی‌مانده: ${number(item.remaining)}</span>
                                <span>آفر دریافتی: ${number(item.offer_total)}</span>
                            </div>

                            ${item.remaining > 0 ? `
                                <div class="delivery-inputs">
                                    <div class="field">
                                        <label>تعداد دریافتی این مرحله</label>
                                        <input type="number" min="0"
                                            max="${item.remaining}"
                                            step="1"
                                            data-received="${Number(item.id)}"
                                            value="0">
                                    </div>

                                    <div class="field">
                                        <label>تعداد آفر دریافتی</label>
                                        <input type="number" min="0"
                                            step="1"
                                            data-offer="${Number(item.id)}"
                                            value="0">
                                    </div>

                                    <div class="field">
                                        <label>تاریخ انقضا</label>
                                        <input type="date"
                                            data-expiry="${Number(item.id)}">
                                    </div>
                                </div>
                            ` : `
                                <p class="tag success">این قلم کامل تحویل شده است.</p>
                            `}
                        </div>
                    `).join("")}

                    ${order.delivery_status !== "delivered" ? `
                        <div class="delivery-form">
                            <div class="field">
                                <label>توضیحات این مرحله تحویل</label>
                                <textarea rows="2"
                                    data-delivery-notes="${Number(order.id)}"
                                    placeholder="توضیحات اختیاری"></textarea>
                            </div>

                            <button type="button"
                                data-save-delivery="${Number(order.id)}">
                                ثبت تحویل این مرحله
                            </button>
                        </div>
                    ` : ""}
                </details>
            </article>
        `;
    }).join("");
}

function renderHistory() {
    const box = $("deliveryHistory");

    if (!deliveryHistory.length) {
        box.innerHTML = '<p class="empty">هنوز تحویلی ثبت نشده است.</p>';
        return;
    }

    box.innerHTML = deliveryHistory.map(delivery => `
        <div class="history-item">
            <strong>فاکتور ${number(delivery.purchase_order_id)}</strong>
            <p>شرکت پخش: ${escapeHTML(delivery.supplier_name)}</p>
            <p>زمان ثبت: ${dateTimeText(delivery.delivered_at)}</p>

            <p>
                تعداد اقلام ثبت‌شده:
                ${number(delivery.items.length)}
            </p>

            ${delivery.items.map(item => `
                <p>
                    ${escapeHTML(item.medicine_name)}:
                    ${number(item.received_quantity)} عدد دریافتی،
                    ${number(item.offer_received_quantity)} عدد آفر
                </p>
            `).join("")}

            ${delivery.notes
                ? `<p>توضیحات: ${escapeHTML(delivery.notes)}</p>`
                : ""}
        </div>
    `).join("");
}

async function updateShortageAfterDelivery(item, remaining) {
    const now = new Date().toISOString();

    // اگر کسری قبلاً به این قلم سفارش متصل بوده است.
    if (item.shortage_id) {
        const result = await db
            .from("pharmacy_shortages")
            .update({
                quantity: remaining,
                status: remaining > 0 ? "partial" : "delivered",
                updated_at: now
            })
            .eq("id", item.shortage_id)
            .eq("pharmacy_id", pharmacyId)
            .select("id");

        if (result.error) throw result.error;

        if (!result.data?.length) {
            throw new Error("به‌روزرسانی کسری دارو انجام نشد.");
        }

        return;
    }

    // برای داروی دستی، در صورت باقی‌ماندن کسری یک رکورد ایجاد می‌کنیم.
    if (remaining > 0) {
        const insertResult = await db
            .from("pharmacy_shortages")
            .insert({
                pharmacy_id: pharmacyId,
                created_by: currentUser.id,
                created_by_name:
                    currentUser.user_metadata?.full_name ||
                    currentUser.email || "کاربر",
                name: item.medicine_name,
                dosage_form: item.dosage || "سایر",
                strength: null,
                quantity: remaining,
                unit: "عدد",
                notes: "کسری تحویل از سفارش",
                status: "partial",
                ordered_at: now,
                updated_at: now
            })
            .select("id")
            .single();

        if (insertResult.error) throw insertResult.error;

        const linkResult = await db
            .from("pharmacy_order_items")
            .update({ shortage_id: insertResult.data.id })
            .eq("id", item.id)
            .eq("pharmacy_id", pharmacyId)
            .select("id");

        if (linkResult.error) throw linkResult.error;
    }
}

// ثبت یک مرحله تحویل
async function saveDelivery(orderId, button) {
    const order = orders.find(o => Number(o.id) === Number(orderId));

    if (!order || order.delivery_status === "delivered") {
        alert("این فاکتور قبلاً به‌طور کامل تحویل شده است.");
        return;
    }

    const card = button.closest("[data-order-id]");
    const deliveryItems = [];

    for (const item of order.items) {
        const receivedInput = card.querySelector(
            `[data-received="${item.id}"]`
        );

        if (!receivedInput) continue;

        const received = Number(receivedInput.value);
        const offerInput = card.querySelector(
            `[data-offer="${item.id}"]`
        );

        const offer = Number(offerInput?.value || 0);
        const expiry = card.querySelector(
            `[data-expiry="${item.id}"]`
        )?.value || null;

        if (!Number.isInteger(received) || received < 0 ||
            received > item.remaining) {
            alert("تعداد دریافتی برای " + item.medicine_name +
                " معتبر نیست. حداکثر مقدار مجاز: " + item.remaining);
            return;
        }

        if (!Number.isInteger(offer) || offer < 0) {
            alert("تعداد آفر برای " + item.medicine_name + " معتبر نیست.");
            return;
        }

        if (received > 0 || offer > 0) {
            deliveryItems.push({
                item,
                received,
                offer,
                expiry
            });
        }
    }

    if (!deliveryItems.length) {
        alert("حداقل تعداد دریافتی یا آفر یک دارو را وارد کن.");
        return;
    }

    button.disabled = true;
    button.textContent = "در حال ثبت تحویل...";

    let deliveryId = null;

    try {
        const notes = card.querySelector(
            `[data-delivery-notes="${orderId}"]`
        )?.value.trim() || null;

        const headerResult = await db
            .from("pharmacy_deliveries")
            .insert({
                pharmacy_id: pharmacyId,
                purchase_order_id: order.id,
                delivered_at: new Date().toISOString(),
                notes,
                created_by: currentUser.id
            })
            .select("id")
            .single();

        if (headerResult.error) throw headerResult.error;
        deliveryId = headerResult.data.id;

        const payload = deliveryItems.map(row => ({
            delivery_id: deliveryId,
            pharmacy_id: pharmacyId,
            order_item_id: row.item.id,
            medicine_name: row.item.medicine_name,
            ordered_quantity: Number(row.item.quantity),
            received_quantity: row.received,
            offer_received_quantity: row.offer,
            expiry_date: row.expiry
        }));

        const insertResult = await db
            .from("pharmacy_delivery_items")
            .insert(payload);

        if (insertResult.error) throw insertResult.error;

        // بروزرسانی وضعیت کسری‌ها
        for (const row of deliveryItems) {
            const newRemaining = Math.max(
                0,
                row.item.remaining - row.received
            );

            await updateShortageAfterDelivery(
                row.item,
                newRemaining
            );
        }

        // بررسی تکمیل کل فاکتور
        const refreshed = await calculateOrderCompletion(order.id);

        if (refreshed.complete) {
            const updateOrder = await db
                .from("pharmacy_purchase_orders")
                .update({
                    status: "delivered",
                    updated_at: new Date().toISOString()
                })
                .eq("id", order.id)
                .eq("pharmacy_id", pharmacyId)
                .eq("status", "ordered")
                .select("id");

            if (updateOrder.error) throw updateOrder.error;
        }

        await loadOrders();
        await loadHistory();

        showMessage(
            refreshed.complete
                ? "تمام اقلام فاکتور تحویل شدند."
                : "مرحله تحویل با موفقیت ثبت شد؛ فاکتور هنوز کسری دارد."
        );

        alert(
            refreshed.complete
                ? "تحویل کامل فاکتور ثبت شد."
                : "تحویل این مرحله ثبت شد. مقدار باقی‌مانده قابل پیگیری است."
        );

    } catch (error) {
        console.error(error);

        // حذف رکوردهای ناقص فقط در صورت خطا در درج اقلام.
        // اگر مرحله بروزرسانی کسری‌ها خطا بدهد، تاریخچه برای بررسی حفظ می‌شود.
        if (deliveryId) {
            const check = await db
                .from("pharmacy_delivery_items")
                .select("id")
                .eq("delivery_id", deliveryId)
                .eq("pharmacy_id", pharmacyId)
                .limit(1);

            if (!check.error && !check.data?.length) {
                await db
                    .from("pharmacy_deliveries")
                    .delete()
                    .eq("id", deliveryId)
                    .eq("pharmacy_id", pharmacyId);
            }
        }

        alert("خطا در ثبت تحویل: " + error.message);
        showMessage("ثبت تحویل با خطا مواجه شد.", true);

    } finally {
        button.disabled = false;
        button.textContent = "ثبت تحویل این مرحله";
    }
}

async function calculateOrderCompletion(orderId) {
    const order = orders.find(o => Number(o.id) === Number(orderId));
    if (!order) return { complete: false };

    const ids = order.items.map(item => item.id);
    if (!ids.length) return { complete: false };

    const result = await db
        .from("pharmacy_delivery_items")
        .select("order_item_id, received_quantity")
        .eq("pharmacy_id", pharmacyId)
        .in("order_item_id", ids);

    if (result.error) throw result.error;

    const received = {};

    for (const row of (result.data || [])) {
        const id = String(row.order_item_id);
        received[id] = (received[id] || 0) +
            Number(row.received_quantity || 0);
    }

    const complete = order.items.every(item =>
        (received[String(item.id)] || 0) >= Number(item.quantity)
    );

    return { complete };
}

async function refreshAll() {
    $("ordersList").innerHTML =
        '<p class="empty">در حال بروزرسانی...</p>';

    await loadOrders();
    await loadHistory();
    showMessage("اطلاعات با موفقیت بروزرسانی شد.");
}

function setupEvents() {
    $("refreshBtn").addEventListener("click", async () => {
        try {
            await refreshAll();
        } catch (error) {
            console.error(error);
            showMessage(error.message, true);
        }
    });

    $("searchInput").addEventListener("input", renderOrders);
    $("statusFilter").addEventListener("change", renderOrders);

    document.querySelectorAll("[data-filter]").forEach(button => {
        button.addEventListener("click", () => {
            activeFilter = button.dataset.filter;
            $("statusFilter").value = "all";

            if (activeFilter === "today") {
                const today = new Date().toDateString();

                const todayOrders = new Set(
                    deliveryHistory
                        .filter(item =>
                            new Date(item.delivered_at).toDateString() === today
                        )
                        .map(item => Number(item.purchase_order_id))
                );

                const original = orders;
                orders = original.filter(order =>
                    todayOrders.has(Number(order.id))
                );

                renderOrders();
                orders = original;
            } else {
                renderOrders();
            }

            renderStats();
        });
    });

    $("ordersList").addEventListener("click", event => {
        const button = event.target.closest("[data-save-delivery]");
        if (!button) return;

        saveDelivery(Number(button.dataset.saveDelivery), button);
    });
}

async function init() {
    try {
        if (!CONFIG?.url || !CONFIG?.anonKey) {
            throw new Error("تنظیمات اتصال آریانِت پیدا نشد.");
        }

        if (!window.supabase) {
            throw new Error("کتابخانه Supabase بارگذاری نشده است.");
        }

        db = window.supabase.createClient(
            CONFIG.url,
            CONFIG.anonKey
        );

        const auth = await db.auth.getUser();

        if (auth.error) throw auth.error;

        currentUser = auth.data.user;
        if (!currentUser) {
            throw new Error("ابتدا وارد حساب کاربری شو.");
        }

        pharmacyId = await findPharmacy();

        await loadOrders();
        await loadHistory();

        showMessage("اتصال برقرار است.");

        if (INVENTORY_ENABLED) {
            // اتصال موجودی انبار در مرحله راه‌اندازی دیتابیس انبار
        }

    } catch (error) {
        console.error(error);
        showMessage("خطا: " + error.message, true);
    }
}

setupEvents();
init();

})();
