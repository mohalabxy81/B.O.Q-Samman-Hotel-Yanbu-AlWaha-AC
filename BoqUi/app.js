(function () {
  "use strict";

  const STORAGE_KEY = "alsamman_hvac_boq_v1";

  const DEFAULT_FIN = {
    currency: "",
    overheadEn: false,
    overheadPct: 0,
    profitEn: false,
    profitPct: 0,
    discountEn: false,
    discountPct: 0,
    vatEn: false,
    vatPct: 0
  };

  const DEFAULT_TENDER = {
    projectTitle: window.BOQ_SOURCE_META.projectTitle,
    client: "",
    ref: "",
    date: new Date().toISOString().slice(0, 10),
    validity: "30 يومًا من تاريخ تقديم العرض",
    terms: "1. الأسعار شاملة التوريد والتركيب والاختبار والتشغيل طبقًا للمواصفات الفنية والمخططات.\n2. يُستثنى أي بنود غير مذكورة صراحة في جدول الكميات.\n3. البنود المميزة كملاحظة فنية تخضع لتأكيد الاستشاري قبل التوريد.",
    bidder: "Yanbu Al-Waha Air Conditioning"
  };

  let state = loadState();

  function cloneInitialItems() {
    return JSON.parse(JSON.stringify(window.INITIAL_BOQ_ITEMS));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items)) {
          const mergedTender = Object.assign({}, DEFAULT_TENDER, parsed.tender || {});
          if (!mergedTender.bidder || !String(mergedTender.bidder).trim()) {
            mergedTender.bidder = DEFAULT_TENDER.bidder;
          }
          return {
            items: parsed.items,
            fin: Object.assign({}, DEFAULT_FIN, parsed.fin || {}),
            tender: mergedTender
          };
        }
      }
    } catch (e) {
      console.warn("Failed to load localStorage, using defaults:", e);
    }
    return {
      items: cloneInitialItems(),
      fin: Object.assign({}, DEFAULT_FIN),
      tender: Object.assign({}, DEFAULT_TENDER)
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("Failed to save state:", e);
    }
  }

  function parseNumOrNull(val) {
    if (val === null || val === undefined) return null;
    const s = String(val).trim();
    if (s === "") return null;
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) return null;
    return n;
  }

  function fmtNum(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return "—";
    return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtQty(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return "0";
    return Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 3 });
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getEffectiveUnitPrice(item) {
    const direct = parseNumOrNull(item.unitPrice);
    if (direct !== null) return direct;
    const sup = parseNumOrNull(item.supplyPrice);
    const ins = parseNumOrNull(item.installPrice);
    if (sup !== null || ins !== null) {
      return (sup || 0) + (ins || 0);
    }
    return null;
  }

  function getItemTotal(item) {
    const qty = parseNumOrNull(item.qty);
    const up = getEffectiveUnitPrice(item);
    if (qty === null || up === null) return null;
    return qty * up;
  }

  function computeFinancials() {
    let directSubtotal = 0;
    let pricedCount = 0;
    let unpricedCount = 0;
    let reviewCount = 0;

    for (const item of state.items) {
      if (item.reviewFlag) reviewCount++;
      const total = getItemTotal(item);
      if (total === null) {
        unpricedCount++;
      } else {
        pricedCount++;
        directSubtotal += total;
      }
    }

    const fin = state.fin;
    const overheadAmt = fin.overheadEn ? directSubtotal * (Math.max(0, Number(fin.overheadPct) || 0) / 100) : 0;
    const profitAmt = fin.profitEn ? (directSubtotal + overheadAmt) * (Math.max(0, Number(fin.profitPct) || 0) / 100) : 0;
    const beforeDiscount = directSubtotal + overheadAmt + profitAmt;
    const discountAmt = fin.discountEn ? beforeDiscount * (Math.max(0, Number(fin.discountPct) || 0) / 100) : 0;
    const beforeVat = Math.max(0, beforeDiscount - discountAmt);
    const vatAmt = fin.vatEn ? beforeVat * (Math.max(0, Number(fin.vatPct) || 0) / 100) : 0;
    const grandTotal = beforeVat + vatAmt;

    return {
      totalItems: state.items.length,
      pricedCount,
      unpricedCount,
      reviewCount,
      directSubtotal,
      overheadAmt,
      profitAmt,
      discountAmt,
      beforeVat,
      vatAmt,
      grandTotal
    };
  }

  // Filters
  function getFilteredItems() {
    const q = (document.getElementById("search-input").value || "").trim().toLowerCase();
    const sec = document.getElementById("filter-section").value;
    const unit = document.getElementById("filter-unit").value;
    const status = document.getElementById("filter-status").value;
    const sortBy = document.getElementById("sort-select").value;

    let list = state.items.filter((item) => {
      if (sec !== "ALL" && item.section !== sec) return false;
      if (unit !== "ALL" && item.unit !== unit) return false;
      const up = getEffectiveUnitPrice(item);
      if (status === "UNPRICED" && up !== null) return false;
      if (status === "PRICED" && up === null) return false;
      if (status === "REVIEW" && !item.reviewFlag) return false;
      if (q) {
        const hay = [
          item.itemNo,
          item.originalDesc,
          item.arabicSummary,
          item.specNote,
          item.excelSource,
          item.dwgRef,
          item.sectionTitle
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "itemNo") {
      list = [...list].sort((a, b) => a.itemNo.localeCompare(b.itemNo, undefined, { numeric: true }));
    } else if (sortBy === "qtyDesc") {
      list = [...list].sort((a, b) => (Number(b.qty) || 0) - (Number(a.qty) || 0));
    } else if (sortBy === "totalDesc") {
      list = [...list].sort((a, b) => (getItemTotal(b) ?? -1) - (getItemTotal(a) ?? -1));
    } else if (sortBy === "unpricedFirst") {
      list = [...list].sort((a, b) => (getEffectiveUnitPrice(a) === null ? 0 : 1) - (getEffectiveUnitPrice(b) === null ? 0 : 1));
    }
    return list;
  }

  function populateFilterDropdowns() {
    const secSel = document.getElementById("filter-section");
    const unitSel = document.getElementById("filter-unit");
    const curSec = secSel.value;
    const curUnit = unitSel.value;

    const sections = new Map();
    const units = new Set();
    for (const item of state.items) {
      if (item.section) sections.set(item.section, item.sectionTitle || item.section);
      if (item.unit) units.add(item.unit);
    }

    secSel.innerHTML = '<option value="ALL">جميع الأقسام</option>';
    for (const [k, v] of sections.entries()) {
      const opt = document.createElement("option");
      opt.value = k;
      opt.textContent = `${k} — ${v}`;
      secSel.appendChild(opt);
    }
    secSel.value = sections.has(curSec) ? curSec : "ALL";

    unitSel.innerHTML = '<option value="ALL">جميع الوحدات</option>';
    for (const u of units) {
      const opt = document.createElement("option");
      opt.value = u;
      opt.textContent = u;
      unitSel.appendChild(opt);
    }
    unitSel.value = units.has(curUnit) ? curUnit : "ALL";
  }

  function renderKPIs(summary, filteredCount) {
    const cur = state.fin.currency.trim();
    const curSuffix = cur ? ` ${cur}` : "";
    document.getElementById("kpi-total-items").textContent = summary.totalItems;
    document.getElementById("kpi-filtered-sub").textContent = `المعروض حاليًا: ${filteredCount}`;
    document.getElementById("kpi-priced-items").textContent = summary.pricedCount;
    const pct = summary.totalItems ? Math.round((summary.pricedCount / summary.totalItems) * 100) : 0;
    document.getElementById("kpi-priced-pct").textContent = `${pct}% مكتمل`;
    document.getElementById("kpi-unpriced-items").textContent = summary.unpricedCount;
    document.getElementById("kpi-review-items").textContent = summary.reviewCount;
    document.getElementById("kpi-grand-total").textContent = fmtNum(summary.grandTotal) + curSuffix;
    document.getElementById("kpi-currency-label").textContent = cur ? `العملة: ${cur}` : "العملة غير محددة (يمكن ضبطها أدناه)";

    const banner = document.getElementById("unpriced-banner");
    if (summary.unpricedCount > 0) {
      banner.style.display = "flex";
      document.getElementById("banner-unpriced-count").textContent = summary.unpricedCount;
    } else {
      banner.style.display = "none";
    }
  }

  function renderBoqTable() {
    const tbody = document.getElementById("boq-tbody");
    const filtered = getFilteredItems();
    const summary = computeFinancials();
    renderKPIs(summary, filtered.length);

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد بنود مطابقة لمعايير البحث الحالية.</td></tr>';
      return;
    }

    const cur = state.fin.currency.trim();
    const rowsHtml = filtered.map((item) => {
      const up = getEffectiveUnitPrice(item);
      const total = getItemTotal(item);
      const isUnpriced = up === null;
      const trCls = [
        isUnpriced ? "unpriced-row" : "",
        item.reviewFlag ? "review-row" : ""
      ].filter(Boolean).join(" ");

      const supVal = item.supplyPrice !== null && item.supplyPrice !== undefined ? item.supplyPrice : "";
      const insVal = item.installPrice !== null && item.installPrice !== undefined ? item.installPrice : "";
      const upVal = item.unitPrice !== null && item.unitPrice !== undefined
        ? item.unitPrice
        : (up !== null && (supVal !== "" || insVal !== "") ? up : "");

      return `
        <tr class="${trCls}" data-id="${escapeHtml(item.id)}">
          <td class="item-no">
            <div>${escapeHtml(item.itemNo)}</div>
            <div style="font-size:11px; color:var(--text-muted); font-weight:400;">قسم ${escapeHtml(item.section || "—")}</div>
          </td>
          <td>
            <div class="orig-desc">${escapeHtml(item.originalDesc)}</div>
            ${item.arabicSummary ? `<div class="arab-desc">${escapeHtml(item.arabicSummary)}</div>` : ""}
            ${item.specNote ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">${escapeHtml(item.specNote)}</div>` : ""}
            <div class="src-tags">
              ${item.excelSource ? `<span class="tag">Excel: ${escapeHtml(item.excelSource)}</span>` : ""}
              ${item.dwgRef ? `<span class="tag">DWG: ${escapeHtml(item.dwgRef)}</span>` : ""}
              ${isUnpriced ? `<span class="tag tag-unpriced">غير مسعّر</span>` : `<span class="tag tag-ok">مسعّر</span>`}
              ${item.reviewFlag ? `<span class="tag tag-warn">مراجعة: ${escapeHtml(item.reviewNote || "يحتاج تأكيد")}</span>` : ""}
            </div>
          </td>
          <td>${escapeHtml(item.unit)}</td>
          <td>
            <input type="number" class="num-input qty-input" data-id="${escapeHtml(item.id)}" min="0" step="any" value="${item.qty ?? ""}" />
          </td>
          <td>
            <input type="number" class="num-input sup-input" data-id="${escapeHtml(item.id)}" min="0" step="any" placeholder="—" value="${supVal}" />
          </td>
          <td>
            <input type="number" class="num-input ins-input" data-id="${escapeHtml(item.id)}" min="0" step="any" placeholder="—" value="${insVal}" />
          </td>
          <td>
            <input type="number" class="num-input up-input ${isUnpriced ? "empty-price" : ""}" data-id="${escapeHtml(item.id)}" min="0" step="any" placeholder="غير مسعّر" value="${upVal}" />
          </td>
          <td class="cell-total ${isUnpriced ? "unpriced" : ""}">
            ${isUnpriced ? "غير مسعّر" : `${fmtNum(total)}${cur ? " " + escapeHtml(cur) : ""}`}
          </td>
          <td class="no-print" style="white-space:nowrap;">
            <button class="btn btn-sm btn-edit" data-id="${escapeHtml(item.id)}">تعديل</button>
            <button class="btn btn-sm btn-danger btn-del" data-id="${escapeHtml(item.id)}">حذف</button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.innerHTML = rowsHtml;
  }

  function renderFinancialSummaryTable(targetId) {
    const s = computeFinancials();
    const fin = state.fin;
    const cur = fin.currency.trim() ? ` ${escapeHtml(fin.currency.trim())}` : "";

    let html = `
      <tr>
        <td>الإجمالي المباشر (${s.pricedCount} بند مسعّر من ${s.totalItems})</td>
        <td class="val-ltr">${fmtNum(s.directSubtotal)}${cur}</td>
      </tr>
    `;
    if (fin.overheadEn) {
      html += `<tr><td>المصاريف العامة (${Number(fin.overheadPct) || 0}%)</td><td class="val-ltr">+ ${fmtNum(s.overheadAmt)}${cur}</td></tr>`;
    }
    if (fin.profitEn) {
      html += `<tr><td>هامش الربح (${Number(fin.profitPct) || 0}%)</td><td class="val-ltr">+ ${fmtNum(s.profitAmt)}${cur}</td></tr>`;
    }
    if (fin.discountEn) {
      html += `<tr><td>الخصم (${Number(fin.discountPct) || 0}%)</td><td class="val-ltr">- ${fmtNum(s.discountAmt)}${cur}</td></tr>`;
    }
    if (fin.vatEn) {
      html += `<tr><td>الإجمالي قبل الضريبة</td><td class="val-ltr">${fmtNum(s.beforeVat)}${cur}</td></tr>`;
      html += `<tr><td>الضريبة / VAT (${Number(fin.vatPct) || 0}%)</td><td class="val-ltr">+ ${fmtNum(s.vatAmt)}${cur}</td></tr>`;
    }
    html += `
      <tr class="grand-total">
        <td>الإجمالي النهائي</td>
        <td class="val-ltr">${fmtNum(s.grandTotal)}${cur}</td>
      </tr>
    `;
    document.getElementById(targetId).innerHTML = html;
  }

  function renderTenderView() {
    const cur = state.fin.currency.trim();
    document.getElementById("t-currency-display").textContent = cur ? `العملة: ${cur}` : "العملة: غير محددة";

    const tbody = document.getElementById("tender-tbody");
    tbody.innerHTML = state.items.map((item) => {
      const up = getEffectiveUnitPrice(item);
      const tot = getItemTotal(item);
      return `
        <tr>
          <td><strong>${escapeHtml(item.itemNo)}</strong></td>
          <td>
            <div style="font-weight:600;">${escapeHtml(item.originalDesc)}</div>
            ${item.arabicSummary ? `<div style="font-size:11.5px; color:#475569; margin-top:2px;">${escapeHtml(item.arabicSummary)}</div>` : ""}
          </td>
          <td>${escapeHtml(item.unit)}</td>
          <td style="text-align:center;">${fmtQty(Number(item.qty))}</td>
          <td class="val-ltr">${up === null ? "غير مسعّر" : fmtNum(up)}</td>
          <td class="val-ltr">${tot === null ? "غير مسعّر" : fmtNum(tot)}</td>
        </tr>
      `;
    }).join("");

    renderFinancialSummaryTable("tender-summary-table");
  }

  function renderAuditView() {
    const dwgEl = document.getElementById("dwg-cards");
    dwgEl.innerHTML = window.BOQ_SOURCE_META.dwgFiles.map((d) => `
      <div class="dwg-card">
        <div style="font-weight:700; color:var(--primary); direction:ltr; text-align:right;">${escapeHtml(d.name)}</div>
        <div style="font-size:12px; margin-top:4px;"><strong>الإصدار:</strong> ${escapeHtml(d.version)} | <strong>الحجم:</strong> ${(d.sizeBytes / (1024*1024)).toFixed(2)} MB</div>
        <div style="font-size:12.5px; margin-top:4px;"><strong>النطاق المقترح:</strong> ${escapeHtml(d.scope)}</div>
        <div class="tag tag-warn" style="margin-top:6px;">${escapeHtml(d.status)}</div>
      </div>
    `).join("");

    const auditEl = document.getElementById("audit-cards");
    auditEl.innerHTML = window.BOQ_SOURCE_META.auditFindings.map((a) => `
      <div class="audit-card ${escapeHtml(a.severity)}">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <strong>${escapeHtml(a.title)}</strong>
          <span class="tag">${escapeHtml(a.ref)}</span>
        </div>
        <div style="margin-top:5px; font-size:13px;">${escapeHtml(a.detail)}</div>
      </div>
    `).join("");
  }

  function renderAll() {
    populateFilterDropdowns();
    renderBoqTable();
    renderFinancialSummaryTable("fin-summary-table");
    renderTenderView();
  }

  // Event Delegation for inline table inputs & buttons
  document.getElementById("boq-tbody").addEventListener("input", (e) => {
    const target = e.target;
    const id = target.dataset.id;
    if (!id) return;
    const item = state.items.find((x) => x.id === id);
    if (!item) return;

    if (target.classList.contains("qty-input")) {
      const q = parseNumOrNull(target.value);
      item.qty = q === null ? 0 : q;
    } else if (target.classList.contains("sup-input")) {
      item.supplyPrice = parseNumOrNull(target.value);
      item.unitPrice = null; // allow supply+install sum
    } else if (target.classList.contains("ins-input")) {
      item.installPrice = parseNumOrNull(target.value);
      item.unitPrice = null;
    } else if (target.classList.contains("up-input")) {
      item.unitPrice = parseNumOrNull(target.value);
    } else {
      return;
    }

    saveState();
    // Update only the row total and summaries without destroying input focus!
    const tr = target.closest("tr");
    const up = getEffectiveUnitPrice(item);
    const total = getItemTotal(item);
    const isUnpriced = up === null;
    tr.classList.toggle("unpriced-row", isUnpriced);

    const upInput = tr.querySelector(".up-input");
    if (upInput) {
      upInput.classList.toggle("empty-price", isUnpriced);
      if (!target.classList.contains("up-input")) {
        upInput.value = up !== null ? up : "";
      }
    }

    const totalCell = tr.querySelector(".cell-total");
    const cur = state.fin.currency.trim();
    if (totalCell) {
      totalCell.classList.toggle("unpriced", isUnpriced);
      totalCell.textContent = isUnpriced ? "غير مسعّر" : `${fmtNum(total)}${cur ? " " + cur : ""}`;
    }

    const summary = computeFinancials();
    renderKPIs(summary, document.querySelectorAll("#boq-tbody tr").length);
    renderFinancialSummaryTable("fin-summary-table");
    renderTenderView();
  });

  document.getElementById("boq-tbody").addEventListener("click", (e) => {
    const editBtn = e.target.closest(".btn-edit");
    const delBtn = e.target.closest(".btn-del");
    if (editBtn) {
      openModal(editBtn.dataset.id);
    } else if (delBtn) {
      const id = delBtn.dataset.id;
      const item = state.items.find((x) => x.id === id);
      if (item && confirm(`هل تريد حذف البند (${item.itemNo})؟`)) {
        state.items = state.items.filter((x) => x.id !== id);
        saveState();
        renderAll();
      }
    }
  });

  // Modal Add / Edit
  function openModal(id) {
    const modal = document.getElementById("item-modal");
    const isEdit = Boolean(id);
    document.getElementById("modal-title").textContent = isEdit ? "تعديل بيانات البند" : "إضافة بند جديد";

    if (isEdit) {
      const item = state.items.find((x) => x.id === id);
      if (!item) return;
      document.getElementById("m-id").value = item.id;
      document.getElementById("m-itemNo").value = item.itemNo || "";
      document.getElementById("m-section").value = item.section || "";
      document.getElementById("m-unit").value = item.unit || "";
      document.getElementById("m-qty").value = item.qty ?? 1;
      document.getElementById("m-originalDesc").value = item.originalDesc || "";
      document.getElementById("m-arabicSummary").value = item.arabicSummary || "";
      document.getElementById("m-specNote").value = item.specNote || "";
      document.getElementById("m-excelSource").value = item.excelSource || "";
      document.getElementById("m-dwgRef").value = item.dwgRef || "";
      document.getElementById("m-reviewFlag").checked = Boolean(item.reviewFlag);
      document.getElementById("m-reviewNote").value = item.reviewNote || "";
    } else {
      document.getElementById("item-form").reset();
      document.getElementById("m-id").value = "";
      document.getElementById("m-qty").value = 1;
      document.getElementById("m-excelSource").value = "إضافة يدوية";
    }
    modal.classList.add("open");
  }

  function closeModal() {
    document.getElementById("item-modal").classList.remove("open");
  }

  document.getElementById("btn-add-item").addEventListener("click", () => openModal(null));
  document.getElementById("btn-add-item-2").addEventListener("click", () => openModal(null));
  document.getElementById("btn-modal-cancel").addEventListener("click", closeModal);

  document.getElementById("item-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("m-id").value.trim();
    const data = {
      itemNo: document.getElementById("m-itemNo").value.trim(),
      section: document.getElementById("m-section").value.trim() || "مضاف",
      sectionTitle: "بنود مضافة / معدلة",
      unit: document.getElementById("m-unit").value.trim(),
      qty: parseNumOrNull(document.getElementById("m-qty").value) ?? 0,
      originalDesc: document.getElementById("m-originalDesc").value.trim(),
      arabicSummary: document.getElementById("m-arabicSummary").value.trim(),
      specNote: document.getElementById("m-specNote").value.trim(),
      excelSource: document.getElementById("m-excelSource").value.trim(),
      dwgRef: document.getElementById("m-dwgRef").value.trim(),
      reviewFlag: document.getElementById("m-reviewFlag").checked,
      reviewNote: document.getElementById("m-reviewNote").value.trim()
    };

    if (id) {
      const idx = state.items.findIndex((x) => x.id === id);
      if (idx !== -1) {
        state.items[idx] = Object.assign({}, state.items[idx], data);
      }
    } else {
      state.items.push(Object.assign({
        id: "item-" + Date.now(),
        supplyPrice: null,
        installPrice: null,
        unitPrice: null
      }, data));
    }
    saveState();
    closeModal();
    renderAll();
  });

  // Bind Financial & Tender Inputs
  function bindInputs() {
    const finMap = [
      ["fin-currency", "currency", "value"],
      ["fin-overhead-en", "overheadEn", "checked"],
      ["fin-overhead-pct", "overheadPct", "number"],
      ["fin-profit-en", "profitEn", "checked"],
      ["fin-profit-pct", "profitPct", "number"],
      ["fin-discount-en", "discountEn", "checked"],
      ["fin-discount-pct", "discountPct", "number"],
      ["fin-vat-en", "vatEn", "checked"],
      ["fin-vat-pct", "vatPct", "number"]
    ];
    for (const [elId, key, type] of finMap) {
      const el = document.getElementById(elId);
      if (type === "checked") el.checked = Boolean(state.fin[key]);
      else el.value = state.fin[key] ?? "";

      el.addEventListener("input", () => {
        if (type === "checked") state.fin[key] = el.checked;
        else if (type === "number") state.fin[key] = Math.max(0, Number(el.value) || 0);
        else state.fin[key] = el.value;
        saveState();
        renderAll();
      });
    }

    const tenderMap = [
      ["t-project-title", "projectTitle"],
      ["t-client", "client"],
      ["t-ref", "ref"],
      ["t-date", "date"],
      ["t-validity", "validity"],
      ["t-terms", "terms"],
      ["t-bidder", "bidder"]
    ];
    for (const [elId, key] of tenderMap) {
      const el = document.getElementById(elId);
      el.value = state.tender[key] || "";
      el.addEventListener("input", () => {
        state.tender[key] = el.value;
        saveState();
      });
    }
  }

  // Filter Events
  ["search-input", "filter-section", "filter-unit", "filter-status", "sort-select"].forEach((id) => {
    document.getElementById(id).addEventListener("input", renderBoqTable);
  });

  document.getElementById("btn-clear-filters").addEventListener("click", () => {
    document.getElementById("search-input").value = "";
    document.getElementById("filter-section").value = "ALL";
    document.getElementById("filter-unit").value = "ALL";
    document.getElementById("filter-status").value = "ALL";
    document.getElementById("sort-select").value = "default";
    renderBoqTable();
  });

  document.getElementById("btn-filter-unpriced").addEventListener("click", () => {
    document.getElementById("filter-status").value = "UNPRICED";
    renderBoqTable();
  });

  // Tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-section").forEach((s) => s.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(btn.dataset.tab).classList.add("active");
    });
  });

  // Print
  function triggerPrint() {
    window.print();
  }
  document.getElementById("btn-print-tender").addEventListener("click", triggerPrint);
  document.getElementById("btn-print-tender-2").addEventListener("click", triggerPrint);

  // Reset
  document.getElementById("btn-reset-data").addEventListener("click", () => {
    if (confirm("هل أنت متأكد من استعادة بيانات Excel الأصلية؟ سيتم مسح كافة الأسعار والتعديلات المحفوظة محليًا.")) {
      localStorage.removeItem(STORAGE_KEY);
      state = {
        items: cloneInitialItems(),
        fin: Object.assign({}, DEFAULT_FIN),
        tender: Object.assign({}, DEFAULT_TENDER)
      };
      bindInputs();
      renderAll();
    }
  });

  // Export CSV (UTF-8 BOM)
  document.getElementById("btn-export-csv").addEventListener("click", () => {
    const headers = ["البند", "القسم", "الوصف الأصلي", "الشرح العربي", "الوحدة", "الكمية", "توريد", "تركيب", "سعر الوحدة", "الإجمالي", "مرجع Excel", "مرجع DWG"];
    const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = state.items.map((item) => {
      const up = getEffectiveUnitPrice(item);
      const tot = getItemTotal(item);
      return [
        item.itemNo,
        item.section,
        item.originalDesc,
        item.arabicSummary,
        item.unit,
        item.qty,
        item.supplyPrice ?? "",
        item.installPrice ?? "",
        up ?? "",
        tot ?? "",
        item.excelSource,
        item.dwgRef
      ].map(csvCell).join(",");
    });
    const csv = "\uFEFF" + headers.map(csvCell).join(",") + "\r\n" + rows.join("\r\n");
    downloadBlob(csv, "HVAC_BOQ_Priced.csv", "text/csv;charset=utf-8;");
  });

  // Export Excel (.xls HTML table with RTL)
  document.getElementById("btn-export-xls").addEventListener("click", () => {
    const s = computeFinancials();
    const cur = escapeHtml(state.fin.currency.trim());
    const rowsHtml = state.items.map((item) => {
      const up = getEffectiveUnitPrice(item);
      const tot = getItemTotal(item);
      return `<tr>
        <td>${escapeHtml(item.itemNo)}</td>
        <td>${escapeHtml(item.originalDesc)}</td>
        <td>${escapeHtml(item.arabicSummary)}</td>
        <td>${escapeHtml(item.unit)}</td>
        <td>${item.qty ?? 0}</td>
        <td>${item.supplyPrice ?? ""}</td>
        <td>${item.installPrice ?? ""}</td>
        <td>${up ?? ""}</td>
        <td>${tot ?? ""}</td>
        <td>${escapeHtml(item.excelSource)}</td>
        <td>${escapeHtml(item.dwgRef)}</td>
      </tr>`;
    }).join("");

    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" dir="rtl">
      <head><meta charset="UTF-8" /></head>
      <body>
        <h3>${escapeHtml(state.tender.projectTitle)}</h3>
        <table border="1">
          <tr style="background:#0f4c81;color:#fff;font-weight:bold;">
            <th>البند</th><th>الوصف الأصلي</th><th>الشرح العربي</th><th>الوحدة</th><th>الكمية</th>
            <th>توريد</th><th>تركيب</th><th>سعر الوحدة (${cur})</th><th>الإجمالي (${cur})</th><th>مرجع Excel</th><th>مرجع DWG</th>
          </tr>
          ${rowsHtml}
          <tr><td colspan="8"><strong>الإجمالي المباشر</strong></td><td colspan="3"><strong>${s.directSubtotal.toFixed(2)} ${cur}</strong></td></tr>
          <tr><td colspan="8"><strong>الإجمالي النهائي</strong></td><td colspan="3"><strong>${s.grandTotal.toFixed(2)} ${cur}</strong></td></tr>
        </table>
      </body></html>
    `;
    downloadBlob("\uFEFF" + html, "HVAC_BOQ_Priced.xls", "application/vnd.ms-excel;charset=utf-8;");
  });

  // Export JSON
  document.getElementById("btn-export-json").addEventListener("click", () => {
    downloadBlob(JSON.stringify(state, null, 2), "HVAC_BOQ_Backup.json", "application/json;charset=utf-8;");
  });

  // Import CSV or JSON
  document.getElementById("btn-import-trigger").addEventListener("click", () => {
    document.getElementById("file-import").click();
  });

  document.getElementById("file-import").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || "");
        if (file.name.toLowerCase().endsWith(".json")) {
          const parsed = JSON.parse(text);
          if (parsed && Array.isArray(parsed.items)) {
            state = {
              items: parsed.items,
              fin: Object.assign({}, DEFAULT_FIN, parsed.fin || {}),
              tender: Object.assign({}, DEFAULT_TENDER, parsed.tender || {})
            };
            saveState();
            bindInputs();
            renderAll();
            alert("تم استيراد نسخة JSON بنجاح.");
          } else {
            alert("ملف JSON غير صالح.");
          }
        } else {
          // CSV import
          const rows = parseCSV(text.replace(/^\uFEFF/, ""));
          if (rows.length < 2) {
            alert("ملف CSV فارغ أو غير صالح.");
            return;
          }
          const imported = [];
          for (let i = 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.length < 5 || !r.some((c) => String(c).trim() !== "")) continue;
            imported.push({
              id: "imp-" + Date.now() + "-" + i,
              itemNo: (r[0] || "").trim(),
              section: (r[1] || "مستورد").trim(),
              sectionTitle: "بنود مستوردة",
              originalDesc: (r[2] || "").trim(),
              arabicSummary: (r[3] || "").trim(),
              specNote: "",
              unit: (r[4] || "عدد").trim(),
              qty: parseNumOrNull(r[5]) ?? 0,
              supplyPrice: parseNumOrNull(r[6]),
              installPrice: parseNumOrNull(r[7]),
              unitPrice: parseNumOrNull(r[8]),
              excelSource: (r[10] || "استيراد CSV").trim(),
              dwgRef: (r[11] || "").trim(),
              reviewFlag: false,
              reviewNote: ""
            });
          }
          if (imported.length > 0) {
            state.items = imported;
            saveState();
            renderAll();
            alert(`تم استيراد ${imported.length} بندًا من ملف CSV بنجاح.`);
          } else {
            alert("لم يتم العثور على بنود صالحة داخل ملف CSV.");
          }
        }
      } catch (err) {
        alert("تعذر قراءة الملف: " + err.message);
      }
      e.target.value = "";
    };
    reader.readAsText(file, "utf-8");
  });

  function parseCSV(str) {
    const result = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inQuotes) {
        if (ch === '"' && str[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ",") { row.push(cell); cell = ""; }
        else if (ch === "\r" && str[i + 1] === "\n") { row.push(cell); result.push(row); row = []; cell = ""; i++; }
        else if (ch === "\n") { row.push(cell); result.push(row); row = []; cell = ""; }
        else cell += ch;
      }
    }
    if (cell !== "" || row.length > 0) { row.push(cell); result.push(row); }
    return result;
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Init
  bindInputs();
  renderAuditView();
  renderAll();
})();
