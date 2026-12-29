
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="theme-color" content="#192944">

    <title>کسری و سفارش دارو</title>

    <link rel="stylesheet"
          href="https://mohamadhassan02.github.io/dr.pharmacy/tasks.css?v=10">

    <style>
        .order-tabs {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 12px;
            margin-bottom: 20px;
        }

        .order-tab {
            padding: 14px;
            border: 1px solid #e8ebf1;
            border-radius: 12px;
            background: white;
            color: #192944;
            font-family: inherit;
            font-weight: 700;
            cursor: pointer;
        }

        .order-tab.active {
            background: #192944;
            color: #e4c987;
            border-color: #c9a45c;
        }

        .medicine-card {
            background: #fbfcfe;
            border: 1px solid #e8ebf1;
            border-right: 4px solid #c9a45c;
            border-radius: 13px;
            padding: 17px;
            margin-bottom: 13px;
            touch-action: pan-y;
            transition: transform .2s, opacity .2s;
            user-select: none;
        }

        .medicine-card h3 {
            margin: 0 0 8px;
            color: #101b32;
            font-size: 15px;
        }

        .medicine-card p {
            color: #8290a5;
            font-size: 12px;
            margin: 5px 0;
        }

        .swipe-help {
            color: #8290a5;
            font-size: 12px;
            text-align: center;
            margin-top: 12px;
        }

        .order-badge {
            display: inline-block;
            padding: 5px 10px;
            border-radius: 20px;
            font-size: 11px;
            background: #fff1d6;
            color: #986d20;
        }

        .ordered {
            border-right-color: #23876a;
        }

        .ordered .order-badge {
            background: #e7f5ef;
            color: #23876a;
        }

        .tab-content[hidden] {
            display: none;
        }

        .card-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin-top: 12px;
        }

        .card-actions button {
            padding: 8px 12px;
            border: 1px solid #e8ebf1;
            border-radius: 8px;
            background: white;
            font-family: inherit;
            font-size: 12px;
            cursor: pointer;
        }

        .connection-status {
            padding: 12px;
            margin-bottom: 15px;
            border-radius: 10px;
            background: #f3f5f8;
            color: #192944;
            font-size: 13px;
            text-align: center;
        }

        .empty {
            text-align: center;
            color: #8290a5;
            padding: 20px;
        }
    </style>
</head>

<body>

<header class="topbar">
    <div>
        <h1>کسری و سفارش دارو</h1>
        <p>مدیریت داروهای موردنیاز داروخانه</p>
    </div>

    <a href="https://mohamadhassan02.github.io/dr.pharmacy/dashboard.html"
       class="back">
        بازگشت به داشبورد
    </a>
</header>

<main class="container">

    <section class="welcome">
        <h2>مدیریت سفارش دارو 💊</h2>
        <p>داروهای کسری را ثبت کن و وضعیت سفارش آن‌ها را مشخص کن.</p>
    </section>

    <div id="connectionStatus" class="connection-status">
        در حال اتصال به دیتابیس...
    </div>

    <section class="summary">

        <div class="summary-card">
            <span>📋</span>
            <p>در انتظار سفارش</p>
            <strong id="waitingCount">۰</strong>
        </div>

        <div class="summary-card">
            <span>📦</span>
            <p>سفارش داده‌شده</p>
            <strong id="orderedCount">۰</strong>
        </div>

    </section>

    <section class="panel">

        <h2>➕ ثبت داروی کسری</h2>

        <form id="orderForm">

            <label for="medicineName">نام دارو</label>

            <input
                id="medicineName"
                type="text"
                placeholder="نام داروی موردنیاز"
                required
            >

            <div class="form-grid">

                <div>
                    <label for="medicineQuantity">تعداد موردنیاز</label>

                    <input
                        id="medicineQuantity"
                        type="number"
                        min="1"
                        value="1"
                        required
                    >
                </div>

                <div>
                    <label for="medicineSupplier">شرکت تأمین‌کننده</label>

                    <input
                        id="medicineSupplier"
                        type="text"
                        placeholder="نام شرکت"
                    >
                </div>

            </div>

            <button type="submit">
                ثبت در فهرست کسری
            </button>

        </form>

    </section>

    <section class="panel">

        <h2>📋 فهرست داروها</h2>

        <div class="order-tabs">

            <button
                type="button"
                class="order-tab active"
                id="waitingTab">
                در انتظار سفارش
            </button>

            <button
                type="button"
                class="order-tab"
                id="orderedTab">
                سفارش داده‌شده
            </button>

        </div>

        <div id="waitingContent" class="tab-content">

            <div id="waitingList">
                <p class="empty">در حال دریافت اطلاعات...</p>
            </div>

            <p class="swipe-help">
                ← به چپ بکش: سفارش داده شد
                <br>
                به راست بکش: در انتظار سفارش می‌ماند →
            </p>

        </div>

        <div id="orderedContent" class="tab-content" hidden>

            <div id="orderedList">
                <p class="empty">در حال دریافت اطلاعات...</p>
            </div>

        </div>

    </section>

</main>

<!-- کتابخانه دیتابیس -->
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>

<!-- تنظیمات آریانِت -->
<script src="https://mohamadhassan02.github.io/dr.pharmacy/arianet-config.js?v=10"></script>

<!-- کد مدیریت سفارشات -->
<script src="https://mohamadhassan02.github.io/dr.pharmacy/orders.js?v=10"></script>

</body>
</html>
