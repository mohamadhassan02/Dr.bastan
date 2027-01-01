
(() => {
"use strict";

const $ = id => document.getElementById(id);
const CONFIG = window.ARIANET_CONFIG;
const INVENTORY_ENABLED = false;

let db, pharmacyId, currentUser;
let orders = [], deliveryHistory = [], registeredInvoices = [];
let activeFilter = "pending";
let savingOrders = new Set();
let confirmingItems = new Set();
let editingInvoices = new Set();
let deletingInvoices = new Set();
let pendingConfirmedItems = new Set();

/* =====================================================
   استایل
===================================================== */

function injectDeliveryStyles() {
    if ($("delivery-force-styles")) return;

    const style = document.createElement("style");
    style.id = "delivery-force-styles";

    style.textContent = `
    #ordersList .medicine-row {
        display:block!important;
        width:100%!important;
        padding:15px!important;
        margin:12px 0!important;
        background:#fff!important;
        border:1px solid #e1e6ee!important;
        border-radius:12px!important;
        overflow:visible!important;
        box-sizing:border-box!important;
    }

    #ordersList .medicine-check-row {
        display:flex!important;
        flex-wrap:wrap!important;
        align-items:center!important;
        justify-content:space-between!important;
        gap:12px!important;
        width:100%!important;
        visibility:visible!important;
        opacity:1!important;
    }

    #ordersList .medicine-check-info,
    #ordersList .medicine-actions {
        display:flex!important;
        flex-wrap:wrap!important;
        align-items:center!important;
        gap:10px!important;
        visibility:visible!important;
        opacity:1!important;
    }

    #ordersList .medicine-actions {
        flex-direction:row!important;
    }

    #ordersList .edit-medicine-btn,
    #ordersList .confirm-medicine-btn {
        display:inline-flex!important;
        align-items:center!important;
        justify-content:center!important;
        visibility:visible!important;
        opacity:1!important;
        position:relative!important;
        min-width:44px!important;
        min-height:40px!important;
        padding:8px 14px!important;
        border-radius:9px!important;
        cursor:pointer!important;
        font-family:inherit!important;
        font-size:13px!important;
        font-weight:700!important;
        z-index:2!important;
        flex-shrink:0!important;
    }

    #ordersList .edit-medicine-btn {
        background:#edf1f7!important;
        color:#263b59!important;
        border:1px solid #dce3ed!important;
    }

    #ordersList .confirm-medicine-btn {
        min-width:105px!important;
        background:#1769aa!important;
        color:white!important;
        border:1px solid #1769aa!important;
    }

    #ordersList .confirm-medicine-btn.confirmed {
        background:#23876a!important;
        border-color:#23876a!important;
    }

    #ordersList .medicine-editor.hidden {
        display:none!important;
    }

    #ordersList .medicine-editor:not(.hidden) {
        display:block!important;
    }

    #ordersList .medicine-default-quantity {
        padding:10px;
        margin-top:10px;
        border-radius:8px;
        background:#f2f6fa;
    }

    @media(max-width:600px) {
        #ordersList .medicine-check-row {
            align-items:flex-start!important;
            flex-direction:column!important;
        }

        #ordersList .medicine-actions {
            width:100%!important;
        }

        #ordersList .confirm-medicine-btn {
            flex:1!important;
        }
    }
    `;

    document.head.appendChild(style);
}

/* =====================================================
   ابزارهای عمومی
===================================================== */

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
        "&":"&amp;",
        "<":"&lt;",
        ">":"&gt;",
        '"':"&quot;",
        "'":"&#039;"
    })[c]);
}

function toNumber(value) {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
}

function number(value) {
    return toNumber(value).toLocaleString("fa-IR");
}

function dateText(value) {
    if (!value) return "ثبت نشده";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "ثبت نشده" :
        d.toLocaleDateString("fa-IR");
}

function dateTimeText(value) {
    if (!value) return "—";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "—" :
        d.toLocaleString("fa-IR");
}

function normalize(value) {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/ي/g,"ی")
        .replace(/ك/g,"ک")
        .replace(/\s+/g," ");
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
            .filter(x => x.delivered_at &&
                new Date(x.delivered_at).toDateString() === todayString())
            .map(x => Number(x.purchase_order_id))
    );
}

function getOrderById(id) {
    return orders.find(x => Number(x.id) === Number(id));
}

function getRegisteredInvoiceById(id) {
    return registeredInvoices.find(x => Number(x.id) === Number(id));
}

/* =====================================================
   شناسایی داروخانه
===================================================== */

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

/* =====================================================
   بارگذاری سفارش‌ها
   فقط تحویل‌های ثبت نهایی‌شده محاسبه می‌شوند.
===================================================== */

async function loadOrders() {
    const result = await db
        .from("pharmacy_purchase_orders")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .order("created_at", { ascending:false })
        .limit(200);

    if (result.error) throw result.error;

    const loaded = [];

    /*
      ابتدا شناسه فاکتورهای نهایی‌شده را می‌گیریم.
      ردیف‌های پیش‌نویس نباید از مانده سفارش کم شوند.
    */
    const finalizedResult = await db
        .from("pharmacy_deliveries")
        .select("id")
        .eq("pharmacy_id", pharmacyId)
        .eq("is_finalized", true);

    if (finalizedResult.error) throw finalizedResult.error;

    const finalizedIds = (finalizedResult.data || []).map(x => x.id);

    for (const order of result.data || []) {
        const itemsResult = await db
            .from("pharmacy_order_items")
            .select("*")
            .eq("purchase_order_id", order.id)
            .eq("pharmacy_id", pharmacyId)
            .order("id", { ascending:true });

        if (itemsResult.error) throw itemsResult.error;

        const items = itemsResult.data || [];
        const ids = items.map(x => x.id);
        const totals = {};

        if (ids.length && finalizedIds.length) {
            const history = await db
                .from("pharmacy_delivery_items")
                .select("order_item_id,received_quantity,offer_received_quantity,expiry_date,created_at")
                .eq("pharmacy_id", pharmacyId)
                .in("order_item_id", ids)
                .in("delivery_id", finalizedIds);

            if (history.error) throw history.error;

            for (const row of history.data || []) {
                const key = String(row.order_item_id);

                if (!totals[key]) {
                    totals[key] = {
                        received:0,
                        offer:0,
                        latestExpiry:null,
                        latestTime:-1
                    };
                }

                const t = totals[key];
                t.received += toNumber(row.received_quantity);
                t.offer += toNumber(row.offer_received_quantity);

                if (row.expiry_date) {
                    const time = row.created_at
                        ? new Date(row.created_at).getTime()
                        : 0;

                    if (!t.latestExpiry || time >= t.latestTime) {
                        t.latestExpiry = row.expiry_date;
                        t.latestTime = time;
                    }
                }
            }
        }

        const calculatedItems = items.map(item => {
            const total = totals[String(item.id)] || {
                received:0,
                offer:0,
                latestExpiry:null
            };

            const ordered = toNumber(item.quantity);
            const delivered = total.received + total.offer;
            const remaining = Math.max(0, ordered - delivered);

            return {
                ...item,
                received_total:total.received,
                offer_total:total.offer,
                total_delivered:delivered,
                remaining,
                display_expiry_date:
                    total.latestExpiry || item.expiry_date || null,
                item_status:remaining === 0
                    ? "delivered"
                    : delivered > 0 ? "partial" : "pending"
            };
        });

        const allDelivered = calculatedItems.length > 0 &&
            calculatedItems.every(x => x.remaining === 0);

        const hasPartial = calculatedItems.some(x =>
            x.total_delivered > 0 && x.remaining > 0
        );

        const totalOrdered = calculatedItems.reduce(
            (s,x) => s + toNumber(x.quantity), 0
        );

        const totalDelivered = calculatedItems.reduce(
            (s,x) => s + toNumber(x.total_delivered), 0
        );

        loaded.push({
            ...order,
            items:calculatedItems,
            delivery_status:allDelivered
                ? "delivered"
                : hasPartial ? "partial" : "pending",
            total_ordered:totalOrdered,
            total_delivered:totalDelivered,
            delivery_progress:totalOrdered > 0
                ? Math.min(100,Math.round(totalDelivered / totalOrdered * 100))
                : 0
        });
    }

    orders = loaded;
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
        .order("delivered_at", { ascending:false })
        .limit(200);

    if (result.error) throw result.error;

    const invoices = [];

    for (const header of result.data || []) {
        const itemsResult = await db
            .from("pharmacy_delivery_items")
            .select("*")
            .eq("delivery_id", header.id)
            .eq("pharmacy_id", pharmacyId)
            .order("id", { ascending:true });

        if (itemsResult.error) throw itemsResult.error;

        const order = getOrderById(header.purchase_order_id);
        const items = itemsResult.data || [];

        const complete = items.length > 0 && items.every(item =>
            toNumber(item.received_quantity) +
            toNumber(item.offer_received_quantity) >=
            toNumber(item.ordered_quantity)
        );

        const normal = items.reduce(
            (s,x) => s + toNumber(x.received_quantity),0
        );

        const offer = items.reduce(
            (s,x) => s + toNumber(x.offer_received_quantity),0
        );

        invoices.push({
            ...header,
            items,
            supplier_name:order?.supplier_name || "شرکت پخش",
            order,
            normal_total:normal,
            offer_total:offer,
            received_total:normal + offer,
            invoice_complete:complete
        });
    }

    registeredInvoices = invoices;
    renderRegisteredInvoices();
    renderStats();
}

/* =====================================================
   تاریخچه
===================================================== */

async function loadHistory() {
    const result = await db
        .from("pharmacy_deliveries")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .order("delivered_at", { ascending:false })
        .limit(100);

    if (result.error) throw result.error;

    const rows = [];

    for (const delivery of result.data || []) {
        const itemsResult = await db
            .from("pharmacy_delivery_items")
            .select("*")
            .eq("delivery_id", delivery.id)
            .eq("pharmacy_id", pharmacyId);

        if (itemsResult.error) throw itemsResult.error;

        const order = getOrderById(delivery.purchase_order_id);

        rows.push({
            ...delivery,
            items:itemsResult.data || [],
            supplier_name:order?.supplier_name || "شرکت پخش"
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
    const pending = orders.filter(x => x.delivery_status === "pending").length;
    const delivered = orders.filter(x => x.delivery_status === "delivered").length;
    const partial = orders.filter(x => x.delivery_status === "partial").length;

    const today = deliveryHistory.filter(x =>
        x.delivered_at &&
        new Date(x.delivered_at).toDateString() === todayString()
    ).length;

    $("pendingCount").textContent = number(pending);
    $("deliveredCount").textContent = number(delivered);
    $("partialCount").textContent = number(partial);
    $("todayCount").textContent = number(today);

    document.querySelectorAll("[data-filter]").forEach(button => {
        button.classList.toggle("active",button.dataset.filter === activeFilter);
    });

    const complete = registeredInvoices.filter(x => x.invoice_complete).length;

    $("registeredCompleteCount").textContent = number(complete);
    $("registeredIncompleteCount").textContent =
        number(registeredInvoices.length - complete);
}

/* =====================================================
   فیلتر سفارش‌ها
===================================================== */

function getFilteredOrders() {
    const search = normalize($("searchInput").value);
    const status = $("statusFilter").value;
    const todayIds = getTodayOrderIds();

    return orders.filter(order => {
        const statusMatch = status === "all" ||
            order.delivery_status === status;

        let filterMatch = true;

        if (activeFilter === "today") {
            filterMatch = todayIds.has(Number(order.id));
        } else if (activeFilter !== "all") {
            filterMatch = order.delivery_status === activeFilter;
        }

        const searchable = normalize(
            (order.supplier_name || "") + " " +
            order.items.map(x => x.medicine_name).join(" ")
        );

        return statusMatch && filterMatch && searchable.includes(search);
    });
}

/* =====================================================
   وضعیت دارو
===================================================== */

function renderMedicineStatus(item) {
    if (item.remaining === 0) {
        return `<span class="medicine-check-status complete">✓ تحویل کامل</span>`;
    }

    if (item.total_delivered > 0) {
        return `<span class="medicine-check-status">◷ تحویل ناقص؛ مانده ${number(item.remaining)} عدد</span>`;
    }

    return `<span class="medicine-check-status">◷ در انتظار تحویل</span>`;
}

/* =====================================================
   نمایش هر دارو
===================================================== */

function renderMedicineItem(item) {
    const id = Number(item.id);
    const initialQuantity = toNumber(item.quantity);
    const defaultQuantity = toNumber(item.remaining);
    const isConfirmed = pendingConfirmedItems.has(id);

    return `
    <div class="medicine-row" data-delivery-item="${id}">

        <h4>${escapeHTML(item.medicine_name)}</h4>

        <div class="medicine-info">
            <span>تعداد اولیه سفارش: ${number(initialQuantity)}</span>
            <span>تحویل قبلی: ${number(item.total_delivered)}</span>
            <span>مانده سفارش: ${number(defaultQuantity)}</span>
            <span>تاریخ انقضا: ${dateText(item.display_expiry_date)}</span>
        </div>

        <div class="medicine-default-quantity">
            تعداد پیش‌فرض دریافتی:
            <strong>${number(defaultQuantity)}</strong>
            عدد
            <p class="muted">
                مقدار پیش‌فرض برابر مانده سفارش است.
                برای تغییر تعداد، دکمه مداد را بزن.
            </p>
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
                    title="ویرایش تعداد و تاریخ انقضا">
                    ✎
                </button>

                <button
                    type="button"
                    class="confirm-medicine-btn ${isConfirmed ? "confirmed" : ""}"
                    data-confirm-item="${id}">
                    ${isConfirmed ? "✓ تأیید شد" : "✓ تأیید"}
                </button>

            </div>
        </div>

        <div class="medicine-editor hidden" data-editor="${id}">

            <p class="medicine-editor-title">
                ویرایش تعداد دریافتی
            </p>

            <div class="delivery-inputs">

                <div class="field">
                    <label>تعداد تحویل عادی</label>
                    <input
                        type="number"
                        min="0"
                        step="1"
                        inputmode="numeric"
                        data-received="${id}"
                        value="${defaultQuantity}">
                </div>

                <div class="field">
                    <label>تعداد اشانتیون</label>
                    <input
                        type="number"
                        min="0"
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
                مانده قابل تحویل: ${number(defaultQuantity)} عدد
            </div>

            <p class="muted">
                بعد از تغییر تعداد، تأیید قبلی این قلم باطل می‌شود.
                برای ثبت مقدار جدید، دوباره تأیید را بزن.
            </p>

        </div>

    </div>`;
}

/* =====================================================
   نمایش سفارش‌ها
===================================================== */

function renderOrders() {
    const list = $("ordersList");
    const filtered = getFilteredOrders();

    $("resultCount").textContent = number(filtered.length) + " فاکتور";

    if (!filtered.length) {
        list.innerHTML = '<p class="empty">فاکتوری با این مشخصات پیدا نشد.</p>';
        return;
    }

    list.innerHTML = filtered.map(order => {
        const badge = order.delivery_status === "delivered"
            ? '<span class="tag success">تحویل کامل سفارش</span>'
            : order.delivery_status === "partial"
                ? '<span class="tag warning">تحویل ناقص سفارش</span>'
                : '<span class="tag">در انتظار تحویل</span>';

        const confirmedCount = order.items.filter(x =>
            pendingConfirmedItems.has(Number(x.id))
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
                    style="width:${order.delivery_progress}%"></div>
            </div>

            <p class="muted">
                مجموع سفارش: ${number(order.total_ordered)}
                |
                مجموع تحویل: ${number(order.total_delivered)}
                |
                باقی‌مانده: ${number(Math.max(0,order.total_ordered-order.total_delivered))}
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
                                placeholder="توضیحات اختیاری"></textarea>
                        </div>

                        <p class="muted">
                            تمام اقلام باید تأیید شوند تا فاکتور ثبت نهایی شود.
                        </p>

                        <button
                            type="button"
                            data-save-delivery="${Number(order.id)}">
                            ثبت نهایی فاکتور
                        </button>

                    </div>
                ` : '<p class="empty">این سفارش قلمی ندارد.</p>'}

            </details>
        </article>`;
    }).join("");
}

/* =====================================================
   پیش‌نمایش مقدار
===================================================== */

function updateMedicinePreview(card,itemId) {
    const order = getOrderById(card.dataset.orderId);
    const medicine = order?.items.find(x => Number(x.id) === Number(itemId));

    if (!medicine) return;

    const normalInput = card.querySelector(`[data-received="${itemId}"]`);
    const offerInput = card.querySelector(`[data-offer="${itemId}"]`);
    const preview = card.querySelector(`[data-preview="${itemId}"]`);

    if (!normalInput || !offerInput || !preview) return;

    const normal = Number(normalInput.value || 0);
    const offer = Number(offerInput.value || 0);
    const stageTotal = normal + offer;
    const remaining = Math.max(
        0,
        toNumber(medicine.quantity) - toNumber(medicine.total_delivered)
    );

    const invalid =
        !Number.isInteger(normal) ||
        !Number.isInteger(offer) ||
        normal < 0 ||
        offer < 0 ||
        stageTotal > remaining;

    preview.textContent =
        `مجموع این مرحله: ${number(stageTotal)} عدد | ` +
        `مانده سفارش: ${number(remaining)} عدد`;

    preview.classList.toggle("invalid",invalid);
    preview.classList.toggle("valid",!invalid);
}

/* =====================================================
   تأیید مستقل هر قلم
===================================================== */

function toggleMedicineConfirmation(itemId,button) {
    const id = Number(itemId);

    if (confirmingItems.has(id)) return;

    const order = orders.find(x =>
        x.items.some(item => Number(item.id) === id)
    );

    const medicine = order?.items.find(x => Number(x.id) === id);

    if (!medicine) {
        alert("اطلاعات دارو پیدا نشد.");
        return;
    }

    const wasConfirmed = pendingConfirmedItems.has(id);

    if (!confirm(
        wasConfirmed
            ? `تأیید داروی «${medicine.medicine_name}» لغو شود؟`
            : `داروی «${medicine.medicine_name}» تأیید شود؟`
    )) return;

    confirmingItems.add(id);

    try {
        if (wasConfirmed) pendingConfirmedItems.delete(id);
        else pendingConfirmedItems.add(id);

        const confirmed = pendingConfirmedItems.has(id);
        const card = button.closest("[data-order-id]");

        button.classList.toggle("confirmed",confirmed);
        button.textContent = confirmed ? "✓ تأیید شد" : "✓ تأیید";

        const status = card?.querySelector(`[data-confirm-status="${id}"]`);

        if (status) {
            status.className = confirmed ? "tag success" : "tag warning";
            status.textContent = confirmed
                ? "✓ این قلم تأیید شده"
                : "تأیید نشده";
        }

        const summary = card?.querySelector(".order-details summary");

        if (summary) {
            const count = order.items.filter(x =>
                pendingConfirmedItems.has(Number(x.id))
            ).length;

            summary.textContent =
                `مشاهده اقلام و بررسی فاکتور (${number(count)} از ${number(order.items.length)} قلم تأیید شده)`;
        }

        showMessage(confirmed ? "دارو تأیید شد." : "تأیید دارو لغو شد.");

    } finally {
        confirmingItems.delete(id);
    }
}

/* =====================================================
   دریافت مقدار برای ثبت
===================================================== */

function getDeliveryValues(card,item) {
    const id = Number(item.id);
    const editor = card.querySelector(`[data-editor="${id}"]`);
    const editorOpened = editor && !editor.classList.contains("hidden");

    const remaining = Math.max(
        0,
        toNumber(item.quantity) - toNumber(item.total_delivered)
    );

    if (!editorOpened) {
        return {
            received:remaining,
            offer:0,
            expiry:item.display_expiry_date || item.expiry_date || null
        };
    }

    const normalInput = card.querySelector(`[data-received="${id}"]`);
    const offerInput = card.querySelector(`[data-offer="${id}"]`);
    const expiryInput = card.querySelector(`[data-expiry="${id}"]`);

    return {
        received:Number(normalInput?.value ?? remaining),
        offer:Number(offerInput?.value ?? 0),
        expiry:expiryInput?.value || null
    };
}

/* =====================================================
   ثبت نهایی فاکتور
===================================================== */

async function saveDelivery(orderId,button) {
    const id = Number(orderId);

    if (savingOrders.has(id)) return;

    const order = getOrderById(id);

    if (!order || !order.items.length) {
        alert("فاکتور یا اقلام آن پیدا نشد.");
        return;
    }

    const card = button.closest("[data-order-id]");
    if (!card) return;

    const deliveryItems = [];

    for (const item of order.items) {
        const itemId = Number(item.id);

        if (!pendingConfirmedItems.has(itemId)) {
            alert(
                `داروی «${item.medicine_name}» هنوز تأیید نشده است.`
            );

            const confirmButton = card.querySelector(
                `[data-confirm-item="${itemId}"]`
            );

            confirmButton?.scrollIntoView({
                behavior:"smooth",
                block:"center"
            });

            confirmButton?.focus();
            return;
        }

        const values = getDeliveryValues(card,item);
        const received = values.received;
        const offer = values.offer;

        /*
          محاسبه مجدد مانده از داده سفارش و تحویل قبلی.
          از item.remaining به عنوان تنها مرجع استفاده نمی‌کنیم.
        */
        const ordered = toNumber(item.quantity);
        const previouslyDelivered = toNumber(item.total_delivered);
        const remaining = Math.max(0, ordered - previouslyDelivered);

        const total = received + offer;

        if (
            !Number.isInteger(received) ||
            !Number.isInteger(offer) ||
            received < 0 ||
            offer < 0
        ) {
            alert(`تعداد داروی «${item.medicine_name}» معتبر نیست.`);
            return;
        }

        if (total > remaining) {
            alert(
                `تعداد دریافتی داروی «${item.medicine_name}» از مانده سفارش بیشتر است.\n\n` +
                `تعداد اولیه سفارش: ${number(ordered)}\n` +
                `تحویل قبلی: ${number(previouslyDelivered)}\n` +
                `مانده مجاز: ${number(remaining)}\n` +
                `تعداد عادی انتخاب‌شده: ${number(received)}\n` +
                `تعداد اشانتیون: ${number(offer)}\n` +
                `مجموع دریافتی این مرحله: ${number(total)}`
            );

            console.error("DELIVERY VALIDATION ERROR:", {
                medicine:item.medicine_name,
                orderItemId:item.id,
                ordered,
                previouslyDelivered,
                remaining,
                received,
                offer,
                total
            });

            return;
        }

        deliveryItems.push({
            item,
            received,
            offer,
            expiry:values.expiry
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

        const header = await db
            .from("pharmacy_deliveries")
            .insert({
                pharmacy_id:pharmacyId,
                purchase_order_id:order.id,
                delivered_at:new Date().toISOString(),
                notes,
                created_by:currentUser.id,
                is_finalized:false
            })
            .select("id")
            .single();

        if (header.error) throw header.error;

        deliveryId = header.data.id;

        const payload = deliveryItems.map(row => ({
            delivery_id:deliveryId,
            pharmacy_id:pharmacyId,
            order_item_id:row.item.id,
            medicine_name:row.item.medicine_name,
            ordered_quantity:toNumber(row.item.quantity),
            received_quantity:row.received,
            offer_received_quantity:row.offer,
            expiry_date:row.expiry,
            is_confirmed:true
        }));

        const inserted = await db
            .from("pharmacy_delivery_items")
            .insert(payload);

        if (inserted.error) throw inserted.error;

        itemsInserted = true;

        const finalized = await db
            .from("pharmacy_deliveries")
            .update({ is_finalized:true })
            .eq("id",deliveryId)
            .eq("pharmacy_id",pharmacyId)
            .select("id")
            .single();

        if (finalized.error) throw finalized.error;

        deliveryItems.forEach(row =>
            pendingConfirmedItems.delete(Number(row.item.id))
        );

        await refreshAll();

        showMessage("فاکتور با موفقیت ثبت نهایی شد.");
        alert("فاکتور با موفقیت ثبت شد.");

    } catch (error) {
        console.error("Save delivery error:",error);

        if (deliveryId && !itemsInserted) {
            const cleanup = await db
                .from("pharmacy_deliveries")
                .delete()
                .eq("id",deliveryId)
                .eq("pharmacy_id",pharmacyId);

            if (cleanup.error) console.error(cleanup.error);
        }

        if (itemsInserted) {
            alert(
                "اقلام ذخیره شده‌اند اما نهایی‌سازی فاکتور کامل نشده است.\n" +
                "برای جلوگیری از ثبت تکراری، دوباره ثبت نکن و وضعیت را بررسی کن.\n\n" +
                (error.message || "")
            );

            try {
                await refreshAll();
            } catch (e) {
                console.error(e);
            }
        } else {
            alert("ثبت فاکتور انجام نشد:\n" + (error.message || ""));
        }

        showMessage("ثبت فاکتور با خطا مواجه شد.",true);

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
            invoice.items.map(x => x.medicine_name).join(" ")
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

    $("registeredResultCount").textContent = number(filtered.length) + " فاکتور";

    $("registeredCompleteCount").textContent = number(
        registeredInvoices.filter(x => x.invoice_complete).length
    );

    $("registeredIncompleteCount").textContent = number(
        registeredInvoices.filter(x => !x.invoice_complete).length
    );

    if (!filtered.length) {
        box.innerHTML = '<p class="empty">فاکتور ثبت‌شده‌ای پیدا نشد.</p>';
        return;
    }

    box.innerHTML = filtered.map(invoice => {
        const id = Number(invoice.id);

        return `
        <article class="invoice-card"
            data-registered-invoice="${id}">

            <div class="order-heading">
                <h3>فاکتور ثبت‌شده شماره ${number(id)}</h3>
                <span class="tag ${invoice.invoice_complete ? "success" : "warning"}">
                    ${invoice.invoice_complete ? "فاکتور کامل" : "فاکتور ناقص"}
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
                    const total = toNumber(item.received_quantity) +
                        toNumber(item.offer_received_quantity);
                    const complete = total >= toNumber(item.ordered_quantity);

                    return `
                    <div class="invoice-item" data-invoice-item="${itemId}">
                        <strong>${escapeHTML(item.medicine_name)}</strong>

                        <div class="medicine-info">
                            <span>تعداد سفارش: ${number(item.ordered_quantity)}</span>
                            <span>تحویل عادی: ${number(item.received_quantity)}</span>
                            <span>اشانتیون: ${number(item.offer_received_quantity)}</span>
                            <span>مجموع: ${number(total)}</span>
                            <span>انقضا: ${dateText(item.expiry_date)}</span>
                            <span class="tag ${complete ? "success" : "warning"}">
                                ${complete ? "کامل" : "ناقص"}
                            </span>
                        </div>

                        <div class="invoice-edit-grid">
                            <div class="field">
                                <label>تعداد عادی</label>
                                <input type="number" min="0" step="1"
                                    data-edit-normal="${itemId}"
                                    value="${toNumber(item.received_quantity)}">
                            </div>

                            <div class="field">
                                <label>تعداد اشانتیون</label>
                                <input type="number" min="0" step="1"
                                    data-edit-offer="${itemId}"
                                    value="${toNumber(item.offer_received_quantity)}">
                            </div>

                            <div class="field">
                                <label>تاریخ انقضا</label>
                                <input type="date"
                                    data-edit-expiry="${itemId}"
                                    value="${escapeHTML(item.expiry_date || "")}">
                            </div>
                        </div>

                        <button type="button"
                            data-save-invoice-item="${itemId}">
                            ذخیره تغییرات این قلم
                        </button>
                    </div>`;
                }).join("")}

                <div class="field">
                    <label>توضیحات فاکتور</label>
                    <textarea rows="2"
                        data-edit-invoice-notes="${id}">${escapeHTML(invoice.notes || "")}</textarea>
                </div>

                <button type="button" data-save-invoice-notes="${id}">
                    ذخیره توضیحات فاکتور
                </button>
            </details>

            <button type="button" class="danger"
                data-delete-invoice="${id}">
                حذف فاکتور
            </button>

        </article>`;
    }).join("");
}

/* =====================================================
   ویرایش قلم ثبت‌شده
===================================================== */

async function saveRegisteredInvoiceItem(invoiceId,itemId,button) {
    const invoice = getRegisteredInvoiceById(invoiceId);

    if (!invoice) {
        alert("فاکتور پیدا نشد.");
        return;
    }

    const item = invoice.items.find(x => Number(x.id) === Number(itemId));

    if (!item) {
        alert("قلم فاکتور پیدا نشد.");
        return;
    }

    const card = button.closest("[data-registered-invoice]");

    const normal = Number(card.querySelector(
        `[data-edit-normal="${itemId}"]`
    ).value);

    const offer = Number(card.querySelector(
        `[data-edit-offer="${itemId}"]`
    ).value);

    const expiry = card.querySelector(
        `[data-edit-expiry="${itemId}"]`
    ).value || null;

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
        x => Number(x.id) === Number(item.order_item_id)
    );

    if (!orderItem) {
        alert("قلم متناظر در سفارش اصلی پیدا نشد.");
        return;
    }

    const otherRows = await db
        .from("pharmacy_delivery_items")
        .select("id,received_quantity,offer_received_quantity")
        .eq("pharmacy_id",pharmacyId)
        .eq("order_item_id",item.order_item_id)
        .neq("id",item.id);

    if (otherRows.error) {
        alert(otherRows.error.message);
        return;
    }

    const elsewhere = (otherRows.data || []).reduce(
        (sum,row) => sum +
            toNumber(row.received_quantity) +
            toNumber(row.offer_received_quantity),
        0
    );

    const ordered = toNumber(orderItem.quantity);

    if (elsewhere + normal + offer > ordered) {
        alert(
            "مجموع تحویل از تعداد سفارش بیشتر می‌شود.\n" +
            "حداکثر مقدار مجاز این فاکتور: " +
            number(Math.max(0,ordered-elsewhere))
        );
        return;
    }

    button.disabled = true;

    try {
        const result = await db
            .from("pharmacy_delivery_items")
            .update({
                received_quantity:normal,
                offer_received_quantity:offer,
                expiry_date:expiry,
                is_confirmed:true
            })
            .eq("id",item.id)
            .eq("delivery_id",invoice.id)
            .eq("pharmacy_id",pharmacyId)
            .select("id")
            .single();

        if (result.error) throw result.error;

        await refreshAll();
        showMessage("تغییرات قلم فاکتور ذخیره شد.");

    } catch (error) {
        console.error(error);
        alert("ذخیره تغییرات انجام نشد:\n" + error.message);
    } finally {
        button.disabled = false;
    }
}

/* =====================================================
   ذخیره توضیحات فاکتور
===================================================== */

async function saveRegisteredInvoiceNotes(invoiceId,button) {
    const card = button.closest("[data-registered-invoice]");
    const textarea = card.querySelector(
        `[data-edit-invoice-notes="${invoiceId}"]`
    );

    button.disabled = true;

    try {
        const result = await db
            .from("pharmacy_deliveries")
            .update({ notes:textarea.value.trim() || null })
            .eq("id",invoiceId)
            .eq("pharmacy_id",pharmacyId)
            .eq("is_finalized",true)
            .select("id")
            .single();

        if (result.error) throw result.error;

        await refreshAll();
        showMessage("توضیحات فاکتور ذخیره شد.");

    } catch (error) {
        alert("ذخیره توضیحات انجام نشد:\n" + error.message);
    } finally {
        button.disabled = false;
    }
}

/* =====================================================
   حذف فاکتور
===================================================== */

async function deleteRegisteredInvoice(invoiceId,button) {
    const id = Number(invoiceId);

    if (deletingInvoices.has(id)) return;

    if (!getRegisteredInvoiceById(id)) {
        alert("فاکتور پیدا نشد.");
        return;
    }

    if (!confirm(
        `آیا از حذف فاکتور شماره ${number(id)} مطمئنی؟\n` +
        "تمام اقلام این فاکتور نیز حذف می‌شوند."
    )) return;

    deletingInvoices.add(id);
    button.disabled = true;

    try {
        const items = await db
            .from("pharmacy_delivery_items")
            .delete()
            .eq("delivery_id",id)
            .eq("pharmacy_id",pharmacyId);

        if (items.error) throw items.error;

        const header = await db
            .from("pharmacy_deliveries")
            .delete()
            .eq("id",id)
            .eq("pharmacy_id",pharmacyId)
            .select("id")
            .single();

        if (header.error) throw header.error;

        await refreshAll();
        showMessage("فاکتور حذف شد.");

    } catch (error) {
        console.error(error);
        alert("حذف فاکتور با خطا مواجه شد:\n" + error.message);

        try {
            await refreshAll();
        } catch (e) {
            console.error(e);
        }

    } finally {
        deletingInvoices.delete(id);
        renderRegisteredInvoices();
    }
}

/* =====================================================
   تاریخچه تحویل
===================================================== */

function renderHistory() {
    const box = $("deliveryHistory");

    if (!deliveryHistory.length) {
        box.innerHTML = '<p class="empty">هنوز تحویلی ثبت نشده است.</p>';
        return;
    }

    box.innerHTML = deliveryHistory.map(delivery => {
        const normal = delivery.items.reduce(
            (s,x) => s + toNumber(x.received_quantity),0
        );

        const offer = delivery.items.reduce(
            (s,x) => s + toNumber(x.offer_received_quantity),0
        );

        return `
        <div class="history-item">
            <strong>فاکتور تحویل ${number(delivery.id)}</strong>
            <p>شماره سفارش: ${number(delivery.purchase_order_id)}</p>
            <p>شرکت پخش: ${escapeHTML(delivery.supplier_name)}</p>
            <p>زمان ثبت: ${dateTimeText(delivery.delivered_at)}</p>
            <p>وضعیت: ${delivery.is_finalized ? "ثبت نهایی شده" : "نهایی نشده"}</p>
            <p>تعداد اقلام: ${number(delivery.items.length)}</p>
            <p>
                تحویل عادی: ${number(normal)}
                | اشانتیون: ${number(offer)}
                | مجموع: ${number(normal+offer)}
            </p>

            ${delivery.items.map(item => `
                <p>
                    ${escapeHTML(item.medicine_name)}:
                    عادی ${number(item.received_quantity)}،
                    اشانتیون ${number(item.offer_received_quantity)}،
                    مجموع ${number(
                        toNumber(item.received_quantity) +
                        toNumber(item.offer_received_quantity)
                    )}
                    ${item.expiry_date
                        ? "، انقضا: " + dateText(item.expiry_date)
                        : ""}
                </p>
            `).join("")}

            ${delivery.notes
                ? `<p>توضیحات: ${escapeHTML(delivery.notes)}</p>`
                : ""}
        </div>`;
    }).join("");
}

/* =====================================================
   بروزرسانی
===================================================== */

async function refreshAll() {
    await loadOrders();
    await loadRegisteredInvoices();
    await loadHistory();
}

/* =====================================================
   رویدادها
===================================================== */

function setupEvents() {

    $("refreshBtn").addEventListener("click",async () => {
        $("refreshBtn").disabled = true;

        try {
            await refreshAll();
            showMessage("اطلاعات بروزرسانی شد.");
        } catch (error) {
            console.error(error);
            showMessage(error.message || "خطا در بروزرسانی",true);
        } finally {
            $("refreshBtn").disabled = false;
        }
    });

    $("searchInput").addEventListener("input",renderOrders);
    $("statusFilter").addEventListener("change",renderOrders);

    $("registeredSearchInput").addEventListener(
        "input",renderRegisteredInvoices
    );

    document.querySelectorAll("[data-filter]").forEach(button => {
        button.addEventListener("click",() => {
            activeFilter = button.dataset.filter;
            $("statusFilter").value = "all";
            renderStats();
            renderOrders();
        });
    });

    /* رویدادهای سفارش */

    $("ordersList").addEventListener("click",event => {
        const confirmButton = event.target.closest("[data-confirm-item]");

        if (confirmButton) {
            toggleMedicineConfirmation(
                confirmButton.dataset.confirmItem,
                confirmButton
            );
            return;
        }

        const editButton = event.target.closest("[data-toggle-editor]");

        if (editButton) {
            const id = editButton.dataset.toggleEditor;
            const card = editButton.closest("[data-order-id]");
            const editor = card?.querySelector(`[data-editor="${id}"]`);

            if (!editor) return;

            const opening = editor.classList.contains("hidden");
            editor.classList.toggle("hidden",!opening);

            editButton.textContent = opening ? "×" : "✎";
            editButton.title = opening ? "بستن ویرایش" : "ویرایش تعداد";

            return;
        }

        const saveButton = event.target.closest("[data-save-delivery]");

        if (saveButton) {
            saveDelivery(saveButton.dataset.saveDelivery,saveButton);
        }
    });

    /* تغییر مقدار در حالت ویرایش */

    $("ordersList").addEventListener("input",event => {
        const input = event.target;

        const itemId =
            input.dataset.received ||
            input.dataset.offer ||
            input.dataset.expiry;

        if (!itemId) return;

        const card = input.closest("[data-order-id]");
        if (!card) return;

        pendingConfirmedItems.delete(Number(itemId));

        updateMedicinePreview(card,itemId);

        const button = card.querySelector(
            `[data-confirm-item="${itemId}"]`
        );

        const status = card.querySelector(
            `[data-confirm-status="${itemId}"]`
        );

        if (button) {
            button.classList.remove("confirmed");
            button.textContent = "✓ تأیید";
        }

        if (status) {
            status.className = "tag warning";
            status.textContent = "تأیید نشده";
        }

        const order = getOrderById(card.dataset.orderId);
        const summary = card.querySelector(".order-details summary");

        if (order && summary) {
            const count = order.items.filter(x =>
                pendingConfirmedItems.has(Number(x.id))
            ).length;

            summary.textContent =
                `مشاهده اقلام و بررسی فاکتور (${number(count)} از ${number(order.items.length)} قلم تأیید شده)`;
        }
    });

    /* رویدادهای فاکتورهای ثبت‌شده */

    $("registeredInvoices").addEventListener("click",event => {
        const saveItem = event.target.closest("[data-save-invoice-item]");

        if (saveItem) {
            const card = saveItem.closest("[data-registered-invoice]");

            saveRegisteredInvoiceItem(
                card.dataset.registeredInvoice,
                saveItem.dataset.saveInvoiceItem,
                saveItem
            );
            return;
        }

        const saveNotes = event.target.closest("[data-save-invoice-notes]");

        if (saveNotes) {
            saveRegisteredInvoiceNotes(
                saveNotes.dataset.saveInvoiceNotes,
                saveNotes
            );
            return;
        }

        const deleteButton = event.target.closest("[data-delete-invoice]");

        if (deleteButton) {
            deleteRegisteredInvoice(
                deleteButton.dataset.deleteInvoice,
                deleteButton
            );
        }
    });
}

/* =====================================================
   شروع برنامه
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

        showMessage("اتصال برقرار است و فاکتورها بارگذاری شدند.");

        if (INVENTORY_ENABLED) {
            // اتصال انبار در مرحله راه‌اندازی دیتابیس انبار انجام می‌شود.
        }

    } catch (error) {
        console.error("Initialization error:",error);

        showMessage("خطا: " + (error.message || "خطای نامشخص"),true);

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
