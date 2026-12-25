
const NOTES_KEY = "pharmacy_notes_v1";

let notes = [];

try {
    const saved = localStorage.getItem(NOTES_KEY);
    notes = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(notes)) notes = [];
} catch {
    notes = [];
}

const form = document.getElementById("noteForm");
const titleInput = document.getElementById("noteTitle");
const textInput = document.getElementById("noteText");
const categoryInput = document.getElementById("noteCategory");
const dateInput = document.getElementById("noteDate");
const searchInput = document.getElementById("noteSearch");
const noteList = document.getElementById("noteList");

function today() {
    const d = new Date();
    const offset = d.getTimezoneOffset();
    return new Date(d.getTime() - offset * 60000)
        .toISOString().slice(0, 10);
}

function saveNotes() {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
}

function toPersianDate(date) {
    if (!date) return "بدون تاریخ";

    const parts = date.split("-").map(Number);

    return new Intl.DateTimeFormat("fa-IR", {
        dateStyle: "medium",
        calendar: "persian"
    }).format(new Date(parts[0], parts[1] - 1, parts[2]));
}

dateInput.value = today();

function renderNotes() {
    const searchTerm = searchInput.value
        .trim()
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک");

    const filtered = notes.filter(note => {
        const content = (
            note.title + " " +
            note.text + " " +
            note.category
        )
        .toLowerCase()
        .replace(/ي/g, "ی")
        .replace(/ك/g, "ک");

        return content.includes(searchTerm);
    });

    noteList.innerHTML = "";

    if (filtered.length === 0) {
        noteList.innerHTML =
            '<p class="empty">یادداشتی برای نمایش وجود ندارد.</p>';
        return;
    }

    filtered.forEach(note => {
        const card = document.createElement("div");
        card.className = "task-card";

        const heading = document.createElement("div");
        heading.className = "task-heading";

        const title = document.createElement("h3");
        title.textContent = note.title;

        const category = document.createElement("span");
        category.textContent = note.category;

        heading.append(title, category);

        const content = document.createElement("p");
        content.textContent = note.text;

        const date = document.createElement("p");
        date.textContent = "تاریخ: " + toPersianDate(note.date);

        const actions = document.createElement("div");
        actions.className = "task-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "ویرایش";

        editButton.addEventListener("click", () => {
            editNote(note.id);
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "حذف";

        deleteButton.addEventListener("click", () => {
            if (confirm("آیا از حذف این یادداشت مطمئن هستید؟")) {
                notes = notes.filter(item => item.id !== note.id);
                saveNotes();
                renderNotes();
            }
        });

        actions.append(editButton, deleteButton);
        card.append(heading, content, date, actions);
        noteList.appendChild(card);
    });
}

function editNote(id) {
    const note = notes.find(item => item.id === id);
    if (!note) return;

    const newTitle = prompt("عنوان یادداشت:", note.title);
    if (newTitle === null) return;

    if (!newTitle.trim()) {
        alert("عنوان نمی‌تواند خالی باشد.");
        return;
    }

    const newText = prompt("متن یادداشت:", note.text);
    if (newText === null) return;

    if (!newText.trim()) {
        alert("متن یادداشت نمی‌تواند خالی باشد.");
        return;
    }

    const newCategory = prompt(
        "موضوع: مدیریتی، کارکنان، مالی، پیگیری، سایر",
        note.category
    );
    if (newCategory === null) return;

    if (!["مدیریتی", "کارکنان", "مالی", "پیگیری", "سایر"].includes(newCategory.trim())) {
        alert("موضوع معتبر نیست.");
        return;
    }

    const newDate = prompt(
        "تاریخ با فرمت میلادی YYYY-MM-DD:",
        note.date
    );
    if (newDate === null) return;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate.trim())) {
        alert("فرمت تاریخ صحیح نیست.");
        return;
    }

    note.title = newTitle.trim();
    note.text = newText.trim();
    note.category = newCategory.trim();
    note.date = newDate.trim();

    saveNotes();
    renderNotes();

    alert("یادداشت ویرایش شد.");
}

form.addEventListener("submit", event => {
    event.preventDefault();

    const title = titleInput.value.trim();
    const text = textInput.value.trim();

    if (!title || !text) {
        alert("عنوان و متن یادداشت را وارد کن.");
        return;
    }

    notes.unshift({
        id: Date.now(),
        title,
        text,
        category: categoryInput.value,
        date: dateInput.value
    });

    saveNotes();

    form.reset();
    dateInput.value = today();

    renderNotes();
});

searchInput.addEventListener("input", renderNotes);

renderNotes();
