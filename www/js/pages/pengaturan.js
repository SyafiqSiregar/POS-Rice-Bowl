// Halaman Pengaturan: Printer Thermal BT, Info Toko (Admin), Kelola Akun & Password (Admin), Backup/Restore JSON (Admin).

import {
  createUserAccount,
  exportBackup,
  getAll,
  getMeta,
  importBackup,
  saveStoreSettings,
  toggleUserActive,
  updateUserPassword,
} from '../db.js';
import { getUser, isAdmin } from '../auth.js';
import {
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  getPrinterStatus,
  isBluetoothSupported,
  printTestPage,
} from '../printer.js';
import { clear, el } from '../utils.js';
import { createPasswordField, openModal, svgIcon, toast } from '../ui.js';

export function mountPengaturan(host, { onStoreUpdated = null } = {}) {
  const admin = isAdmin();
  let storeInfo = { name: 'UMAMI Rice Bowl', address: 'Jl. Utama No. 1', phone: '', ppnActive: true, stockEnabled: false, logo: '' };
  let users = [];

  const page = el('section', { class: 'page-scroll', 'aria-label': 'Pengaturan aplikasi' });
  clear(host);
  host.appendChild(page);

  function render() {
    clear(page);
    if (admin) {
      page.appendChild(
        el(
          'div',
          { class: 'settings-grid' },
          el('div', { class: 'settings-col' }, buildStoreSection(), buildPrinterSection()),
          el('div', { class: 'settings-col' }, buildUsersSection(), buildBackupSection())
        )
      );
    } else {
      page.appendChild(
        el(
          'div',
          { class: 'settings-grid' },
          el('div', { class: 'settings-col' }, buildPrinterSection()),
          el(
            'div',
            { class: 'settings-col' },
            el(
              'div',
              { class: 'report-card' },
              el('div', { class: 'row-inline' }, svgIcon('lock', 'icon-sm'), el('strong', null, 'Pengaturan Lanjutan Khusus Admin')),
              el('p', { class: 'field-hint' }, 'Info toko, manajemen akun petugas/password, dan backup database hanya dapat diakses oleh akun Admin.')
            )
          )
        )
      );
    }
  }

  function buildPrinterSection() {
    const status = getPrinterStatus();
    let paperSize = localStorage.getItem('pos_paper_size') === '80' ? '80' : '58';

    const sizeBtns = ['58', '80'].map((sz) =>
      el(
        'button',
        {
          type: 'button',
          class: 'seg-btn num',
          'aria-pressed': String(sz === paperSize),
          dataset: { size: sz },
          onClick: () => {
            paperSize = sz;
            localStorage.setItem('pos_paper_size', sz);
            for (const b of sizeBtns) b.setAttribute('aria-pressed', String(b.dataset.size === sz));
            toast(`Ukuran kertas default diatur ke ${sz}mm.`, 'success');
          },
        },
        `${sz}mm`
      )
    );

    const connectBtn = el(
      'button',
      {
        type: 'button',
        class: status.connected ? 'btn btn-danger-soft btn-sm' : 'btn btn-primary btn-sm',
        onClick: async () => {
          if (status.connected) {
            disconnectBluetoothPrinter();
            toast('Printer Bluetooth diputus.', 'info');
            render();
            return;
          }
          connectBtn.disabled = true;
          try {
            const dev = await connectBluetoothPrinter();
            toast(`Terhubung ke ${dev.name}.`, 'success');
            render();
          } catch (err) {
            toast(err.message, 'error');
            connectBtn.disabled = false;
          }
        },
      },
      svgIcon('bluetooth', 'icon-sm'),
      status.connected ? 'Putuskan' : 'Hubungkan Printer BT'
    );

    const testBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onClick: async () => {
          testBtn.disabled = true;
          try {
            await printTestPage(storeInfo, paperSize);
            toast('Struk percobaan dikirim ke printer.', 'success');
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            testBtn.disabled = false;
          }
        },
      },
      svgIcon('printer', 'icon-sm'),
      'Tes Cetak'
    );

    return el(
      'div',
      { class: 'report-card' },
      el(
        'div',
        { class: 'report-card-head' },
        el('h3', null, 'Printer Thermal Bluetooth (ESC/POS)'),
        el('span', { class: `badge ${status.connected ? 'badge-success' : 'badge-muted'}` }, status.connected ? `Terhubung: ${status.name}` : 'Belum terhubung')
      ),
      el(
        'p',
        { class: 'field-hint' },
        isBluetoothSupported()
          ? 'Mendukung printer thermal Bluetooth BLE (58mm/80mm) seperti Xprinter, Eppos, Panda, RPP02. Jika tidak terdeteksi, gunakan Cetak Sistem di modal struk.'
          : 'Browser ini tidak mendukung Web Bluetooth. Gunakan Android/Chrome atau tombol Cetak Sistem.'
      ),
      el(
        'div',
        { class: 'settings-row' },
        el('span', { class: 'field-label' }, 'Ukuran Kertas Default'),
        el('div', { class: 'segmented receipt-size-switch' }, ...sizeBtns)
      ),
      el('div', { class: 'data-row-actions' }, connectBtn, testBtn)
    );
  }

  function buildStoreSection() {
    const addrIn = el('input', { type: 'text', class: 'input', value: storeInfo.address || '' });
    const phoneIn = el('input', { type: 'tel', class: 'input num', value: storeInfo.phone || '', placeholder: '0812-xxxx-xxxx' });

    let ppnOn = storeInfo.ppnActive !== false;
    let stockOn = Boolean(storeInfo.stockEnabled);
    const ppnSw = el('button', {
      type: 'button',
      class: 'switch',
      role: 'switch',
      'aria-checked': String(ppnOn),
      'aria-label': 'PPN 11% aktif secara default',
      onClick: () => {
        ppnOn = !ppnOn;
        ppnSw.setAttribute('aria-checked', String(ppnOn));
      },
    });
    const stockSw = el('button', {
      type: 'button',
      class: 'switch',
      role: 'switch',
      'aria-checked': String(stockOn),
      'aria-label': 'Aktifkan manajemen stok mode toko',
      onClick: () => {
        stockOn = !stockOn;
        stockSw.setAttribute('aria-checked', String(stockOn));
      },
    });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary btn-sm' }, 'Simpan Info Toko');

    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      try {
        storeInfo = await saveStoreSettings(
          { address: addrIn.value, phone: phoneIn.value, ppnActive: ppnOn, stockEnabled: stockOn },
          getUser()
        );
        toast('Informasi toko diperbarui.', 'success');
        if (onStoreUpdated) onStoreUpdated(storeInfo);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    return el(
      'div',
      { class: 'report-card' },
      el('div', { class: 'report-card-head' }, el('h3', null, 'Informasi Toko & Mode Operasional')),
      el(
        'div',
        { class: 'form-grid-2' },
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Alamat'), addrIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'No. Telepon'), phoneIn)
      ),
      el('div', { class: 'settings-row' }, el('span', { class: 'field-label' }, 'Aktifkan PPN 11% default di Kasir'), ppnSw),
      el(
        'div',
        { class: 'settings-row' },
        el(
          'div',
          null,
          el('span', { class: 'field-label' }, 'Aktifkan Manajemen Stok (Mode Toko)'),
          el('div', { class: 'field-hint' }, 'Matikan untuk Mode Resto agar menu olahan bebas transaksi tanpa hitung angka stok.')
        ),
        stockSw
      ),
      el('div', { class: 'data-row-actions' }, saveBtn)
    );
  }

  function buildUsersSection() {
    const addUserBtn = el(
      'button',
      { type: 'button', class: 'btn btn-primary btn-sm', onClick: openAddUserModal },
      svgIcon('plus', 'icon-sm'),
      'Tambah Akun'
    );

    const rows = users.map((u) => {
      const isSelf = u.id === getUser()?.id;
      const active = u.active !== false;
      return el(
        'div',
        { class: 'data-row' },
        el(
          'div',
          { class: 'data-row-main' },
          el(
            'div',
            { class: 'data-row-title' },
            u.name,
            el('span', { class: `badge ${u.role === 'admin' ? 'badge-primary' : 'badge-muted'}` }, u.role),
            !active ? el('span', { class: 'badge badge-danger' }, 'Nonaktif') : null
          ),
          el('div', { class: 'data-row-sub' }, `@${u.username}${isSelf ? ' · Sedang login' : ''}`)
        ),
        el(
          'div',
          { class: 'data-row-actions' },
          el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => openResetPasswordModal(u) }, svgIcon('lock', 'icon-sm'), 'Ubah Password'),
          !isSelf
            ? el(
                'button',
                {
                  type: 'button',
                  class: active ? 'btn btn-danger-soft btn-sm' : 'btn btn-secondary btn-sm',
                  onClick: async () => {
                    try {
                      await toggleUserActive(u.id, getUser());
                      await load();
                      toast(`Status akun ${u.name} diperbarui.`, 'success');
                    } catch (err) {
                      toast(err.message, 'error');
                    }
                  },
                },
                active ? 'Nonaktifkan' : 'Aktifkan'
              )
            : null
        )
      );
    });

    return el(
      'div',
      { class: 'report-card' },
      el('div', { class: 'report-card-head' }, el('h3', null, 'Akun Petugas & Password'), addUserBtn),
      el('p', { class: 'field-hint' }, 'Disarankan segera ubah password awal (admin / 123456, kasir / 111111) sebelum dipakai operasional harian.'),
      el('div', { class: 'list-surface' }, ...rows)
    );
  }

  function buildBackupSection() {
    const exportBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        onClick: async () => {
          try {
            const payload = await exportBackup(getUser());
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            a.href = url;
            a.download = `backup-sumber-rezeki-${stamp}.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            toast('File backup JSON berhasil diunduh.', 'success');
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      },
      svgIcon('download', 'icon-sm'),
      'Unduh Backup (.json)'
    );

    const fileIn = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    fileIn.addEventListener('change', async () => {
      const file = fileIn.files?.[0];
      fileIn.value = '';
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        confirmRestore(parsed);
      } catch {
        toast('File backup bukan JSON yang valid.', 'error');
      }
    });

    const importBtn = el(
      'button',
      { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => fileIn.click() },
      svgIcon('upload', 'icon-sm'),
      'Pulihkan Backup'
    );

    return el(
      'div',
      { class: 'report-card' },
      el('div', { class: 'report-card-head' }, el('h3', null, 'Backup & Restore Data Lokal')),
      el('p', { class: 'field-hint' }, 'Simpan salinan rutin seluruh produk, transaksi, shift, pengeluaran, dan audit log sebelum ganti HP atau reset perangkat.'),
      el('div', { class: 'data-row-actions' }, exportBtn, importBtn, fileIn)
    );
  }

  function generateTempPassword(len = 8) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => chars[b % chars.length]).join('');
  }

  function buildPasswordTools(passWrap, passIn, confirmIn) {
    const revealPass = () => {
      const toggle = passWrap.querySelector('.input-toggle-btn');
      if (passIn.type === 'password' && toggle) toggle.click();
    };
    const genBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onClick: () => {
          const pw = generateTempPassword();
          passIn.value = pw;
          confirmIn.value = pw;
          revealPass();
          toast('Password acak dibuat. Salin sebelum menyimpan.', 'info');
        },
      },
      svgIcon('lock', 'icon-sm'),
      'Buat Acak'
    );
    const copyBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onClick: async () => {
          if (!passIn.value) {
            toast('Isi atau buat password terlebih dahulu.', 'error');
            return;
          }
          try {
            await navigator.clipboard.writeText(passIn.value);
            toast('Password disalin ke clipboard.', 'success');
          } catch {
            revealPass();
            passIn.select();
            toast('Tidak dapat menyalin otomatis. Salin manual.', 'info');
          }
        },
      },
      svgIcon('copy', 'icon-sm'),
      'Salin'
    );
    return el('div', { class: 'data-row-actions' }, genBtn, copyBtn);
  }

  function openAddUserModal() {
    const nameIn = el('input', { type: 'text', class: 'input', placeholder: 'Contoh: Budi Santoso' });
    const unameIn = el('input', { type: 'text', class: 'input', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Contoh: budi' });
    const roleSel = el(
      'select',
      { class: 'select' },
      el('option', { value: 'kasir' }, 'Kasir'),
      el('option', { value: 'admin' }, 'Admin / Pemilik')
    );
    const { wrap: passWrap, input: passIn } = createPasswordField({
      placeholder: 'Minimal 6 karakter',
      autocomplete: 'new-password',
    });
    const { wrap: confirmWrap, input: confirmIn } = createPasswordField({
      placeholder: 'Ulangi password',
      autocomplete: 'new-password',
    });
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Buat Akun');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title: 'Tambah Akun Baru',
      bodyNodes: [
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Nama Lengkap'), nameIn),
        el(
          'div',
          { class: 'form-grid-2' },
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Username'), unameIn),
          el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Role'), roleSel)
        ),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Password (minimal 6 karakter)'), passWrap),
        buildPasswordTools(passWrap, passIn, confirmIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Konfirmasi Password'), confirmWrap),
        errText,
      ],
      footerNodes: [cancelBtn, saveBtn],
    });
    cancelBtn.addEventListener('click', () => close());
    saveBtn.addEventListener('click', async () => {
      errText.hidden = true;
      if (passIn.value !== confirmIn.value) {
        errText.textContent = 'Konfirmasi password tidak cocok.';
        errText.hidden = false;
        return;
      }
      saveBtn.disabled = true;
      try {
        await createUserAccount({ username: unameIn.value, name: nameIn.value, role: roleSel.value, password: passIn.value }, getUser());
        close();
        await load();
        toast('Akun baru berhasil dibuat.', 'success');
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
        saveBtn.disabled = false;
      }
    });
    setTimeout(() => nameIn.focus(), 40);
  }

  function openResetPasswordModal(user) {
    const { wrap: passWrap, input: passIn } = createPasswordField({
      placeholder: 'Password baru (minimal 6 karakter)',
      autocomplete: 'new-password',
    });
    const { wrap: confirmWrap, input: confirmIn } = createPasswordField({
      placeholder: 'Ulangi password baru',
      autocomplete: 'new-password',
    });
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan Password');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title: `Ubah Password: ${user.name}`,
      bodyNodes: [
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Password Baru'), passWrap),
        buildPasswordTools(passWrap, passIn, confirmIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Konfirmasi Password Baru'), confirmWrap),
        errText,
      ],
      footerNodes: [cancelBtn, saveBtn],
    });
    cancelBtn.addEventListener('click', () => close());
    saveBtn.addEventListener('click', async () => {
      errText.hidden = true;
      if (passIn.value !== confirmIn.value) {
        errText.textContent = 'Konfirmasi password tidak cocok.';
        errText.hidden = false;
        return;
      }
      saveBtn.disabled = true;
      try {
        await updateUserPassword(user.id, passIn.value, getUser());
        close();
        toast(`Password untuk ${user.name} berhasil diubah.`, 'success');
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
        saveBtn.disabled = false;
      }
    });
    setTimeout(() => passIn.focus(), 40);
  }

  function confirmRestore(payload) {
    const yesBtn = el('button', { type: 'button', class: 'btn btn-danger' }, 'Ya, Timpa & Pulihkan');
    const noBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
    const { close } = openModal({
      title: 'Pulihkan Database dari Backup?',
      bodyNodes: [
        el(
          'p',
          null,
          `Seluruh data lokal saat ini akan diganti dengan isi backup tanggal ${payload.exportedAt || '-'} (${payload.data?.products?.length || 0} produk, ${payload.data?.transactions?.length || 0} transaksi).`
        ),
      ],
      footerNodes: [noBtn, yesBtn],
    });
    noBtn.addEventListener('click', () => close());
    yesBtn.addEventListener('click', async () => {
      yesBtn.disabled = true;
      try {
        await importBackup(payload, getUser());
        close();
        await load();
        toast('Backup berhasil dipulihkan.', 'success');
      } catch (err) {
        toast(err.message, 'error');
        yesBtn.disabled = false;
      }
    });
  }

  async function load() {
    const meta = await getMeta('store');
    if (meta?.name) storeInfo = meta;
    if (admin) users = await getAll('users');
    render();
  }
  load();
  return {};
}
