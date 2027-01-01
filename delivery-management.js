(() => {
"use strict";

const $ = id => document.getElementById(id);
const CONFIG = window.ARIANET_CONFIG;

const INVENTORY_ENABLED = false;

let db;
let pharmacyId;
let currentUser;

let orders = [];
let deliveryHistory = [];
let registeredInvoices = [];

let activeFilter = "pending";

let savingOrders = new Set();
let confirmingItems = new Set();
let editingInvoices = new Set();
let deletingInvoices = new Set();

let pendingConfirmedItems = new Set();

/* =====================================================
   استایل اجباری دکمه‌های تأیید و ویرایش
===================================================== */

function injectDeliveryStyles() {
    if (document.getElementById("delivery-force-styles")) return;

    const style = document.createElement("style");
    style.id = "delivery-force-styles";

    style.textContent = `
        #ordersList .medicine-row {
            display: block !important;
            width: 100% !important;
            padding: 15px !important;
            margin: 12px 0 !important;
            background: #fff !important;
            border: 1px solid #e1e6ee !important;
            border-radius: 12px !important;
            overflow: visible !important;
            box-sizing: border-box !important;
        }

        #ordersList .medicine-check-row {
            display: flex !important;
            flex-wrap: wrap !important;
            align-items: center !important;
            justify-content: space-between !important;
            gap: 12px !important;
            width: 100% !important;
            visibility: visible !important;
            opacity: 1 !important;
        }

        #ordersList .medicine-check-info {
            display: flex !important;
            flex-wrap: wrap !important;
            align-items: center !important;
            gap: 8px !important;
        }

        #ordersList .medicine-actions {
            display: flex !important;
            flex-direction: row !important;
            flex-wrap: wrap !important;
            align-items: center !important;
            gap: 10px !important;
            visibility: visible !important;
            opacity: 1 !important;
            overflow: visible !important;
        }

        #ordersList .edit-medicine-btn,
        #ordersList .confirm-medicine-btn {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            visibility: visible !important;
            opacity: 1 !important;
            position: relative !important;
            width: auto !important;
            min-width: 44px !important;
            min-height: 40px !important;
            padding: 8px 14px !important;
            border-radius: 9px !important;
            cursor: pointer !important;
            font-family: inherit !important;
            font-size: 13px !important;
            font-weight: 700 !important;
            z-index: 2 !important;
            flex-shrink: 0 !important;
        }

        #ordersList .edit-medicine-btn {
            background: #edf1f7 !important;
            color: #263b59 !important;
            border: 1px solid #dce3ed !important;
        }

        #ordersList .confirm-medicine-btn {
            min-width: 105px !important;
            background: #1769aa !important;
            color: #fff !important;
            border: 1px solid #1769aa !important;
        }

        #ordersList .confirm-medicine-btn.confirmed {
            background: #23876a !important;
            border-color: #23876a !important;
            color: #fff !important;
        }

        #ordersList .medicine-editor.hidden {
            display: none !important;
        }

        #ordersList .medicine-editor:not(.hidden) {
            display: block !important;
            visibility: visible !important;
        }

        @media(max-width:600px) {
            #ordersList .medicine-check-row {
                align-items: flex-start !important;
                flex-direction: column !important;
            }

            #ordersList .medicine-actions {
                width: 100% !important;
            }

            #ordersList .confirm-medicine-btn {
                flex: 1 !important;
            }
        }
    `;

    document.head.appendChild(style);
}

/* =====================================================
   توابع عمومی
===================================================== */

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
        .replace(/ك/g, "ک")
        .replace(/\s+/g, " ");
}

function showMessage(message, error = false) {
    const el = $("connectionStatus");

    if (!el) return;

    el.textContent = message;
    el.style.background = error ? "#fdeaea" : "#eef5f1";
    el.style.color = error ? "#b33a3a" : "#24744d";
}

function todayString() {
    return new Date().toDateString();
}

function getTodayOrderIds() {
    return new Set(
        deliveryHistory
            .filter(item =>
                item.delivered_at &&
                new Date(item.delivered_at).toDateString() === todayString()
            )
            .map(item => Number(item.purchase_order_id))
    );
}

function getOrderById(orderId) {
    return orders.find(
        order => Number(order.id) === Number(orderId)
    );
}

function getRegisteredInvoiceById(invoiceId) {
    return registeredInvoices.find(
        invoice => Number(invoice.id) === Number(invoiceId)
    );
}

/* =====================================================
   اتصال به دیتابیس و شناسایی داروخانه
===================================================== */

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

/* =====================================================
   بارگذاری سفارش‌ها و محاسبه تحویل قبلی
===================================================== */

async function loadOrders() {
    const result = await db
        .from("pharmacy_purchase_orders")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .order("created_at", { ascending: false })
        .limit(200);

    if (result.error) throw result.error;

    const loadedOrders = [];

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
                    "order_item_id,received_quantity,offer_received_quantity,expiry_date,created_at"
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
                totals[key].offer += toNumber(row.offer_received_quantity);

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
            ? Math.min(
                100,
                Math.round(totalDelivered / totalOrdered * 100)
            )
            : 0;

        loadedOrders.push({
            ...order,
            items: calculatedItems,
            delivery_status: deliveryStatus,
            total_ordered: totalOrdered,
            total_delivered: totalDelivered,
            delivery_progress: progress
        });
    }

    orders = loadedOrders;

    renderStats();
    renderOrders();
}

/* =====================================================
   بارگذاری فاکتورهای ثبت‌شده
===================================================== */

async function loadRegisteredInvoices() {
    const result = await db
        .from("pharmacy_deliveries")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .eq("is_finalized", true)
        .order("delivered_at", { ascending: false })
        .limit(200);

    if (result.error) throw result.error;

    const invoices = [];

    for (const header of (result.data || [])) {
        const itemsResult = await db
            .from("pharmacy_delivery_items")
            .select("*")
            .eq("delivery_id", header.id)
            .eq("pharmacy_id", pharmacyId)
            .order("id", { ascending: true });

        if (itemsResult.error) throw itemsResult.error;

        const order = getOrderById(header.purchase_order_id);
        const invoiceItems = itemsResult.data || [];

        const invoiceComplete = invoiceItems.length > 0 &&
            invoiceItems.every(item =>
                toNumber(item.received_quantity) +
                toNumber(item.offer_received_quantity) >=
                toNumber(item.ordered_quantity)
            );

        const normalTotal = invoiceItems.reduce(
            (sum, item) => sum + toNumber(item.received_quantity), 0
        );

        const offerTotal = invoiceItems.reduce(
            (sum, item) => sum + toNumber(item.offer_received_quantity), 0
        );

        invoices.push({
            ...header,
            items: invoiceItems,
            supplier_name: order?.supplier_name || "شرکت پخش",
            order,
            normal_total: normalTotal,
            offer_total: offerTotal,
            received_total: normalTotal + offerTotal,
            invoice_complete: invoiceComplete
        });
    }

    registeredInvoices = invoices;

    renderRegisteredInvoices();
    renderStats();
}

/* =====================================================
   بارگذاری تاریخچه
===================================================== */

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

        const order = getOrderById(delivery.purchase_order_id);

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

/* =====================================================
   آمار
===================================================== */

function renderStats() {
    const pending = orders.filter(
        order => order.delivery_status === "pending"
    ).length;

    const delivered = orders.filter(
        order => order.delivery_status === "delivered"
    ).length;

    const partial = orders.filter(
        order => order.delivery_status === "partial"
    ).length;

    const today = deliveryHistory.filter(item =>
        item.delivered_at &&
        new Date(item.delivered_at).toDateString() === todayString()
    ).length;

    $("pendingCount").textContent = number(pending);
    $("deliveredCount").textContent = number(delivered);
    $("partialCount").textContent = number(partial);
    $("todayCount").textContent = number(today);

    document.querySelectorAll("[data-filter]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.filter === activeFilter
        );
    });

    const completeInvoices = registeredInvoices.filter(
        invoice => invoice.invoice_complete
    ).length;

    $("registeredCompleteCount").textContent =
        number(completeInvoices);

    $("registeredIncompleteCount").textContent =
        number(registeredInvoices.length - completeInvoices);
}

/* =====================================================
   فیلتر فاکتورهای دریافتی
===================================================== */

function getFilteredOrders() {
    const search = normalize($("searchInput").value);
    const status = $("statusFilter").value;
    const todayIds = getTodayOrderIds();

    return orders.filter(order => {
        const statusMatch =
            status === "all" ||
            order.delivery_status === status;

        let filterMatch = true;

        if (activeFilter === "today") {
            filterMatch = todayIds.has(Number(order.id));
        } else if (activeFilter !== "all") {
            filterMatch = order.delivery_status === activeFilter;
        }

        const searchable = normalize(
            (order.supplier_name || "") + " " +
            order.items.map(item => item.medicine_name).join(" ")
        );

        return statusMatch &&
            filterMatch &&
            searchable.includes(search);
    });
}

/* =====================================================
   نمایش وضعیت هر دارو
===================================================== */

function renderMedicineStatus(item) {
    const remaining = toNumber(item.remaining);
    const received = toNumber(item.total_delivered);

    if (remaining === 0) {
        return `
            <span class="medicine-check-status complete">
                <span class="status-icon">✓</span>
                تحویل کامل
            </span>
        `;
    }

    if (received > 0) {
        return `
            <span class="medicine-check-status">
                <span class="status-icon">◷</span>
                تحویل ناقص؛ مانده ${number(remaining)} عدد
            </span>
        `;
    }

    return `
        <span class="medicine-check-status">
            <span class="status-icon">◷</span>
            در انتظار تحویل؛ ${number(remaining)} عدد
        </span>
    `;
}

/* =====================================================
   نمایش هر قلم سفارش
===================================================== */

function renderMedicineItem(item) {
    const id = Number(item.id);
    const remaining = toNumber(item.remaining);
    const isConfirmed = pendingConfirmedItems.has(id);

    return `
    <div class="medicine-row" data-delivery-item="${id}">

        <h4>${escapeHTML(item.medicine_name)}</h4>

        <div class="medicine-info">
            <span>تعداد درخواستی: ${number(item.quantity)}</span>
            <span>تحویل قبلی: ${number(item.total_delivered)}</span>
            <span>مانده سفارش: ${number(remaining)}</span>
            <span>تاریخ انقضا: ${dateText(item.display_expiry_date)}</span>
        </div>

        <div class="medicine-check-row">

            <div class="medicine-check-info">
                ${renderMedicineStatus(item)}

                <span
                    class="tag ${isConfirmed ? "success" : "warning"}"
                    data-confirm-status="${id}">
                    ${isConfirmed ? "✓ این قلم تأیید شده" : "تأیید نشده"}
                </span>
            </div>

            <div class="medicine-actions">

                <button
                    type="button"
                    class="edit-medicine-btn"
                    data-toggle-editor="${id}"
                    title="ویرایش تعداد و تاریخ انقضا"
                    aria-label="ویرایش ${escapeHTML(item.medicine_name)}">
                    ✎
                </button>

                <button
                    type="button"
                    class="confirm-medicine-btn ${isConfirmed ? "confirmed" : ""}"
                    data-confirm-item="${id}"
                    title="تأیید مستقل این دارو">
                    ${isConfirmed ? "✓ تأیید شد" : "✓ تأیید"}
                </button>

            </div>
        </div>

        <div class="medicine-editor hidden" data-editor="${id}">

            <p class="medicine-editor-title">
                ویرایش مقدار دریافتی این دارو
            </p>

            <div class="delivery-inputs">

                <div class="field">
                    <label>تعداد تحویل عادی</label>
                    <input
                        type="number"
                        min="0"
                        max="${remaining}"
                        step="1"
                        inputmode="numeric"
                        data-received="${id}"
                        value="0">
                </div>

                <div class="field">
                    <label>تعداد اشانتیون</label>
                    <input
                        type="number"
                        min="0"
                        max="${remaining}"
                        step="1"
                        inputmode="numeric"
                        data-offer="${id}"
                        value="0">
                </div>

                <div class="field">
                    <label>تاریخ انقضای محموله</label>
                    <input
                        type="date"
                        data-expiry="${id}">
                </div>

            </div>

            <div class="delivery-total" data-preview="${id}">
                مانده قابل تحویل: ${number(remaining)} عدد
            </div>

            <p class="muted">
                پس از تغییر اطلاعات، تأیید این دارو باید دوباره انجام شود.
            </p>

        </div>

    </div>
    `;
}

/* =====================================================
   نمایش فاکتورهای دریافتی
===================================================== */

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
            ? '<span class="tag success">تحویل کامل سفارش</span>'
            : order.delivery_status === "partial"
                ? '<span class="tag warning">تحویل ناقص سفارش</span>'
                : '<span class="tag">در انتظار تحویل</span>';

        const confirmedCount = order.items.filter(item =>
            pendingConfirmedItems.has(Number(item.id))
        ).length;

        return `
        <article class="order-card" data-order-id="${Number(order.id)}">

            <div class="order-heading">
                <h3>فاکتور سفارش شماره ${number(order.id)}</h3>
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
                    style="width:${Math.max(0, Math.min(100, order.delivery_progress))}%">
                </div>
            </div>

            <p class="muted">
                مجموع سفارش: ${number(order.total_ordered)}
                |
                مجموع تحویل: ${number(order.total_delivered)}
                |
                باقی‌مانده: ${number(Math.max(0, order.total_ordered - order.total_delivered))}
            </p>

            <details class="order-details">

                <summary>
                    مشاهده اقلام و بررسی فاکتور
                    (${number(confirmedCount)} از ${number(order.items.length)} قلم تأیید شده)
                </summary>

                ${order.items.map(renderMedicineItem).join("")}

                ${order.items.length ? `
                <div class="delivery-form">

                    <div class="field">
                        <label>توضیحات فاکتور دریافتی</label>
                        <textarea
                            rows="2"
                            data-delivery-notes="${Number(order.id)}"
                            placeholder="توضیحات اختیاری">
                        </textarea>
                    </div>

                    <p class="muted">
                        برای ثبت نهایی، باید دکمه تأیید کنار تمام داروها را جداگانه بزنی.
                        تأیید مستقل از مداد است و نیازی به باز کردن بخش ویرایش ندارد.
                    </p>

                    <button
                        type="button"
                        data-save-delivery="${Number(order.id)}"
                        ${savingOrders.has(Number(order.id)) ? "disabled" : ""}>
                        ثبت نهایی فاکتور
                    </button>

                </div>
                ` : `
                    <p class="empty">این سفارش قلمی ندارد.</p>
                `}

            </details>
        </article>
        `;
    }).join("");
}

/* =====================================================
   بازبینی زنده تعدادها
===================================================== */

function updateMedicinePreview(card, itemId) {
    const order = getOrderById(card.dataset.orderId);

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

    if (!normalInput || !offerInput || !preview) return;

    const normal = Number(normalInput.value || 0);
    const offer = Number(offerInput.value || 0);

    const stageTotal = normal + offer;
    const previousTotal = toNumber(medicine.total_delivered);
    const ordered = toNumber(medicine.quantity);
    const remaining = toNumber(medicine.remaining);

    const finalTotal = previousTotal + stageTotal;

    const invalid =
        !Number.isInteger(normal) ||
        !Number.isInteger(offer) ||
        normal < 0 ||
        offer < 0 ||
        stageTotal > remaining;

    preview.textContent =
        "مجموع این مرحله: " + number(stageTotal) +
        " عدد | مجموع پس از این مرحله: " + number(finalTotal) +
        " از " + number(ordered) +
        " | مانده: " + number(Math.max(0, ordered - finalTotal));

    preview.classList.toggle("invalid", invalid);
    preview.classList.toggle("valid", !invalid);
}

/* =====================================================
   تأیید مستقل هر قلم
   بدون بازسازی کل فاکتور
===================================================== */

function toggleMedicineConfirmation(itemId, button) {
    const id = Number(itemId);

    if (confirmingItems.has(id)) return;

    const order = orders.find(currentOrder =>
        currentOrder.items.some(item => Number(item.id) === id)
    );

    const medicine = order?.items.find(
        item => Number(item.id) === id
    );

    if (!medicine) {
        alert("اطلاعات داروی موردنظر پیدا نشد.");
        return;
    }

    const isConfirmed = pendingConfirmedItems.has(id);

    const accepted = confirm(
        isConfirmed
            ? `آیا تأیید داروی «${medicine.medicine_name}» لغو شود؟`
            : `آیا اطلاعات داروی «${medicine.medicine_name}» را بررسی و تأیید می‌کنی؟`
    );

    if (!accepted) return;

    confirmingItems.add(id);

    try {
        if (isConfirmed) {
            pendingConfirmedItems.delete(id);
        } else {
            pendingConfirmedItems.add(id);
        }

        const nowConfirmed = pendingConfirmedItems.has(id);
        const card = button.closest("[data-order-id]");

        button.classList.toggle("confirmed", nowConfirmed);
        button.textContent = nowConfirmed
            ? "✓ تأیید شد"
            : "✓ تأیید";

        button.style.setProperty("display", "inline-flex", "important");
        button.style.setProperty("visibility", "visible", "important");
        button.style.setProperty("opacity", "1", "important");

        const status = card?.querySelector(
            `[data-confirm-status="${id}"]`
        );

        if (status) {
            status.className = nowConfirmed
                ? "tag success"
                : "tag warning";

            status.textContent = nowConfirmed
                ? "✓ این قلم تأیید شده"
                : "تأیید نشده";
        }

        const summary = card?.querySelector(".order-details summary");

        if (summary) {
            const confirmedCount = order.items.filter(item =>
                pendingConfirmedItems.has(Number(item.id))
            ).length;

            summary.textContent =
                `مشاهده اقلام و بررسی فاکتور ` +
                `(${number(confirmedCount)} از ${number(order.items.length)} قلم تأیید شده)`;
        }

        showMessage(
            nowConfirmed
                ? "دارو تأیید شد."
                : "تأیید دارو لغو شد."
        );

    } finally {
        confirmingItems.delete(id);
    }
}

/* =====================================================
   ثبت نهایی فاکتور
===================================================== */

async function saveDelivery(orderId, button) {
    const id = Number(orderId);

    if (savingOrders.has(id)) return;

    const order = getOrderById(id);

    if (!order) {
        alert("فاکتور پیدا نشد.");
        return;
    }

    if (!order.items.length) {
        alert("این فاکتور هیچ قلمی ندارد.");
        return;
    }

    const card = button.closest("[data-order-id]");

    if (!card) {
        alert("اطلاعات فاکتور پیدا نشد.");
        return;
    }

    const deliveryItems = [];

    for (const item of order.items) {
        const itemId = Number(item.id);

        if (!pendingConfirmedItems.has(itemId)) {
            alert(
                `داروی «${item.medicine_name}» هنوز تأیید نشده است.\n` +
                "لطفاً دکمه تأیید کنار همان دارو را بزن."
            );

            const confirmButton = card.querySelector(
                `[data-confirm-item="${itemId}"]`
            );

            confirmButton?.scrollIntoView({
                behavior: "smooth",
                block: "center"
            });

            confirmButton?.focus();
            return;
        }

        const normalInput = card.querySelector(
            `[data-received="${itemId}"]`
        );

        const offerInput = card.querySelector(
            `[data-offer="${itemId}"]`
        );

        const expiryInput = card.querySelector(
            `[data-expiry="${itemId}"]`
        );

        if (!normalInput || !offerInput) {
            alert("اطلاعات یکی از اقلام فاکتور قابل خواندن نیست.");
            return;
        }

        const received = Number(normalInput.value || 0);
        const offer = Number(offerInput.value || 0);

        if (
            !Number.isInteger(received) ||
            !Number.isInteger(offer) ||
            received < 0 ||
            offer < 0
        ) {
            alert(
                `تعداد واردشده برای «${item.medicine_name}» معتبر نیست.`
            );
            normalInput.focus();
            return;
        }

        const stageTotal = received + offer;
        const remaining = toNumber(item.remaining);

        if (stageTotal > remaining) {
            alert(
                `مجموع تحویل عادی و اشانتیون برای «${item.medicine_name}» بیشتر از مانده سفارش است.\n` +
                `مانده مجاز: ${number(remaining)} عدد`
            );
            normalInput.focus();
            return;
        }

        deliveryItems.push({
            item,
            received,
            offer,
            expiry: expiryInput?.value || null
        });
    }

    savingOrders.add(id);

    button.disabled = true;
    button.textContent = "در حال ثبت فاکتور...";

    let deliveryId = null;
    let itemsInserted = false;

    try {
        const notes = card.querySelector(
            `[data-delivery-notes="${id}"]`
        )?.value.trim() || null;

        const headerResult = await db
            .from("pharmacy_deliveries")
            .insert({
                pharmacy_id: pharmacyId,
                purchase_order_id: order.id,
                delivered_at: new Date().toISOString(),
                notes,
                created_by: currentUser.id,
                is_finalized: false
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
            ordered_quantity: toNumber(row.item.quantity),
            received_quantity: row.received,
            offer_received_quantity: row.offer,
            expiry_date: row.expiry,
            is_confirmed: true
        }));

        const insertResult = await db
            .from("pharmacy_delivery_items")
            .insert(payload);

        if (insertResult.error) throw insertResult.error;

        itemsInserted = true;

        const finalizeResult = await db
            .from("pharmacy_deliveries")
            .update({
                is_finalized: true
            })
            .eq("id", deliveryId)
            .eq("pharmacy_id", pharmacyId)
            .select("id")
            .single();

        if (finalizeResult.error) {
            throw new Error(
                "اقلام ذخیره شدند اما نهایی‌سازی فاکتور انجام نشد. " +
                "برای جلوگیری از ثبت تکراری، دوباره ثبت نکن و صفحه را بروزرسانی کن. " +
                finalizeResult.error.message
            );
        }

        for (const row of deliveryItems) {
            pendingConfirmedItems.delete(Number(row.item.id));
        }

        await refreshAll();

        showMessage("فاکتور با موفقیت ثبت نهایی شد.");

        alert(
            "فاکتور با موفقیت ثبت شد.\n" +
            "تمام تأییدهای اقلام در دیتابیس ذخیره شدند."
        );

    } catch (error) {
        console.error("Save delivery error:", error);

        if (deliveryId && !itemsInserted) {
            const cleanup = await db
                .from("pharmacy_deliveries")
                .delete()
                .eq("id", deliveryId)
                .eq("pharmacy_id", pharmacyId);

            if (cleanup.error) {
                console.error("Header cleanup error:", cleanup.error);
            }
        }

        if (itemsInserted) {
            alert(
                "اقلام فاکتور در دیتابیس ذخیره شده‌اند، اما نهایی‌سازی کامل نشده است.\n\n" +
                "برای جلوگیری از دوباره‌شماری، دوباره ثبت نکن. صفحه را بروزرسانی کن و بخش فاکتورهای ثبت‌شده را بررسی کن.\n\n" +
                (error.message || "")
            );

            try {
                await refreshAll();
            } catch (refreshError) {
                console.error(refreshError);
            }

        } else {
            alert(
                "ثبت فاکتور انجام نشد:\n" +
                (error.message || "خطای نامشخص")
            );
        }

        showMessage("ثبت فاکتور با خطا مواجه شد.", true);

    } finally {
        savingOrders.delete(id);
        renderOrders();
    }
}

/* =====================================================
   فیلتر فاکتورهای ثبت‌شده
===================================================== */

function getFilteredRegisteredInvoices() {
    const search = normalize($("registeredSearchInput").value);

    return registeredInvoices.filter(invoice => {
        const searchable = normalize(
            invoice.id + " " +
            invoice.purchase_order_id + " " +
            invoice.supplier_name + " " +
            invoice.items.map(item => item.medicine_name).join(" ")
        );

        return searchable.includes(search);
    });
}

/* =====================================================
   نمایش فاکتورهای ثبت‌شده
===================================================== */

function renderRegisteredInvoices() {
    const box = $("registeredInvoices");
    const filtered = getFilteredRegisteredInvoices();

    $("registeredResultCount").textContent =
        number(filtered.length) + " فاکتور";

    const completeCount = registeredInvoices.filter(
        invoice => invoice.invoice_complete
    ).length;

    $("registeredCompleteCount").textContent =
        number(completeCount);

    $("registeredIncompleteCount").textContent =
        number(registeredInvoices.length - completeCount);

    if (!filtered.length) {
        box.innerHTML =
            '<p class="empty">فاکتور ثبت‌شده‌ای با این مشخصات پیدا نشد.</p>';
        return;
    }

    box.innerHTML = filtered.map(invoice => {
        const id = Number(invoice.id);
        const complete = invoice.invoice_complete;

        return `
        <article
            class="invoice-card ${complete ? "complete" : "incomplete"}"
            data-registered-invoice="${id}">

            <div class="order-heading">
                <h3>فاکتور ثبت‌شده شماره ${number(id)}</h3>

                <span class="tag ${complete ? "success" : "warning"}">
                    ${complete ? "فاکتور کامل" : "فاکتور ناقص"}
                </span>
            </div>

            <p>
                <strong>شرکت پخش:</strong>
                ${escapeHTML(invoice.supplier_name)}
            </p>

            <div class="order-meta">
                <span>شماره سفارش: ${number(invoice.purchase_order_id)}</span>
                <span>تاریخ ثبت: ${dateTimeText(invoice.delivered_at)}</span>
                <span>تعداد اقلام: ${number(invoice.items.length)}</span>
            </div>

            <div class="invoice-summary">
                <span>تحویل عادی: ${number(invoice.normal_total)}</span>
                <span>اشانتیون: ${number(invoice.offer_total)}</span>
                <strong>مجموع: ${number(invoice.received_total)}</strong>
            </div>

            <details class="order-details">
                <summary>مشاهده و ویرایش اقلام همین فاکتور</summary>

                ${invoice.items.map(item => {
                    const itemId = Number(item.id);

                    const total =
                        toNumber(item.received_quantity) +
                        toNumber(item.offer_received_quantity);

                    const ordered = toNumber(item.ordered_quantity);
                    const itemComplete = total >= ordered;

                    return `
                    <div class="invoice-item"
                        data-invoice-item="${itemId}">

                        <strong>${escapeHTML(item.medicine_name)}</strong>

                        <div class="medicine-info" style="margin-top:8px">
                            <span>تعداد سفارش: ${number(ordered)}</span>
                            <span>تحویل عادی: ${number(item.received_quantity)}</span>
                            <span>اشانتیون: ${number(item.offer_received_quantity)}</span>
                            <span>مجموع: ${number(total)}</span>
                            <span>انقضا: ${dateText(item.expiry_date)}</span>

                            <span class="tag ${itemComplete ? "success" : "warning"}">
                                ${itemComplete ? "کامل" : "ناقص"}
                            </span>
                        </div>

                        <div class="invoice-edit-grid">

                            <div class="field">
                                <label>تعداد عادی</label>
                                <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    data-edit-normal="${itemId}"
                                    value="${toNumber(item.received_quantity)}">
                            </div>

                            <div class="field">
                                <label>تعداد اشانتیون</label>
                                <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    data-edit-offer="${itemId}"
                                    value="${toNumber(item.offer_received_quantity)}">
                            </div>

                            <div class="field">
                                <label>تاریخ انقضا</label>
                                <input
                                    type="date"
                                    data-edit-expiry="${itemId}"
                                    value="${escapeHTML(item.expiry_date || "")}">
                            </div>

                        </div>

                        <div class="invoice-item-actions">
                            <button
                                type="button"
                                class="small-button"
                                data-save-invoice-item="${itemId}">
                                ذخیره تغییرات این قلم
                            </button>

                            <span class="muted"
                                data-edit-feedback="${itemId}">
                            </span>
                        </div>

                    </div>
                    `;
                }).join("")}

                <div class="field" style="margin-top:12px">
                    <label>توضیحات فاکتور</label>
                    <textarea
                        rows="2"
                        data-edit-invoice-notes="${id}">${escapeHTML(invoice.notes || "")}</textarea>
                </div>

                <div class="invoice-actions">
                    <button
                        type="button"
                        class="light-button"
                        data-save-invoice-notes="${id}">
                        ذخیره توضیحات فاکتور
                    </button>
                </div>

            </details>

            <div class="invoice-actions">
                <button
                    type="button"
                    class="danger"
                    data-delete-invoice="${id}">
                    حذف فاکتور
                </button>
            </div>

        </article>
        `;
    }).join("");
}

/* =====================================================
   ویرایش قلم فاکتور ثبت‌شده
===================================================== */

async function saveRegisteredInvoiceItem(invoiceId, itemId, button) {
    const invoice = getRegisteredInvoiceById(invoiceId);

    if (!invoice) {
        alert("فاکتور پیدا نشد.");
        return;
    }

    const item = invoice.items.find(
        row => Number(row.id) === Number(itemId)
    );

    if (!item) {
        alert("قلم فاکتور پیدا نشد.");
        return;
    }

    const card = button.closest("[data-registered-invoice]");

    const normalInput = card.querySelector(
        `[data-edit-normal="${itemId}"]`
    );

    const offerInput = card.querySelector(
        `[data-edit-offer="${itemId}"]`
    );

    const expiryInput = card.querySelector(
        `[data-edit-expiry="${itemId}"]`
    );

    const normal = Number(normalInput.value);
    const offer = Number(offerInput.value);

    if (
        !Number.isInteger(normal) ||
        !Number.isInteger(offer) ||
        normal < 0 ||
        offer < 0
    ) {
        alert("تعدادها باید عدد صحیح و صفر یا بیشتر باشند.");
        return;
    }

    const orderItem = invoice.order?.items.find(
        row => Number(row.id) === Number(item.order_item_id)
    );

    if (!orderItem) {
        alert("قلم متناظر در سفارش اصلی پیدا نشد.");
        return;
    }

    const otherRows = await db
        .from("pharmacy_delivery_items")
        .select("id,received_quantity,offer_received_quantity")
        .eq("pharmacy_id", pharmacyId)
        .eq("order_item_id", item.order_item_id)
        .neq("id", item.id);

    if (otherRows.error) {
        alert(
            "بررسی مجموع تحویل‌های قبلی ممکن نشد:\n" +
            otherRows.error.message
        );
        return;
    }

    const receivedElsewhere = (otherRows.data || []).reduce(
        (sum, row) =>
            sum +
            toNumber(row.received_quantity) +
            toNumber(row.offer_received_quantity),
        0
    );

    const ordered = toNumber(orderItem.quantity);

    if (receivedElsewhere + normal + offer > ordered) {
        const maxAllowed = Math.max(0, ordered - receivedElsewhere);

        alert(
            "مجموع تحویل این دارو در تمام فاکتورها از سفارش اصلی بیشتر می‌شود.\n" +
            "حداکثر مقدار مجاز برای این فاکتور: " +
            number(maxAllowed)
        );

        return;
    }

    button.disabled = true;
    button.textContent = "در حال ذخیره...";

    try {
        const update = await db
            .from("pharmacy_delivery_items")
            .update({
                received_quantity: normal,
                offer_received_quantity: offer,
                expiry_date: expiryInput.value || null,
                is_confirmed: true
            })
            .eq("id", item.id)
            .eq("delivery_id", invoice.id)
            .eq("pharmacy_id", pharmacyId)
            .select("id")
            .single();

        if (update.error) throw update.error;

        await refreshAll();

        showMessage("تغییرات قلم فاکتور ذخیره شد.");

    } catch (error) {
        console.error(error);

        alert(
            "ذخیره تغییرات انجام نشد:\n" +
            (error.message || "خطای نامشخص")
        );

        showMessage("خطا در ویرایش قلم فاکتور.", true);

    } finally {
        button.disabled = false;
        button.textContent = "ذخیره تغییرات این قلم";
    }
}

/* =====================================================
   ویرایش توضیحات فاکتور
===================================================== */

async function saveRegisteredInvoiceNotes(invoiceId, button) {
    const card = button.closest("[data-registered-invoice]");

    const textarea = card.querySelector(
        `[data-edit-invoice-notes="${invoiceId}"]`
    );

    button.disabled = true;

    try {
        const result = await db
            .from("pharmacy_deliveries")
            .update({
                notes: textarea.value.trim() || null
            })
            .eq("id", invoiceId)
            .eq("pharmacy_id", pharmacyId)
            .eq("is_finalized", true)
            .select("id")
            .single();

        if (result.error) throw result.error;

        await refreshAll();

        showMessage("توضیحات فاکتور ذخیره شد.");

    } catch (error) {
        console.error(error);

        alert(
            "ذخیره توضیحات انجام نشد:\n" +
            (error.message || "")
        );

    } finally {
        button.disabled = false;
    }
}

/* =====================================================
   حذف فاکتور ثبت‌شده
===================================================== */

async function deleteRegisteredInvoice(invoiceId, button) {
    const id = Number(invoiceId);

    if (deletingInvoices.has(id)) return;

    const invoice = getRegisteredInvoiceById(id);

    if (!invoice) {
        alert("فاکتور پیدا نشد.");
        return;
    }

    const accepted = confirm(
        `آیا از حذف فاکتور شماره ${number(id)} مطمئنی؟\n\n` +
        "تمام اقلام این فاکتور نیز حذف خواهند شد."
    );

    if (!accepted) return;

    deletingInvoices.add(id);

    button.disabled = true;
    button.textContent = "در حال حذف...";

    try {
        const itemsDelete = await db
            .from("pharmacy_delivery_items")
            .delete()
            .eq("delivery_id", id)
            .eq("pharmacy_id", pharmacyId);

        if (itemsDelete.error) throw itemsDelete.error;

        const headerDelete = await db
            .from("pharmacy_deliveries")
            .delete()
            .eq("id", id)
            .eq("pharmacy_id", pharmacyId)
            .select("id")
            .single();

        if (headerDelete.error) {
            throw new Error(
                "اقلام حذف شدند اما سربرگ حذف نشد: " +
                headerDelete.error.message
            );
        }

        await refreshAll();

        showMessage("فاکتور و اقلام آن حذف شدند.");

    } catch (error) {
        console.error(error);

        alert(
            "حذف فاکتور با خطا مواجه شد:\n" +
            (error.message || "خطای نامشخص") +
            "\nصفحه را بروزرسانی و وضعیت فاکتور را بررسی کن."
        );

        showMessage("خطا در حذف فاکتور.", true);

        try {
            await refreshAll();
        } catch (refreshError) {
            console.error(refreshError);
        }

    } finally {
        deletingInvoices.delete(id);
        renderRegisteredInvoices();
    }
}

/* =====================================================
   نمایش تاریخچه تحویل‌ها
===================================================== */

function renderHistory() {
    const box = $("deliveryHistory");

    if (!deliveryHistory.length) {
        box.innerHTML =
            '<p class="empty">هنوز تحویلی ثبت نشده است.</p>';
        return;
    }

    box.innerHTML = deliveryHistory.map(delivery => {
        const normalTotal = delivery.items.reduce(
            (sum, item) => sum + toNumber(item.received_quantity),
            0
        );

        const offerTotal = delivery.items.reduce(
            (sum, item) => sum + toNumber(item.offer_received_quantity),
            0
        );

        return `
        <div class="history-item">

            <strong>فاکتور تحویل ${number(delivery.id)}</strong>

            <p>شماره سفارش: ${number(delivery.purchase_order_id)}</p>
            <p>شرکت پخش: ${escapeHTML(delivery.supplier_name)}</p>
            <p>زمان ثبت: ${dateTimeText(delivery.delivered_at)}</p>

            <p>
                وضعیت:
                ${delivery.is_finalized ? "ثبت نهایی شده" : "نهایی نشده"}
            </p>

            <p>تعداد اقلام: ${number(delivery.items.length)}</p>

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

/* =====================================================
   بروزرسانی کامل صفحه
===================================================== */

async function refreshAll() {
    await loadOrders();
    await loadRegisteredInvoices();
    await loadHistory();
}

/* =====================================================
   رویدادهای صفحه
===================================================== */

function setupEvents() {

    $("refreshBtn").addEventListener("click", async () => {
        $("refreshBtn").disabled = true;

        try {
            await refreshAll();
            showMessage("اطلاعات با موفقیت بروزرسانی شد.");
        } catch (error) {
            console.error(error);
            showMessage(error.message || "خطا در بروزرسانی", true);
        } finally {
            $("refreshBtn").disabled = false;
        }
    });

    $("searchInput").addEventListener("input", renderOrders);

    $("statusFilter").addEventListener("change", renderOrders);

    $("registeredSearchInput").addEventListener(
        "input",
        renderRegisteredInvoices
    );

    document.querySelectorAll("[data-filter]").forEach(button => {
        button.addEventListener("click", () => {
            activeFilter = button.dataset.filter;

            $("statusFilter").value = "all";

            renderStats();
            renderOrders();
        });
    });

    /* -----------------------------------------------
       کلیک‌های فاکتورهای دریافتی
    ------------------------------------------------ */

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
                : "ویرایش تعداد و تاریخ انقضا";

            return;
        }

        const saveButton = event.target.closest(
            "[data-save-delivery]"
        );

        if (saveButton) {
            saveDelivery(
                saveButton.dataset.saveDelivery,
                saveButton
            );
        }
    });

    /* -----------------------------------------------
       تغییر تعداد و تاریخ انقضا
       تأیید قبلی باطل می‌شود.
    ------------------------------------------------ */

    $("ordersList").addEventListener("input", event => {
        const input = event.target;

        const itemId =
            input.dataset.received ||
            input.dataset.offer ||
            input.dataset.expiry;

        if (!itemId) return;

        const card = input.closest("[data-order-id]");

        if (!card) return;

        pendingConfirmedItems.delete(Number(itemId));

        updateMedicinePreview(card, itemId);

        const confirmButton = card.querySelector(
            `[data-confirm-item="${itemId}"]`
        );

        const status = card.querySelector(
            `[data-confirm-status="${itemId}"]`
        );

        if (confirmButton) {
            confirmButton.classList.remove("confirmed");
            confirmButton.textContent = "✓ تأیید";
            confirmButton.style.setProperty(
                "display",
                "inline-flex",
                "important"
            );
            confirmButton.style.setProperty(
                "visibility",
                "visible",
                "important"
            );
        }

        if (status) {
            status.className = "tag warning";
            status.textContent = "تأیید نشده";
        }

        const order = getOrderById(card.dataset.orderId);
        const summary = card.querySelector(".order-details summary");

        if (order && summary) {
            const confirmedCount = order.items.filter(item =>
                pendingConfirmedItems.has(Number(item.id))
            ).length;

            summary.textContent =
                `مشاهده اقلام و بررسی فاکتور ` +
                `(${number(confirmedCount)} از ${number(order.items.length)} قلم تأیید شده)`;
        }
    });

    /* -----------------------------------------------
       رویدادهای فاکتورهای ثبت‌شده
    ------------------------------------------------ */

    $("registeredInvoices").addEventListener("click", event => {

        const saveItemButton = event.target.closest(
            "[data-save-invoice-item]"
        );

        if (saveItemButton) {
            const invoiceCard = saveItemButton.closest(
                "[data-registered-invoice]"
            );

            saveRegisteredInvoiceItem(
                invoiceCard.dataset.registeredInvoice,
                saveItemButton.dataset.saveInvoiceItem,
                saveItemButton
            );

            return;
        }

        const saveNotesButton = event.target.closest(
            "[data-save-invoice-notes]"
        );

        if (saveNotesButton) {
            saveRegisteredInvoiceNotes(
                saveNotesButton.dataset.saveInvoiceNotes,
                saveNotesButton
            );

            return;
        }

        const deleteButton = event.target.closest(
            "[data-delete-invoice]"
        );

        if (deleteButton) {
            deleteRegisteredInvoice(
                deleteButton.dataset.deleteInvoice,
                deleteButton
            );
        }
    });
}

/* =====================================================
   راه‌اندازی اولیه
===================================================== */

async function init() {
    try {
        injectDeliveryStyles();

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

        await refreshAll();

        showMessage(
            "اتصال برقرار است و فاکتورها با موفقیت بارگذاری شدند."
        );

        if (INVENTORY_ENABLED) {
            // اتصال انبار در مرحله راه‌اندازی دیتابیس انبار انجام می‌شود.
        }

    } catch (error) {
        console.error("Initialization error:", error);

        showMessage(
            "خطا: " + (error.message || "خطای نامشخص"),
            true
        );

        $("ordersList").innerHTML =
            '<p class="empty">دریافت فاکتورها با خطا مواجه شد.</p>';

        $("registeredInvoices").innerHTML =
            '<p class="empty">دریافت فاکتورهای ثبت‌شده با خطا مواجه شد.</p>';

        $("deliveryHistory").innerHTML =
            '<p class="empty">دریافت تاریخچه با خطا مواجه شد.</p>';
    }
}

setupEvents();
init();

})();
