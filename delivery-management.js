(() => {
"use strict";

const $ = id => document.getElementById(id);
const CONFIG = window.ARIANET_CONFIG;

// بخش انبار عمداً غیرفعال است.
const INVENTORY_ENABLED = false;

let db;
let pharmacyId;
let currentUser;

let orders = [];
let deliveryHistory = [];
let activeFilter = "pending";
let savingOrders = new Set();
let confirmingItems = new Set();

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function toNumber(value) {
    const result = Number(value ?? 0);
    return Number.isFinite(result) ? result : 0;
}

function number(value) {
    return toNumber(value).toLocaleString("fa-IR");
}

function dateText(value) {
    if (!value) return "ثبت نشده";

    const d = new Date(value);

    return Number.isNaN(d.getTime())
        ? "ثبت نشده"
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

function getTodayOrderIds() {
    const today = new Date().toDateString();

    return new Set(
        deliveryHistory
            .filter(item =>
                item.delivered_at &&
                new Date(item.delivered_at).toDateString() === today
            )
            .map(item => Number(item.purchase_order_id))
    );
}

// پیدا کردن داروخانه کاربر
async function findPharmacy() {
    const member = await db
        .from("pharmacy_members")
        .select("pharmacy_id")
        .eq("user_id", currentUser.id)
        .limit(1);

    if (member.error) throw member.error;

    if (member.data?.length) {
        return member.data[0].pharmacy_id;
    }

    const employee = await db
        .from("pharmacy_employees")
        .select("pharmacy_id")
        .eq("auth_user_id", currentUser.id)
        .eq("is_active", true)
        .limit(1);

    if (employee.error) throw employee.error;

    if (employee.data?.length) {
        return employee.data[0].pharmacy_id;
    }

    throw new Error("داروخانه‌ای برای حساب کاربری پیدا نشد.");
}

// دریافت سفارش‌ها و اقلام و محاسبه مجموع تحویل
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
                .select(
                    "order_item_id, received_quantity, offer_received_quantity, expiry_date, created_at"
                )
                .eq("pharmacy_id", pharmacyId)
                .in("order_item_id", itemIds);

            if (historyResult.error) throw historyResult.error;

            for (const row of (historyResult.data || [])) {
                const key = String(row.order_item_id);

                if (!totals[key]) {
                    totals[key] = {
                        received: 0,
                        offer: 0,
                        latestExpiry: null,
                        latestExpiryTime: -1
                    };
                }

                totals[key].received += toNumber(row.received_quantity);
                totals[key].offer += toNumber(
                    row.offer_received_quantity
                );

                if (row.expiry_date) {
                    const timestamp = row.created_at
                        ? new Date(row.created_at).getTime()
                        : 0;

                    if (
                        !totals[key].latestExpiry ||
                        timestamp >= totals[key].latestExpiryTime
                    ) {
                        totals[key].latestExpiry = row.expiry_date;
                        totals[key].latestExpiryTime = timestamp;
                    }
                }
            }
        }

        const calculatedItems = items.map(item => {
            const total = totals[String(item.id)] || {
                received: 0,
                offer: 0,
                latestExpiry: null
            };

            const ordered = toNumber(item.quantity);
            const receivedTotal = total.received + total.offer;
            const remaining = Math.max(0, ordered - receivedTotal);

            return {
                ...item,
                is_confirmed: item.is_confirmed === true,
                received_total: total.received,
                offer_total: total.offer,
                total_delivered: receivedTotal,
                remaining,
                display_expiry_date:
                    total.latestExpiry || item.expiry_date || null,
                item_status: remaining === 0
                    ? "delivered"
                    : receivedTotal > 0
                        ? "partial"
                        : "pending"
            };
        });

        const allDelivered = calculatedItems.length > 0 &&
            calculatedItems.every(item => item.remaining === 0);

        const hasPartial = calculatedItems.some(item =>
            item.total_delivered > 0 && item.remaining > 0
        );

        let deliveryStatus = "pending";

        if (allDelivered) {
            deliveryStatus = "delivered";
        } else if (hasPartial) {
            deliveryStatus = "partial";
        }

        const totalOrdered = calculatedItems.reduce(
            (sum, item) => sum + toNumber(item.quantity), 0
        );

        const totalDelivered = calculatedItems.reduce(
            (sum, item) => sum + toNumber(item.total_delivered), 0
        );

        const progress = totalOrdered > 0
            ? Math.min(100, Math.round(
                totalDelivered / totalOrdered * 100
            ))
            : 0;

        loaded.push({
            ...order,
            items: calculatedItems,
            delivery_status: deliveryStatus,
            total_ordered: totalOrdered,
            total_delivered: totalDelivered,
            delivery_progress: progress
        });
    }

    orders = loaded;

    renderStats();
    renderOrders();
}

// دریافت تاریخچه تحویل‌ها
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
    renderStats();
}

// کارت‌های آماری
function renderStats() {
    const pending = orders.filter(order =>
        order.delivery_status === "pending"
    ).length;

    const delivered = orders.filter(order =>
        order.delivery_status === "delivered"
    ).length;

    const partial = orders.filter(order =>
        order.delivery_status === "partial"
    ).length;

    const today = new Date().toDateString();

    const todayCount = deliveryHistory.filter(item =>
        item.delivered_at &&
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

// فیلتر فاکتورها
function getFilteredOrders() {
    const search = normalize($("searchInput").value);
    const status = $("statusFilter").value;
    const todayOrderIds = getTodayOrderIds();

    return orders.filter(order => {
        const statusMatch =
            status === "all" ||
            order.delivery_status === status;

        let filterMatch = true;

        if (activeFilter === "today") {
            filterMatch = todayOrderIds.has(Number(order.id));
        } else if (activeFilter !== "all") {
            filterMatch = order.delivery_status === activeFilter;
        }

        const text = normalize(
            (order.supplier_name || "") + " " +
            order.items.map(item => item.medicine_name).join(" ")
        );

        return statusMatch &&
            filterMatch &&
            text.includes(search);
    });
}

// ساخت وضعیت هر قلم
function renderMedicineStatus(item) {
    const ordered = toNumber(item.quantity);
    const received = toNumber(item.total_delivered);
    const remaining = Math.max(0, ordered - received);

    if (remaining === 0) {
        return `
            <span class="medicine-check-status complete"
                data-item-status="${Number(item.id)}">
                <span class="status-icon">✓</span>
                تحویل کامل
            </span>
        `;
    }

    if (received > 0) {
        return `
            <span class="medicine-check-status"
                data-item-status="${Number(item.id)}">
                <span class="status-icon">◷</span>
                تحویل ناقص؛ مانده ${number(remaining)} عدد
            </span>
        `;
    }

    return `
        <span class="medicine-check-status"
            data-item-status="${Number(item.id)}">
            <span class="status-icon">◷</span>
            در انتظار تحویل؛ ${number(remaining)} عدد
        </span>
    `;
}

// نمایش اقلام فاکتور
function renderMedicineItem(item) {
    const itemId = Number(item.id);
    const ordered = toNumber(item.quantity);
    const remaining = Math.max(
        0,
        ordered - toNumber(item.total_delivered)
    );

    const isComplete = remaining === 0;
    const isConfirmed = item.is_confirmed === true;
    const isConfirming = confirmingItems.has(itemId);

    return `
        <div class="medicine-row"
            data-delivery-item="${itemId}">

            <h4>${escapeHTML(item.medicine_name)}</h4>

            <div class="medicine-info">
                <span>تعداد درخواستی: ${number(ordered)}</span>
                <span>
                    تاریخ انقضا:
                    ${dateText(item.display_expiry_date)}
                </span>
            </div>

            <div class="medicine-check-row">
                <div class="medicine-check-info">
                    ${renderMedicineStatus(item)}

                    ${isConfirmed ? `
                        <span class="tag success">
                            ✓ دارو تأیید شده
                        </span>
                    ` : `
                        <span class="tag warning">
                            تأیید نشده
                        </span>
                    `}
                </div>

                <div class="medicine-actions">
                    ${!isComplete ? `
                        <button type="button"
                            class="edit-medicine-btn"
                            data-toggle-editor="${itemId}"
                            aria-label="ویرایش مقدار تحویل"
                            title="ویرایش مقدار تحویل">
                            ✎
                        </button>
                    ` : ""}

                    <button type="button"
                        class="confirm-medicine-btn ${isConfirmed ? "confirmed" : ""}"
                        data-confirm-item="${itemId}"
                        ${isConfirming ? "disabled" : ""}
                        title="${isConfirmed ? "لغو تأیید دارو" : "تأیید دارو"}">
                        ${isConfirming
                            ? "..."
                            : isConfirmed
                                ? "✓ تأیید شد"
                                : "✓ تأیید"}
                    </button>
                </div>
            </div>

            ${!isComplete ? `
                <div class="medicine-editor hidden"
                    data-editor="${itemId}">

                    <p class="medicine-editor-title">
                        ثبت مقدار دریافتی در این مرحله
                    </p>

                    <div class="delivery-inputs">
                        <div class="field">
                            <label>تعداد تحویل عادی</label>
                            <input type="number"
                                min="0"
                                max="${remaining}"
                                step="1"
                                inputmode="numeric"
                                data-received="${itemId}"
                                value="0">
                        </div>

                        <div class="field">
                            <label>تعداد اشانتیون</label>
                            <input type="number"
                                min="0"
                                max="${remaining}"
                                step="1"
                                inputmode="numeric"
                                data-offer="${itemId}"
                                value="0">
                        </div>

                        <div class="field">
                            <label>تاریخ انقضای محموله دریافتی</label>
                            <input type="date"
                                data-expiry="${itemId}">
                        </div>
                    </div>

                    <div class="delivery-total"
                        data-preview="${itemId}">
                        مجموع این مرحله: ۰ عدد
                        | حداکثر مجاز: ${number(remaining)} عدد
                    </div>

                    <label class="confirm-delivery"
                        data-confirm-label="${itemId}">
                        <input type="checkbox"
                            data-confirm="${itemId}">
                        <span>
                            مقدار واقعی دریافتی این قلم را بررسی و تأیید می‌کنم.
                        </span>
                    </label>
                </div>
            ` : `
                <p class="tag success" style="margin-top:12px">
                    این قلم به‌طور کامل تحویل شده است.
                </p>
            `}

        </div>
    `;
}

// نمایش فاکتورها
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
            <article class="order-card"
                data-order-id="${Number(order.id)}">

                <div class="order-heading">
                    <h3>فاکتور شماره ${number(order.id)}</h3>
                    ${badge}
                </div>

                <p>
                    <strong>شرکت پخش:</strong>
                    ${escapeHTML(order.supplier_name || "—")}
                </p>

                <div class="order-meta">
                    <span>تاریخ سفارش: ${dateText(order.created_at)}</span>
                    <span>تعداد اقلام: ${number(order.items.length)}</span>
                    <span>درصد تحویل: ${number(order.delivery_progress)}٪</span>
                </div>

                <div class="progress-track">
                    <div class="progress-fill"
                        style="width:${Math.max(0, Math.min(100, order.delivery_progress))}%"></div>
                </div>

                <p class="muted">
                    مجموع سفارش: ${number(order.total_ordered)}
                    |
                    مجموع تحویل: ${number(order.total_delivered)}
                    |
                    باقی‌مانده: ${number(
                        Math.max(0, order.total_ordered - order.total_delivered)
                    )}
                </p>

                <details class="order-details">
                    <summary>مشاهده اقلام و ثبت تحویل</summary>

                    ${order.items.map(renderMedicineItem).join("")}

                    ${order.delivery_status !== "delivered" ? `
                        <div class="delivery-form">
                            <div class="field">
                                <label>توضیحات این مرحله تحویل</label>
                                <textarea rows="2"
                                    data-delivery-notes="${Number(order.id)}"
                                    placeholder="توضیحات اختیاری"></textarea>
                            </div>

                            <p class="muted">
                                فقط اقلامی ثبت می‌شوند که تعداد دریافتی آن‌ها
                                را وارد کرده و تأیید مرحله تحویل را فعال کرده باشید.
                            </p>

                            <button type="button"
                                data-save-delivery="${Number(order.id)}"
                                ${savingOrders.has(Number(order.id)) ? "disabled" : ""}>
                                ثبت تحویل این مرحله
                            </button>
                        </div>
                    ` : ""}
                </details>
            </article>
        `;
    }).join("");
}

// بروزرسانی وضعیت نمایشی یک قلم پس از ورود تعداد
function updateMedicinePreview(card, itemId) {
    const order = orders.find(
        item => Number(item.id) === Number(card.dataset.orderId)
    );

    const medicine = order?.items.find(
        item => Number(item.id) === Number(itemId)
    );

    if (!medicine) return;

    const normalInput = card.querySelector(
        `[data-received="${itemId}"]`
    );

    const offerInput = card.querySelector(
        `[data-offer="${itemId}"]`
    );

    const preview = card.querySelector(
        `[data-preview="${itemId}"]`
    );

    const checkbox = card.querySelector(
        `[data-confirm="${itemId}"]`
    );

    const confirmLabel = card.querySelector(
        `[data-confirm-label="${itemId}"]`
    );

    const status = card.querySelector(
        `[data-item-status="${itemId}"]`
    );

    if (!normalInput || !offerInput || !preview) return;

    const normal = Number(normalInput.value || 0);
    const offer = Number(offerInput.value || 0);
    const currentStage = normal + offer;

    const previousTotal = toNumber(medicine.total_delivered);
    const ordered = toNumber(medicine.quantity);
    const remaining = toNumber(medicine.remaining);

    const finalTotal = previousTotal + currentStage;

    const invalid =
        !Number.isInteger(normal) ||
        !Number.isInteger(offer) ||
        normal < 0 ||
        offer < 0 ||
        currentStage > remaining;

    preview.textContent =
        "مجموع این مرحله: " + number(currentStage) +
        " عدد | مجموع پس از این مرحله: " + number(finalTotal) +
        " از " + number(ordered) +
        " | مانده: " + number(Math.max(0, ordered - finalTotal));

    preview.classList.toggle("invalid", invalid);
    preview.classList.toggle(
        "valid",
        !invalid && currentStage > 0 && checkbox?.checked
    );

    if (confirmLabel) {
        confirmLabel.classList.toggle(
            "confirmed",
            Boolean(checkbox?.checked)
        );
    }

    if (status) {
        const complete = finalTotal >= ordered && !invalid;
        const confirmed = Boolean(checkbox?.checked);

        if (complete && confirmed) {
            status.classList.add("complete");
            status.innerHTML = `
                <span class="status-icon">✓</span>
                تحویل کامل و تأیید شد
            `;
        } else {
            status.classList.remove("complete");

            if (currentStage > 0 && confirmed && !invalid) {
                status.innerHTML = `
                    <span class="status-icon">✓</span>
                    تحویل این مرحله تأیید شد؛
                    مانده ${number(Math.max(0, ordered - finalTotal))}
                `;
            } else if (complete && !confirmed) {
                status.innerHTML = `
                    <span class="status-icon">◷</span>
                    آماده تکمیل؛ منتظر تأیید مرحله
                `;
            } else {
                status.innerHTML = `
                    <span class="status-icon">◷</span>
                    باقی‌مانده ${number(Math.max(0, ordered - finalTotal))}
                `;
            }
        }
    }
}

// تأیید یا لغو تأیید مستقل یک دارو در دیتابیس
async function toggleMedicineConfirmation(itemId, button) {
    const numericItemId = Number(itemId);

    if (confirmingItems.has(numericItemId)) return;

    let order = null;
    let medicine = null;

    for (const currentOrder of orders) {
        const found = currentOrder.items.find(
            item => Number(item.id) === numericItemId
        );

        if (found) {
            order = currentOrder;
            medicine = found;
            break;
        }
    }

    if (!medicine || !order) {
        alert("اطلاعات داروی موردنظر پیدا نشد.");
        return;
    }

    const newValue = medicine.is_confirmed !== true;

    const question = newValue
        ? "آیا از تأیید داروی «" + medicine.medicine_name + "» مطمئن هستی؟"
        : "آیا می‌خواهی تأیید داروی «" + medicine.medicine_name + "» لغو شود؟";

    if (!confirm(question)) return;

    confirmingItems.add(numericItemId);

    if (button) {
        button.disabled = true;
        button.textContent = "...";
    }

    try {
        const result = await db
            .from("pharmacy_order_items")
            .update({
                is_confirmed: newValue
            })
            .eq("id", numericItemId)
            .eq("pharmacy_id", pharmacyId)
            .select("id, is_confirmed")
            .single();

        if (result.error) throw result.error;

        medicine.is_confirmed = result.data.is_confirmed === true;

        renderOrders();

        showMessage(
            newValue
                ? "دارو با موفقیت تأیید شد."
                : "تأیید دارو لغو شد."
        );

    } catch (error) {
        console.error("Medicine confirmation error:", error);

        alert(
            "ذخیره تأیید دارو انجام نشد:\n" +
            (error.message || "خطای نامشخص")
        );

        showMessage("ذخیره تأیید دارو با خطا مواجه شد.", true);

    } finally {
        confirmingItems.delete(numericItemId);
        renderOrders();
    }
}

// نمایش تاریخچه
function renderHistory() {
    const box = $("deliveryHistory");

    if (!deliveryHistory.length) {
        box.innerHTML =
            '<p class="empty">هنوز تحویلی ثبت نشده است.</p>';
        return;
    }

    box.innerHTML = deliveryHistory.map(delivery => {
        const normalTotal = delivery.items.reduce(
            (sum, item) => sum + toNumber(item.received_quantity), 0
        );

        const offerTotal = delivery.items.reduce(
            (sum, item) => sum + toNumber(item.offer_received_quantity), 0
        );

        return `
            <div class="history-item">
                <strong>فاکتور ${number(delivery.purchase_order_id)}</strong>

                <p>شرکت پخش: ${escapeHTML(delivery.supplier_name)}</p>
                <p>زمان ثبت: ${dateTimeText(delivery.delivered_at)}</p>
                <p>تعداد اقلام ثبت‌شده: ${number(delivery.items.length)}</p>

                <p>
                    مجموع تحویل عادی: ${number(normalTotal)}
                    |
                    مجموع اشانتیون: ${number(offerTotal)}
                    |
                    مجموع دریافتی: ${number(normalTotal + offerTotal)}
                </p>

                ${delivery.items.map(item => {
                    const normal = toNumber(item.received_quantity);
                    const offer = toNumber(item.offer_received_quantity);

                    return `
                        <p>
                            ${escapeHTML(item.medicine_name)}:
                            عادی ${number(normal)}،
                            اشانتیون ${number(offer)}،
                            مجموع ${number(normal + offer)}
                            ${item.expiry_date
                                ? "، انقضا: " + dateText(item.expiry_date)
                                : ""}
                        </p>
                    `;
                }).join("")}

                ${delivery.notes
                    ? `<p>توضیحات: ${escapeHTML(delivery.notes)}</p>`
                    : ""}
            </div>
        `;
    }).join("");
}

// بروزرسانی کسری مرتبط با قلم سفارش
async function updateShortageAfterDelivery(item, remaining) {
    const now = new Date().toISOString();

    if (!item.shortage_id) {
        return;
    }

    let updateData;

    if (remaining > 0) {
        updateData = {
            quantity: Math.max(1, Math.ceil(remaining)),
            status: "partial",
            updated_at: now
        };
    } else {
        // به دلیل شرط quantity >= 1، مقدار quantity را صفر نمی‌کنیم.
        updateData = {
            status: "delivered",
            updated_at: now
        };
    }

    const result = await db
        .from("pharmacy_shortages")
        .update(updateData)
        .eq("id", item.shortage_id)
        .eq("pharmacy_id", pharmacyId)
        .select("id");

    if (result.error) throw result.error;

    if (!result.data?.length) {
        throw new Error(
            "به‌روزرسانی کسری داروی " +
            item.medicine_name + " انجام نشد."
        );
    }
}

// محاسبه تکمیل سفارش با احتساب تحویل عادی و اشانتیون
async function calculateOrderCompletion(orderId) {
    const order = orders.find(
        item => Number(item.id) === Number(orderId)
    );

    if (!order) {
        return { complete: false, items: [] };
    }

    const ids = order.items.map(item => item.id);

    if (!ids.length) {
        return { complete: false, items: [] };
    }

    const result = await db
        .from("pharmacy_delivery_items")
        .select(
            "order_item_id, received_quantity, offer_received_quantity"
        )
        .eq("pharmacy_id", pharmacyId)
        .in("order_item_id", ids);

    if (result.error) throw result.error;

    const totals = {};

    for (const row of (result.data || [])) {
        const id = String(row.order_item_id);

        if (!totals[id]) {
            totals[id] = 0;
        }

        totals[id] +=
            toNumber(row.received_quantity) +
            toNumber(row.offer_received_quantity);
    }

    const itemResults = order.items.map(item => {
        const total = totals[String(item.id)] || 0;
        const ordered = toNumber(item.quantity);

        return {
            id: item.id,
            ordered,
            received: total,
            remaining: Math.max(0, ordered - total),
            complete: total >= ordered
        };
    });

    const complete = itemResults.length > 0 &&
        itemResults.every(item => item.complete);

    return {
        complete,
        items: itemResults
    };
}

// ثبت یک مرحله تحویل
async function saveDelivery(orderId, button) {
    const numericOrderId = Number(orderId);

    if (savingOrders.has(numericOrderId)) return;

    const order = orders.find(
        item => Number(item.id) === numericOrderId
    );

    if (!order || order.delivery_status === "delivered") {
        alert("این فاکتور قبلاً به‌طور کامل تحویل شده است.");
        return;
    }

    const card = button.closest("[data-order-id]");

    if (!card) {
        alert("اطلاعات فاکتور پیدا نشد.");
        return;
    }

    const deliveryItems = [];

    for (const item of order.items) {
        if (toNumber(item.remaining) <= 0) continue;

        const receivedInput = card.querySelector(
            `[data-received="${item.id}"]`
        );

        const offerInput = card.querySelector(
            `[data-offer="${item.id}"]`
        );

        const confirmInput = card.querySelector(
            `[data-confirm="${item.id}"]`
        );

        if (!receivedInput || !offerInput) continue;

        const received = Number(receivedInput.value || 0);
        const offer = Number(offerInput.value || 0);

        const expiry = card.querySelector(
            `[data-expiry="${item.id}"]`
        )?.value || null;

        if (!Number.isInteger(received) || received < 0) {
            alert(
                "تعداد تحویل عادی برای " +
                item.medicine_name + " معتبر نیست."
            );
            receivedInput.focus();
            return;
        }

        if (!Number.isInteger(offer) || offer < 0) {
            alert(
                "تعداد اشانتیون برای " +
                item.medicine_name + " معتبر نیست."
            );
            offerInput.focus();
            return;
        }

        const stageTotal = received + offer;

        if (stageTotal > item.remaining) {
            alert(
                "مجموع تحویل عادی و اشانتیون برای " +
                item.medicine_name +
                " بیشتر از مقدار باقی‌مانده است.\n\n" +
                "مقدار باقی‌مانده: " + number(item.remaining) +
                "\nمجموع واردشده: " + number(stageTotal)
            );
            receivedInput.focus();
            return;
        }

        if (stageTotal === 0) continue;

        if (!confirmInput?.checked) {
            alert(
                "لطفاً مقدار دریافتی داروی «" +
                item.medicine_name +
                "» را بررسی و تیک تأیید مرحله تحویل آن را فعال کن."
            );

            confirmInput?.focus();
            return;
        }

        deliveryItems.push({
            item,
            received,
            offer,
            expiry
        });
    }

    if (!deliveryItems.length) {
        alert(
            "برای ثبت تحویل، ابتدا روی مداد دارو کلیک کن، " +
            "تعداد دریافتی را وارد و تأیید مرحله تحویل را فعال کن."
        );
        return;
    }

    savingOrders.add(numericOrderId);
    button.disabled = true;
    button.textContent = "در حال ثبت تحویل...";

    let deliveryId = null;
    let itemsInserted = false;

    try {
        const notes = card.querySelector(
            `[data-delivery-notes="${numericOrderId}"]`
        )?.value.trim() || null;

        // ثبت سربرگ تحویل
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

        // ثبت اقلام تحویل
        const payload = deliveryItems.map(row => ({
            delivery_id: deliveryId,
            pharmacy_id: pharmacyId,
            order_item_id: row.item.id,
            medicine_name: row.item.medicine_name,
            ordered_quantity: toNumber(row.item.quantity),
            received_quantity: row.received,
            offer_received_quantity: row.offer,
            expiry_date: row.expiry
        }));

        const insertResult = await db
            .from("pharmacy_delivery_items")
            .insert(payload);

        if (insertResult.error) throw insertResult.error;

        itemsInserted = true;

        // بروزرسانی کسری‌ها؛ خطای جانبی مانع ثبت تحویل نمی‌شود.
        const shortageErrors = [];

        for (const row of deliveryItems) {
            const newRemaining = Math.max(
                0,
                row.item.remaining - row.received - row.offer
            );

            try {
                await updateShortageAfterDelivery(
                    row.item,
                    newRemaining
                );
            } catch (error) {
                console.error("Shortage update error:", error);

                shortageErrors.push(
                    row.item.medicine_name + ": " + error.message
                );
            }
        }

        const refreshed = await calculateOrderCompletion(order.id);

        let orderStatusError = null;

        if (refreshed.complete) {
            const updateOrder = await db
                .from("pharmacy_purchase_orders")
                .update({
                    status: "delivered",
                    updated_at: new Date().toISOString()
                })
                .eq("id", order.id)
                .eq("pharmacy_id", pharmacyId)
                .select("id");

            if (updateOrder.error) {
                console.error(
                    "Order status update error:",
                    updateOrder.error
                );

                orderStatusError =
                    "وضعیت فاکتور در جدول سفارش بروزرسانی نشد.";
            }
        }

        await loadOrders();
        await loadHistory();

        if (shortageErrors.length || orderStatusError) {
            showMessage(
                "تحویل ثبت شد، اما بعضی اطلاعات جانبی نیاز به بررسی دارند.",
                true
            );

            alert(
                "تحویل در تاریخچه ثبت شد.\n\n" +
                "موارد جانبی نیازمند بررسی:\n" +
                shortageErrors.join("\n") +
                (orderStatusError ? "\n" + orderStatusError : "")
            );
        } else {
            showMessage(
                refreshed.complete
                    ? "تمام اقلام فاکتور تحویل شدند."
                    : "مرحله تحویل با موفقیت ثبت شد."
            );

            alert(
                refreshed.complete
                    ? "تحویل کامل فاکتور ثبت شد."
                    : "تحویل این مرحله ثبت شد. مقدار باقی‌مانده قابل پیگیری است."
            );
        }

    } catch (error) {
        console.error(error);

        let cleanupMessage = "";

        // اگر سربرگ ساخته شده ولی اقلام ثبت نشده‌اند،
        // حذف سربرگ به‌صورت best-effort انجام می‌شود.
        if (deliveryId && !itemsInserted) {
            const cleanup = await db
                .from("pharmacy_deliveries")
                .delete()
                .eq("id", deliveryId)
                .eq("pharmacy_id", pharmacyId);

            if (cleanup.error) {
                console.error("Delivery cleanup error:", cleanup.error);

                cleanupMessage =
                    "\nهمچنین حذف سربرگ ناقص ممکن نشد؛ آن را در دیتابیس بررسی کن.";
            }
        }

        alert(
            "خطا در ثبت تحویل: " +
            (error.message || "خطای نامشخص") +
            cleanupMessage
        );

        showMessage("ثبت تحویل با خطا مواجه شد.", true);

        if (itemsInserted) {
            try {
                await loadOrders();
                await loadHistory();
            } catch (reloadError) {
                console.error(reloadError);
            }
        }

    } finally {
        savingOrders.delete(numericOrderId);
        renderOrders();
    }
}

// بروزرسانی کل صفحه
async function refreshAll() {
    $("ordersList").innerHTML =
        '<p class="empty">در حال بروزرسانی...</p>';

    await loadOrders();
    await loadHistory();

    showMessage("اطلاعات با موفقیت بروزرسانی شد.");
}

// رویدادهای صفحه
function setupEvents() {
    $("refreshBtn").addEventListener("click", async () => {
        try {
            $("refreshBtn").disabled = true;
            await refreshAll();
        } catch (error) {
            console.error(error);
            showMessage(error.message, true);
        } finally {
            $("refreshBtn").disabled = false;
        }
    });

    $("searchInput").addEventListener("input", renderOrders);
    $("statusFilter").addEventListener("change", renderOrders);

    // فیلتر کارت‌های آماری
    document.querySelectorAll("[data-filter]").forEach(button => {
        button.addEventListener("click", () => {
            activeFilter = button.dataset.filter;
            $("statusFilter").value = "all";

            renderStats();
            renderOrders();
        });
    });

    // رویدادهای کلیک در فهرست سفارش‌ها
    $("ordersList").addEventListener("click", event => {
        const confirmButton = event.target.closest(
            "[data-confirm-item]"
        );

        if (confirmButton) {
            toggleMedicineConfirmation(
                confirmButton.dataset.confirmItem,
                confirmButton
            );
            return;
        }

        const editButton = event.target.closest(
            "[data-toggle-editor]"
        );

        if (editButton) {
            const itemId = editButton.dataset.toggleEditor;
            const card = editButton.closest("[data-order-id]");

            const editor = card?.querySelector(
                `[data-editor="${itemId}"]`
            );

            if (!editor) return;

            const willOpen = editor.classList.contains("hidden");

            editor.classList.toggle("hidden", !willOpen);

            editButton.textContent = willOpen ? "×" : "✎";
            editButton.title = willOpen
                ? "بستن ویرایش"
                : "ویرایش مقدار تحویل";

            return;
        }

        const saveButton = event.target.closest(
            "[data-save-delivery]"
        );

        if (saveButton) {
            saveDelivery(
                Number(saveButton.dataset.saveDelivery),
                saveButton
            );
        }
    });

    // تغییر تعداد: تأیید مرحله تحویل باطل می‌شود.
    $("ordersList").addEventListener("input", event => {
        const input = event.target;

        const itemId = input.dataset.received || input.dataset.offer;

        if (!itemId) return;

        const card = input.closest("[data-order-id]");
        if (!card) return;

        const checkbox = card.querySelector(
            `[data-confirm="${itemId}"]`
        );

        if (checkbox) {
            checkbox.checked = false;
        }

        updateMedicinePreview(card, itemId);
    });

    // ثبت تأیید مرحله تحویل
    $("ordersList").addEventListener("change", event => {
        const checkbox = event.target;

        if (!checkbox.matches("[data-confirm]")) return;

        const itemId = checkbox.dataset.confirm;
        const card = checkbox.closest("[data-order-id]");

        if (!card) return;

        const normalInput = card.querySelector(
            `[data-received="${itemId}"]`
        );

        const offerInput = card.querySelector(
            `[data-offer="${itemId}"]`
        );

        const normal = Number(normalInput?.value || 0);
        const offer = Number(offerInput?.value || 0);

        if (checkbox.checked && normal + offer <= 0) {
            checkbox.checked = false;

            alert("ابتدا مقدار واقعی دریافتی را وارد کن.");
            return;
        }

        updateMedicinePreview(card, itemId);
    });
}

// راه‌اندازی اولیه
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

        showMessage(
            "اتصال برقرار است و اطلاعات تحویل بارگذاری شد."
        );

        if (INVENTORY_ENABLED) {
            // اتصال انبار در مرحله راه‌اندازی دیتابیس انبار انجام می‌شود.
        }

    } catch (error) {
        console.error(error);

        showMessage(
            "خطا: " + (error.message || "خطای نامشخص"),
            true
        );

        $("ordersList").innerHTML =
            '<p class="empty">دریافت فاکتورها با خطا مواجه شد.</p>';

        $("deliveryHistory").innerHTML =
            '<p class="empty">دریافت تاریخچه با خطا مواجه شد.</p>';
    }
}

setupEvents();
init();

})();
