
(() => {
"use strict";

const $ = id => document.getElementById(id);
const CONFIG = window.ARIANET_CONFIG;

let db;
let pharmacyId;
let currentUser;

let suppliers = [];
let shortages = [];
let cart = [];
let savedOrdersData = [];

const expandedOrderIds = new Set();
const editingOrderIds = new Set();

function showMessage(text, error = false) {
    const element = $("connectionStatus");
    element.textContent = text;
    element.style.background = error ? "#fdeaea" : "#eef5f1";
    element.style.color = error ? "#b33a3a" : "#24744d";
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function normalizeText(value) {
    return String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک")
        .replace(/\s+/g, " ");
}

function formatNumber(value) {
    return Number(value || 0).toLocaleString("fa-IR");
}

function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString("fa-IR");
}

function getMedicineDescription(item) {
    return [item.name, item.dosage_form, item.strength]
        .filter(Boolean)
        .join(" - ");
}

function getDosage(item) {
    return [item.dosage_form, item.strength]
        .filter(Boolean)
        .join(" ");
}

function getSelectedSupplier() {
    return suppliers.find(
        supplier => String(supplier.id) === $("supplierSelect").value
    );
}

function getCartKey(item) {
    return item.cart_key || (
        item.shortage_id
            ? `shortage-${item.shortage_id}`
            : `manual-${item.id}`
    );
}

function isOrderEditable(order) {
    return String(order.status || "").toLowerCase() === "ordered";
}

function findOrder(orderId) {
    return savedOrdersData.find(
        order => Number(order.id) === Number(orderId)
    );
}

async function findPharmacy() {
    const memberResult = await db
        .from("pharmacy_members")
        .select("pharmacy_id")
        .eq("user_id", currentUser.id)
        .limit(1);

    if (memberResult.error) throw memberResult.error;

    if (memberResult.data?.length) {
        return memberResult.data[0].pharmacy_id;
    }

    const employeeResult = await db
        .from("pharmacy_employees")
        .select("pharmacy_id")
        .eq("auth_user_id", currentUser.id)
        .eq("is_active", true)
        .limit(1);

    if (employeeResult.error) throw employeeResult.error;

    if (employeeResult.data?.length) {
        return employeeResult.data[0].pharmacy_id;
    }

    throw new Error("داروخانه‌ای برای حساب کاربری پیدا نشد.");
}

// شرکت‌های پخش
async function loadSuppliers() {
    const previousSelection = $("supplierSelect").value;

    const result = await db
        .from("pharmacy_suppliers")
        .select(`
            id,
            name,
            is_active,
            national_id,
            visitor_name,
            visitor_phone
        `)
        .eq("pharmacy_id", pharmacyId)
        .eq("is_active", true)
        .order("name");

    if (result.error) throw result.error;

    suppliers = result.data || [];

    $("supplierSelect").innerHTML =
        '<option value="">انتخاب شرکت پخش</option>' +
        suppliers.map(supplier => `
            <option value="${supplier.id}">
                ${escapeHTML(supplier.name)}
            </option>
        `).join("");

    if (previousSelection &&
        suppliers.some(s => String(s.id) === previousSelection)) {
        $("supplierSelect").value = previousSelection;
    }

    showSupplierDetails();
}

function showSupplierDetails() {
    const supplier = getSelectedSupplier();

    if (!supplier) {
        $("supplierDetails").style.display = "none";
        $("supplierNationalId").value = "";
        $("supplierVisitorName").value = "";
        $("supplierVisitorPhone").value = "";
        return;
    }

    $("supplierDetails").style.display = "block";
    $("supplierNationalId").value = supplier.national_id || "";
    $("supplierVisitorName").value = supplier.visitor_name || "";
    $("supplierVisitorPhone").value = supplier.visitor_phone || "";
}

async function persistSupplierDetails(showAlert = true) {
    const supplier = getSelectedSupplier();

    if (!supplier) {
        throw new Error("ابتدا شرکت پخش را انتخاب کن.");
    }

    const details = {
        national_id: $("supplierNationalId").value.trim() || null,
        visitor_name: $("supplierVisitorName").value.trim() || null,
        visitor_phone: $("supplierVisitorPhone").value.trim() || null
    };

    const result = await db
        .from("pharmacy_suppliers")
        .update(details)
        .eq("id", supplier.id)
        .eq("pharmacy_id", pharmacyId)
        .select()
        .single();

    if (result.error) throw result.error;

    Object.assign(supplier, result.data);

    if (showAlert) {
        showMessage("اطلاعات شرکت پخش ذخیره شد.");
        alert("اطلاعات شرکت پخش با موفقیت ذخیره شد.");
    }

    return supplier;
}

async function saveSupplierDetails() {
    const button = $("saveSupplierDetailsBtn");
    button.disabled = true;

    try {
        await persistSupplierDetails(true);
    } catch (error) {
        console.error(error);
        alert("خطا در ذخیره اطلاعات شرکت: " + error.message);
    } finally {
        button.disabled = false;
    }
}

async function saveSupplier() {
    const name = $("newSupplierName").value.trim();

    if (!name) {
        alert("نام شرکت پخش را وارد کن.");
        return;
    }

    const duplicate = suppliers.some(
        supplier => normalizeText(supplier.name) === normalizeText(name)
    );

    if (duplicate) {
        alert("این شرکت قبلاً ثبت شده است.");
        return;
    }

    const button = $("saveSupplierBtn");
    button.disabled = true;

    try {
        const result = await db
            .from("pharmacy_suppliers")
            .insert({
                pharmacy_id: pharmacyId,
                name,
                is_active: true,
                is_default: false,
                created_by: currentUser.id
            })
            .select()
            .single();

        if (result.error) throw result.error;

        await loadSuppliers();

        $("supplierSelect").value = String(result.data.id);
        showSupplierDetails();

        $("newSupplierName").value = "";
        $("supplierModal").classList.remove("show");

        showMessage("شرکت پخش جدید اضافه شد.");

    } catch (error) {
        console.error(error);
        alert("خطا در افزودن شرکت: " + error.message);
    } finally {
        button.disabled = false;
    }
}

// دریافت کسری‌های در انتظار
async function loadShortages() {
    const result = await db
        .from("pharmacy_shortages")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .eq("status", "waiting")
        .order("created_at", { ascending: false });

    if (result.error) throw result.error;

    shortages = result.data || [];
    renderShortages();
}

function renderShortages() {
    const search = normalizeText($("shortageSearch").value);

    const filtered = shortages.filter(item =>
        normalizeText(getMedicineDescription(item)).includes(search)
    );

    if (!filtered.length) {
        $("shortageList").innerHTML =
            '<p class="empty">کسری فعالی برای نمایش وجود ندارد.</p>';
        return;
    }

    $("shortageList").innerHTML = filtered.map(item => {
        const added = cart.some(
            cartItem => Number(cartItem.shortage_id) === Number(item.id)
        );

        return `
            <article class="medicine-card"
                draggable="true"
                data-shortage-id="${Number(item.id)}">

                <h3>${escapeHTML(getMedicineDescription(item))}</h3>

                <p>
                    مقدار کسری:
                    ${formatNumber(item.quantity)}
                    ${escapeHTML(item.unit || "")}
                </p>

                <p>موجودی فعلی: ${formatNumber(item.current_stock)}</p>

                ${item.notes
                    ? `<p>توضیحات: ${escapeHTML(item.notes)}</p>`
                    : ""}

                <button type="button"
                    data-add-shortage="${Number(item.id)}"
                    ${added ? "disabled" : ""}>
                    ${added ? "به سبد اضافه شده" : "＋ افزودن به سفارش"}
                </button>
            </article>
        `;
    }).join("");
}

function addShortageToCart(id) {
    const item = shortages.find(
        shortage => Number(shortage.id) === Number(id)
    );

    if (!item) return;

    if (cart.some(
        cartItem => Number(cartItem.shortage_id) === Number(id)
    )) {
        alert("این دارو قبلاً به سبد سفارش اضافه شده است.");
        return;
    }

    cart.push({
        cart_key: `shortage-${item.id}`,
        shortage_id: item.id,
        medicine_name: item.name || "",
        dosage: getDosage(item),
        quantity: 1,
        offer_quantity: 0,
        expiry_date: ""
    });

    renderCart();
    renderShortages();
}

function addManualMedicine() {
    const name = $("manualMedicineName").value.trim();
    const dosage = $("manualDosage").value.trim();
    const quantity = Number($("manualQuantity").value);
    const offer = Number($("manualOfferQuantity").value);
    const expiryDate = $("manualExpiryDate").value;

    if (!name) {
        alert("نام دارو را وارد کن.");
        $("manualMedicineName").focus();
        return;
    }

    if (!Number.isInteger(quantity) || quantity < 1) {
        alert("تعداد درخواستی باید حداقل ۱ باشد.");
        return;
    }

    if (!Number.isInteger(offer) || offer < 0) {
        alert("تعداد آفر معتبر نیست.");
        return;
    }

    const duplicate = cart.some(item =>
        !item.shortage_id &&
        normalizeText(item.medicine_name) === normalizeText(name) &&
        normalizeText(item.dosage) === normalizeText(dosage)
    );

    if (duplicate) {
        alert("این دارو با همین دوز قبلاً به سبد اضافه شده است.");
        return;
    }

    cart.push({
        cart_key: `manual-${Date.now()}-${Math.random()}`,
        shortage_id: null,
        medicine_name: name,
        dosage,
        quantity,
        offer_quantity: offer,
        expiry_date: expiryDate
    });

    $("manualMedicineName").value = "";
    $("manualDosage").value = "";
    $("manualQuantity").value = "1";
    $("manualOfferQuantity").value = "0";
    $("manualExpiryDate").value = "";

    renderCart();
    showMessage("دارو به فاکتور اضافه شد.");
}

function removeCartItem(cartKey) {
    cart = cart.filter(
        item => getCartKey(item) !== String(cartKey)
    );

    renderCart();
    renderShortages();
}

function renderCart() {
    if (!cart.length) {
        $("orderCart").innerHTML =
            '<p class="empty">هنوز دارویی به سبد سفارش اضافه نشده است.</p>';
        return;
    }

    $("orderCart").innerHTML = cart.map(item => {
        const key = getCartKey(item);

        return `
            <article class="cart-item" data-cart-id="${escapeHTML(key)}">
                <h3>${escapeHTML(item.medicine_name || "دارو")}</h3>

                <div class="cart-grid">
                    <div class="form-group">
                        <label>نام دارو</label>
                        <input type="text" data-field="medicine_name"
                            value="${escapeHTML(item.medicine_name)}">
                    </div>

                    <div class="form-group">
                        <label>دوز / قدرت دارو</label>
                        <input type="text" data-field="dosage"
                            value="${escapeHTML(item.dosage)}"
                            placeholder="مثلاً ۵۰۰ میلی‌گرم">
                    </div>

                    <div class="form-group">
                        <label>تعداد درخواستی</label>
                        <input type="number" min="1" step="1"
                            data-field="quantity" value="${Number(item.quantity)}">
                    </div>

                    <div class="form-group">
                        <label>تعداد آفر</label>
                        <input type="number" min="0" step="1"
                            data-field="offer_quantity"
                            value="${Number(item.offer_quantity)}">
                    </div>

                    <div class="form-group" style="grid-column:1/-1">
                        <label>تاریخ انقضا</label>
                        <input type="date" data-field="expiry_date"
                            value="${escapeHTML(item.expiry_date || "")}">
                    </div>
                </div>

                <button type="button" class="remove-button"
                    data-remove-cart="${escapeHTML(key)}">
                    حذف از سبد سفارش
                </button>
            </article>
        `;
    }).join("");
}

$("orderCart").addEventListener("input", event => {
    const field = event.target.dataset.field;
    if (!field) return;

    const card = event.target.closest("[data-cart-id]");
    if (!card) return;

    const item = cart.find(
        row => getCartKey(row) === card.dataset.cartId
    );

    if (item) item[field] = event.target.value;
});

// ثبت سفارش جدید
async function saveOrder() {
    if (!cart.length) {
        alert("ابتدا حداقل یک دارو به سبد سفارش اضافه کن.");
        return;
    }

    if (!$("supplierSelect").value) {
        alert("ابتدا شرکت پخش را انتخاب کن.");
        return;
    }

    for (const item of cart) {
        if (!String(item.medicine_name).trim()) {
            alert("نام دارو را وارد کن.");
            return;
        }

        const quantity = Number(item.quantity);
        const offer = Number(item.offer_quantity);

        if (!Number.isInteger(quantity) || quantity < 1) {
            alert("تعداد درخواستی باید حداقل ۱ باشد.");
            return;
        }

        if (!Number.isInteger(offer) || offer < 0) {
            alert("تعداد آفر معتبر نیست.");
            return;
        }
    }

    const button = $("saveOrderBtn");
    button.disabled = true;
    button.textContent = "در حال ثبت سفارش...";

    try {
        const supplier = await persistSupplierDetails(false);

        const orderResult = await db
            .from("pharmacy_purchase_orders")
            .insert({
                pharmacy_id: pharmacyId,
                supplier_id: supplier.id,
                supplier_name: supplier.name,
                supplier_national_id: supplier.national_id,
                visitor_name: supplier.visitor_name,
                visitor_phone: supplier.visitor_phone,
                status: "ordered",
                notes: $("orderNotes").value.trim() || null,
                created_by: currentUser.id
            })
            .select()
            .single();

        if (orderResult.error) throw orderResult.error;

        const orderId = orderResult.data.id;

        const itemsPayload = cart.map(item => ({
            purchase_order_id: orderId,
            pharmacy_id: pharmacyId,
            shortage_id: item.shortage_id || null,
            medicine_name: String(item.medicine_name).trim(),
            dosage: String(item.dosage || "").trim() || null,
            quantity: Number(item.quantity),
            offer_quantity: Number(item.offer_quantity),
            expiry_date: item.expiry_date || null
        }));

        const itemsResult = await db
            .from("pharmacy_order_items")
            .insert(itemsPayload);

        if (itemsResult.error) {
            await db
                .from("pharmacy_purchase_orders")
                .delete()
                .eq("id", orderId)
                .eq("pharmacy_id", pharmacyId);

            throw itemsResult.error;
        }

        const shortageIds = cart
            .filter(item => item.shortage_id)
            .map(item => item.shortage_id);

        let shortageUpdate = { error: null };

        if (shortageIds.length) {
            const now = new Date().toISOString();

            shortageUpdate = await db
                .from("pharmacy_shortages")
                .update({
                    status: "ordered",
                    ordered_at: now,
                    updated_at: now
                })
                .eq("pharmacy_id", pharmacyId)
                .in("id", shortageIds);
        }

        cart = [];
        $("orderNotes").value = "";
        renderCart();

        await loadShortages();
        await loadSavedOrders();

        if (shortageUpdate.error) {
            showMessage("سفارش ثبت شد؛ اما وضعیت بعضی کسری‌ها به‌روزرسانی نشد.", true);
            alert("سفارش ثبت شد، اما وضعیت کسری‌ها تغییر نکرد: " +
                shortageUpdate.error.message);
        } else {
            showMessage("سفارش با موفقیت ثبت شد.");
            alert("سفارش با موفقیت ثبت شد.");
        }

    } catch (error) {
        console.error(error);
        alert("خطا در ثبت سفارش: " + error.message);
    } finally {
        button.disabled = false;
        button.textContent = "ثبت نهایی سفارش";
    }
}

// دریافت سفارش‌ها و اقلام
async function loadSavedOrders() {
    $("savedOrders").innerHTML =
        '<p class="empty">در حال دریافت سفارش‌ها...</p>';

    const result = await db
        .from("pharmacy_purchase_orders")
        .select("*")
        .eq("pharmacy_id", pharmacyId)
        .order("created_at", { ascending: false })
        .limit(100);

    if (result.error) throw result.error;

    const completeOrders = [];

    for (const order of (result.data || [])) {
        const itemsResult = await db
            .from("pharmacy_order_items")
            .select("*")
            .eq("purchase_order_id", order.id)
            .eq("pharmacy_id", pharmacyId)
            .order("id", { ascending: true });

        if (itemsResult.error) throw itemsResult.error;

        completeOrders.push({
            ...order,
            items: itemsResult.data || []
        });
    }

    savedOrdersData = completeOrders;

    const existingIds = new Set(
        completeOrders.map(order => String(order.id))
    );

    for (const id of expandedOrderIds) {
        if (!existingIds.has(String(id))) expandedOrderIds.delete(id);
    }

    for (const id of editingOrderIds) {
        if (!existingIds.has(String(id))) editingOrderIds.delete(id);
    }

    renderSavedOrders();
}

// نمایش خلاصه قلم سفارش
function renderSavedItem(item, order) {
    const editable = isOrderEditable(order);

    return `
        <div class="saved-order-item" data-order-item-id="${Number(item.id)}">

            <div class="saved-item-heading">

                ${editable ? `
                    <button type="button" class="item-edit-button"
                        data-edit-order-item="${Number(item.id)}">
                        ✏️ ویرایش
                    </button>

                    <button type="button" class="item-delete-button"
                        data-delete-order-item="${Number(item.id)}">
                        🗑 حذف
                    </button>
                ` : `
                    <span class="locked-label">🔒 فاکتور تحویل‌شده</span>
                `}

                <h4>${escapeHTML(item.medicine_name || "بدون نام")}</h4>
            </div>

            <div class="saved-item-summary">
                <span><strong>دوز:</strong> ${escapeHTML(item.dosage || "—")}</span>
                <span><strong>تعداد درخواستی:</strong> ${formatNumber(item.quantity)}</span>
                <span><strong>تعداد آفر:</strong> ${formatNumber(item.offer_quantity)}</span>
                <span><strong>تاریخ انقضا:</strong> ${escapeHTML(item.expiry_date || "—")}</span>
            </div>

            ${editable ? `
                <div class="item-edit-form" hidden>
                    <div class="saved-item-grid">
                        <div class="form-group">
                            <label>نام دارو</label>
                            <input type="text" data-edit-field="medicine_name"
                                value="${escapeHTML(item.medicine_name || "")}">
                        </div>

                        <div class="form-group">
                            <label>دوز / قدرت دارو</label>
                            <input type="text" data-edit-field="dosage"
                                value="${escapeHTML(item.dosage || "")}">
                        </div>

                        <div class="form-group">
                            <label>تعداد درخواستی</label>
                            <input type="number" min="1" step="1"
                                data-edit-field="quantity" value="${Number(item.quantity)}">
                        </div>

                        <div class="form-group">
                            <label>تعداد آفر</label>
                            <input type="number" min="0" step="1"
                                data-edit-field="offer_quantity"
                                value="${Number(item.offer_quantity)}">
                        </div>

                        <div class="form-group" style="grid-column:1/-1">
                            <label>تاریخ انقضا</label>
                            <input type="date" data-edit-field="expiry_date"
                                value="${escapeHTML(item.expiry_date || "")}">
                        </div>
                    </div>

                    <div class="item-edit-actions">
                        <button type="button" class="item-save-button"
                            data-save-order-item="${Number(item.id)}">
                            ذخیره تغییرات
                        </button>

                        <button type="button" class="item-cancel-button"
                            data-cancel-order-item="${Number(item.id)}">
                            انصراف
                        </button>
                    </div>
                </div>
            ` : ""}
        </div>
    `;
}

// پنل ویرایش مشخصات فاکتور و افزودن دارو
function renderOrderEditor(order) {
    if (!isOrderEditable(order)) return "";

    const supplierOptions = suppliers.map(supplier => `
        <option value="${supplier.id}"
            ${Number(order.supplier_id) === Number(supplier.id) ? "selected" : ""}>
            ${escapeHTML(supplier.name)}
        </option>
    `).join("");

    const alreadyAdded = new Set(
        order.items
            .filter(item => item.shortage_id)
            .map(item => Number(item.shortage_id))
    );

    const availableShortages = shortages.filter(
        item => !alreadyAdded.has(Number(item.id))
    );

    return `
        <div class="invoice-editor" ${editingOrderIds.has(String(order.id)) ? "" : "hidden"}>

            <h4>✏️ ویرایش اطلاعات فاکتور شماره ${formatNumber(order.id)}</h4>

            <div class="saved-item-grid">
                <div class="form-group">
                    <label>شرکت پخش</label>
                    <select data-order-field="supplier_id">
                        <option value="">انتخاب شرکت</option>
                        ${supplierOptions}
                    </select>
                </div>

                <div class="form-group">
                    <label>شناسه ملی شرکت</label>
                    <input type="text" data-order-field="supplier_national_id"
                        value="${escapeHTML(order.supplier_national_id || "")}">
                </div>

                <div class="form-group">
                    <label>نام ویزیتور</label>
                    <input type="text" data-order-field="visitor_name"
                        value="${escapeHTML(order.visitor_name || "")}">
                </div>

                <div class="form-group">
                    <label>موبایل ویزیتور</label>
                    <input type="tel" data-order-field="visitor_phone"
                        value="${escapeHTML(order.visitor_phone || "")}">
                </div>
            </div>

            <div class="form-group">
                <label>توضیحات فاکتور</label>
                <textarea rows="2" data-order-field="notes">${escapeHTML(order.notes || "")}</textarea>
            </div>

            <button type="button" class="item-save-button"
                data-save-order-details="${Number(order.id)}">
                ذخیره اطلاعات فاکتور
            </button>

            <div class="invoice-add-medicine">
                <h4>＋ افزودن دارو از لیست کسری</h4>

                <div class="form-group">
                    <label>انتخاب داروی کسری</label>
                    <select data-shortage-for-order="${Number(order.id)}">
                        <option value="">انتخاب دارو</option>
                        ${availableShortages.map(item => `
                            <option value="${Number(item.id)}">
                                ${escapeHTML(getMedicineDescription(item))}
                                — کسری: ${formatNumber(item.quantity)}
                            </option>
                        `).join("")}
                    </select>
                </div>

                <div class="saved-item-grid">
                    <div class="form-group">
                        <label>تعداد درخواستی</label>
                        <input type="number" min="1" step="1"
                            data-shortage-quantity="${Number(order.id)}" value="1">
                    </div>

                    <div class="form-group">
                        <label>تعداد آفر</label>
                        <input type="number" min="0" step="1"
                            data-shortage-offer="${Number(order.id)}" value="0">
                    </div>

                    <div class="form-group" style="grid-column:1/-1">
                        <label>تاریخ انقضا</label>
                        <input type="date"
                            data-shortage-expiry="${Number(order.id)}">
                    </div>
                </div>

                <button type="button" class="manual-add-button"
                    data-add-shortage-to-order="${Number(order.id)}">
                    افزودن داروی انتخاب‌شده به این فاکتور
                </button>
            </div>

            <div class="invoice-add-medicine">
                <h4>＋ افزودن داروی دستی به همین فاکتور</h4>

                <div class="saved-item-grid">
                    <div class="form-group">
                        <label>نام دارو</label>
                        <input type="text" data-manual-name="${Number(order.id)}"
                            placeholder="نام دارو">
                    </div>

                    <div class="form-group">
                        <label>دوز / قدرت دارو</label>
                        <input type="text" data-manual-dosage="${Number(order.id)}"
                            placeholder="مثلاً ۵۰۰ میلی‌گرم">
                    </div>

                    <div class="form-group">
                        <label>تعداد درخواستی</label>
                        <input type="number" min="1" step="1"
                            data-manual-quantity="${Number(order.id)}" value="1">
                    </div>

                    <div class="form-group">
                        <label>تعداد آفر</label>
                        <input type="number" min="0" step="1"
                            data-manual-offer="${Number(order.id)}" value="0">
                    </div>

                    <div class="form-group" style="grid-column:1/-1">
                        <label>تاریخ انقضا</label>
                        <input type="date"
                            data-manual-expiry="${Number(order.id)}">
                    </div>
                </div>

                <button type="button" class="manual-add-button"
                    data-add-manual-to-order="${Number(order.id)}">
                    افزودن داروی دستی به این فاکتور
                </button>
            </div>
        </div>
    `;
}

// نمایش سفارش‌ها
function renderSavedOrders() {
    const mode = $("savedSearchMode").value;
    const medicineSearch = normalizeText($("savedMedicineSearch").value);
    const supplierSearch = normalizeText($("savedSupplierSearch").value);

    const filteredOrders = savedOrdersData.filter(order => {
        const supplierMatches = !supplierSearch ||
            normalizeText(order.supplier_name).includes(supplierSearch);

        const medicineMatches = !medicineSearch ||
            order.items.some(item =>
                normalizeText(item.medicine_name).includes(medicineSearch)
            );

        if (mode === "medicine") return medicineMatches;
        if (mode === "supplier") return supplierMatches;

        return medicineMatches && supplierMatches;
    });

    $("savedSearchStatus").textContent =
        `${formatNumber(filteredOrders.length)} سفارش از ` +
        `${formatNumber(savedOrdersData.length)} سفارش نمایش داده می‌شود.`;

    if (!savedOrdersData.length) {
        $("savedOrders").innerHTML =
            '<p class="empty">هنوز سفارشی ثبت نشده است.</p>';
        return;
    }

    if (!filteredOrders.length) {
        $("savedOrders").innerHTML =
            '<p class="empty">سفارشی با این مشخصات پیدا نشد.</p>';
        return;
    }

    $("savedOrders").innerHTML = filteredOrders.map(order => {
        const isExpanded = expandedOrderIds.has(String(order.id));
        const editable = isOrderEditable(order);
        const isEditing = editingOrderIds.has(String(order.id));

        return `
            <article class="saved-order" data-order-id="${Number(order.id)}">

                <div class="saved-order-heading">

                    <button type="button" class="invoice-toggle"
                        data-toggle-invoice="${Number(order.id)}"
                        aria-expanded="${isExpanded}"
                        title="${isExpanded ? "بستن فاکتور" : "نمایش فاکتور"}">
                        <span class="arrow">▼</span>
                    </button>

                    ${editable ? `
                        <button type="button" class="invoice-edit-button"
                            data-edit-invoice="${Number(order.id)}"
                            title="ویرایش فاکتور"
                            aria-label="ویرایش فاکتور">
                            ✏️
                        </button>
                    ` : `
                        <span class="invoice-locked-icon" title="فاکتور تحویل شده">🔒</span>
                    `}

                    <h3>شرکت پخش: ${escapeHTML(order.supplier_name)}</h3>
                </div>

                <div id="invoice-content-${Number(order.id)}"
                    class="saved-order-content" ${isExpanded ? "" : "hidden"}>

                    <div class="saved-order-info">
                        <p>شماره سفارش: ${formatNumber(order.id)}</p>
                        <p>تاریخ سفارش: ${formatDate(order.created_at)}</p>
                        <p>تعداد اقلام: ${formatNumber(order.items.length)}</p>
                        <p>شناسه ملی شرکت: ${escapeHTML(order.supplier_national_id || "—")}</p>
                        <p>نام ویزیتور: ${escapeHTML(order.visitor_name || "—")}</p>
                        <p>موبایل ویزیتور: ${escapeHTML(order.visitor_phone || "—")}</p>
                        <p>وضعیت: ${escapeHTML(order.status || "—")}</p>
                    </div>

                    ${order.notes
                        ? `<p>توضیحات سفارش: ${escapeHTML(order.notes)}</p>`
                        : ""}

                    ${renderOrderEditor(order)}

                    <h4 class="saved-items-title">داروهای این سفارش</h4>

                    ${order.items.length
                        ? order.items.map(item => renderSavedItem(item, order)).join("")
                        : '<p class="empty">اقلامی برای این سفارش ثبت نشده است.</p>'
                    }
                </div>
            </article>
        `;
    }).join("");
}

function updateSearchFields() {
    const mode = $("savedSearchMode").value;

    $("savedMedicineSearchBox").hidden = mode === "supplier";
    $("savedSupplierSearchBox").hidden = mode === "medicine";

    renderSavedOrders();
}

function toggleMainSavedOrders() {
    const button = $("savedOrdersMainToggle");
    const content = $("savedOrdersMainContent");
    const isOpen = button.getAttribute("aria-expanded") === "true";

    button.setAttribute("aria-expanded", String(!isOpen));
    content.hidden = isOpen;

    $("savedOrdersMainToggleText").textContent =
        isOpen ? "نمایش سفارش‌ها" : "بستن سفارش‌ها";
}

function toggleInvoice(orderId) {
    const id = String(orderId);

    if (expandedOrderIds.has(id)) {
        expandedOrderIds.delete(id);
    } else {
        expandedOrderIds.add(id);
    }

    renderSavedOrders();
}

function toggleShortages() {
    const button = $("shortageMainToggle");
    const content = $("shortageMainContent");
    const isOpen = button.getAttribute("aria-expanded") === "true";

    button.setAttribute("aria-expanded", String(!isOpen));
    content.hidden = isOpen;

    $("shortageMainToggleText").textContent =
        isOpen ? "نمایش لیست کسری" : "بستن لیست کسری";
}

function toggleManualMedicine() {
    const button = $("manualMedicineToggle");
    const content = $("manualMedicineContent");
    const isOpen = button.getAttribute("aria-expanded") === "true";

    button.setAttribute("aria-expanded", String(!isOpen));
    content.hidden = isOpen;

    $("manualMedicineToggleText").textContent =
        isOpen ? "افزودن دستی دارو به فاکتور" : "بستن فرم افزودن دستی";

    if (!isOpen) $("manualMedicineName").focus();
}

function toggleItemEdit(card, open) {
    const form = card.querySelector(".item-edit-form");
    const button = card.querySelector("[data-edit-order-item]");

    if (!form || !button) return;

    form.hidden = !open;
    button.textContent = open ? "بستن" : "✏️ ویرایش";
}

// باز و بسته کردن ویرایش فاکتور
function toggleInvoiceEdit(orderId) {
    const order = findOrder(orderId);
    if (!order) return;

    if (!isOrderEditable(order)) {
        alert("فقط فاکتورهای در وضعیت ordered قابل ویرایش هستند.");
        return;
    }

    const id = String(orderId);

    if (editingOrderIds.has(id)) {
        editingOrderIds.delete(id);
    } else {
        editingOrderIds.add(id);
        expandedOrderIds.add(id);
    }

    renderSavedOrders();
}

// ذخیره اطلاعات اصلی فاکتور
async function saveOrderDetails(orderId, button) {
    const order = findOrder(orderId);
    if (!order || !isOrderEditable(order)) {
        alert("این فاکتور قابل ویرایش نیست.");
        return;
    }

    const card = button.closest("[data-order-id]");
    const supplierId = card.querySelector('[data-order-field="supplier_id"]').value;
    const supplier = suppliers.find(item => String(item.id) === supplierId);

    if (!supplier) {
        alert("شرکت پخش را انتخاب کن.");
        return;
    }

    const details = {
        supplier_id: supplier.id,
        supplier_name: supplier.name,
        supplier_national_id:
            card.querySelector('[data-order-field="supplier_national_id"]').value.trim() || null,
        visitor_name:
            card.querySelector('[data-order-field="visitor_name"]').value.trim() || null,
        visitor_phone:
            card.querySelector('[data-order-field="visitor_phone"]').value.trim() || null,
        notes:
            card.querySelector('[data-order-field="notes"]').value.trim() || null,
        updated_at: new Date().toISOString()
    };

    button.disabled = true;
    button.textContent = "در حال ذخیره...";

    try {
        const result = await db
            .from("pharmacy_purchase_orders")
            .update(details)
            .eq("id", orderId)
            .eq("pharmacy_id", pharmacyId)
            .eq("status", "ordered")
            .select("id");

        if (result.error) throw result.error;

        if (!result.data?.length) {
            throw new Error("فاکتور به‌روزرسانی نشد؛ ممکن است وضعیت آن تغییر کرده باشد یا مجوز کافی نداشته باشی.");
        }

        Object.assign(order, details);

        renderSavedOrders();
        showMessage("اطلاعات فاکتور با موفقیت ذخیره شد.");

    } catch (error) {
        console.error(error);
        alert("خطا در ذخیره اطلاعات فاکتور: " + error.message);
        button.disabled = false;
        button.textContent = "ذخیره اطلاعات فاکتور";
    }
}

// اعتبارسنجی اطلاعات دارو
function validateMedicineValues(name, quantity, offer) {
    if (!String(name || "").trim()) {
        alert("نام دارو را وارد کن.");
        return false;
    }

    if (!Number.isInteger(Number(quantity)) || Number(quantity) < 1) {
        alert("تعداد درخواستی باید حداقل ۱ باشد.");
        return false;
    }

    if (!Number.isInteger(Number(offer)) || Number(offer) < 0) {
        alert("تعداد آفر معتبر نیست.");
        return false;
    }

    return true;
}

// افزودن کسری موجود به فاکتور ثبت‌شده
async function addShortageToSavedOrder(orderId, button) {
    const order = findOrder(orderId);

    if (!order || !isOrderEditable(order)) {
        alert("این فاکتور قابل ویرایش نیست.");
        return;
    }

    const card = button.closest("[data-order-id]");
    const shortageId = Number(
        card.querySelector(`[data-shortage-for-order="${orderId}"]`).value
    );

    const quantity = Number(
        card.querySelector(`[data-shortage-quantity="${orderId}"]`).value
    );

    const offer = Number(
        card.querySelector(`[data-shortage-offer="${orderId}"]`).value
    );

    const expiryDate = card.querySelector(
        `[data-shortage-expiry="${orderId}"]`
    ).value;

    const shortage = shortages.find(
        item => Number(item.id) === shortageId
    );

    if (!shortage) {
        alert("داروی انتخاب‌شده در لیست کسری موجود نیست.");
        return;
    }

    if (order.items.some(item =>
        Number(item.shortage_id) === Number(shortage.id)
    )) {
        alert("این دارو قبلاً به همین فاکتور اضافه شده است.");
        return;
    }

    if (!validateMedicineValues(shortage.name, quantity, offer)) return;

    button.disabled = true;
    button.textContent = "در حال افزودن...";

    let insertedItemId = null;

    try {
        const insertResult = await db
            .from("pharmacy_order_items")
            .insert({
                purchase_order_id: order.id,
                pharmacy_id: pharmacyId,
                shortage_id: shortage.id,
                medicine_name: shortage.name,
                dosage: getDosage(shortage) || null,
                quantity,
                offer_quantity: offer,
                expiry_date: expiryDate || null
            })
            .select("id")
            .single();

        if (insertResult.error) throw insertResult.error;
        insertedItemId = insertResult.data.id;

        const now = new Date().toISOString();

        const updateResult = await db
            .from("pharmacy_shortages")
            .update({
                status: "ordered",
                ordered_at: now,
                updated_at: now
            })
            .eq("id", shortage.id)
            .eq("pharmacy_id", pharmacyId)
            .eq("status", "waiting")
            .select("id");

        if (updateResult.error || !updateResult.data?.length) {
            await db
                .from("pharmacy_order_items")
                .delete()
                .eq("id", insertedItemId)
                .eq("pharmacy_id", pharmacyId);

            throw updateResult.error || new Error("وضعیت دارو تغییر نکرد. احتمالاً این کسری قبلاً سفارش داده شده است.");
        }

        await loadShortages();
        await loadSavedOrders();

        expandedOrderIds.add(String(orderId));
        editingOrderIds.add(String(orderId));
        renderSavedOrders();

        showMessage("دارو به فاکتور ثبت‌شده اضافه شد.");
        alert("دارو با موفقیت به همین فاکتور اضافه شد.");

    } catch (error) {
        console.error(error);
        alert("خطا در افزودن دارو به فاکتور: " + error.message);
        button.disabled = false;
        button.textContent = "افزودن داروی انتخاب‌شده به این فاکتور";
    }
}

// افزودن داروی دستی به فاکتور ثبت‌شده
async function addManualToSavedOrder(orderId, button) {
    const order = findOrder(orderId);

    if (!order || !isOrderEditable(order)) {
        alert("این فاکتور قابل ویرایش نیست.");
        return;
    }

    const card = button.closest("[data-order-id]");

    const name = card.querySelector(`[data-manual-name="${orderId}"]`).value.trim();
    const dosage = card.querySelector(`[data-manual-dosage="${orderId}"]`).value.trim();
    const quantity = Number(card.querySelector(`[data-manual-quantity="${orderId}"]`).value);
    const offer = Number(card.querySelector(`[data-manual-offer="${orderId}"]`).value);
    const expiryDate = card.querySelector(`[data-manual-expiry="${orderId}"]`).value;

    if (!validateMedicineValues(name, quantity, offer)) return;

    button.disabled = true;
    button.textContent = "در حال افزودن...";

    try {
        const result = await db
            .from("pharmacy_order_items")
            .insert({
                purchase_order_id: order.id,
                pharmacy_id: pharmacyId,
                shortage_id: null,
                medicine_name: name,
                dosage: dosage || null,
                quantity,
                offer_quantity: offer,
                expiry_date: expiryDate || null
            })
            .select("id")
            .single();

        if (result.error) throw result.error;

        await loadSavedOrders();

        expandedOrderIds.add(String(orderId));
        editingOrderIds.add(String(orderId));
        renderSavedOrders();

        showMessage("داروی دستی به فاکتور اضافه شد.");
        alert("داروی دستی با موفقیت به فاکتور اضافه شد.");

    } catch (error) {
        console.error(error);
        alert("خطا در افزودن داروی دستی: " + error.message);
        button.disabled = false;
        button.textContent = "افزودن داروی دستی به این فاکتور";
    }
}

// ذخیره ویرایش قلم
async function saveOrderItem(itemId, button) {
    const found = findSavedItem(itemId);

    if (!found || !isOrderEditable(found.order)) {
        alert("این فاکتور قابل ویرایش نیست.");
        return;
    }

    const card = button.closest("[data-order-item-id]");

    const medicineName = card
        .querySelector('[data-edit-field="medicine_name"]').value.trim();

    const dosage = card
        .querySelector('[data-edit-field="dosage"]').value.trim();

    const quantity = Number(card
        .querySelector('[data-edit-field="quantity"]').value);

    const offer = Number(card
        .querySelector('[data-edit-field="offer_quantity"]').value);

    const expiryDate = card
        .querySelector('[data-edit-field="expiry_date"]').value;

    if (!validateMedicineValues(medicineName, quantity, offer)) return;

    button.disabled = true;
    button.textContent = "در حال ذخیره...";

    try {
        const result = await db
            .from("pharmacy_order_items")
            .update({
                medicine_name: medicineName,
                dosage: dosage || null,
                quantity,
                offer_quantity: offer,
                expiry_date: expiryDate || null
            })
            .eq("id", itemId)
            .eq("pharmacy_id", pharmacyId)
            .eq("purchase_order_id", found.order.id)
            .select("id");

        if (result.error) throw result.error;

        if (!result.data?.length) {
            throw new Error("قلم سفارش به‌روزرسانی نشد.");
        }

        Object.assign(found.item, {
            medicine_name: medicineName,
            dosage: dosage || null,
            quantity,
            offer_quantity: offer,
            expiry_date: expiryDate || null
        });

        renderSavedOrders();
        showMessage("تغییرات قلم سفارش ذخیره شد.");

    } catch (error) {
        console.error(error);
        alert("خطا در ذخیره تغییرات: " + error.message);
        button.disabled = false;
        button.textContent = "ذخیره تغییرات";
    }
}

function findSavedItem(itemId) {
    for (const order of savedOrdersData) {
        const item = order.items.find(
            row => Number(row.id) === Number(itemId)
        );

        if (item) return { item, order };
    }

    return null;
}

// بازگرداندن دارو به لیست کسری
async function restoreShortage(item, order) {
    const now = new Date().toISOString();

    if (item.shortage_id) {
        const updateResult = await db
            .from("pharmacy_shortages")
            .update({
                status: "waiting",
                ordered_at: null,
                updated_at: now
            })
            .eq("id", item.shortage_id)
            .eq("pharmacy_id", pharmacyId)
            .select("id");

        if (updateResult.error) throw updateResult.error;

        if (!updateResult.data?.length) {
            throw new Error("رکورد کسری قبلی پیدا نشد یا اجازه بازگرداندن آن وجود ندارد.");
        }

        return { type: "existing", id: item.shortage_id };
    }

    const dosageForm = String(item.dosage || "").trim() || "سایر";

    const insertResult = await db
        .from("pharmacy_shortages")
        .insert({
            pharmacy_id: pharmacyId,
            created_by: currentUser.id,
            created_by_name:
                currentUser.user_metadata?.full_name ||
                currentUser.email ||
                "کاربر",
            name: String(item.medicine_name || "").trim(),
            dosage_form: dosageForm,
            strength: null,
            quantity: Number(item.quantity) || 1,
            unit: "عدد",
            notes: `بازگشت از سفارش شماره ${order.id}`,
            status: "waiting",
            ordered_at: null,
            updated_at: now
        })
        .select("id")
        .single();

    if (insertResult.error) throw insertResult.error;

    return { type: "new", id: insertResult.data.id };
}

async function rollbackRestoredShortage(restored) {
    if (!restored) return;

    if (restored.type === "existing") {
        const now = new Date().toISOString();

        const result = await db
            .from("pharmacy_shortages")
            .update({
                status: "ordered",
                ordered_at: now,
                updated_at: now
            })
            .eq("id", restored.id)
            .eq("pharmacy_id", pharmacyId);

        if (result.error) console.error("خطا در بازگردانی وضعیت کسری:", result.error);
    } else {
        const result = await db
            .from("pharmacy_shortages")
            .delete()
            .eq("id", restored.id)
            .eq("pharmacy_id", pharmacyId);

        if (result.error) console.error("خطا در حذف کسری موقت:", result.error);
    }
}

async function deleteEmptyOrder(orderId) {
    const itemsResult = await db
        .from("pharmacy_order_items")
        .select("id")
        .eq("purchase_order_id", orderId)
        .eq("pharmacy_id", pharmacyId)
        .limit(1);

    if (itemsResult.error) {
        throw new Error("بررسی اقلام باقی‌مانده فاکتور ناموفق بود: " +
            itemsResult.error.message);
    }

    if (itemsResult.data?.length > 0) return false;

    const deleteResult = await db
        .from("pharmacy_purchase_orders")
        .delete()
        .eq("id", orderId)
        .eq("pharmacy_id", pharmacyId)
        .eq("status", "ordered")
        .select("id");

    if (deleteResult.error) {
        throw new Error("حذف فاکتور خالی ناموفق بود: " + deleteResult.error.message);
    }

    if (!deleteResult.data?.length) {
        throw new Error("فاکتور خالی حذف نشد یا وضعیت آن اجازه حذف نمی‌دهد.");
    }

    expandedOrderIds.delete(String(orderId));
    editingOrderIds.delete(String(orderId));

    return true;
}

// حذف قلم از فاکتور
async function deleteOrderItem(itemId, button) {
    const found = findSavedItem(itemId);

    if (!found) {
        alert("قلم موردنظر پیدا نشد.");
        return;
    }

    if (!isOrderEditable(found.order)) {
        alert("فقط اقلام فاکتورهای ordered قابل حذف هستند.");
        return;
    }

    const confirmed = confirm(
        "این دارو از فاکتور حذف و به لیست کسری داروها برگردانده می‌شود. ادامه می‌دهی؟"
    );

    if (!confirmed) return;

    button.disabled = true;
    button.textContent = "در حال حذف...";

    let restored = null;
    let itemDeleted = false;

    try {
        restored = await restoreShortage(found.item, found.order);

        const deleteResult = await db
            .from("pharmacy_order_items")
            .delete()
            .eq("id", itemId)
            .eq("pharmacy_id", pharmacyId)
            .eq("purchase_order_id", found.order.id)
            .select("id");

        if (deleteResult.error) throw deleteResult.error;

        if (!deleteResult.data?.length) {
            throw new Error("قلم سفارش حذف نشد یا اجازه حذف آن را نداری.");
        }

        itemDeleted = true;

        found.order.items = found.order.items.filter(
            item => Number(item.id) !== Number(itemId)
        );

        let emptyOrderDeleted = false;
        let emptyOrderError = null;

        try {
            emptyOrderDeleted = await deleteEmptyOrder(found.order.id);
        } catch (error) {
            emptyOrderError = error;
            console.error("خطا در حذف فاکتور خالی:", error);
        }

        await loadShortages();
        await loadSavedOrders();

        if (emptyOrderDeleted) {
            showMessage("دارو به کسری برگشت و فاکتور خالی حذف شد.");
            alert("دارو به لیست کسری برگشت و فاکتور خالی هم حذف شد.");
        } else if (emptyOrderError) {
            showMessage("دارو حذف شد؛ اما حذف فاکتور خالی ناموفق بود.", true);
            alert("دارو حذف شد؛ اما فاکتور خالی حذف نشد: " + emptyOrderError.message);
        } else {
            showMessage("دارو حذف و به لیست کسری‌ها بازگردانده شد.");
            alert("دارو با موفقیت به لیست کسری داروها برگشت.");
        }

    } catch (error) {
        console.error(error);

        if (!itemDeleted) await rollbackRestoredShortage(restored);

        alert("خطا در حذف و بازگرداندن دارو: " + error.message);

        button.disabled = false;
        button.textContent = "🗑 حذف";
    }
}

// رویدادهای سفارش‌های ثبت‌شده
$("savedOrders").addEventListener("click", event => {
    const invoiceButton = event.target.closest("[data-toggle-invoice]");
    if (invoiceButton) {
        toggleInvoice(invoiceButton.dataset.toggleInvoice);
        return;
    }

    const invoiceEditButton = event.target.closest("[data-edit-invoice]");
    if (invoiceEditButton) {
        toggleInvoiceEdit(invoiceEditButton.dataset.editInvoice);
        return;
    }

    const saveDetailsButton = event.target.closest("[data-save-order-details]");
    if (saveDetailsButton) {
        saveOrderDetails(
            Number(saveDetailsButton.dataset.saveOrderDetails),
            saveDetailsButton
        );
        return;
    }

    const addShortageButton = event.target.closest("[data-add-shortage-to-order]");
    if (addShortageButton) {
        addShortageToSavedOrder(
            Number(addShortageButton.dataset.addShortageToOrder),
            addShortageButton
        );
        return;
    }

    const addManualButton = event.target.closest("[data-add-manual-to-order]");
    if (addManualButton) {
        addManualToSavedOrder(
            Number(addManualButton.dataset.addManualToOrder),
            addManualButton
        );
        return;
    }

    const deleteButton = event.target.closest("[data-delete-order-item]");
    if (deleteButton) {
        deleteOrderItem(
            Number(deleteButton.dataset.deleteOrderItem),
            deleteButton
        );
        return;
    }

    const editButton = event.target.closest("[data-edit-order-item]");
    if (editButton) {
        const card = editButton.closest("[data-order-item-id]");
        const form = card.querySelector(".item-edit-form");
        toggleItemEdit(card, form.hidden);
        return;
    }

    const cancelButton = event.target.closest("[data-cancel-order-item]");
    if (cancelButton) {
        const card = cancelButton.closest("[data-order-item-id]");
        toggleItemEdit(card, false);
        return;
    }

    const saveButton = event.target.closest("[data-save-order-item]");
    if (saveButton) {
        saveOrderItem(
            Number(saveButton.dataset.saveOrderItem),
            saveButton
        );
    }
});

// افزودن دارو از لیست کسری به سبد سفارش جدید
$("shortageList").addEventListener("click", event => {
    const button = event.target.closest("[data-add-shortage]");
    if (!button) return;
    addShortageToCart(Number(button.dataset.addShortage));
});

$("orderCart").addEventListener("click", event => {
    const button = event.target.closest("[data-remove-cart]");
    if (!button) return;
    removeCartItem(button.dataset.removeCart);
});

// Drag & Drop
$("shortageList").addEventListener("dragstart", event => {
    const card = event.target.closest("[data-shortage-id]");
    if (!card) return;

    event.dataTransfer.setData("text/plain", card.dataset.shortageId);
    event.dataTransfer.effectAllowed = "copy";
});

$("orderCart").addEventListener("dragover", event => {
    event.preventDefault();
    $("orderCart").classList.add("drag-over");
});

$("orderCart").addEventListener("dragleave", event => {
    if (!$("orderCart").contains(event.relatedTarget)) {
        $("orderCart").classList.remove("drag-over");
    }
});

$("orderCart").addEventListener("drop", event => {
    event.preventDefault();
    $("orderCart").classList.remove("drag-over");

    const id = Number(event.dataTransfer.getData("text/plain"));
    if (id) addShortageToCart(id);
});

// راه‌اندازی
async function init() {
    try {
        if (!CONFIG || !CONFIG.url || !CONFIG.anonKey) {
            throw new Error("تنظیمات اتصال آریانِت پیدا نشد.");
        }

        if (!window.supabase) {
            throw new Error("کتابخانه اتصال به پایگاه داده بارگذاری نشده است.");
        }

        db = window.supabase.createClient(CONFIG.url, CONFIG.anonKey);

        const authResult = await db.auth.getUser();
        if (authResult.error) throw authResult.error;

        currentUser = authResult.data.user;
        if (!currentUser) throw new Error("ابتدا وارد حساب کاربری شو.");

        pharmacyId = await findPharmacy();

        await loadSuppliers();
        await loadShortages();
        await loadSavedOrders();

        showMessage("اتصال برقرار است.");

    } catch (error) {
        console.error(error);
        showMessage("خطا: " + error.message, true);
    }
}

// رویدادهای فرم
$("supplierSelect").addEventListener("change", showSupplierDetails);

$("saveSupplierDetailsBtn").addEventListener(
    "click", saveSupplierDetails
);

$("addSupplierBtn").addEventListener("click", () => {
    $("supplierModal").classList.add("show");
    $("newSupplierName").focus();
});

$("closeSupplierBtn").addEventListener("click", () => {
    $("supplierModal").classList.remove("show");
});

$("saveSupplierBtn").addEventListener("click", saveSupplier);

$("supplierModal").addEventListener("click", event => {
    if (event.target === $("supplierModal")) {
        $("supplierModal").classList.remove("show");
    }
});

$("shortageSearch").addEventListener("input", renderShortages);
$("saveOrderBtn").addEventListener("click", saveOrder);

$("savedOrdersMainToggle").addEventListener(
    "click", toggleMainSavedOrders
);

$("shortageMainToggle").addEventListener("click", toggleShortages);

$("manualMedicineToggle").addEventListener(
    "click", toggleManualMedicine
);

$("addManualMedicineBtn").addEventListener(
    "click", addManualMedicine
);

$("savedSearchMode").addEventListener("change", updateSearchFields);
$("savedMedicineSearch").addEventListener("input", renderSavedOrders);
$("savedSupplierSearch").addEventListener("input", renderSavedOrders);

updateSearchFields();
init();

})();
