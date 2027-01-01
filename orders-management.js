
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

    // دریافت شرکت‌های پخش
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

    // نمایش اطلاعات شرکت انتخاب‌شده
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

    // ذخیره اطلاعات شرکت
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

    // افزودن شرکت جدید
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

    // نمایش کسری‌ها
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

    // افزودن کسری به سبد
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

    // افزودن دستی دارو به سبد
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

    // حذف از سبد قبل از ثبت سفارش
    function removeCartItem(cartKey) {
        cart = cart.filter(
            item => getCartKey(item) !== String(cartKey)
        );

        renderCart();
        renderShortages();
    }

    // نمایش سبد سفارش
    function renderCart() {
        if (!cart.length) {
            $("orderCart").innerHTML =
                '<p class="empty">هنوز دارویی به سبد سفارش اضافه نشده است.</p>';
            return;
        }

        $("orderCart").innerHTML = cart.map(item => {
            const key = getCartKey(item);

            return `
                <article class="cart-item"
                    data-cart-id="${escapeHTML(key)}">

                    <h3>${escapeHTML(item.medicine_name || "دارو")}</h3>

                    <div class="cart-grid">

                        <div class="form-group">
                            <label>نام دارو</label>
                            <input type="text"
                                data-field="medicine_name"
                                value="${escapeHTML(item.medicine_name)}">
                        </div>

                        <div class="form-group">
                            <label>دوز / قدرت دارو</label>
                            <input type="text"
                                data-field="dosage"
                                placeholder="مثلاً ۵۰۰ میلی‌گرم"
                                value="${escapeHTML(item.dosage)}">
                        </div>

                        <div class="form-group">
                            <label>تعداد درخواستی</label>
                            <input type="number" min="1" step="1"
                                data-field="quantity"
                                value="${Number(item.quantity)}">
                        </div>

                        <div class="form-group">
                            <label>تعداد آفر</label>
                            <input type="number" min="0" step="1"
                                data-field="offer_quantity"
                                value="${Number(item.offer_quantity)}">
                        </div>

                        <div class="form-group" style="grid-column:1/-1">
                            <label>تاریخ انقضا</label>
                            <input type="date"
                                data-field="expiry_date"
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

    // تغییر فیلدهای سبد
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

    // ثبت سفارش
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
                const cleanup = await db
                    .from("pharmacy_purchase_orders")
                    .delete()
                    .eq("id", orderId)
                    .eq("pharmacy_id", pharmacyId);

                if (cleanup.error) {
                    console.error("خطا در پاک‌سازی سفارش ناقص:", cleanup.error);
                }

                throw itemsResult.error;
            }

            const shortageIds = cart
                .filter(item => item.shortage_id)
                .map(item => item.shortage_id);

            let shortageUpdate = { error: null };

            if (shortageIds.length) {
                shortageUpdate = await db
                    .from("pharmacy_shortages")
                    .update({
                        status: "ordered",
                        ordered_at: new Date().toISOString(),
                        updated_at: new Date().toISOString()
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
                showMessage(
                    "سفارش ثبت شد؛ اما وضعیت بعضی کسری‌ها به‌روزرسانی نشد.",
                    true
                );

                alert(
                    "سفارش ثبت شد، اما وضعیت کسری‌ها تغییر نکرد: " +
                    shortageUpdate.error.message
                );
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

    // دریافت سفارش‌های ثبت‌شده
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

        const orders = result.data || [];
        const completeOrders = [];

        for (const order of orders) {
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
            if (!existingIds.has(String(id))) {
                expandedOrderIds.delete(id);
            }
        }

        renderSavedOrders();
    }

    // نمایش خلاصه هر قلم
    function renderSavedItem(item) {
        return `
            <div class="saved-order-item"
                data-order-item-id="${Number(item.id)}">

                <div class="saved-item-heading">

                    <button type="button"
                        class="item-edit-button"
                        data-edit-order-item="${Number(item.id)}">
                        ✏️ ویرایش
                    </button>

                    <button type="button"
                        class="item-delete-button"
                        data-delete-order-item="${Number(item.id)}">
                        🗑 حذف
                    </button>

                    <h4>${escapeHTML(item.medicine_name || "بدون نام")}</h4>

                </div>

                <div class="saved-item-summary">
                    <span>
                        <strong>دوز:</strong>
                        ${escapeHTML(item.dosage || "—")}
                    </span>

                    <span>
                        <strong>تعداد درخواستی:</strong>
                        ${formatNumber(item.quantity)}
                    </span>

                    <span>
                        <strong>تعداد آفر:</strong>
                        ${formatNumber(item.offer_quantity)}
                    </span>

                    <span>
                        <strong>تاریخ انقضا:</strong>
                        ${escapeHTML(item.expiry_date || "—")}
                    </span>
                </div>

                <div class="item-edit-form" hidden>

                    <div class="saved-item-grid">

                        <div class="form-group">
                            <label>نام دارو</label>
                            <input type="text"
                                data-edit-field="medicine_name"
                                value="${escapeHTML(item.medicine_name || "")}">
                        </div>

                        <div class="form-group">
                            <label>دوز / قدرت دارو</label>
                            <input type="text"
                                data-edit-field="dosage"
                                value="${escapeHTML(item.dosage || "")}"
                                placeholder="مثلاً ۵۰۰ میلی‌گرم">
                        </div>

                        <div class="form-group">
                            <label>تعداد درخواستی</label>
                            <input type="number" min="1" step="1"
                                data-edit-field="quantity"
                                value="${Number(item.quantity)}">
                        </div>

                        <div class="form-group">
                            <label>تعداد آفر</label>
                            <input type="number" min="0" step="1"
                                data-edit-field="offer_quantity"
                                value="${Number(item.offer_quantity)}">
                        </div>

                        <div class="form-group" style="grid-column:1/-1">
                            <label>تاریخ انقضا</label>
                            <input type="date"
                                data-edit-field="expiry_date"
                                value="${escapeHTML(item.expiry_date || "")}">
                        </div>

                    </div>

                    <div class="item-edit-actions">
                        <button type="button"
                            class="item-save-button"
                            data-save-order-item="${Number(item.id)}">
                            ذخیره تغییرات
                        </button>

                        <button type="button"
                            class="item-cancel-button"
                            data-cancel-order-item="${Number(item.id)}">
                            انصراف
                        </button>
                    </div>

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

            return `
                <article class="saved-order"
                    data-order-id="${Number(order.id)}">

                    <div class="saved-order-heading">

                        <button type="button"
                            class="invoice-toggle"
                            data-toggle-invoice="${Number(order.id)}"
                            aria-expanded="${isExpanded}"
                            aria-controls="invoice-content-${Number(order.id)}"
                            title="${isExpanded ? "بستن فاکتور" : "نمایش فاکتور"}">
                            <span class="arrow">▼</span>
                        </button>

                        <h3>شرکت پخش: ${escapeHTML(order.supplier_name)}</h3>

                    </div>

                    <div id="invoice-content-${Number(order.id)}"
                         class="saved-order-content"
                         ${isExpanded ? "" : "hidden"}>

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

                        <h4 class="saved-items-title">داروهای این سفارش</h4>

                        ${order.items.length
                            ? order.items.map(renderSavedItem).join("")
                            : '<p class="empty">اقلامی برای این سفارش ثبت نشده است.</p>'
                        }

                    </div>
                </article>
            `;
        }).join("");
    }

    // تغییر حالت جستجو
    function updateSearchFields() {
        const mode = $("savedSearchMode").value;

        $("savedMedicineSearchBox").hidden = mode === "supplier";
        $("savedSupplierSearchBox").hidden = mode === "medicine";

        renderSavedOrders();
    }

    // کشوی اصلی سفارش‌ها
    function toggleMainSavedOrders() {
        const button = $("savedOrdersMainToggle");
        const content = $("savedOrdersMainContent");
        const isOpen = button.getAttribute("aria-expanded") === "true";

        button.setAttribute("aria-expanded", String(!isOpen));
        content.hidden = isOpen;

        $("savedOrdersMainToggleText").textContent =
            isOpen ? "نمایش سفارش‌ها" : "بستن سفارش‌ها";
    }

    // کشوی هر فاکتور
    function toggleInvoice(orderId) {
        const id = String(orderId);

        if (expandedOrderIds.has(id)) {
            expandedOrderIds.delete(id);
        } else {
            expandedOrderIds.add(id);
        }

        renderSavedOrders();
    }

    // کشوی لیست کسری
    function toggleShortages() {
        const button = $("shortageMainToggle");
        const content = $("shortageMainContent");
        const isOpen = button.getAttribute("aria-expanded") === "true";

        button.setAttribute("aria-expanded", String(!isOpen));
        content.hidden = isOpen;

        $("shortageMainToggleText").textContent =
            isOpen ? "نمایش لیست کسری" : "بستن لیست کسری";
    }

    // کشوی افزودن دستی
    function toggleManualMedicine() {
        const button = $("manualMedicineToggle");
        const content = $("manualMedicineContent");
        const isOpen = button.getAttribute("aria-expanded") === "true";

        button.setAttribute("aria-expanded", String(!isOpen));
        content.hidden = isOpen;

        $("manualMedicineToggleText").textContent =
            isOpen ? "افزودن دستی دارو به فاکتور" : "بستن فرم افزودن دستی";

        if (!isOpen) {
            $("manualMedicineName").focus();
        }
    }

    // فرم ویرایش قلم سفارش
    function toggleItemEdit(card, open) {
        const form = card.querySelector(".item-edit-form");
        const button = card.querySelector("[data-edit-order-item]");

        if (!form || !button) return;

        form.hidden = !open;
        button.textContent = open ? "بستن" : "✏️ ویرایش";
    }

    // ذخیره ویرایش قلم
    async function saveOrderItem(itemId, button) {
        const card = button.closest("[data-order-item-id]");
        if (!card) return;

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

        if (!medicineName) {
            alert("نام دارو نمی‌تواند خالی باشد.");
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
                .eq("pharmacy_id", pharmacyId);

            if (result.error) throw result.error;

            for (const order of savedOrdersData) {
                const item = order.items.find(
                    row => Number(row.id) === Number(itemId)
                );

                if (item) {
                    item.medicine_name = medicineName;
                    item.dosage = dosage || null;
                    item.quantity = quantity;
                    item.offer_quantity = offer;
                    item.expiry_date = expiryDate || null;
                    break;
                }
            }

            renderSavedOrders();
            showMessage("تغییرات قلم سفارش ذخیره شد.");

        } catch (error) {
            console.error(error);
            alert("خطا در ذخیره تغییرات: " + error.message);

            button.disabled = false;
            button.textContent = "ذخیره تغییرات";
        }
    }

    // پیدا کردن قلم سفارش در اطلاعات محلی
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

        // داروی قبلیِ کسری: همان رکورد را برمی‌گردانیم.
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
                throw new Error(
                    "رکورد کسری قبلی پیدا نشد یا اجازه بازگرداندن آن وجود ندارد."
                );
            }

            return {
                type: "existing",
                id: item.shortage_id
            };
        }

        // داروی دستی: یک رکورد کسری جدید ایجاد می‌کنیم.
        // dosage_form اجباری است و هرگز null ارسال نمی‌شود.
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
                notes: `بازگشت از سفارش شماره ${order.id}`,
                status: "waiting",
                ordered_at: null,
                updated_at: now
            })
            .select("id")
            .single();

        if (insertResult.error) throw insertResult.error;

        return {
            type: "new",
            id: insertResult.data.id
        };
    }

    // برگرداندن تغییر وضعیت در صورت ناموفق بودن حذف قلم
    async function rollbackRestoredShortage(restored) {
        if (!restored) return;

        if (restored.type === "existing") {
            const result = await db
                .from("pharmacy_shortages")
                .update({
                    status: "ordered",
                    ordered_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                })
                .eq("id", restored.id)
                .eq("pharmacy_id", pharmacyId);

            if (result.error) {
                console.error("خطا در بازگردانی وضعیت کسری:", result.error);
            }
        } else {
            const result = await db
                .from("pharmacy_shortages")
                .delete()
                .eq("id", restored.id)
                .eq("pharmacy_id", pharmacyId);

            if (result.error) {
                console.error("خطا در حذف کسری موقت:", result.error);
            }
        }
    }

    // بررسی و حذف فاکتور خالی
    async function deleteEmptyOrder(orderId) {
        // ابتدا بررسی می‌کنیم آیا حتی یک قلم در فاکتور باقی مانده است.
        const itemsResult = await db
            .from("pharmacy_order_items")
            .select("id")
            .eq("purchase_order_id", orderId)
            .eq("pharmacy_id", pharmacyId)
            .limit(1);

        if (itemsResult.error) {
            throw new Error(
                "بررسی اقلام باقی‌مانده فاکتور ناموفق بود: " +
                itemsResult.error.message
            );
        }

        if (itemsResult.data?.length > 0) {
            return false;
        }

        // اگر فاکتور خالی است، خود فاکتور حذف می‌شود.
        const deleteResult = await db
            .from("pharmacy_purchase_orders")
            .delete()
            .eq("id", orderId)
            .eq("pharmacy_id", pharmacyId)
            .select("id");

        if (deleteResult.error) {
            throw new Error(
                "قلم حذف شد، اما حذف فاکتور خالی ناموفق بود: " +
                deleteResult.error.message
            );
        }

        if (!deleteResult.data?.length) {
            throw new Error(
                "قلم حذف شد، اما فاکتور حذف نشد. احتمالاً مجوز DELETE یا SELECT برای فاکتور کافی نیست."
            );
        }

        expandedOrderIds.delete(String(orderId));

        return true;
    }

    // حذف قلم از فاکتور و بازگرداندن آن به کسری
    async function deleteOrderItem(itemId, button) {
        const found = findSavedItem(itemId);

        if (!found) {
            alert("قلم موردنظر پیدا نشد.");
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
            // مرحله اول: بازگرداندن دارو به لیست کسری
            restored = await restoreShortage(found.item, found.order);

            // مرحله دوم: حذف قلم از فاکتور
            const deleteResult = await db
                .from("pharmacy_order_items")
                .delete()
                .eq("id", itemId)
                .eq("pharmacy_id", pharmacyId)
                .select("id");

            if (deleteResult.error) throw deleteResult.error;

            if (!deleteResult.data?.length) {
                throw new Error(
                    "قلم سفارش حذف نشد یا اجازه حذف آن را نداری."
                );
            }

            itemDeleted = true;

            // به‌روزرسانی اطلاعات محلی
            found.order.items = found.order.items.filter(
                item => Number(item.id) !== Number(itemId)
            );

            // مرحله سوم: اگر فاکتور خالی شد، خود فاکتور را حذف می‌کنیم.
            let emptyOrderDeleted = false;
            let emptyOrderError = null;

            try {
                emptyOrderDeleted = await deleteEmptyOrder(found.order.id);
            } catch (error) {
                emptyOrderError = error;
                console.error("خطا در حذف فاکتور خالی:", error);
            }

            // تازه‌سازی اطلاعات صفحه
            await loadShortages();
            await loadSavedOrders();

            if (emptyOrderDeleted) {
                showMessage("دارو به کسری برگشت و فاکتور خالی حذف شد.");
                alert("دارو به لیست کسری برگشت و فاکتور خالی هم حذف شد.");
            } else if (emptyOrderError) {
                showMessage("دارو حذف شد؛ اما حذف فاکتور خالی ناموفق بود.", true);
                alert(
                    "دارو به لیست کسری برگشت و از فاکتور حذف شد؛ " +
                    "اما خود فاکتور خالی حذف نشد.\n\nعلت: " +
                    emptyOrderError.message
                );
            } else {
                showMessage("دارو حذف و به لیست کسری‌ها بازگردانده شد.");
                alert("دارو با موفقیت به لیست کسری داروها برگشت.");
            }

        } catch (error) {
            console.error(error);

            // اگر قلم حذف نشده، تغییر کسری را به حالت قبل برمی‌گردانیم.
            if (!itemDeleted) {
                await rollbackRestoredShortage(restored);
            }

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

    // افزودن از لیست کسری
    $("shortageList").addEventListener("click", event => {
        const button = event.target.closest("[data-add-shortage]");
        if (!button) return;
        addShortageToCart(Number(button.dataset.addShortage));
    });

    // حذف از سبد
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

    // راه‌اندازی صفحه
    async function init() {
        try {
            if (!CONFIG || !CONFIG.url || !CONFIG.anonKey) {
                throw new Error("تنظیمات اتصال آریانِت پیدا نشد.");
            }

            if (!window.supabase) {
                throw new Error("کتابخانه اتصال به پایگاه داده بارگذاری نشده است.");
            }

            db = window.supabase.createClient(
                CONFIG.url,
                CONFIG.anonKey
            );

            const authResult = await db.auth.getUser();

            if (authResult.error) throw authResult.error;

            currentUser = authResult.data.user;

            if (!currentUser) {
                throw new Error("ابتدا وارد حساب کاربری شو.");
            }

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
        "click",
        saveSupplierDetails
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
        "click",
        toggleMainSavedOrders
    );

    $("shortageMainToggle").addEventListener(
        "click",
        toggleShortages
    );

    $("manualMedicineToggle").addEventListener(
        "click",
        toggleManualMedicine
    );

    $("addManualMedicineBtn").addEventListener(
        "click",
        addManualMedicine
    );

    $("savedSearchMode").addEventListener("change", updateSearchFields);

    $("savedMedicineSearch").addEventListener("input", renderSavedOrders);
    $("savedSupplierSearch").addEventListener("input", renderSavedOrders);

    updateSearchFields();

    init();

})();
