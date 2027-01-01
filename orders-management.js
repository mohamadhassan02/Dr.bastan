(() => {
    "use strict";

    const CONFIG = window.ARIANET_CONFIG;
    const $ = id => document.getElementById(id);

    let db = null;
    let pharmacyId = null;
    let currentUser = null;

    let suppliers = [];
    let shortages = [];
    let cart = [];

    function message(text, error = false) {
        $("connectionStatus").textContent = text;
        $("connectionStatus").style.background =
            error ? "#fdeaea" : "#eef5f1";
        $("connectionStatus").style.color =
            error ? "#b33a3a" : "#24744d";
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

    function numberFa(value) {
        return Number(value || 0).toLocaleString("fa-IR");
    }

    function formatDate(value) {
        if (!value) return "—";
        return new Date(value).toLocaleDateString("fa-IR");
    }

    function getMedicineName(item) {
        return [
            item.name,
            item.dosage_form,
            item.strength
        ].filter(Boolean).join(" - ");
    }

    function getDosage(item) {
        return [
            item.dosage_form,
            item.strength
        ].filter(Boolean).join(" ");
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

    // دریافت شرکت‌ها و اطلاعات ذخیره‌شده آن‌ها
    async function loadSuppliers() {
        const selectedBefore = $("supplierSelect").value;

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
            suppliers.map(item => `
                <option value="${item.id}">
                    ${escapeHTML(item.name)}
                </option>
            `).join("");

        if (selectedBefore &&
            suppliers.some(item => String(item.id) === selectedBefore)) {
            $("supplierSelect").value = selectedBefore;
        }

        showSupplierDetails();
    }

    function showSupplierDetails() {
        const supplierId = $("supplierSelect").value;

        const supplier = suppliers.find(
            item => String(item.id) === String(supplierId)
        );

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

    // ذخیره اطلاعات شرکت انتخاب‌شده
    async function persistSupplierDetails(showAlert = true) {
        const supplierId = $("supplierSelect").value;

        if (!supplierId) {
            throw new Error("ابتدا شرکت پخش را انتخاب کن.");
        }

        const supplier = suppliers.find(
            item => String(item.id) === String(supplierId)
        );

        if (!supplier) {
            throw new Error("شرکت پخش انتخاب‌شده پیدا نشد.");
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
            message("اطلاعات شرکت پخش ذخیره شد.");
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
            item => item.name.trim().toLowerCase() === name.toLowerCase()
        );

        if (duplicate) {
            alert("این شرکت قبلاً ثبت شده است.");
            return;
        }

        $("saveSupplierBtn").disabled = true;

        try {
            const result = await db
                .from("pharmacy_suppliers")
                .insert({
                    pharmacy_id: pharmacyId,
                    name,
                    is_default: false,
                    is_active: true,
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

            message("شرکت پخش جدید اضافه شد.");

        } catch (error) {
            console.error(error);
            alert("خطا در افزودن شرکت: " + error.message);
        } finally {
            $("saveSupplierBtn").disabled = false;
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
        const search = $("shortageSearch").value
            .trim()
            .toLowerCase();

        const filtered = shortages.filter(item =>
            getMedicineName(item).toLowerCase().includes(search)
        );

        if (!filtered.length) {
            $("shortageList").innerHTML =
                '<p class="empty">کسری فعالی برای نمایش وجود ندارد.</p>';
            return;
        }

        $("shortageList").innerHTML = filtered.map(item => {
            const alreadyAdded = cart.some(
                cartItem => Number(cartItem.shortage_id) === Number(item.id)
            );

            return `
                <article class="medicine-card"
                    draggable="true"
                    data-shortage-id="${Number(item.id)}">

                    <h3>${escapeHTML(getMedicineName(item))}</h3>

                    <p>
                        مقدار کسری: ${numberFa(item.quantity)}
                        ${escapeHTML(item.unit || "")}
                    </p>

                    <p>موجودی فعلی: ${numberFa(item.current_stock)}</p>

                    ${item.notes ? `
                        <p>توضیحات: ${escapeHTML(item.notes)}</p>
                    ` : ""}

                    <button type="button"
                        onclick="window.addShortageToCart(${Number(item.id)})"
                        ${alreadyAdded ? "disabled" : ""}>
                        ${alreadyAdded ? "به سبد اضافه شده" : "＋ افزودن به سفارش"}
                    </button>
                </article>
            `;
        }).join("");
    }

    // افزودن دارو به سبد
    function addShortageToCart(id) {
        const item = shortages.find(
            shortage => Number(shortage.id) === Number(id)
        );

        if (!item) return;

        const exists = cart.some(
            cartItem => Number(cartItem.shortage_id) === Number(id)
        );

        if (exists) {
            alert("این دارو قبلاً به سبد سفارش اضافه شده است.");
            return;
        }

        cart.push({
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

    function removeCartItem(id) {
        cart = cart.filter(
            item => Number(item.shortage_id) !== Number(id)
        );

        renderCart();
        renderShortages();
    }

    function renderCart() {
        if (!cart.length) {
            $("orderCart").innerHTML =
                '<p class="empty">هنوز دارویی به سفارش اضافه نشده است.</p>';
            return;
        }

        $("orderCart").innerHTML = cart.map(item => `
            <article class="cart-item"
                data-cart-id="${Number(item.shortage_id)}">

                <h3>مشخصات دارو</h3>

                <div class="cart-grid">

                    <div class="form-group">
                        <label>نام دارو</label>
                        <input type="text"
                            value="${escapeHTML(item.medicine_name)}"
                            data-field="medicine_name">
                    </div>

                    <div class="form-group">
                        <label>دوز / قدرت دارو</label>
                        <input type="text"
                            value="${escapeHTML(item.dosage)}"
                            placeholder="مثلاً ۵۰۰ میلی‌گرم"
                            data-field="dosage">
                    </div>

                    <div class="form-group">
                        <label>تعداد درخواستی</label>
                        <input type="number"
                            min="1"
                            step="1"
                            value="${Number(item.quantity)}"
                            data-field="quantity">
                    </div>

                    <div class="form-group">
                        <label>تعداد آفر</label>
                        <input type="number"
                            min="0"
                            step="1"
                            value="${Number(item.offer_quantity)}"
                            data-field="offer_quantity">
                    </div>

                    <div class="form-group" style="grid-column:1/-1">
                        <label>تاریخ انقضا</label>
                        <input type="date"
                            value="${escapeHTML(item.expiry_date)}"
                            data-field="expiry_date">
                    </div>

                </div>

                <button type="button"
                    class="remove-button"
                    onclick="window.removeCartItem(${Number(item.shortage_id)})">
                    حذف از سبد سفارش
                </button>
            </article>
        `).join("");
    }

    // تغییر اطلاعات دارو در سبد
    $("orderCart").addEventListener("input", event => {
        const field = event.target.dataset.field;
        if (!field) return;

        const card = event.target.closest("[data-cart-id]");
        if (!card) return;

        const id = Number(card.dataset.cartId);

        const item = cart.find(
            cartItem => Number(cartItem.shortage_id) === id
        );

        if (!item) return;

        item[field] = event.target.value;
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
            if (!item.medicine_name.trim()) {
                alert("نام دارو را وارد کن.");
                return;
            }

            const quantity = Number(item.quantity);
            const offer = Number(item.offer_quantity);

            if (!Number.isInteger(quantity) || quantity < 1) {
                alert(`تعداد سفارش «${item.medicine_name}» معتبر نیست.`);
                return;
            }

            if (!Number.isInteger(offer) || offer < 0) {
                alert(`تعداد آفر «${item.medicine_name}» معتبر نیست.`);
                return;
            }
        }

        const button = $("saveOrderBtn");
        button.disabled = true;
        button.textContent = "در حال ثبت سفارش...";

        let orderId = null;
        let itemsInserted = false;

        try {
            // آخرین اطلاعات شرکت قبل از ثبت سفارش ذخیره می‌شود
            const supplier = await persistSupplierDetails(false);

            // ثبت سفارش همراه با تصویر اطلاعات شرکت در همان زمان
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

            orderId = orderResult.data.id;

            const itemsPayload = cart.map(item => ({
                purchase_order_id: orderId,
                pharmacy_id: pharmacyId,
                shortage_id: item.shortage_id,
                medicine_name: item.medicine_name.trim(),
                dosage: item.dosage.trim() || null,
                quantity: Number(item.quantity),
                offer_quantity: Number(item.offer_quantity),
                expiry_date: item.expiry_date || null
            }));

            const itemsResult = await db
                .from("pharmacy_order_items")
                .insert(itemsPayload);

            if (itemsResult.error) throw itemsResult.error;

            itemsInserted = true;

            // خارج کردن داروها از فهرست کسری فعال
            const shortageIds = cart.map(item => item.shortage_id);

            const updateResult = await db
                .from("pharmacy_shortages")
                .update({
                    status: "ordered",
                    ordered_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                })
                .eq("pharmacy_id", pharmacyId)
                .in("id", shortageIds);

            cart = [];
            $("orderNotes").value = "";

            // شرکت پخش انتخاب‌شده پاک نمی‌شود
            renderCart();

            await Promise.all([
                loadShortages(),
                loadSavedOrders()
            ]);

            if (updateResult.error) {
                message("سفارش ثبت شد، اما به‌روزرسانی فهرست کسری‌ها با خطا مواجه شد.", true);
                alert(
                    "سفارش ثبت شد، اما وضعیت کسری‌ها تغییر نکرد: " +
                    updateResult.error.message
                );
            } else {
                message("سفارش با موفقیت ثبت شد.");
                alert("سفارش با موفقیت ثبت شد.");
            }

        } catch (error) {
            console.error(error);

            // فقط سفارش ناقصِ بدون اقلام را پاک می‌کنیم
            if (orderId && !itemsInserted) {
                const cleanup = await db
                    .from("pharmacy_purchase_orders")
                    .delete()
                    .eq("id", orderId)
                    .eq("pharmacy_id", pharmacyId);

                if (cleanup.error) {
                    console.error("خطا در پاک‌سازی سفارش ناقص:", cleanup.error);
                }
            }

            alert("خطا در ثبت سفارش: " + error.message);

        } finally {
            button.disabled = false;
            button.textContent = "ثبت نهایی سفارش";
        }
    }

    // نمایش سفارش‌های قبلی و اقلام هر سفارش
    async function loadSavedOrders() {
        const result = await db
            .from("pharmacy_purchase_orders")
            .select("*")
            .eq("pharmacy_id", pharmacyId)
            .order("created_at", { ascending: false })
            .limit(30);

        if (result.error) throw result.error;

        const orders = result.data || [];

        if (!orders.length) {
            $("savedOrders").innerHTML =
                '<p class="empty">هنوز سفارشی ثبت نشده است.</p>';
            return;
        }

        const html = [];

        for (const order of orders) {
            const itemsResult = await db
                .from("pharmacy_order_items")
                .select("*")
                .eq("purchase_order_id", order.id)
                .eq("pharmacy_id", pharmacyId)
                .order("id");

            if (itemsResult.error) throw itemsResult.error;

            const items = itemsResult.data || [];

            html.push(`
                <article class="saved-order"
                    data-order-id="${Number(order.id)}">

                    <h3>شرکت پخش: ${escapeHTML(order.supplier_name)}</h3>

                    <div class="saved-order-info">
                        <p>شماره سفارش: ${numberFa(order.id)}</p>
                        <p>تاریخ سفارش: ${formatDate(order.created_at)}</p>
                        <p>تعداد اقلام: ${numberFa(items.length)}</p>
                        <p>شناسه ملی شرکت: ${escapeHTML(order.supplier_national_id || "—")}</p>
                        <p>نام ویزیتور: ${escapeHTML(order.visitor_name || "—")}</p>
                        <p>موبایل ویزیتور: ${escapeHTML(order.visitor_phone || "—")}</p>
                    </div>

                    ${order.notes ? `
                        <p>توضیحات سفارش: ${escapeHTML(order.notes)}</p>
                    ` : ""}

                    <h4 class="saved-items-title">داروهای این سفارش</h4>

                    ${items.length ? items.map(item => `
                        <div class="saved-order-item"
                            data-order-item-id="${Number(item.id)}">

                            <div class="saved-item-grid">

                                <div class="form-group">
                                    <label>نام دارو</label>
                                    <input type="text"
                                        data-edit-field="medicine_name"
                                        value="${escapeHTML(item.medicine_name)}">
                                </div>

                                <div class="form-group">
                                    <label>دوز / قدرت دارو</label>
                                    <input type="text"
                                        data-edit-field="dosage"
                                        placeholder="مثلاً ۵۰۰ میلی‌گرم"
                                        value="${escapeHTML(item.dosage || "")}">
                                </div>

                                <div class="form-group">
                                    <label>تعداد درخواستی</label>
                                    <input type="number"
                                        min="1"
                                        step="1"
                                        data-edit-field="quantity"
                                        value="${Number(item.quantity)}">
                                </div>

                                <div class="form-group">
                                    <label>تعداد آفر</label>
                                    <input type="number"
                                        min="0"
                                        step="1"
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

                            <button type="button"
                                class="item-save-button"
                                data-save-order-item="${Number(item.id)}">
                                ذخیره تغییرات این دارو
                            </button>
                        </div>
                    `).join("") : `
                        <p class="empty">اقلامی برای این سفارش ثبت نشده است.</p>
                    `}
                </article>
            `);
        }

        $("savedOrders").innerHTML = html.join("");
    }

    // ذخیره ویرایش یک قلم از سفارش قبلی
    async function saveOrderItem(itemId, button) {
        const itemCard = button.closest("[data-order-item-id]");
        if (!itemCard) return;

        const medicineName = itemCard
            .querySelector('[data-edit-field="medicine_name"]').value.trim();

        const dosage = itemCard
            .querySelector('[data-edit-field="dosage"]').value.trim();

        const quantity = Number(itemCard
            .querySelector('[data-edit-field="quantity"]').value);

        const offer = Number(itemCard
            .querySelector('[data-edit-field="offer_quantity"]').value);

        const expiryDate = itemCard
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

            button.textContent = "ذخیره شد";
            message("تغییرات قلم سفارش ذخیره شد.");

        } catch (error) {
            console.error(error);
            alert("خطا در ذخیره تغییرات: " + error.message);
            button.textContent = "ذخیره تغییرات این دارو";
        } finally {
            button.disabled = false;
        }
    }

    // اتصال دکمه‌های ذخیره اقلام سفارش
    $("savedOrders").addEventListener("click", event => {
        const button = event.target.closest("[data-save-order-item]");
        if (!button) return;

        const itemId = Number(button.dataset.saveOrderItem);
        saveOrderItem(itemId, button);
    });

    // قابلیت کشیدن دارو به سبد سفارش
    $("shortageList").addEventListener("dragstart", event => {
        const card = event.target.closest("[data-shortage-id]");
        if (!card) return;

        event.dataTransfer.setData(
            "text/plain",
            card.dataset.shortageId
        );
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

        const id = event.dataTransfer.getData("text/plain");
        if (id) addShortageToCart(Number(id));
    });

    window.addShortageToCart = addShortageToCart;
    window.removeCartItem = removeCartItem;

    // راه‌اندازی صفحه
    async function init() {
        try {
            if (!CONFIG?.url || !CONFIG?.anonKey) {
                throw new Error("تنظیمات اتصال آریانِت پیدا نشد.");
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

            await Promise.all([
                loadSuppliers(),
                loadShortages(),
                loadSavedOrders()
            ]);

            message("اتصال برقرار شد.");

        } catch (error) {
            console.error(error);
            message("خطا: " + error.message, true);
        }
    }

    $("shortageSearch").addEventListener("input", renderShortages);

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
    $("saveOrderBtn").addEventListener("click", saveOrder);

    $("newSupplierName").addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            saveSupplier();
        }
    });

    init();

})();
