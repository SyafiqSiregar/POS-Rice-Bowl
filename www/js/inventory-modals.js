// 4 Shared Operational Inventory Modals (Blueprint §5):
// 1. openRestockModal (Kasir & Admin)
// 2. openWasteOpnameModal (Kasir & Admin)
// 3. openIngredientFormModal (Admin Only, with cascade delete)
// 4. openRecipeEditorModal (Admin Only, with real-time availability & HPP preview)

import {
  applyIngredientRestock,
  applyIngredientWasteOrOpname,
  deleteIngredient,
  saveIngredient,
  saveProductRecipe,
} from './db.js';
import {
  calculateRecipeCost,
  defaultPresetsForUnit,
  evaluateMenuAvailability,
  INGREDIENT_CATEGORIES,
  INGREDIENT_UNITS,
  normalizeIngredient,
  normalizeRecipe,
  WASTE_REASONS,
} from './inventory.js';
import { getUser, isAdmin } from './auth.js';
import { clear, el, formatRupiah } from './utils.js';
import { createSelect, openModal, svgIcon, toast } from './ui.js';

// Modal 1: Restok Bahan Baku (Kasir & Admin)
export function openRestockModal(rawIng, { onSaved = null } = {}) {
  const ing = normalizeIngredient(rawIng);
  const presets = ing.presets?.length ? ing.presets : defaultPresetsForUnit(ing.unit);

  const qtyIn = el('input', {
    type: 'number',
    min: '0.1',
    step: 'any',
    class: 'input num',
    value: String(presets[0] || 100),
    'aria-label': `Jumlah restok (${ing.unit})`,
  });

  const presetRow = el(
    'div',
    { class: 'quick-cash-grid' },
    ...presets.map((val) =>
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-secondary btn-sm num',
          onClick: () => {
            qtyIn.value = String(val);
            qtyIn.focus();
          },
        },
        `+${val.toLocaleString('id-ID')} ${ing.unit}`
      )
    )
  );

  const noteIn = el('input', {
    type: 'text',
    class: 'input',
    placeholder: 'Opsional: catatan supplier / batch belanja',
  });

  const errEl = el('div', { class: 'field-error', role: 'alert', hidden: true });
  const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
  const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan Restok');

  const { close } = openModal({
    title: `Restok: ${ing.name}`,
    bodyNodes: [
      el(
        'div',
        { class: 'inv-modal-banner num' },
        el('span', null, 'Stok saat ini'),
        el('strong', null, `${ing.stock.toLocaleString('id-ID')} ${ing.unit}`),
        el('span', { class: 'field-hint' }, `(Min: ${ing.minStock.toLocaleString('id-ID')} ${ing.unit})`)
      ),
      el(
        'div',
        { class: 'field' },
        el('label', { class: 'field-label' }, `Jumlah Tambah (${ing.unit})`),
        qtyIn,
        presetRow
      ),
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Catatan Supplier / Batch (opsional)'), noteIn),
      errEl,
    ],
    footerNodes: [cancelBtn, saveBtn],
  });

  cancelBtn.addEventListener('click', () => close());
  saveBtn.addEventListener('click', async () => {
    errEl.hidden = true;
    const qty = Number(qtyIn.value);
    if (!Number.isFinite(qty) || qty <= 0) {
      errEl.textContent = 'Jumlah restok harus lebih dari 0.';
      errEl.hidden = false;
      return;
    }
    saveBtn.disabled = true;
    try {
      const updated = await applyIngredientRestock(ing.id, qty, noteIn.value, getUser());
      close();
      toast(`Restok ${updated.name} +${qty.toLocaleString('id-ID')} ${updated.unit} berhasil.`, 'success');
      if (onSaved) await onSaved(updated);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      saveBtn.disabled = false;
    }
  });
  setTimeout(() => qtyIn.focus(), 40);
}

// Modal 2: Waste / Opname Fisik (Kasir & Admin)
export function openWasteOpnameModal(rawIng, { onSaved = null } = {}) {
  const ing = normalizeIngredient(rawIng);
  let mode = 'WASTE'; // 'WASTE' | 'OPNAME'

  const valLabel = el('label', { class: 'field-label' }, `Jumlah Terbuang (${ing.unit})`);
  const valIn = el('input', {
    type: 'number',
    min: '0',
    step: 'any',
    class: 'input num',
    placeholder: `Masukkan jumlah (${ing.unit})`,
  });
  const reasonSel = createSelect({
    ariaLabel: 'Alasan waste atau opname',
    options: WASTE_REASONS,
    value: WASTE_REASONS[0],
  });
  const noteIn = el('input', {
    type: 'text',
    class: 'input',
    placeholder: 'Catatan tambahan (opsional)',
  });

  const btnWaste = el('button', { type: 'button', class: 'seg-btn', 'aria-pressed': 'true' }, 'Waste (Terbuang)');
  const btnOpname = el('button', { type: 'button', class: 'seg-btn', 'aria-pressed': 'false' }, 'Opname Fisik');

  function setMode(next) {
    mode = next;
    btnWaste.setAttribute('aria-pressed', String(mode === 'WASTE'));
    btnOpname.setAttribute('aria-pressed', String(mode === 'OPNAME'));
    valLabel.textContent = mode === 'WASTE' ? `Jumlah Terbuang (${ing.unit})` : `Sisa Stok Fisik Aktual (${ing.unit})`;
    valIn.placeholder = mode === 'WASTE' ? `Jumlah berkurang (${ing.unit})` : `Total sisa aktual di dapur (${ing.unit})`;
    if (mode === 'OPNAME') {
      reasonSel.value = 'Selisih Opname Fisik';
      valIn.value = String(ing.stock);
    } else {
      reasonSel.value = WASTE_REASONS[0];
      valIn.value = '';
    }
    valIn.focus();
  }

  btnWaste.addEventListener('click', () => setMode('WASTE'));
  btnOpname.addEventListener('click', () => setMode('OPNAME'));

  const errEl = el('div', { class: 'field-error', role: 'alert', hidden: true });
  const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
  const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan Mutasi');

  const { close } = openModal({
    title: `Waste / Opname: ${ing.name}`,
    bodyNodes: [
      el(
        'div',
        { class: 'inv-modal-banner num' },
        el('span', null, 'Catatan sistem saat ini'),
        el('strong', null, `${ing.stock.toLocaleString('id-ID')} ${ing.unit}`)
      ),
      el('div', { class: 'segmented', role: 'group', 'aria-label': 'Mode penyesuaian' }, btnWaste, btnOpname),
      el('div', { class: 'field' }, valLabel, valIn),
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Alasan'), reasonSel),
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Catatan Tambahan (opsional)'), noteIn),
      errEl,
    ],
    footerNodes: [cancelBtn, saveBtn],
  });

  cancelBtn.addEventListener('click', () => close());
  saveBtn.addEventListener('click', async () => {
    errEl.hidden = true;
    const rawVal = valIn.value.trim();
    if (rawVal === '') {
      errEl.textContent = 'Masukkan angka jumlah terlebih dahulu.';
      errEl.hidden = false;
      return;
    }
    const num = Number(rawVal);
    if (!Number.isFinite(num) || (mode === 'WASTE' && num <= 0) || (mode === 'OPNAME' && num < 0)) {
      errEl.textContent = mode === 'WASTE' ? 'Jumlah terbuang harus lebih dari 0.' : 'Stok fisik tidak boleh negatif.';
      errEl.hidden = false;
      return;
    }
    saveBtn.disabled = true;
    try {
      const updated = await applyIngredientWasteOrOpname(
        ing.id,
        { mode, value: num, reason: reasonSel.value, extraNote: noteIn.value },
        getUser()
      );
      close();
      toast(`Mutasi ${updated.name} dicatat (sisa ${updated.stock.toLocaleString('id-ID')} ${updated.unit}).`, 'success');
      if (onSaved) await onSaved(updated);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      saveBtn.disabled = false;
    }
  });
  setTimeout(() => valIn.focus(), 40);
}

// Modal 3: Master Bahan Baku — Tambah & Edit + Cascade Delete (Admin Only)
export function openIngredientFormModal(existingRaw, { onSaved = null } = {}) {
  if (!isAdmin()) {
    toast('Hanya Admin yang dapat mengubah master bahan baku.', 'error');
    return;
  }
  const existing = existingRaw ? normalizeIngredient(existingRaw) : null;

  const nameIn = el('input', {
    type: 'text',
    class: 'input',
    value: existing?.name || '',
    placeholder: 'Contoh: Beras Pandan Wangi / Ayam Fillet / Paper Bowl',
  });
  const catSel = createSelect({
    ariaLabel: 'Kategori bahan baku',
    options: INGREDIENT_CATEGORIES,
    value: existing?.category || INGREDIENT_CATEGORIES[0],
  });
  const unitSel = createSelect({
    ariaLabel: 'Satuan bahan baku',
    options: INGREDIENT_UNITS.map((u) => ({
      value: u,
      label: u === 'g' ? 'g (Gram)' : u === 'ml' ? 'ml (Mililiter)' : 'pcs (Pcs / Buah)',
    })),
    value: existing?.unit || 'g',
  });
  const stockIn = el('input', {
    type: 'number',
    min: '0',
    step: 'any',
    class: 'input num',
    value: existing ? String(existing.stock) : '0',
    disabled: Boolean(existing),
  });
  const minIn = el('input', {
    type: 'number',
    min: '0',
    step: 'any',
    class: 'input num',
    value: existing ? String(existing.minStock) : '500',
  });
  const costIn = el('input', {
    type: 'number',
    min: '0',
    step: '1',
    class: 'input num',
    value: existing ? String(existing.unitCost || 0) : '0',
    placeholder: 'Opsional (Rp per satuan)',
  });
  const presetsIn = el('input', {
    type: 'text',
    class: 'input num',
    value: (existing?.presets || defaultPresetsForUnit(unitSel.value)).join(', '),
    placeholder: 'Contoh: 250, 500, 1000',
  });

  if (!existing) {
    unitSel.addEventListener('change', () => {
      presetsIn.value = defaultPresetsForUnit(unitSel.value).join(', ');
      if (unitSel.value === 'pcs') minIn.value = '20';
      else if (unitSel.value === 'ml') minIn.value = '500';
      else minIn.value = '500';
    });
  }

  const errEl = el('div', { class: 'field-error', role: 'alert', hidden: true });
  const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
  const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, existing ? 'Simpan Perubahan' : 'Simpan Bahan');
  const deleteBtn = existing
    ? el('button', { type: 'button', class: 'btn btn-danger-soft' }, svgIcon('trash', 'icon-sm'), 'Hapus Bahan')
    : null;

  const { close } = openModal({
    title: existing ? `Edit Master Bahan: ${existing.name}` : 'Tambah Bahan Baku Baru',
    bodyNodes: [
      el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Nama Bahan Baku'), nameIn),
      el(
        'div',
        { class: 'form-grid-2' },
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Kategori'), catSel),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Satuan (g / ml / pcs)'), unitSel)
      ),
      el(
        'div',
        { class: 'form-grid-2' },
        el(
          'div',
          { class: 'field' },
          el('label', { class: 'field-label' }, existing ? 'Stok Saat Ini (ubah via Restok/Opname)' : 'Stok Awal'),
          stockIn
        ),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Batas Minimum (Menipis)'), minIn)
      ),
      el(
        'div',
        { class: 'form-grid-2' },
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Preset Tombol Restok (pisahkan koma)'), presetsIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Modal per Satuan (Rp, opsional)'), costIn)
      ),
      errEl,
    ],
    footerNodes: [deleteBtn, cancelBtn, saveBtn].filter(Boolean),
  });

  cancelBtn.addEventListener('click', () => close());

  if (deleteBtn && existing) {
    deleteBtn.addEventListener('click', () => {
      close();
      const yesBtn = el('button', { type: 'button', class: 'btn btn-danger' }, 'Ya, Hapus Bahan');
      const noBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
      const confirmModal = openModal({
        title: `Hapus "${existing.name}"?`,
        bodyNodes: [
          el(
            'p',
            null,
            `Bahan "${existing.name}" akan dihapus dari master dan otomatis dibersihkan dari seluruh resep menu yang memakainya (riwayat log tetap aman).`
          ),
        ],
        footerNodes: [noBtn, yesBtn],
      });
      noBtn.addEventListener('click', () => confirmModal.close());
      yesBtn.addEventListener('click', async () => {
        yesBtn.disabled = true;
        try {
          await deleteIngredient(existing.id, getUser());
          confirmModal.close();
          toast(`Bahan "${existing.name}" dihapus & resep dibersihkan.`, 'success');
          if (onSaved) await onSaved(null);
        } catch (err) {
          toast(err.message, 'error');
          yesBtn.disabled = false;
        }
      });
    });
  }

  saveBtn.addEventListener('click', async () => {
    errEl.hidden = true;
    const parsedPresets = presetsIn.value
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    saveBtn.disabled = true;
    try {
      const saved = await saveIngredient(
        {
          id: existing?.id,
          name: nameIn.value,
          category: catSel.value,
          unit: unitSel.value,
          stock: existing ? existing.stock : stockIn.value,
          minStock: minIn.value,
          unitCost: costIn.value,
          presets: parsedPresets.length ? parsedPresets : defaultPresetsForUnit(unitSel.value),
        },
        getUser()
      );
      close();
      toast(existing ? 'Master bahan diperbarui.' : 'Bahan baku baru ditambahkan.', 'success');
      if (onSaved) await onSaved(saved);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      saveBtn.disabled = false;
    }
  });
  setTimeout(() => nameIn.focus(), 40);
}

// Modal 4: Editor Resep / BOM (Admin Only, dengan Live Availability & HPP Preview)
export function openRecipeEditorModal(product, ingredients = [], { onSaved = null } = {}) {
  if (!isAdmin()) {
    toast('Hanya Admin yang dapat mengubah resep menu.', 'error');
    return;
  }
  const activeIngs = ingredients.filter((i) => i && i.active !== false).map(normalizeIngredient);
  const ingMap = new Map(activeIngs.map((i) => [i.id, i]));
  let rows = normalizeRecipe(product?.recipe).map((r) => ({ ...r }));

  const rowsWrap = el('div', { class: 'bom-rows-wrap' });
  const previewBar = el('div', { class: 'bom-preview-bar' });
  const errEl = el('div', { class: 'field-error', role: 'alert', hidden: true });

  function renderPreview() {
    clear(previewBar);
    const draft = normalizeRecipe(rows);
    if (!draft.length) {
      previewBar.className = 'bom-preview-bar is-untracked';
      previewBar.append(
        svgIcon('box', 'icon-sm'),
        el('span', null, 'Belum ada takaran bahan, menu bebas dijual tanpa pemotongan stok.')
      );
      return;
    }

    const avail = evaluateMenuAvailability({ recipe: draft }, activeIngs);
    const estHpp = calculateRecipeCost(draft, activeIngs);
    const toneClass = avail.status === 'out' ? 'is-out' : avail.status === 'low' ? 'is-low' : 'is-ok';
    previewBar.className = `bom-preview-bar ${toneClass}`;

    const limitText = avail.limitingIngredient
      ? ` · Pembatas: ${avail.limitingIngredient.name} (${avail.limitingIngredient.available.toLocaleString('id-ID')} ${avail.limitingIngredient.unit})`
      : '';
    const hppText = estHpp > 0 ? ` · Est. HPP ${formatRupiah(estHpp)}` : '';

    previewBar.append(
      svgIcon(avail.status === 'out' ? 'alert' : 'check', 'icon-sm'),
      el(
        'span',
        { class: 'num' },
        avail.status === 'out'
          ? `Terkunci (0 porsi)${limitText}${hppText}`
          : `Estimasi siap jual: ~${avail.maxPortions} porsi${limitText}${hppText}`
      )
    );
  }

  function renderRows() {
    clear(rowsWrap);
    if (!activeIngs.length) {
      rowsWrap.appendChild(
        el('p', { class: 'field-hint' }, 'Belum ada master bahan baku. Tambahkan bahan di tab Monitor Stok terlebih dahulu.')
      );
      renderPreview();
      return;
    }
    if (!rows.length) {
      rowsWrap.appendChild(
        el('p', { class: 'field-hint' }, 'Belum ada baris bahan. Klik "+ Tambah Baris Bahan" untuk menyusun resep (takaran batas atas per porsi).')
      );
      renderPreview();
      return;
    }

    rows.forEach((row, idx) => {
      const selIng = ingMap.get(row.ingredientId);
      const sel = createSelect({
        ariaLabel: 'Pilih bahan baku',
        searchable: activeIngs.length >= 4,
        options: [
          { value: '', label: 'Pilih bahan baku...' },
          ...activeIngs.map((ing) => ({ value: ing.id, label: `${ing.name} (${ing.unit})` })),
        ],
        value: row.ingredientId || '',
        onChange: (val) => {
          row.ingredientId = val;
          renderRows();
        },
      });

      const qtyIn = el('input', {
        type: 'number',
        min: '0',
        step: 'any',
        class: 'input num bom-qty-in',
        value: row.qty > 0 ? String(row.qty) : '',
        placeholder: selIng ? selIng.unit : 'Qty',
        'aria-label': 'Takaran per porsi',
        onInput: (e) => {
          row.qty = Number(e.target.value) || 0;
          renderPreview();
        },
      });

      const unitBadge = el('span', { class: 'bom-unit-lbl' }, selIng?.unit || '-');
      const rmBtn = el(
        'button',
        {
          type: 'button',
          class: 'btn btn-danger-soft btn-icon btn-sm',
          'aria-label': 'Hapus baris bahan',
          onClick: () => {
            rows.splice(idx, 1);
            renderRows();
          },
        },
        svgIcon('trash', 'icon-sm')
      );

      rowsWrap.appendChild(el('div', { class: 'bom-row' }, sel, qtyIn, unitBadge, rmBtn));
    });

    renderPreview();
  }

  const addRowBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-secondary btn-sm',
      disabled: !activeIngs.length,
      onClick: () => {
        const usedIds = new Set(rows.map((r) => r.ingredientId));
        const nextIng = activeIngs.find((i) => !usedIds.has(i.id)) || activeIngs[0];
        rows.push({ ingredientId: nextIng?.id || '', qty: 0 });
        renderRows();
      },
    },
    svgIcon('plus', 'icon-sm'),
    'Tambah Baris Bahan'
  );

  renderRows();

  const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
  const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan Resep');

  const { close } = openModal({
    title: `Editor Resep (BOM): ${product.name}`,
    bodyNodes: [
      el(
        'p',
        { class: 'field-hint' },
        'Gunakan takaran batas atas (upper-bound) per 1 porsi agar stok tidak pernah over-sell. Bahan ganda otomatis digabung.'
      ),
      rowsWrap,
      el('div', null, addRowBtn),
      previewBar,
      errEl,
    ],
    footerNodes: [cancelBtn, saveBtn],
  });

  cancelBtn.addEventListener('click', () => close());
  saveBtn.addEventListener('click', async () => {
    errEl.hidden = true;
    saveBtn.disabled = true;
    try {
      const clean = normalizeRecipe(rows);
      const updated = await saveProductRecipe(product.id, clean, getUser());
      close();
      toast(`Resep "${updated.name}" disimpan (${clean.length} bahan).`, 'success');
      if (onSaved) await onSaved(updated);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      saveBtn.disabled = false;
    }
  });
}
