"use strict";

/*
  Dr.pharmacy
  Shortage Medicine Management

  Tables:
  public.pharmacy_shortages
  public.dosage_forms
*/

(() => {

    const CONFIG = window.ARIANET_CONFIG;

    const TABLE = "pharmacy_shortages";
    const DOSAGE_TABLE = "dosage_forms";

    let db = null;
    let currentUser = null;
    let pharmacyId = null;
    let employeeName = "";

    let shortages = [];
    let dosageForms = [];

    let editingId = null;
    let initialized = false;

    const $ = id => document.getElementById(id);

    function setMessage(message, type = "info") {

        const box = $("connectionStatus");
        if (!box) return;

        box.textContent = message;

        box.style.background =
            type === "error" ? "#fdecec" :
            type === "success" ? "#e7f5ef" :
            "#f3f5f8";

        box.style.color =
            type === "error" ? "#a52b2b" :
            type === "success" ? "#23876a" :
            "#192944";
    }

    function faNumber(value) {
        return Number(value || 0).toLocaleString("fa-IR");
    }

    function makeElement(tag, className, text) {

        const el = document.createElement(tag);

        if (className) el.className = className;

        if (text !== undefined) {
            el.textContent = String(text ?? "");
        }

        return el;
    }

    function formatDate(value) {

        if (!value) return "نامشخص";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return "نامشخص";
        }

        return new Intl.DateTimeFormat("fa-IR", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit"
        }).format(date);
    }

    // راه‌اندازی اولیه

    async function initialize() {

        if (initialized) return;
        initialized = true;

        try {

            if (!CONFIG || !CONFIG.url || !CONFIG.anonKey) {
                throw new Error(
                    "تنظیمات اتصال آریانِت پیدا نشد."
                );
            }

            if (!window.supabase) {
                throw new Error(
                    "کتابخانه Supabase بارگذاری نشده است."
                );
            }

            db = window.supabase.createClient(
                CONFIG.url,
                CONFIG.anonKey
            );

            setMessage("در حال بررسی حساب کاربری...");

            const { data: sessionData, error: sessionError } =
                await db.auth.getSession();

            if (sessionError) throw sessionError;

            currentUser = sessionData.session?.user;

            if (!currentUser) {
                throw new Error(
                    "ابتدا وارد حساب کاربری داروخانه شوید."
                );
            }

            await findPharmacy();

            bindEvents();

            setMessage("در حال دریافت اطلاعات...");

            await loadDosageForms();
            await loadShortages();

            setMessage(
                "اتصال به دیتابیس برقرار شد.",
                "success"
            );

        } catch (error) {

            console.error("Initialization:", error);

            setMessage(
                error.message || "خطا در اتصال به دیتابیس",
                "error"
            );

            $("shortageList").replaceChildren(
                makeElement(
                    "p",
                    "empty",
                    error.message || "خطا در دریافت اطلاعات"
                )
            );
        }
    }

    // پیدا کردن داروخانه کاربر

    async function findPharmacy() {

        const { data: member, error: memberError } = await db
            .from("pharmacy_members")
            .select("pharmacy_id")
            .eq("user_id", currentUser.id)
            .limit(1)
            .maybeSingle();

        if (memberError) throw memberError;

        if (member?.pharmacy_id) {
            pharmacyId = member.pharmacy_id;
        }

        if (!pharmacyId) {

            const { data: employee, error: employeeError } =
                await db
                    .from("pharmacy_employees")
                    .select("pharmacy_id, name")
                    .eq("auth_user_id", currentUser.id)
                    .eq("is_active", true)
                    .limit(1)
                    .maybeSingle();

            if (employeeError) throw employeeError;

            if (employee) {
                pharmacyId = employee.pharmacy_id;
                employeeName = employee.name || "";
            }
        }

        if (!pharmacyId) {
            throw new Error(
                "داروخانه‌ای برای حساب کاربری شما پیدا نشد."
            );
        }

        if (!employeeName) {
            employeeName =
                currentUser.email || "کاربر داروخانه";
        }
    }

    // دریافت شکل‌های دارویی

    async function loadDosageForms() {

        const { data, error } = await db
            .from(DOSAGE_TABLE)
            .select("id, name")
            .eq("pharmacy_id", pharmacyId)
            .order("name");

        if (error) {
            console.error("Dosage forms:", error);

            throw new Error(
                "خطا در دریافت شکل‌های دارویی: " +
                error.message
            );
        }

        dosageForms = data || [];

        // شکل‌های موجود در سوابق قبلی هم نمایش داده شوند.

        shortages.forEach(item => {

            if (
                item.dosage_form &&
                !dosageForms.some(
                    form => form.name === item.dosage_form
                )
            ) {
                dosageForms.push({
                    id: null,
                    name: item.dosage_form
                });
            }
        });

        renderDosageForms();
    }

    // نمایش شکل‌های دارویی در Select

    function renderDosageForms(selectedValue = null) {

        const select = $("dosageForm");

        const previousValue =
            selectedValue ?? select.value;

        select.replaceChildren();

        const placeholder = makeElement(
            "option",
            "",
            "انتخاب شکل دارویی"
        );

        placeholder.value = "";

        select.appendChild(placeholder);

        const defaults = [
            "قرص",
            "کپسول",
            "شربت",
            "آمپول",
            "ویال",
            "پماد",
            "کرم",
            "قطره",
            "اسپری",
            "ساشه",
            "سایر"
        ];

        const allNames = [
            ...new Set([
                ...defaults,
                ...dosageForms.map(item => item.name)
            ])
        ];

        allNames.forEach(name => {

            const option = makeElement(
                "option",
                "",
                name
            );

            option.value = name;

            select.appendChild(option);
        });

        if (
            previousValue &&
            allNames.includes(previousValue)
        ) {
            select.value = previousValue;
        }
    }

    // نمایش کادر افزودن شکل جدید

    function toggleDosageBox() {

        const box = $("newDosageFormBox");

        box.hidden = !box.hidden;

        if (!box.hidden) {
            $("newDosageForm").focus();
        }
    }

    // ذخیره شکل دارویی جدید در دیتابیس

    async function addDosageForm() {

        const input = $("newDosageForm");

        const name = input.value.trim();

        if (!name) {
            alert("نام شکل دارویی را وارد کنید.");
            input.focus();
            return;
        }

        const existing = dosageForms.find(
            item =>
                item.name.trim().toLocaleLowerCase() ===
                name.toLocaleLowerCase()
        );

        if (existing) {

            renderDosageForms(name);

            $("newDosageFormBox").hidden = true;
            input.value = "";

            alert("این شکل دارویی قبلاً ثبت شده است.");

            return;
        }

        const button = $("saveDosageFormBtn");

        button.disabled = true;

        try {

            const { data, error } = await db
                .from(DOSAGE_TABLE)
                .insert({
                    pharmacy_id: pharmacyId,
                    name: name
                })
                .select("id, name")
                .single();

            if (error) throw error;

            dosageForms.push(data);

            renderDosageForms(data.name);

            $("newDosageFormBox").hidden = true;
            input.value = "";

            alert(
                "شکل دارویی جدید با موفقیت ذخیره شد."
            );

        } catch (error) {

            console.error("Add dosage form:", error);

            alert(
                "ذخیره شکل دارویی انجام نشد:\n" +
                error.message
            );

        } finally {

            button.disabled = false;
        }
    }

    // دریافت داروهای کسری

    async function loadShortages() {

        const { data, error } = await db
            .from(TABLE)
            .select("*")
            .eq("pharmacy_id", pharmacyId)
            .order("created_at", { ascending: false });

        if (error) {

            if (error.code === "42P01") {
                throw new Error(
                    "جدول pharmacy_shortages ساخته نشده است."
                );
            }

            if (
                error.message?.includes("current_stock")
            ) {
                throw new Error(
                    "ستون current_stock در جدول pharmacy_shortages وجود ندارد. دستور SQL را اجرا کنید."
                );
            }

            throw error;
        }

        shortages = data || [];

        renderDosageForms();

        renderShortages();

        updateSummary();
    }

    // محاسبه کسری واقعی

    function calculateShortage(item) {

        const required = Number(item.quantity || 0);

        const stock = Number(item.current_stock || 0);

        return Math.max(0, required - stock);
    }

    // خلاصه وضعیت

    function updateSummary() {

        const total = shortages.length;

        const waiting = shortages.filter(
            item => item.status === "waiting"
        ).length;

        const ordered = shortages.filter(
            item => item.status === "ordered"
        ).length;

        $("totalCount").textContent = faNumber(total);

        $("waitingCount").textContent = faNumber(waiting);

        $("orderedCount").textContent = faNumber(ordered);
    }

    // نمایش فهرست

    function renderShortages() {

        const list = $("shortageList");

        list.replaceChildren();

        const search = $("searchInput").value
            .trim()
            .toLocaleLowerCase();

        const status = $("statusFilter").value;

        const filtered = shortages.filter(item => {

            const text = [
                item.name,
                item.dosage_form,
                item.strength,
                item.notes,
                item.unit
            ].join(" ").toLocaleLowerCase();

            const matchesSearch = text.includes(search);

            const matchesStatus =
                status === "all" ||
                item.status === status;

            return matchesSearch && matchesStatus;
        });

        if (!filtered.length) {

            list.appendChild(
                makeElement(
                    "p",
                    "empty",
                    shortages.length
                        ? "موردی با این مشخصات پیدا نشد."
                        : "هنوز داروی کسری ثبت نشده است."
                )
            );

            return;
        }

        filtered.forEach(item => {
            list.appendChild(createCard(item));
        });
    }

    // ساخت کارت دارو

    function createCard(item) {

        const card = makeElement(
            "article",
            "medicine-card"
        );

        card.appendChild(
            makeElement("h3", "", item.name)
        );

        const statusText = {
            waiting: "در انتظار سفارش",
            ordered: "منتقل‌شده به سفارش",
            delivered: "تأمین‌شده"
        };

        card.appendChild(
            makeElement(
                "span",
                "status-badge " + (item.status || "waiting"),
                statusText[item.status] || "در انتظار سفارش"
            )
        );

        const meta = makeElement(
            "div",
            "medicine-meta"
        );

        [
            item.dosage_form,
            item.strength,
            faNumber(item.quantity) + " " + (item.unit || "")
        ].filter(Boolean).forEach(value => {

            meta.appendChild(
                makeElement("span", "", value)
            );
        });

        card.appendChild(meta);

        const stock = Number(item.current_stock || 0);

        const shortage = calculateShortage(item);

        card.appendChild(
            makeElement(
                "p",
                "stock-info",
                "موجودی فعلی: " +
                faNumber(stock) + " " + (item.unit || "")
            )
        );

        card.appendChild(
            makeElement(
                "p",
                "shortage-info",
                "کسری واقعی: " +
                faNumber(shortage) + " " + (item.unit || "")
            )
        );

        card.appendChild(
            makeElement(
                "p",
                "",
                "تاریخ ثبت: " + formatDate(item.created_at)
            )
        );

        card.appendChild(
            makeElement(
                "p",
                "",
                "ثبت‌کننده: " +
                (item.created_by_name || "نامشخص")
            )
        );

        if (item.notes) {

            card.appendChild(
                makeElement(
                    "p",
                    "",
                    "توضیحات: " + item.notes
                )
            );
        }

        const actions = makeElement(
            "div",
            "card-actions"
        );

        const editButton = makeElement(
            "button",
            "",
            "✏️ ویرایش"
        );

        editButton.type = "button";

        editButton.addEventListener("click", () => {
            startEdit(item);
        });

        actions.appendChild(editButton);

        const deleteButton = makeElement(
            "button",
            "delete-button",
            "🗑 حذف"
        );

        deleteButton.type = "button";

        deleteButton.addEventListener("click", () => {
            deleteShortage(item.id);
        });

        actions.appendChild(deleteButton);

        if (item.status === "waiting") {

            const orderButton = makeElement(
                "button",
                "order-button",
                "📦 ثبت سفارش"
            );

            orderButton.type = "button";

            orderButton.addEventListener("click", () => {
                markAsOrdered(item.id);
            });

            actions.appendChild(orderButton);
        }

        card.appendChild(actions);

        return card;
    }

    // رویدادهای صفحه

    function bindEvents() {

        $("shortageForm").addEventListener(
            "submit",
            saveShortage
        );

        $("searchInput").addEventListener(
            "input",
            renderShortages
        );

        $("statusFilter").addEventListener(
            "change",
            renderShortages
        );

        $("medicineUnit").addEventListener(
            "change",
            () => {

                const isCustom =
                    $("medicineUnit").value === "سایر";

                $("customUnitGroup").hidden = !isCustom;

                if (!isCustom) {
                    $("customUnit").value = "";
                }
            }
        );

        $("addDosageFormBtn").addEventListener(
            "click",
            toggleDosageBox
        );

        $("saveDosageFormBtn").addEventListener(
            "click",
            addDosageForm
        );

        $("newDosageForm").addEventListener(
            "keydown",
            event => {

                if (event.key === "Enter") {
                    event.preventDefault();
                    addDosageForm();
                }
            }
        );

        $("cancelEditBtn").addEventListener(
            "click",
            cancelEdit
        );
    }

    // ثبت و ویرایش دارو

    async function saveShortage(event) {

        event.preventDefault();

        const name = $("medicineName").value.trim();

        const dosageForm = $("dosageForm").value;

        const strength =
            $("medicineStrength").value.trim();

        const quantity =
            Number($("medicineQuantity").value);

        const currentStock =
            Number($("currentStock").value);

        const selectedUnit =
            $("medicineUnit").value;

        const customUnit =
            $("customUnit").value.trim();

        const notes =
            $("medicineNotes").value.trim();

        const unit =
            selectedUnit === "سایر"
                ? customUnit
                : selectedUnit;

        if (!name || !dosageForm || !unit) {

            alert("لطفاً اطلاعات ضروری را کامل کنید.");

            return;
        }

        if (
            !Number.isInteger(quantity) ||
            quantity < 1
        ) {

            alert(
                "تعداد موردنیاز باید حداقل یک باشد."
            );

            return;
        }

        if (
            !Number.isInteger(currentStock) ||
            currentStock < 0
        ) {

            alert(
                "موجودی فعلی باید عدد صحیح و صفر یا بیشتر باشد."
            );

            return;
        }

        const payload = {

            pharmacy_id: pharmacyId,

            name: name,

            dosage_form: dosageForm,

            strength: strength || null,

            quantity: quantity,

            current_stock: currentStock,

            unit: unit,

            notes: notes || null
        };

        const button = $("saveShortageBtn");

        button.disabled = true;

        try {

            if (editingId !== null) {

                const { error } = await db
                    .from(TABLE)
                    .update({

                        name: payload.name,

                        dosage_form: payload.dosage_form,

                        strength: payload.strength,

                        quantity: payload.quantity,

                        current_stock: payload.current_stock,

                        unit: payload.unit,

                        notes: payload.notes,

                        updated_at: new Date().toISOString()

                    })
                    .eq("id", editingId)
                    .eq("pharmacy_id", pharmacyId);

                if (error) throw error;

                alert("اطلاعات دارو با موفقیت ویرایش شد.");

            } else {

                const { error } = await db
                    .from(TABLE)
                    .insert({

                        ...payload,

                        created_by: currentUser.id,

                        created_by_name: employeeName,

                        status: "waiting"

                    });

                if (error) throw error;

                alert("داروی کسری با موفقیت ثبت شد.");
            }

            resetForm();

            await loadShortages();

        } catch (error) {

            console.error("Save shortage:", error);

            alert(
                "ذخیره انجام نشد:\n" +
                error.message
            );

        } finally {

            button.disabled = false;
        }
    }

    // شروع ویرایش

    function startEdit(item) {

        editingId = item.id;

        $("shortageId").value = item.id;

        $("medicineName").value =
            item.name || "";

        renderDosageForms(item.dosage_form || "");

        $("medicineStrength").value =
            item.strength || "";

        $("medicineQuantity").value =
            item.quantity || 1;

        $("currentStock").value =
            item.current_stock ?? 0;

        $("medicineNotes").value =
            item.notes || "";

        const standardUnits = [
            "بسته",
            "عدد",
            "ورق",
            "ویال",
            "بطری",
            "تیوب"
        ];

        if (standardUnits.includes(item.unit)) {

            $("medicineUnit").value = item.unit;

            $("customUnit").value = "";

            $("customUnitGroup").hidden = true;

        } else {

            $("medicineUnit").value = "سایر";

            $("customUnit").value = item.unit || "";

            $("customUnitGroup").hidden = false;
        }

        $("formTitle").textContent =
            "✏️ ویرایش داروی کسری";

        $("saveShortageBtn").textContent =
            "ذخیره تغییرات";

        $("cancelEditBtn").hidden = false;

        $("shortageForm").scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    function cancelEdit() {
        resetForm();
    }

    function resetForm() {

        editingId = null;

        $("shortageForm").reset();

        $("shortageId").value = "";

        $("medicineQuantity").value = 1;

        $("currentStock").value = 0;

        $("customUnitGroup").hidden = true;

        $("newDosageFormBox").hidden = true;

        $("newDosageForm").value = "";

        renderDosageForms("");

        $("formTitle").textContent =
            "➕ ثبت داروی کسری جدید";

        $("saveShortageBtn").textContent =
            "ثبت داروی کسری";

        $("cancelEditBtn").hidden = true;
    }

    // حذف سابقه

    async function deleteShortage(id) {

        const confirmed = confirm(
            "آیا از حذف این سابقه کسری مطمئن هستید؟"
        );

        if (!confirmed) return;

        try {

            const { error } = await db
                .from(TABLE)
                .delete()
                .eq("id", id)
                .eq("pharmacy_id", pharmacyId)
                .eq("status", "waiting");

            if (error) throw error;

            if (editingId === id) {
                resetForm();
            }

            await loadShortages();

            alert("سابقه کسری حذف شد.");

        } catch (error) {

            console.error("Delete shortage:", error);

            alert(
                "حذف انجام نشد:\n" +
                error.message
            );
        }
    }

    // انتقال به مرحله سفارش

    async function markAsOrdered(id) {

        const confirmed = confirm(
            "این دارو به مرحله سفارش منتقل شود؟\n" +
            "سابقه کسری حذف نخواهد شد."
        );

        if (!confirmed) return;

        try {

            const { error } = await db
                .from(TABLE)
                .update({

                    status: "ordered",

                    ordered_at: new Date().toISOString(),

                    updated_at: new Date().toISOString()

                })
                .eq("id", id)
                .eq("pharmacy_id", pharmacyId)
                .eq("status", "waiting");

            if (error) throw error;

            await loadShortages();

            alert(
                "وضعیت کسری تغییر کرد. " +
                "ثبت سفارش واقعی در مرحله دوم انجام می‌شود."
            );

        } catch (error) {

            console.error("Mark ordered:", error);

            alert(
                "تغییر وضعیت انجام نشد:\n" +
                error.message
            );
        }
    }

    document.addEventListener(
        "DOMContentLoaded",
        initialize
    );

})();
