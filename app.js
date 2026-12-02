import * as pdfjsLib from "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";

const DB_NAME = "korasat-tahdir-db";
const DB_VERSION = 2;
const STORE = "books";
const PLAN_STORE = "plans";
const $ = (id) => document.getElementById(id);
let selectedBookId = null;
let books = [];
let savedPlans = [];
let deferredInstall = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(PLAN_STORE)) db.createObjectStore(PLAN_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function dbAction(mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const request = action(store);
    tx.oncomplete = () => { db.close(); resolve(request?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
const getAllBooks = () => dbAction("readonly", store => store.getAll());
const saveBook = book => dbAction("readwrite", store => store.put(book));
const deleteBook = id => dbAction("readwrite", store => store.delete(id));
async function planAction(mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAN_STORE, mode);
    const request = action(tx.objectStore(PLAN_STORE));
    tx.oncomplete = () => { db.close(); resolve(request?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
const getAllPlans = () => planAction("readonly", store => store.getAll());
const savePlanRecord = plan => planAction("readwrite", store => store.put(plan));
const deletePlanRecord = id => planAction("readwrite", store => store.delete(id));

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
}
function setStatus(message, isError = false) {
  $("uploadStatus").textContent = message;
  $("uploadStatus").style.color = isError ? "#b42318" : "var(--teal)";
}
function bytesLabel(bytes) {
  return bytes < 1024 * 1024 ? Math.round(bytes / 1024) + " كيلوبايت" : (bytes / 1024 / 1024).toFixed(1) + " ميغابايت";
}
function renderSavedPlans() {
  const host = $("savedPlans");
  if (!host) return;
  host.innerHTML = "";
  if (!savedPlans.length) {
    host.innerHTML = '<p class="hint">لم تحفظي تحضيراً بعد. بعد إنشاء الدرس اضغطي «حفظ في كراساتي».</p>';
    return;
  }
  savedPlans.sort((a, b) => b.createdAt - a.createdAt).forEach(plan => {
    const row = document.createElement("div");
    row.className = "book-item";
    row.innerHTML = '<span>📝</span><span class="book-name"></span><small></small><button class="secondary open-plan">فتح</button><button class="quiet delete-plan">حذف</button>';
    row.querySelector(".book-name").textContent = plan.title;
    row.querySelector("small").textContent = new Date(plan.createdAt).toLocaleDateString("ar");
    row.querySelector(".open-plan").addEventListener("click", () => {
      const container = document.createElement("div");
      container.innerHTML = plan.html;
      container.querySelectorAll("script,iframe,object,embed").forEach(el => el.remove());
      container.querySelectorAll("*").forEach(el => [...el.attributes].forEach(attr => {
        if (/^on/i.test(attr.name) || attr.name === "srcdoc") el.removeAttribute(attr.name);
      }));
      $("planOutput").innerHTML = container.innerHTML;
      $("planSection").classList.remove("hidden");
      $("planSection").scrollIntoView({behavior:"smooth",block:"start"});
    });
    row.querySelector(".delete-plan").addEventListener("click", async () => {
      if (!confirm("حذف هذا التحضير المحفوظ؟")) return;
      await deletePlanRecord(plan.id);
      savedPlans = savedPlans.filter(item => item.id !== plan.id);
      renderSavedPlans();
    });
    host.appendChild(row);
  });
}
function renderLibrary() {
  const host = $("libraryList");
  host.innerHTML = "";
  if (!books.length) {
    host.innerHTML = '<p class="hint">لم تضيفي كتاباً بعد.</p>';
    $("makePlan").disabled = true;
    return;
  }
  books.forEach(book => {
    const row = document.createElement("div");
    row.className = "book-item";
    row.innerHTML = '<span>📘</span><span class="book-name"></span><small></small><button class="secondary select-book">اختيار</button><button class="quiet remove-book" aria-label="حذف الكتاب">حذف</button>';
    row.querySelector(".book-name").textContent = book.name;
    row.querySelector("small").textContent = book.pages.length + " صفحة · " + bytesLabel(book.size || 0);
    row.querySelector(".select-book").addEventListener("click", () => {
      selectedBookId = book.id;
      $("pageFrom").value = 1;
      $("pageTo").value = Math.min(book.pages.length || 1, 3);
      $("pageFrom").max = book.pages.length || 1;
      $("pageTo").max = book.pages.length || 1;
      $("makePlan").disabled = false;
      setStatus("تم اختيار: " + book.name);
      renderLibrary();
    });
    row.querySelector(".remove-book").addEventListener("click", async () => {
      if (!confirm("حذف هذا الكتاب من مكتبتك؟")) return;
      await deleteBook(book.id);
      books = books.filter(x => x.id !== book.id);
      if (selectedBookId === book.id) selectedBookId = null;
      renderLibrary();
      setStatus("تم حذف الكتاب من هذا الجهاز.");
    });
    if (book.id === selectedBookId) {
      row.style.borderColor = "var(--teal)";
      row.style.background = "#f0fbf9";
      row.querySelector(".select-book").textContent = "محدد ✓";
    }
    host.appendChild(row);
  });
  $("makePlan").disabled = !selectedBookId;
}

async function extractPDF(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pages = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    setStatus("جاري قراءة الصفحة " + number + " من " + pdf.numPages + "…");
    const page = await pdf.getPage(number);
    const content = await page.getTextContent();
    const text = content.items.map(item => item.str).join(" ").replace(/\s+/g, " ").trim();
    pages.push({ number, text });
  }
  return pages;
}
async function extractText(file) {
  const raw = await file.text();
  const chunks = raw.split(/\f|\n\s*---\s*صفحة\s*---\s*\n/i);
  return chunks.map((text, i) => ({ number: i + 1, text: text.trim() }));
}
$("bookFile").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  const ext = file.name.split(".").pop().toLowerCase();
  if (!["pdf", "txt"].includes(ext)) {
    setStatus("حالياً ندعم ملفات PDF وTXT فقط.", true);
    return;
  }
  if (file.size > 100 * 1024 * 1024) {
    setStatus("الملف كبير جداً. جرّبي ملفاً أقل من 100 ميغابايت.", true);
    return;
  }
  try {
    setStatus("جاري حفظ الكتاب وقراءة محتواه…");
    const pages = ext === "pdf" ? await extractPDF(file) : await extractText(file);
    const book = { id: crypto.randomUUID(), name: file.name, type: ext, size: file.size, blob: file, pages, addedAt: Date.now() };
    await saveBook(book);
    books = await getAllBooks();
    selectedBookId = book.id;
    $("pageFrom").value = 1;
    $("pageTo").value = Math.min(pages.length || 1, 3);
    $("pageFrom").max = pages.length || 1;
    $("pageTo").max = pages.length || 1;
    renderLibrary();
    setStatus("تم حفظ الكتاب داخل مكتبتك على هذا الجهاز. عدد الصفحات المقروءة: " + pages.length);
  } catch (error) {
    console.error(error);
    setStatus("تعذّر قراءة الملف. تأكدي أن ملف PDF سليم وأن الإنترنت متاح عند أول قراءة.", true);
  } finally {
    event.target.value = "";
  }
});

function getSelectedBook() {
  return books.find(book => book.id === selectedBookId);
}
function buildPlan(book, pageFrom, pageTo) {
  const sourcePages = book.pages.filter(p => p.number >= pageFrom && p.number <= pageTo);
  const source = sourcePages.map(p => "صفحة " + p.number + ":\n" + (p.text || "لم يُستخرج نص من هذه الصفحة.")).join("\n\n");
  const title = $("lessonTitle").value.trim() || $("lesson").value.trim() || "الدرس";
  const subject = $("subject").value.trim() || "المادة";
  const grade = $("grade").value.trim() || "الصف";
  const unit = $("unit").value.trim() || "—";
  const lesson = $("lesson").value.trim() || "—";
  const notes = $("notes").value.trim();
  const objectives = [
    "أن يذكر المتعلم الفكرة الأساسية للدرس بلغته.",
    "أن يفسّر المفاهيم أو الكلمات الجديدة الواردة في النص.",
    "أن يطبّق ما تعلمه في مثال أو نشاط مناسب.",
    "أن يجيب عن أسئلة تقيس الفهم والتطبيق."
  ];
  const sourceShort = source.trim() || "لم يتوفر نص مستخرج من الصفحات المحددة. افتحي الكتاب وحددي صفحات تحتوي نصاً واضحاً، أو اكتبي محتوى الدرس في الملاحظات.";
  const sentenceCandidates = sourcePages.flatMap(page => (page.text || "").split(/[.!؟?؛\\n]+/).map(sentence => sentence.trim()).filter(sentence => sentence.length >= 24 && sentence.length <= 260));
  const questions = sentenceCandidates.slice(0, 5).map((sentence, index) => "السؤال " + (index + 1) + ": ما الفكرة أو المعلومة التي توضحها العبارة التالية؟ «" + sentence + "»");
  return { title, subject, grade, unit, lesson, notes, pageFrom, pageTo, objectives, source: sourceShort, sourcePages, questions };
}
function block(title, body) {
  return '<section class="plan-block"><h4>' + escapeHTML(title) + '</h4>' + body + '</section>';
}
function renderPlan(plan) {
  const meta = [plan.subject, plan.grade, "الوحدة: " + plan.unit, "الدرس: " + plan.lesson, "الصفحات: " + plan.pageFrom + "–" + plan.pageTo].map(escapeHTML).join(" · ");
  const objectives = "<ul>" + plan.objectives.map(x => "<li>" + escapeHTML(x) + "</li>").join("") + "</ul>";
  const output = [
    '<div class="plan" id="editablePlan">',
    '<header class="plan-header"><h3 contenteditable="true">' + escapeHTML(plan.title) + '</h3><div class="plan-meta">' + meta + '</div></header>',
    block("المحتوى المستند إلى الكتاب", '<div class="source-text" contenteditable="true">' + escapeHTML(plan.source) + '</div>'),
    block("الأهداف التعليمية", objectives),
    block("التهيئة والتمهيد", '<p contenteditable="true">أبدأ بسؤال مشوّق مرتبط بخبرة التلاميذ، وأعرض صورة أو موقفاً من الحياة اليومية له علاقة بموضوع الدرس.</p><p contenteditable="true">أستمع إلى إجاباتهم وأربطها بعنوان الدرس.</p>'),
    block("عرض الدرس وشرحه", '<p contenteditable="true">أقرأ الجزء المحدد من الكتاب، ثم أشرح الفكرة خطوة بخطوة بلغة بسيطة، وأتوقف عند المفردات الجديدة وأطلب من التلاميذ إعادة شرحها بأمثلتهم.</p><p contenteditable="true">أستخدم أمثلة من النص ومثالاً إضافياً من البيئة المحيطة.</p>'),
    block("أسئلة مرتبطة بنص الكتاب", plan.questions.length ? "<ol>" + plan.questions.map(question => "<li contenteditable=\"true\">" + escapeHTML(question) + "<p>الإجابة: ....................................</p></li>").join("") + "</ol>" : '<p>لم يُستخرج نص كافٍ لتكوين أسئلة من الكتاب. يمكن كتابة الأسئلة يدوياً هنا.</p>'),
    block("الحوار والأسئلة الصفية", '<ul contenteditable="true"><li>ماذا فهمنا من الفقرة؟</li><li>ما الدليل من الكتاب على إجابتك؟</li><li>هل يمكن إعطاء مثال آخر؟</li><li>كيف نستخدم ما تعلمناه في حياتنا؟</li></ul>'),
    block("النشاط التطبيقي", '<p contenteditable="true">نشاط جماعي: تعمل كل مجموعة على استخراج فكرة أو مثال من النص، ثم تعرضه أمام الصف.</p><p contenteditable="true">نشاط فردي: ينجز كل متعلم سؤالاً قصيراً للتأكد من فهمه.</p>'),
    block("التقويم", '<ul contenteditable="true"><li>اذكر الفكرة الأساسية للدرس.</li><li>اشرح مفهوماً جديداً بكلماتك.</li><li>طبّق ما تعلمته في مثال.</li></ul>'),
    block("الواجب المنزلي", '<p contenteditable="true">قراءة الجزء المحدد من الكتاب، ثم كتابة إجابة عن سؤال تطبيقي من الدرس.</p>'),
    plan.notes ? block("ملاحظات المعلمة", '<p contenteditable="true">' + escapeHTML(plan.notes) + '</p>') : "",
    '</div>'
  ].join("");
  $("planOutput").innerHTML = output;
  $("planSection").classList.remove("hidden");
  $("planSection").scrollIntoView({ behavior: "smooth", block: "start" });
}
$("makePlan").addEventListener("click", () => {
  const book = getSelectedBook();
  if (!book) return;
  let from = Math.max(1, Number($("pageFrom").value) || 1);
  let to = Math.max(from, Number($("pageTo").value) || from);
  to = Math.min(to, book.pages.length || to);
  from = Math.min(from, to);
  renderPlan(buildPlan(book, from, to));
});
$("savePlan").addEventListener("click", async () => {
  const title = $("planOutput").querySelector(".plan-header h3")?.textContent?.trim() || $("lessonTitle").value.trim() || "تحضير الدرس";
  if (!$("planOutput").innerHTML.trim()) return;
  const record = { id: crypto.randomUUID(), title, html: $("planOutput").innerHTML, createdAt: Date.now() };
  try {
    await savePlanRecord(record);
    savedPlans = await getAllPlans();
    renderSavedPlans();
    setStatus("تم حفظ التحضير في كراساتي على هذا الجهاز.");
  } catch (error) {
    console.error(error);
    setStatus("تعذّر حفظ التحضير. قد تكون مساحة التخزين ممتلئة.", true);
  }
});
$("printPlan").addEventListener("click", () => window.print());
$("downloadPlan").addEventListener("click", () => {
  const title = $("lessonTitle").value.trim() || "تحضير الدرس";
  const content = $("planOutput").innerHTML;
  const html = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>' + escapeHTML(title) + '</title><style>body{font-family:Tahoma,Arial;line-height:1.8;padding:24px;color:#17324d}.plan-block{border:1px solid #ccc;border-radius:10px;padding:12px;margin:12px 0}.plan-header{text-align:center;border-bottom:2px solid #0f766e;padding-bottom:12px}.source-text{white-space:pre-wrap}</style><body>' + content + '</body></html>';
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = title.replace(/[\\/:*?"<>|]/g, "_") + ".html"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault(); deferredInstall = event; $("installBtn").classList.remove("hidden");
});
$("installBtn").addEventListener("click", async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  $("installBtn").classList.add("hidden");
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(console.warn));
}
(async () => {
  try {
    books = await getAllBooks();
    savedPlans = await getAllPlans();
    renderLibrary();
    renderSavedPlans();
  } catch (error) {
    setStatus("التخزين المحلي غير متاح في هذا المتصفح.", true);
  }
})();