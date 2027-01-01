
(() => {
    "use strict";

    const CONFIG = window.ARIANET_CONFIG;

    const TABLE = "pharmacy_orders";

    const statusLabels = {
        pending: "در انتظار",
        ordered: "سفارش داده شده",
        completed: "تکمیل‌شده",
        cancelled: "لغوشده"
    };

    const $ = id => document.getElementById(id);

    let db = null;
    let pharmacyId = null;
    let orders = [];
    let currentUser = null;

    const statusBox = $("connectionStatus");

    function message(text, error = false) {
        statusBox.textContent = text;
        statusBox.style.background = error ? "#fdeaea" : "#eef5f1";
        statusBox.style.color = error ? "#b33a3a" : "#24744d";
    }

    function numberFa(value) {
        return Number(value || 0).toLocaleString("fa-IR");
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

    function formatDate(value) {
        if (!value) return "—";

        return new Date(value).toLocaleString("fa-IR", {
            dateStyle: "short",
            timeStyle: "short"
        });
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

    async function loadOrders() {
        const result = await db
            .from(TABLE)
            .select("*")
            .eq("pharmacy_id", pharmacyId)
            .order("created_at", { ascending: false });

        if (result.error) throw result.error;

        orders = result.data || [];

        renderOrders();
        updateSummary();
    }

    function updateSummary() {
        $("totalCount").textContent = numberFa(orders.length);

        $("waitingCount").textContent = numberFa(
            orders.filter(item =>
                item.status === "pending" ||
                item.status === "ordered"
            ).length
        );

        $("completedCount").textContent = numberFa(
            orders.filter(item => item.status === "completed").length
        );
    }

    function renderOrders() {
        const search = $("searchInput").value.trim().toLowerCase();
        const filter = $("statusFilter").value;

        const filtered = orders.filter(item => {
            const matchesSearch =
                (item.name || "").toLowerCase().includes(search) ||
                (item.supplier || "").toLowerCase().includes(search);

            const matchesStatus =
                filter === "all" || item.status === filter;

            return matchesSearch && matchesStatus;
        });

        if (!filtered.length) {
            $("orderList").innerHTML =
                '<p class="empty">سفارشی برای نمایش وجود ندارد.</p>';
            return;
        }

        $("orderList").innerHTML = filtered.map(item => {
            const status = item.status || "pending";

            return `
                <article class="order-card">
                    <h3>${escapeHTML(item.name)}</h3>

                    <span class="status-badge ${status}">
                        ${statusLabels[status] || escapeHTML(status)}
                    </span>

                    <div class="order-meta">
                        <span>تعداد: ${numberFa(item.quantity)}</span>
                        <span>موجودی: ${numberFa(item.current_stock)}</span>
                        <span>تأمین‌کننده: ${escapeHTML(item.supplier || "ثبت نشده")}</span>
                    </div>

                    <p>تاریخ ثبت: ${formatDate(item.created_at)}</p>

                    <div class="card-actions">
                        <button type="button"
                            onclick="window.editOrder(${Number(item.id)})">
                            ویرایش
                        </button>

                        <button type="button"
                            class="delete-button"
                            onclick="window.deleteOrder(${Number(item.id)})">
                            حذف
                        </button>
                    </div>
                </article>
            `;
        }).join("");
    }

    function resetForm() {
        $("orderForm").reset();
        $("orderId").value = "";
        $("quantity").value = 1;
        $("currentStock").value = 0;
        $("status").value = "pending";
        $("formTitle").textContent = "➕ ثبت سفارش جدید";
        $("saveOrderBtn").textContent = "ثبت سفارش";
        $("cancelEditBtn").hidden = true;
    }

    function editOrder(id) {
        const item = orders.find(order => Number(order.id) === Number(id));
        if (!item) return;

        $("orderId").value = item.id;
        $("medicineName").value = item.name || "";
        $("quantity").value = item.quantity || 1;
        $("currentStock").value = item.current_stock || 0;
        $("supplier").value = item.supplier || "";
        $("status").value = item.status || "pending";

        $("formTitle").textContent = "✏️ ویرایش سفارش";
        $("saveOrderBtn").textContent = "ذخیره تغییرات";
        $("cancelEditBtn").hidden = false;

        $("orderForm").scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    async function saveOrder(event) {
        event.preventDefault();

        const id = $("orderId").value;

        const quantity = Number($("quantity").value);
        const currentStock = Number($("currentStock").value);

        if (!Number.isInteger(quantity) || quantity < 1) {
            alert("تعداد سفارش باید عدد صحیح و حداقل ۱ باشد.");
            return;
        }

        if (!Number.isInteger(currentStock) || currentStock < 0) {
            alert("موجودی باید عدد صحیح و صفر یا بیشتر باشد.");
            return;
        }

        const payload = {
            name: $("medicineName").value.trim(),
            quantity,
            current_stock: currentStock,
            supplier: $("supplier").value.trim() || null,
            status: $("status").value,
            updated_at: new Date().toISOString()
        };

        if (!payload.name) {
            alert("نام دارو را وارد کن.");
            return;
        }

        $("saveOrderBtn").disabled = true;

        try {
            let result;

            if (id) {
                result = await db
                    .from(TABLE)
                    .update(payload)
                    .eq("id", id)
                    .eq("pharmacy_id", pharmacyId);
            } else {
                result = await db
                    .from(TABLE)
                    .insert({
                        ...payload,
                        pharmacy_id: pharmacyId,
                        created_by: currentUser.id
                    });
            }

            if (result.error) throw result.error;

            resetForm();
            await loadOrders();

            message(id ? "سفارش ویرایش شد." : "سفارش ثبت شد.");

        } catch (error) {
            console.error(error);
            alert("خطا در ذخیره سفارش: " + error.message);
        } finally {
            $("saveOrderBtn").disabled = false;
        }
    }

    async function deleteOrder(id) {
        const item = orders.find(order => Number(order.id) === Number(id));
        if (!item) return;

        if (!confirm(`سفارش «${item.name}» حذف شود؟`)) return;

        try {
            const result = await db
                .from(TABLE)
                .delete()
                .eq("id", id)
                .eq("pharmacy_id", pharmacyId);

            if (result.error) throw result.error;

            await loadOrders();
            message("سفارش حذف شد.");

        } catch (error) {
            console.error(error);
            alert("خطا در حذف سفارش: " + error.message);
        }
    }

    window.editOrder = editOrder;
    window.deleteOrder = deleteOrder;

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

            await loadOrders();

            message("اتصال برقرار شد.");

        } catch (error) {
            console.error(error);
            message("خطا: " + error.message, true);
        }
    }

    $("orderForm").addEventListener("submit", saveOrder);
    $("cancelEditBtn").addEventListener("click", resetForm);
    $("searchInput").addEventListener("input", renderOrders);
    $("statusFilter").addEventListener("change", renderOrders);

    init();

})();
