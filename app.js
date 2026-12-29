// GANTI DENGAN URL WEB APP (/exec) DARI DEPLOYMENT CODE.GS ANDA
const API_URL = 'https://script.google.com/macros/s/AKfycbzBbVGYfQ1I60kBECCQX-CnIboXF_2A9ypDqUOpHRKGjroI42GZGOJIwg8NQz7UZum6-w/exec';

// Helper API Fetch ke Google Apps Script (menggunakan text/plain agar bebas CORS preflight)
async function callApi(action, payload = {}) {
  if (!API_URL || API_URL.includes('PASTE_URL')) {
    throw new Error('API_URL di app.js belum diisi dengan URL Web App Google Apps Script!');
  }
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, payload }),
    redirect: 'follow'
  });
  if (!response.ok) {
    throw new Error('HTTP Error ' + response.status);
  }
  return await response.json();
}

// Lazy Loading Library Helper
const LibraryLoader = {
  loaded: {},
  load(name, url) {
    if (this.loaded[name]) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.onload = () => { this.loaded[name] = true; resolve(); };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  },
  async loadMultiple(libs) {
    await Promise.all(libs.map(lib => this.load(lib.name, lib.url)));
  }
};

function appState() {
  return {
    librariesLoaded: { xlsx: false, pdf: false, barcode: false, scanner: false },
    currentOperator: '',
    tempOperator: '',
    showChangeOperatorConfirm: false,
    dbConnected: false,
    dbInitialized: false,
    dbStatusMessage: 'Sedang memeriksa koneksi ke API Google Sheets...',
    activeTab: 'so',
    uploadSubTab: 'stok_sistem',
    toasts: [],
    masterItems: [],
    searchQuery: '',
    searchResults: [],
    selectedItem: null,

    // Mode S/O & Blind Count
    hideSystemStock: false,
    autoScanMode: false,

    // In-Page Camera Scanner State
    showCameraModal: false,
    cameraStatus: 'Menginisialisasi kamera...',
    html5QrCodeInstance: null,

    // Bluetooth Scanner State
    bluetoothScanMode: false,
    btBuffer: '',
    btBufferTimer: null,
    btLastKeyTime: 0,
    btMinLength: 3,
    btInputTimeout: 80,
    btScanHistory: [],

    // Form S/O & Numpad
    soForm: { stok_fisik: '', lokasi: '' },
    showNumpad: false,
    numpadExpr: '',
    submitting: false,

    // Laporan SO & Barang
    filter: { startDate: '', endDate: '', user: '', search: '', selisih: '' },
    filterUsersList: [],
    laporanData: [],
    selectedLaporanRows: [],
    sortLaporan: { col: 'timestamp', dir: 'desc' },
    filterBarang: { search: '', kategori: '', statusSo: '', startDate: '', endDate: '' },

    // Upload & Produk Manual
    uploadPreview: [],
    uploading: false,
    masterUploadPreview: [],
    masterUploading: false,
    newProduct: { sku: '', nama: '', kategori: '', satuan: '', lokasi: '', nama_label: '' },
    savingProduct: false,

    // Cetak Thermal & Massal (A4/F4)
    showThermalModal: false,
    showThermalPreviewCard: false,
    thermalSearch: '',
    thermalSelectedItems: [],
    thermalPrintQty: {},
    thermalSettings: { codeType: 'barcode', showSoResult: true, showLokasi: true, showDate: true },
    showBulkPrintModal: false,
    bulkPrintSearch: '',
    bulkFilterRak: '',
    bulkFilterStok: '',
    bulkSort: { col: 'nama', dir: 'asc' },
    bulkSelectedItems: [],
    bulkPrintQty: {},
    a4GridLayout: '2x7',
    labelSettings: {
      barcodeType: 'barcode', barcodeWidth: 1.8, barcodeHeight: 45, qrSize: 80,
      nameFontSize: 13, skuFontSize: 10, soQtyFontSize: 14, showLastSo: true, cleanName: true
    },

    init() {
      this.searchTimeout = null;
      this._btKeydownHandler = null;

      const savedOperator = localStorage.getItem('so_current_operator');
      if (savedOperator) this.currentOperator = savedOperator;

      // Restore status Blind Count
      this.hideSystemStock = localStorage.getItem('so_hide_system_stock') === 'true';

      const savedSettings = localStorage.getItem('so_label_settings');
      if (savedSettings) {
        try { this.labelSettings = Object.assign({}, this.labelSettings, JSON.parse(savedSettings)); } catch (e) {}
      }

      setTimeout(() => this.fetchMasterData(false, true), 200);
      this.checkDbConnection();
    },

    // ================= BLIND COUNT (SEMBUNYIKAN STOK SISTEM) =================
    toggleHideSystemStock() {
      this.hideSystemStock = !this.hideSystemStock;
      localStorage.setItem('so_hide_system_stock', this.hideSystemStock.toString());
      this.addToast(
        this.hideSystemStock ? 'Mode Blind Count aktif: Stok sistem disembunyikan.' : 'Stok sistem ditampilkan kembali.',
        this.hideSystemStock ? 'warning' : 'success'
      );
    },

    async ensureBarcodeLibraries() {
      if (!this.librariesLoaded.barcode) {
        this.addToast('Memuat library barcode...', 'warning');
        await LibraryLoader.loadMultiple([
          { name: 'jsbarcode', url: 'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/JsBarcode.all.min.js' },
          { name: 'qrcode', url: 'https://cdn.jsdelivr.net/npm/qrcode@1.4.4/build/qrcode.min.js' }
        ]);
        this.librariesLoaded.barcode = true;
      }
    },

    addToast(message, type = 'success') {
      this.toasts.push({ id: Date.now() + Math.random(), message, type });
    },
    removeToast(id) {
      this.toasts = this.toasts.filter(t => t.id !== id);
    },

    // ================= OPERATOR MANAGEMENT =================
    setOperator() {
      if (!this.tempOperator) return;
      this.currentOperator = this.tempOperator;
      localStorage.setItem('so_current_operator', this.currentOperator);
      this.addToast('Selamat datang, ' + this.currentOperator + '!', 'success');
    },
    changeOperator() { this.showChangeOperatorConfirm = true; },
    confirmChangeOperator() {
      this.showChangeOperatorConfirm = false;
      this.autoScanMode = false;
      this.bluetoothScanMode = false;
      this.stopBluetoothListener();
      this.stopScanner();
      this.currentOperator = '';
      this.tempOperator = '';
      localStorage.removeItem('so_current_operator');
      this.addToast('Silakan pilih operator baru', 'warning');
    },
    cancelChangeOperator() { this.showChangeOperatorConfirm = false; },

    // ================= KONEKSI DATABASE & SETUP =================
    async checkDbConnection() {
      this.dbConnected = false;
      this.dbStatusMessage = 'Menghubungkan ke API Google Sheets...';
      try {
        const res = await callApi('checkDatabaseConnection');
        if (res && res.ok) {
          this.dbConnected = true;
          this.dbInitialized = res.initialized;
          this.dbStatusMessage = res.message + (!res.initialized ? ' (⚠️ Database belum di-setup. Klik tombol Setup di bawah)' : '');
        } else {
          this.dbStatusMessage = res ? res.message : 'Error tidak diketahui.';
        }
      } catch (err) {
        this.dbStatusMessage = 'Gagal terhubung ke API: ' + err.message;
      }
    },

    async runInitialSetup() {
      this.dbStatusMessage = 'Sedang menyiapkan tabel database...';
      try {
        const res = await callApi('setupDatabase');
        if (res && res.ok) {
          this.addToast(res.message, 'success');
          await this.checkDbConnection();
          await this.fetchMasterData(true, true);
        } else {
          this.addToast(res ? res.message : 'Gagal memproses setup.', 'danger');
        }
      } catch (err) {
        this.addToast('Error Setup: ' + err.message, 'danger');
      }
    },

    // ================= NAVIGASI & MASTER DATA =================
    switchTab(tab) {
      this.activeTab = tab;
      this.stopScanner();
      if (tab === 'laporan') {
        this.fetchLaporan();
        this.fetchFilterUsers();
      } else if (tab === 'laporan_barang') {
        this.fetchMasterData(true, true);
      }
    },

    async fetchMasterData(force = false, silent = true) {
      const now = Date.now();
      if (!force) {
        const cached = sessionStorage.getItem('so_master_cache');
        const cacheTime = sessionStorage.getItem('so_master_cache_time');
        if (cached && cacheTime && (now - parseInt(cacheTime, 10)) < 300000) {
          this.masterItems = JSON.parse(cached);
          return;
        }
      } else {
        sessionStorage.removeItem('so_master_cache');
        sessionStorage.removeItem('so_master_cache_time');
        if (!silent) this.addToast('Menyinkronkan data terbaru...', 'warning');
      }

      try {
        const response = await callApi('getMasterData');
        if (response && response.ok) {
          this.masterItems = response.data;
          sessionStorage.setItem('so_master_cache', JSON.stringify(response.data));
          sessionStorage.setItem('so_master_cache_time', Date.now().toString());
          if (force && !silent) this.addToast('Data berhasil disinkronkan!', 'success');
        } else {
          this.addToast('Gagal memuat master data: ' + (response ? response.message : ''), 'danger');
        }
      } catch (err) {
        this.addToast('Gagal memuat data: ' + err.message, 'danger');
      }
    },

    handleSearch() {
      clearTimeout(this.searchTimeout);
      this.searchTimeout = setTimeout(() => {
        const q = this.searchQuery.trim().toLowerCase();
        if (q.length < 2) { this.searchResults = []; return; }
        this.searchResults = this.masterItems.filter(item =>
          item.nama.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q)
        ).slice(0, 15);
      }, 150);
    },
    clearSearch() { this.searchQuery = ''; this.searchResults = []; },

    selectItem(item) {
      this.selectedItem = item;
      this.soForm.stok_fisik = '';
      this.soForm.lokasi = item.lokasi || '';
      this.numpadExpr = '';
      this.clearSearch();
      setTimeout(() => {
        const inputEl = document.getElementById('stok_fisik_input');
        if (inputEl) { inputEl.focus(); inputEl.select(); }
      }, 150);
    },
    cancelSelection() {
      this.selectedItem = null;
      this.soForm.stok_fisik = '';
      this.soForm.lokasi = '';
      this.showNumpad = false;
      this.numpadExpr = '';
    },

    // ================= AUDIO FEEDBACK ENGINE =================
    _getAudioContext() {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        return AC ? new AC() : null;
      } catch (e) { return null; }
    },
    playBeepSuccess() {
      const ctx = this._getAudioContext();
      if (!ctx) return;
      try {
        [{ freq: 880, start: 0, dur: 0.10 }, { freq: 1320, start: 0.11, dur: 0.14 }].forEach(n => {
          const osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.connect(gain); gain.connect(ctx.destination);
          osc.type = 'sine'; osc.frequency.value = n.freq;
          gain.gain.setValueAtTime(0.45, ctx.currentTime + n.start);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + n.start + n.dur);
          osc.start(ctx.currentTime + n.start); osc.stop(ctx.currentTime + n.start + n.dur);
        });
      } catch (e) {}
    },
    playBeepPartial() {
      const ctx = this._getAudioContext();
      if (!ctx) return;
      try {
        [{ freq: 1000, start: 0, dur: 0.12 }, { freq: 800, start: 0.15, dur: 0.12 }].forEach(n => {
          const osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.connect(gain); gain.connect(ctx.destination);
          osc.type = 'triangle'; osc.frequency.value = n.freq;
          gain.gain.setValueAtTime(0.35, ctx.currentTime + n.start);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + n.start + n.dur);
          osc.start(ctx.currentTime + n.start); osc.stop(ctx.currentTime + n.start + n.dur);
        });
      } catch (e) {}
    },
    playBeepError() {
      const ctx = this._getAudioContext();
      if (!ctx) return;
      try {
        [{ freq: 300, start: 0, dur: 0.10 }, { freq: 300, start: 0.13, dur: 0.10 }, { freq: 220, start: 0.26, dur: 0.18 }].forEach(n => {
          const osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.connect(gain); gain.connect(ctx.destination);
          osc.type = 'square'; osc.frequency.value = n.freq;
          gain.gain.setValueAtTime(0.30, ctx.currentTime + n.start);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + n.start + n.dur);
          osc.start(ctx.currentTime + n.start); osc.stop(ctx.currentTime + n.start + n.dur);
        });
      } catch (e) {}
    },

    // ================= IN-PAGE CAMERA SCANNER (TANPA POPUP) =================
    async startScanner() {
      if (!this.librariesLoaded.scanner) {
        this.addToast('Memuat library kamera...', 'warning');
        await LibraryLoader.load('html5qrcode', 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js');
        this.librariesLoaded.scanner = true;
      }

      this.showCameraModal = true;
      this.cameraStatus = 'Membuka kamera belakang...';

      this.$nextTick(async () => {
        try {
          if (this.html5QrCodeInstance) {
            await this.stopScanner(false);
          }
          this.html5QrCodeInstance = new Html5Qrcode('inpage-reader');
          const config = {
            fps: 20,
            qrbox: (w, h) => {
              const s = Math.floor(Math.min(w, h) * 0.72);
              return { width: s, height: s };
            }
          };

          await this.html5QrCodeInstance.start(
            { facingMode: 'environment' },
            config,
            (decodedText) => {
              const code = decodedText.trim();
              const matchedItem = this.masterItems.find(i => i.sku.toLowerCase() === code.toLowerCase());
              if (matchedItem) {
                this.playBeepSuccess();
                this.stopScanner();
                this.selectItem(matchedItem);
                this.addToast('Barcode ditemukan: ' + matchedItem.nama, 'success');
              } else {
                this.playBeepError();
                this.stopScanner();
                this.addToast('Barcode "' + code + '" tidak terdaftar di master data!', 'warning');
              }
            },
            () => {} // Abaikan error per-frame saat mencari barcode
          );
          this.cameraStatus = 'Kamera aktif! Arahkan ke barcode...';
        } catch (err) {
          this.cameraStatus = 'Gagal mengakses kamera. Pastikan izin kamera aktif.';
          this.addToast('Gagal akses kamera: ' + err, 'danger');
        }
      });
    },

    async stopScanner(closeModal = true) {
      if (this.html5QrCodeInstance) {
        try {
          if (this.html5QrCodeInstance.isScanning) {
            await this.html5QrCodeInstance.stop();
          }
          this.html5QrCodeInstance.clear();
        } catch (e) {}
        this.html5QrCodeInstance = null;
      }
      if (closeModal) this.showCameraModal = false;
    },

    // ================= BLUETOOTH SCANNER ENGINE =================
    toggleBluetoothMode() {
      this.bluetoothScanMode = !this.bluetoothScanMode;
      if (this.bluetoothScanMode) {
        this.startBluetoothListener();
        this.addToast('Mode Bluetooth Scanner aktif. Arahkan scanner ke barcode!', 'success');
      } else {
        this.stopBluetoothListener();
        this.addToast('Mode Bluetooth Scanner dinonaktifkan.', 'warning');
      }
    },
    startBluetoothListener() {
      if (this._btKeydownHandler) document.removeEventListener('keydown', this._btKeydownHandler);
      this._btKeydownHandler = (e) => {
        if (!this.bluetoothScanMode) return;
        const tag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        const isUserInput = (tag === 'input' || tag === 'textarea' || tag === 'select');
        const isValidChar = e.key.length === 1 && /[a-zA-Z0-9\-\_\/\.]/.test(e.key);
        const now = Date.now();
        const timeDiff = now - this.btLastKeyTime;

        if (timeDiff > 300 && this.btBuffer.length > 0) this.btBuffer = '';
        if (e.key === 'Enter') {
          if (this.btBuffer.length >= this.btMinLength) {
            e.preventDefault();
            this.processBtScan(this.btBuffer.trim());
            this.btBuffer = '';
            this.btLastKeyTime = 0;
          }
          return;
        }
        if (isValidChar) {
          if (this.btBuffer.length === 0 || timeDiff < this.btInputTimeout) {
            if (this.btBuffer.length > 0 || !isUserInput) {
              this.btBuffer += e.key;
              this.btLastKeyTime = now;
              if (this.btBufferTimer) clearTimeout(this.btBufferTimer);
              this.btBufferTimer = setTimeout(() => {
                if (this.btBuffer.length >= this.btMinLength) this.processBtScan(this.btBuffer.trim());
                this.btBuffer = '';
              }, 250);
            }
          } else {
            this.btBuffer = e.key;
            this.btLastKeyTime = now;
          }
        }
      };
      document.addEventListener('keydown', this._btKeydownHandler);
    },
    stopBluetoothListener() {
      if (this._btKeydownHandler) {
        document.removeEventListener('keydown', this._btKeydownHandler);
        this._btKeydownHandler = null;
      }
      this.btBuffer = '';
      if (this.btBufferTimer) { clearTimeout(this.btBufferTimer); this.btBufferTimer = null; }
    },
    processBtScan(code) {
      if (!code || code.length < this.btMinLength) return;
      const matched = this.masterItems.find(i => i.sku.toLowerCase().trim() === code.toLowerCase().trim());
      if (matched) {
        this.playBeepSuccess();
        this.addBtScanHistory(code, matched.nama, 'found', matched);
        this.selectItem(matched);
        this.addToast('Terdeteksi: ' + matched.nama, 'success');
      } else {
        const partial = this.masterItems.find(i => i.sku.toLowerCase().includes(code.toLowerCase()) || code.toLowerCase().includes(i.sku.toLowerCase()));
        if (partial) {
          this.playBeepPartial();
          this.addBtScanHistory(code, partial.nama, 'partial', partial);
          this.selectItem(partial);
          this.addToast('Terdeteksi (parsial): ' + partial.nama, 'warning');
        } else {
          this.playBeepError();
          this.addBtScanHistory(code, null, 'notfound', null);
          this.addToast('Kode "' + code + '" tidak ditemukan di master data!', 'danger');
        }
      }
    },
    addBtScanHistory(code, nama, status, item) {
      this.btScanHistory.unshift({ id: Date.now(), code, nama, status, item });
      if (this.btScanHistory.length > 5) this.btScanHistory = this.btScanHistory.slice(0, 5);
    },
    btReselect(entry) {
      if (!entry || !entry.item) return;
      this.selectItem(entry.item);
      this.addToast('Dipilih ulang: ' + entry.nama, 'warning');
    },
    btClearHistory() { this.btScanHistory = []; },
// ==================== AKHIR APP.JS BAGIAN 1 ====================
    // ================= ON-SCREEN NUMPAD & CALCULATOR =================
    toggleNumpad() {
      this.showNumpad = !this.showNumpad;
      if (this.showNumpad) {
        this.numpadExpr = (this.soForm.stok_fisik || '').toString();
      }
    },
    allowDecimalInput(e) {
      const allowed = ['Backspace', 'Delete', 'Tab', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
      if (allowed.includes(e.key)) return;
      if (/[0-9\.\,\+\-\*\/]/.test(e.key)) return;
      e.preventDefault();
    },
    numpadPress(char) {
      const current = this.numpadExpr || '';
      if (char === '*' || char === '+' || char === '-') {
        if (current === '' && char !== '-') return;
        this.numpadExpr = /[\*\+\-]$/.test(current) ? current.slice(0, -1) + char : current + char;
        this.soForm.stok_fisik = this.numpadExpr;
        return;
      }
      if (char === '.') {
        const segments = current.split(/[\*\+\-]/);
        const lastSeg = segments[segments.length - 1];
        if (lastSeg.includes('.')) return;
        this.numpadExpr = current + (lastSeg === '' ? '0.' : '.');
        this.soForm.stok_fisik = this.numpadExpr;
        return;
      }
      this.numpadExpr = (current === '0') ? char : current + char;
      this.soForm.stok_fisik = this.numpadExpr;
    },
    numpadBackspace() {
      this.numpadExpr = this.numpadExpr ? this.numpadExpr.slice(0, -1) : '';
      this.soForm.stok_fisik = this.numpadExpr;
    },
    numpadEqual() {
      if (!this.numpadExpr) return;
      const formatted = this._formatDecimal(this.parseCalcExpression(this.numpadExpr));
      this.soForm.stok_fisik = formatted;
      this.numpadExpr = formatted;
    },
    numpadClear() {
      this.numpadExpr = '';
      this.soForm.stok_fisik = '';
    },
    numpadQuickMult(multiplier) {
      const base = this.parseCalcExpression(this.numpadExpr || this.soForm.stok_fisik);
      if (isNaN(base) || base === 0) {
        this.addToast('Masukkan jumlah terlebih dahulu, lalu tekan tombol x' + multiplier, 'warning');
        return;
      }
      const formatted = this._formatDecimal(base * multiplier);
      this.soForm.stok_fisik = formatted;
      this.numpadExpr = formatted;
    },
    _formatDecimal(num) {
      if (num === null || num === undefined || isNaN(num)) return '0';
      return parseFloat(num.toFixed(3)).toString();
    },
    parseCalcExpression(expr) {
      if (expr === null || expr === undefined) return 0;
      if (typeof expr === 'number') return isNaN(expr) ? 0 : expr;
      let str = expr.toString().trim();
      if (!str) return 0;
      str = str.replace(/\u00D7/g, '*').replace(/\u00F7/g, '/').replace(/[xX]/g, '*').replace(/:/g, '/').replace(/,/g, '.');
      const sanitized = str.replace(/[^0-9\+\-\*\/\.\(\)\s]/g, '');
      if (!sanitized) return 0;
      try {
        const result = new Function('return ' + sanitized)();
        if (typeof result === 'number' && !isNaN(result) && isFinite(result)) return result;
      } catch (e) {}
      const fallback = parseFloat(str);
      return isNaN(fallback) ? 0 : fallback;
    },
    isCalcExpression(expr) {
      return !!expr && /[xX\*\+\-\/\:\(\)\u00D7\u00F7]/.test(expr.toString().trim());
    },
    formatCalcResult(expr) {
      return this.parseCalcExpression(expr).toFixed(2).replace(/\.00$/, '');
    },
    evaluateSoInput() {
      if (this.soForm.stok_fisik) {
        const formatted = this._formatDecimal(this.parseCalcExpression(this.soForm.stok_fisik));
        this.soForm.stok_fisik = formatted;
        this.numpadExpr = formatted;
      }
    },
    hitungSelisih() {
      if (!this.selectedItem || this.soForm.stok_fisik === '') return 0;
      const fisik = this.parseCalcExpression(this.soForm.stok_fisik);
      const sistem = parseFloat(this.selectedItem.stok_sistem) || 0;
      return this._formatDecimal(fisik - sistem);
    },
    selisihClass() {
      const selisih = parseFloat(this.hitungSelisih());
      if (selisih < 0) return 'bg-red-50 text-red-700 border border-red-200';
      if (selisih > 0) return 'bg-green-50 text-green-700 border border-green-200';
      return 'bg-gray-50 text-gray-700 border border-gray-200';
    },

    // ================= SUBMIT STOCK OPNAME =================
    async submitOpname() {
      if (!this.selectedItem) return;
      this.submitting = true;
      const calculatedFisik = this.parseCalcExpression(this.soForm.stok_fisik);
      this.soForm.stok_fisik = this._formatDecimal(calculatedFisik);

      const payload = {
        user: this.currentOperator,
        sku: this.selectedItem.sku,
        nama: this.selectedItem.nama,
        stok_fisik: calculatedFisik,
        stok_sistem: this.selectedItem.stok_sistem,
        lokasi: this.soForm.lokasi
      };

      try {
        const response = await callApi('saveStockOpname', payload);
        if (response && response.ok) {
          this.addToast(response.message, 'success');
          this.cancelSelection();
          this.fetchMasterData(true, true);
          if (this.autoScanMode) {
            this.addToast('Mode Otomatis: Membuka kamera...', 'warning');
            setTimeout(() => this.startScanner(), 600);
          }
        } else {
          this.addToast(response ? response.message : 'Gagal menyimpan.', 'danger');
        }
      } catch (err) {
        this.addToast('Gagal menyimpan: ' + err.message, 'danger');
      } finally {
        this.submitting = false;
      }
    },

    // ================= LAPORAN SO =================
    getFilteredLaporanData() {
      const q = this.filter.search.trim().toLowerCase();
      const selisihFilter = this.filter.selisih;
      let result = this.laporanData || [];

      if (q) {
        result = result.filter(row =>
          row.nama.toLowerCase().includes(q) || row.sku.toLowerCase().includes(q) || row.user.toLowerCase().includes(q)
        );
      }
      if (selisihFilter === 'kurang') result = result.filter(row => parseFloat(row.selisih) < 0);
      else if (selisihFilter === 'lebih') result = result.filter(row => parseFloat(row.selisih) > 0);
      else if (selisihFilter === 'sesuai') result = result.filter(row => parseFloat(row.selisih) === 0);

      const col = this.sortLaporan.col, dir = this.sortLaporan.dir;
      return result.slice().sort((a, b) => {
        let valA = a[col], valB = b[col];
        if (col === 'timestamp') { valA = new Date(valA).getTime(); valB = new Date(valB).getTime(); }
        else if (col === 'selisih') { valA = parseFloat(valA) || 0; valB = parseFloat(valB) || 0; }
        else { valA = (valA || '').toString().toLowerCase(); valB = (valB || '').toString().toLowerCase(); }
        if (valA < valB) return dir === 'asc' ? -1 : 1;
        if (valA > valB) return dir === 'asc' ? 1 : -1;
        return 0;
      });
    },
    setSortLaporan(col) {
      if (this.sortLaporan.col === col) this.sortLaporan.dir = this.sortLaporan.dir === 'asc' ? 'desc' : 'asc';
      else { this.sortLaporan.col = col; this.sortLaporan.dir = col === 'timestamp' ? 'desc' : 'asc'; }
    },
    async fetchLaporan() {
      this.selectedLaporanRows = [];
      try {
        const res = await callApi('getLaporanData', {
          startDate: this.filter.startDate,
          endDate: this.filter.endDate,
          user: this.filter.user
        });
        if (res && res.ok) this.laporanData = res.data;
        else this.addToast('Gagal memuat laporan: ' + (res ? res.message : ''), 'danger');
      } catch (err) {
        this.addToast('Error laporan: ' + err.message, 'danger');
      }
    },
    async fetchFilterUsers() {
      try {
        const res = await callApi('getSOUsers');
        if (res && res.ok) this.filterUsersList = res.data;
      } catch (e) {}
    },
    toggleLaporanRow(timestamp) {
      this.selectedLaporanRows = this.selectedLaporanRows.includes(timestamp)
        ? this.selectedLaporanRows.filter(t => t !== timestamp)
        : [...this.selectedLaporanRows, timestamp];
    },
    toggleAllLaporanRows() {
      const filteredTs = this.getFilteredLaporanData().map(r => r.timestamp);
      const allSelected = filteredTs.length > 0 && filteredTs.every(t => this.selectedLaporanRows.includes(t));
      if (allSelected) {
        this.selectedLaporanRows = this.selectedLaporanRows.filter(t => !filteredTs.includes(t));
      } else {
        filteredTs.forEach(t => { if (!this.selectedLaporanRows.includes(t)) this.selectedLaporanRows.push(t); });
      }
    },

    async exportToExcel() {
      const data = this.getFilteredLaporanData();
      if (data.length === 0) return this.addToast('Tidak ada data untuk diekspor', 'warning');
      if (!this.librariesLoaded.xlsx) {
        this.addToast('Memuat library Excel...', 'warning');
        await LibraryLoader.load('xlsx', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
        this.librariesLoaded.xlsx = true;
      }
      const wsData = data.map(row => ({
        'Waktu': this.formatDate(row.timestamp), 'Operator': row.user, 'SKU': row.sku,
        'Nama Barang': row.nama, 'Jumlah Fisik': row.stok_fisik, 'Jumlah Sistem': row.stok_sistem,
        'Selisih': this.formatSelisih(row.selisih)
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wsData), 'Hasil Stok Opname');
      XLSX.writeFile(wb, 'Laporan_Stok_Opname_' + Date.now() + '.xlsx');
      this.addToast('Berhasil mengunduh Excel!', 'success');
    },

    async exportToPDF() {
      const data = this.getFilteredLaporanData();
      if (data.length === 0) return this.addToast('Tidak ada data untuk dicetak', 'warning');
      if (!this.librariesLoaded.pdf) {
        this.addToast('Memuat library PDF...', 'warning');
        await LibraryLoader.loadMultiple([
          { name: 'jspdf', url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js' },
          { name: 'autotable', url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.28/jspdf.plugin.autotable.min.js' }
        ]);
        this.librariesLoaded.pdf = true;
      }
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF();
      doc.setFillColor(15, 76, 42); doc.rect(0, 0, 210, 28, 'F');
      doc.setFillColor(254, 206, 20); doc.rect(0, 28, 210, 2, 'F');
      doc.setTextColor(254, 206, 20); doc.setFont('Helvetica', 'bold'); doc.setFontSize(16);
      doc.text('LAPORAN HASIL STOK OPNAME', 14, 13);
      doc.setTextColor(255, 255, 255); doc.setFont('Helvetica', 'normal'); doc.setFontSize(9);
      doc.text('Almanar Herbafit - Sistem Informasi Gudang', 14, 21);
      doc.setTextColor(100, 116, 139); doc.setFontSize(8);
      doc.text('Dicetak pada: ' + new Date().toLocaleString('id-ID'), 14, 35);

      doc.autoTable({
        head: [['Waktu', 'Operator', 'SKU', 'Nama Barang', 'Fisik', 'Sistem', 'Selisih']],
        body: data.map(r => [this.formatDate(r.timestamp), r.user, r.sku, r.nama, r.stok_fisik, r.stok_sistem, this.formatSelisih(r.selisih)]),
        startY: 39, theme: 'grid',
        headStyles: { fillColor: [15, 76, 42], textColor: [254, 206, 20], fontStyle: 'bold', halign: 'center' },
        alternateRowStyles: { fillColor: [245, 250, 246] },
        styles: { fontSize: 8, font: 'Helvetica', cellPadding: 2.5 },
        columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right', fontStyle: 'bold' } },
        didParseCell: (cell) => {
          if (cell.section === 'body' && cell.column.index === 6) {
            const v = parseFloat(cell.cell.raw);
            cell.cell.styles.textColor = v < 0 ? [220, 38, 38] : (v > 0 ? [16, 122, 59] : [100, 116, 139]);
          }
        }
      });
      doc.save('Laporan_Stok_Opname_' + Date.now() + '.pdf');
      this.addToast('Berhasil mengunduh PDF!', 'success');
    },

    // ================= LAPORAN BARANG =================
    resetFilterBarang() {
      this.filterBarang = { search: '', kategori: '', statusSo: '', startDate: '', endDate: '' };
    },
    getUniqueCategories() {
      const cats = new Set();
      this.masterItems.forEach(item => { if (item.kategori && item.kategori.trim()) cats.add(item.kategori.trim()); });
      return Array.from(cats).sort();
    },
    getFilteredLaporanBarang() {
      const search = this.filterBarang.search.trim().toLowerCase();
      const kategori = this.filterBarang.kategori;
      const statusSo = this.filterBarang.statusSo;
      const startFilter = this.filterBarang.startDate ? new Date(this.filterBarang.startDate + 'T00:00:00') : null;
      const endFilter = this.filterBarang.endDate ? new Date(this.filterBarang.endDate + 'T23:59:59.999') : null;

      return (this.masterItems || []).filter(item => {
        if (!item) return false;
        if (search && !item.nama.toLowerCase().includes(search) && !item.sku.toLowerCase().includes(search)) return false;
        if (kategori && item.kategori !== kategori) return false;
        if (statusSo === 'sudah' && !item.last_so_date) return false;
        if (statusSo === 'belum' && item.last_so_date) return false;
        if (startFilter || endFilter) {
          if (!item.last_so_date) return false;
          const itemSoTime = new Date(item.last_so_date);
          if (startFilter && itemSoTime < startFilter) return false;
          if (endFilter && itemSoTime > endFilter) return false;
        }
        return true;
      });
    },
    async exportLaporanBarangExcel() {
      const data = this.getFilteredLaporanBarang();
      if (data.length === 0) return this.addToast('Tidak ada data barang untuk diekspor', 'warning');
      if (!this.librariesLoaded.xlsx) {
        this.addToast('Memuat library Excel...', 'warning');
        await LibraryLoader.load('xlsx', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
        this.librariesLoaded.xlsx = true;
      }
      const wsData = data.map(item => ({
        'SKU': item.sku || '', 'Nama Barang': item.nama || '', 'Kategori': item.kategori || '-',
        'Status SO': item.last_so_date ? 'Sudah SO' : 'Belum SO',
        'Jumlah Fisik Terakhir': (item.last_so_qty !== null && item.last_so_qty !== undefined) ? item.last_so_qty : '-',
        'Satuan': item.satuan || '',
        'Tanggal Terakhir SO': item.last_so_date ? this.formatDate(item.last_so_date) : 'Belum Pernah'
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wsData), 'Laporan Status Barang');
      XLSX.writeFile(wb, 'Laporan_Status_Barang_' + Date.now() + '.xlsx');
      this.addToast('Berhasil mengunduh Excel Laporan Barang!', 'success');
    },
    async exportLaporanBarangPDF() {
      const data = this.getFilteredLaporanBarang();
      if (data.length === 0) return this.addToast('Tidak ada data barang untuk dicetak', 'warning');
      if (!this.librariesLoaded.pdf) {
        this.addToast('Memuat library PDF...', 'warning');
        await LibraryLoader.loadMultiple([
          { name: 'jspdf', url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js' },
          { name: 'autotable', url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.28/jspdf.plugin.autotable.min.js' }
        ]);
        this.librariesLoaded.pdf = true;
      }
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF();
      doc.setFillColor(15, 76, 42); doc.rect(0, 0, 210, 28, 'F');
      doc.setFillColor(254, 206, 20); doc.rect(0, 28, 210, 2, 'F');
      doc.setTextColor(254, 206, 20); doc.setFont('Helvetica', 'bold'); doc.setFontSize(16);
      doc.text('LAPORAN STATUS BARANG & STOK OPNAME', 14, 13);
      doc.setTextColor(255, 255, 255); doc.setFont('Helvetica', 'normal'); doc.setFontSize(9);
      doc.text('Almanar Herbafit - Sistem Informasi Gudang', 14, 21);
      doc.setTextColor(100, 116, 139); doc.setFontSize(8);
      doc.text('Dicetak pada: ' + new Date().toLocaleString('id-ID'), 14, 35);

      doc.autoTable({
        head: [['SKU', 'Nama Barang', 'Kategori', 'Status SO', 'Jml Fisik', 'Tgl Terakhir SO']],
        body: data.map(item => [
          item.sku || '', item.nama || '', item.kategori || '-',
          item.last_so_date ? 'Sudah SO' : 'Belum SO',
          (item.last_so_qty !== null && item.last_so_qty !== undefined) ? item.last_so_qty + ' ' + (item.satuan || '') : '-',
          item.last_so_date ? this.formatDate(item.last_so_date) : 'Belum Pernah'
        ]),
        startY: 39, theme: 'grid',
        headStyles: { fillColor: [15, 76, 42], textColor: [254, 206, 20], fontStyle: 'bold', halign: 'center' },
        alternateRowStyles: { fillColor: [245, 250, 246] },
        styles: { fontSize: 8, font: 'Helvetica', cellPadding: 2.5 },
        columnStyles: { 3: { halign: 'center' }, 4: { halign: 'right' } }
      });
      doc.save('Laporan_Status_Barang_' + Date.now() + '.pdf');
      this.addToast('Berhasil mengunduh PDF Laporan Barang!', 'success');
    },

    // ================= UPLOAD EXCEL & MANUAL PRODUCT =================
    async handleExcelUpload(e) {
      const file = e.target.files[0];
      if (!file) return;
      if (!this.librariesLoaded.xlsx) {
        this.addToast('Memuat library Excel...', 'warning');
        await LibraryLoader.load('xlsx', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
        this.librariesLoaded.xlsx = true;
      }
      const reader = new FileReader();
      reader.onload = (evt) => {
        const wb = XLSX.read(evt.target.result, { type: 'binary' });
        const jsonRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        if (jsonRows.length > 0) {
          const req = ['Nama Barang', 'Size', 'Masuk', 'Keluar', 'Sisa', 'Stok Minimal'];
          const missing = req.filter(col => !(col in jsonRows[0]));
          if (missing.length > 0) {
            this.addToast('Format Excel salah. Kolom hilang: ' + missing.join(', '), 'danger');
            this.uploadPreview = [];
            return;
          }
          this.uploadPreview = jsonRows;
          this.addToast('File Excel Stok Sistem berhasil dibaca!', 'success');
        } else {
          this.addToast('File Excel kosong atau tidak terbaca', 'danger');
        }
      };
      reader.readAsBinaryString(file);
    },
    clearUploadPreview() { this.uploadPreview = []; },
    async saveUploadToDatabase() {
      if (this.uploadPreview.length === 0) return;
      this.uploading = true;
      try {
        const res = await callApi('saveUploadedStock', { rowsData: this.uploadPreview });
        if (res && res.ok) {
          this.addToast(res.message, 'success');
          this.clearUploadPreview();
          this.fetchMasterData(true, true);
        } else this.addToast(res ? res.message : 'Gagal memperbarui.', 'danger');
      } catch (err) {
        this.addToast('Error upload: ' + err.message, 'danger');
      } finally {
        this.uploading = false;
      }
    },

    async handleMasterExcelUpload(e) {
      const file = e.target.files[0];
      if (!file) return;
      if (!this.librariesLoaded.xlsx) {
        this.addToast('Memuat library Excel...', 'warning');
        await LibraryLoader.load('xlsx', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
        this.librariesLoaded.xlsx = true;
      }
      const reader = new FileReader();
      reader.onload = (evt) => {
        const wb = XLSX.read(evt.target.result, { type: 'binary' });
        const jsonRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        if (jsonRows.length > 0) {
          const r0 = jsonRows[0];
          const hasSku = ('Barcode/SKU' in r0) || ('sku' in r0) || ('Barcode' in r0) || ('SKU' in r0);
          const hasNama = ('Nama Barang' in r0) || ('nama' in r0) || ('Nama' in r0);
          if (!hasSku || !hasNama) {
            this.addToast('Format Excel salah. Minimal harus ada kolom "Barcode/SKU" dan "Nama Barang"', 'danger');
            this.masterUploadPreview = [];
            return;
          }
          this.masterUploadPreview = jsonRows;
          this.addToast('File Excel Master Barang berhasil dibaca!', 'success');
        } else this.addToast('File Excel kosong atau tidak terbaca', 'danger');
      };
      reader.readAsBinaryString(file);
    },
    clearMasterUploadPreview() { this.masterUploadPreview = []; },
    async saveMasterUploadToDatabase() {
      if (this.masterUploadPreview.length === 0) return;
      this.masterUploading = true;
      try {
        const res = await callApi('saveUploadedMaster', { rowsData: this.masterUploadPreview });
        if (res && res.ok) {
          this.addToast(res.message, 'success');
          this.clearMasterUploadPreview();
          this.fetchMasterData(true, true);
        } else this.addToast(res ? res.message : 'Gagal memperbarui master.', 'danger');
      } catch (err) {
        this.addToast('Error upload master: ' + err.message, 'danger');
      } finally {
        this.masterUploading = false;
      }
    },

    async submitNewProduct() {
      this.savingProduct = true;
      try {
        const res = await callApi('addSingleProduct', this.newProduct);
        if (res && res.ok) {
          this.addToast(res.message, 'success');
          this.newProduct = { sku: '', nama: '', kategori: '', satuan: '', lokasi: '', nama_label: '' };
          this.fetchMasterData(true, true);
        } else this.addToast(res ? res.message : 'Gagal mendaftarkan produk.', 'danger');
      } catch (err) {
        this.addToast('Error tambah produk: ' + err.message, 'danger');
      } finally {
        this.savingProduct = false;
      }
    },

    // ================= LABEL PRINTING HELPERS (A4 / F4) =================
    getLabelName(item) {
      if (!item) return '';
      const labelName = (item.nama_label || '').toString().trim();
      if (labelName) return labelName;
      const rawName = (item.nama || '').toString().trim();
      return this.labelSettings.cleanName ? this.cleanProductName(rawName) : rawName;
    },
    cleanProductName(name) {
      return name ? name.replace(/\(.*?\)\s*/g, '').trim() : '';
    },
    generateCodeImage(sku) {
      return new Promise((resolve) => {
        const s = this.labelSettings;
        if (s.barcodeType === 'qrcode' && typeof QRCode !== 'undefined') {
          QRCode.toDataURL(sku, { width: s.qrSize || 120, margin: 0 }, (err, url) => resolve(err ? '' : url));
        } else if (typeof JsBarcode !== 'undefined') {
          try {
            const canvas = document.createElement('canvas');
            JsBarcode(canvas, sku, {
              format: 'CODE128', width: s.barcodeWidth || 1.8,
              height: s.barcodeHeight || 45, displayValue: false, margin: 10
            });
            resolve(canvas.toDataURL('image/png'));
          } catch (e) { resolve(''); }
        } else resolve('');
      });
    },
    _getLayoutConfig() {
      const layout = this.a4GridLayout;
      const isKosong = (layout === '2x7_kosong' || layout === 'f4_2x3_kosong');
      const isF4 = (layout === 'f4_2x3' || layout === 'f4_2x3_kosong');
      let cfg = { pageSize: 14, cols: 2, rows: 7, labelW: '100mm', labelH: '40mm', gapX: '0mm', gapY: '0mm', marL: '5mm', marT: '8mm', pageW: '210mm', pageH: '297mm', pageOrientation: 'A4 portrait', isF4, isKosong };
      if (isF4) Object.assign(cfg, { pageSize: 6, cols: 2, rows: 3, labelW: '150mm', labelH: '65mm', gapX: '1mm', gapY: '1mm', marL: '15mm', marT: '10mm', pageW: '330mm', pageH: '215mm', pageOrientation: '330mm 215mm' });
      else if (layout === '3x8') Object.assign(cfg, { pageSize: 24, cols: 3, rows: 8, labelW: '63mm', labelH: '31mm', gapX: '1mm', gapY: '1mm', marL: '8mm', marT: '14mm' });
      else if (layout === '4x10') Object.assign(cfg, { pageSize: 40, cols: 4, rows: 10, labelW: '46mm', labelH: '25mm', gapX: '1mm', gapY: '1mm', marL: '8mm', marT: '13mm' });
      return cfg;
    },
    _buildLabelCSS(labelW, labelH) {
      const s = this.labelSettings;
      const namaFs = (s.nameFontSize || 13) + 'px', skuFs = (s.skuFontSize || 10) + 'px', soQtyFs = (s.soQtyFontSize || 14) + 'px';
      const namaFsF4 = Math.round((s.nameFontSize || 13) * 1.55) + 'px', skuFsF4 = Math.round((s.skuFontSize || 10) * 1.4) + 'px', soQtyFsF4 = Math.round((s.soQtyFontSize || 14) * 2.1) + 'px';
      const tglHide = s.showLastSo ? '' : 'display:none;';
      return `.lbl-a4{width:${labelW};height:${labelH};border:1.5px solid #000;display:flex;flex-direction:column;overflow:hidden}` +
        `.lbl-a4-header{display:flex;height:35%;border-bottom:1px dashed #000}` +
        `.lbl-a4-nama{flex:1;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:${namaFs};padding:2px 4px;text-align:center;overflow:hidden;line-height:1.2;word-break:break-word}` +
        `.lbl-a4-rak{width:11mm;min-width:11mm;display:flex;flex-direction:column;align-items:center;justify-content:center;border-left:1px dashed #000;background:#f5f5f5;padding:2px}` +
        `.lbl-a4-rak-title{font-size:7px;font-weight:600;color:#555;text-transform:uppercase;line-height:1}` +
        `.lbl-a4-rak-val{font-size:9px;font-weight:800;color:#000;line-height:1.2;margin-top:1px;word-break:break-all;text-align:center}` +
        `.lbl-a4-body{display:flex;height:65%}` +
        `.lbl-a4-kiri{flex:1.2;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding-top:2px;border-right:1px dashed #000;overflow:hidden}` +
        `.lbl-a4-bc{max-width:95%;max-height:12.5mm;object-fit:contain}` +
        `.lbl-a4-sku{font-weight:700;font-size:${skuFs};margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:95%}` +
        `.lbl-a4-brand{width:100%;background:#000;color:#fff;font-weight:700;font-size:${skuFs};text-align:center;padding:1px 0;white-space:nowrap;overflow:hidden}` +
        `.lbl-a4-kanan{flex:0.8;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:2px;text-align:center;background:#fafafa;overflow:hidden}` +
        `.lbl-a4-so-title{font-weight:700;font-size:9px;color:#444}` +
        `.lbl-a4-so-qty{font-weight:800;font-size:${soQtyFs};margin:1px 0;white-space:nowrap;overflow:hidden;max-width:95%}` +
        `.lbl-a4-so-tgl{font-size:8px;color:#555;${tglHide}}` +
        `.lbl-a4-so-blank{flex:1;width:100%}.lbl-a4-tgl-blank{font-size:9px;font-weight:700;color:#000;width:100%;text-align:left;padding:0 0 2px 4px}` +
        `.lbl-f4{width:${labelW};height:${labelH};border:2px solid #000;display:flex;flex-direction:column;overflow:hidden;background:#fff}` +
        `.lbl-f4-header{display:flex;height:38%;border-bottom:2px solid #000;background:#f0f0f0;overflow:hidden}` +
        `.lbl-f4-nama{flex:1;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${namaFsF4};padding:4px 10px;text-align:center;overflow:hidden;line-height:1.25;word-break:break-word;color:#000}` +
        `.lbl-f4-rak{width:30mm;min-width:30mm;display:flex;flex-direction:column;align-items:center;justify-content:center;border-left:2px solid #000;background:#1a1a1a;padding:4px;overflow:hidden}` +
        `.lbl-f4-rak-title{font-size:9px;font-weight:700;color:#aaa;text-transform:uppercase}.lbl-f4-rak-val{font-size:24px;font-weight:800;color:#fff;margin-top:4px;word-break:break-all;text-align:center}` +
        `.lbl-f4-body{display:flex;flex:1;overflow:hidden}` +
        `.lbl-f4-kiri{flex:1.4;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding-top:4px;border-right:2px dashed #000;overflow:hidden}` +
        `.lbl-f4-bc{max-width:98%;max-height:25mm;object-fit:contain}` +
        `.lbl-f4-sku{font-weight:700;font-size:${skuFsF4};margin-top:3px;white-space:nowrap;overflow:hidden;max-width:98%;color:#000}` +
        `.lbl-f4-brand{width:100%;background:#000;color:#fff;font-weight:700;font-size:${skuFsF4};text-align:center;padding:2px 0}` +
        `.lbl-f4-kanan{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:8px;text-align:center;background:#f9f9f9;overflow:hidden}` +
        `.lbl-f4-so-title{font-size:11px;font-weight:700;color:#444;border-bottom:1.5px solid #ccc;padding-bottom:4px;width:100%;margin-bottom:6px}` +
        `.lbl-f4-so-qty{font-weight:800;font-size:${soQtyFsF4};color:#000;line-height:1;white-space:nowrap;overflow:hidden;max-width:98%}` +
        `.lbl-f4-so-tgl{font-size:12px;color:#555;font-weight:600;margin-top:6px;${tglHide}}` +
        `.lbl-f4-so-blank{flex:1;width:90%;border-bottom:2px solid #999;margin:8px 0}.lbl-f4-tgl-blank{font-size:13px;font-weight:700;color:#000;width:100%;text-align:left;padding-left:8px}`;
    },
    _buildSingleLabelHtml(itm, codeImg, isF4, isKosong) {
      const cleanName = this.getLabelName(itm);
      const itemLokasi = itm.lokasi || '-';
      const lastSoQtyStr = (itm.last_so_qty !== null && itm.last_so_qty !== undefined) ? (itm.last_so_qty + ' ' + (itm.satuan || '')) : '-';
      const tglStr = (itm.last_so_date ? this.formatDate(itm.last_so_date) : 'Belum Pernah').split(',')[0];
      const p = isF4 ? 'lbl-f4' : 'lbl-a4';
      const rakTitle = isF4 ? 'POSISI RAK' : 'RAK';
      const soTitle = isF4 ? 'HASIL STOCK OPNAME' : 'HASIL SO';
      const tglBlank = isF4 ? 'TANGGAL SO :' : 'TGL:';

      return `<div class="${p}"><div class="${p}-header"><div class="${p}-nama">${cleanName}</div><div class="${p}-rak"><span class="${p}-rak-title">${rakTitle}</span><span class="${p}-rak-val">${itemLokasi}</span></div></div>` +
        `<div class="${p}-body"><div class="${p}-kiri"><img class="${p}-bc" src="${codeImg}" /><div class="${p}-sku">KODE: ${itm.sku}</div><div class="${p}-brand">CV ALMANAR HERBAFIT</div></div>` +
        `<div class="${p}-kanan"><div class="${p}-so-title">${soTitle}</div>` +
        (isKosong ? `<div class="${p}-so-blank"></div><div class="${p}-tgl-blank">${tglBlank}</div>` : `<div class="${p}-so-qty">${lastSoQtyStr}</div><div class="${p}-so-tgl">TGL: ${tglStr}</div>`) +
        `</div></div></div>`;
    },
    async _renderLabelWindow(flatList, isPreview) {
      const printWindow = window.open('', '_blank');
      if (!printWindow) return this.addToast('Gagal membuka jendela cetak. Izinkan pop-up di browser!', 'danger');
      printWindow.document.open();
      printWindow.document.write('<!DOCTYPE html><html><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fafb;"><h3>Memproses Halaman Cetak...</h3></body></html>');
      printWindow.document.close();

      await this.ensureBarcodeLibraries();
      const cfg = this._getLayoutConfig();
      const codeImages = await Promise.all(flatList.map(itm => this.generateCodeImage(itm.sku)));

      let pagesHtml = '', curHtml = '';
      for (let i = 0; i < flatList.length; i++) {
        curHtml += this._buildSingleLabelHtml(flatList[i], codeImages[i], cfg.isF4, cfg.isKosong);
        if ((i + 1) % cfg.pageSize === 0 || i === flatList.length - 1) {
          pagesHtml += '<div class="page-wrap"><div class="grid-wrap">' + curHtml + '</div></div>';
          curHtml = '';
        }
      }

      let css = `@page{size:${cfg.pageOrientation};margin:0}*{box-sizing:border-box;margin:0;padding:0}` +
        `body{background:#e5e7eb;${isPreview ? 'padding:56px 0 24px 0;' : ''}font-family:"Poppins",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
        `.page-wrap{width:${cfg.pageW};height:${cfg.pageH};background:#fff;margin:0 auto 10mm auto;box-shadow:0 4px 15px rgba(0,0,0,0.15);page-break-after:always;overflow:hidden}` +
        `@media print{body{background:#fff;padding:0!important}.page-wrap{margin:0;box-shadow:none}.no-print{display:none!important}}` +
        `.grid-wrap{display:grid;grid-template-columns:repeat(${cfg.cols},${cfg.labelW});grid-template-rows:repeat(${cfg.rows},${cfg.labelH});gap:${cfg.gapY} ${cfg.gapX};padding-left:${cfg.marL};padding-top:${cfg.marT}}` +
        this._buildLabelCSS(cfg.labelW, cfg.labelH);

      let toolbar = '';
      if (isPreview) {
        css += `.no-print{position:fixed;top:0;left:0;right:0;background:#0f4c2a;color:#fff;padding:10px 24px;display:flex;justify-content:space-between;align-items:center;z-index:9999}` +
          `.btn-pr{border:none;padding:8px 20px;font-weight:700;border-radius:8px;cursor:pointer;font-size:12px}.btn-print{background:#fece14;color:#000}.btn-close{background:#dc2626;color:#fff;margin-left:8px}`;
        toolbar = `<div class="no-print"><div><b style="color:#fece14">Pratinjau Cetak (${flatList.length} label)</b></div><div><button onclick="window.print()" class="btn-pr btn-print">Cetak Sekarang</button><button onclick="window.close()" class="btn-pr btn-close">Tutup</button></div></div>`;
      }

      const autoScript = isPreview ? '' : '<script>window.onload=function(){setTimeout(function(){window.print();window.close();},900);};<\/script>';
      printWindow.document.open();
      printWindow.document.write(`<!DOCTYPE html><html><head><title>Cetak Label</title><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700;800&display=swap" rel="stylesheet"><style>${css}</style></head><body>${toolbar}${pagesHtml}${autoScript}</body></html>`);
      printWindow.document.close();
    },

    async printSelectedLaporanLabels() {
      if (this.selectedLaporanRows.length === 0) return this.addToast('Pilih minimal 1 baris laporan!', 'warning');
      const flatList = [];
      for (const ts of this.selectedLaporanRows) {
        const lRow = this.laporanData.find(r => r.timestamp === ts);
        if (!lRow) continue;
        const mItem = this.masterItems.find(i => i.sku === lRow.sku) || {};
        flatList.push({
          sku: lRow.sku, nama: lRow.nama, nama_label: mItem.nama_label || '',
          satuan: mItem.satuan || 'Pcs', lokasi: mItem.lokasi || '-',
          last_so_date: lRow.timestamp, last_so_qty: lRow.stok_fisik
        });
      }
      if (flatList.length > 0) await this._renderLabelWindow(flatList, false);
    },

    async openBulkPrintModal() {
      this.bulkPrintSearch = ''; this.bulkFilterRak = ''; this.bulkFilterStok = '';
      this.bulkSort = { col: 'nama', dir: 'asc' }; this.bulkSelectedItems = []; this.bulkPrintQty = {};
      await this.ensureBarcodeLibraries();
      this.masterItems.forEach(item => { this.bulkPrintQty[item.sku] = 1; });
      this.showBulkPrintModal = true;
    },
    toggleBulkItem(sku) {
      this.bulkSelectedItems = this.bulkSelectedItems.includes(sku)
        ? this.bulkSelectedItems.filter(id => id !== sku)
        : [...this.bulkSelectedItems, sku];
    },
    toggleAllBulkItems(filteredItems) {
      const skus = filteredItems.map(i => i.sku);
      const allSelected = skus.every(sku => this.bulkSelectedItems.includes(sku));
      if (allSelected) this.bulkSelectedItems = this.bulkSelectedItems.filter(sku => !skus.includes(sku));
      else skus.forEach(sku => { if (!this.bulkSelectedItems.includes(sku)) this.bulkSelectedItems.push(sku); });
    },
    getUniqueRakList() {
      const set = new Set();
      (this.masterItems || []).forEach(i => { if (i.lokasi && i.lokasi.trim()) set.add(i.lokasi.trim()); });
      return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    },
    setBulkSort(col) {
      if (this.bulkSort.col === col) this.bulkSort.dir = this.bulkSort.dir === 'asc' ? 'desc' : 'asc';
      else { this.bulkSort.col = col; this.bulkSort.dir = col === 'stok_sistem' ? 'desc' : 'asc'; }
    },
    getFilteredBulkItems() {
      const q = this.bulkPrintSearch.trim().toLowerCase(), rak = this.bulkFilterRak, stokF = this.bulkFilterStok;
      let result = (this.masterItems || []).filter(item => {
        if (q && !(item.nama.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q) || (item.lokasi && item.lokasi.toLowerCase().includes(q)) || (item.kategori && item.kategori.toLowerCase().includes(q)))) return false;
        if (rak === '__NONE__' && item.lokasi && item.lokasi.trim() !== '') return false;
        else if (rak && rak !== '__NONE__' && (!item.lokasi || item.lokasi.trim().toLowerCase() !== rak.toLowerCase())) return false;
        const stok = parseFloat(item.stok_sistem) || 0;
        if (stokF === 'positif' && stok <= 0) return false;
        if (stokF === 'nol' && stok !== 0) return false;
        if (stokF === 'minus' && stok >= 0) return false;
        return true;
      });
      const col = this.bulkSort.col, dir = this.bulkSort.dir;
      return result.slice().sort((a, b) => {
        const valA = col === 'stok_sistem' ? (parseFloat(a.stok_sistem) || 0) : (a[col] || '').toString().toLowerCase();
        const valB = col === 'stok_sistem' ? (parseFloat(b.stok_sistem) || 0) : (b[col] || '').toString().toLowerCase();
        if (valA < valB) return dir === 'asc' ? -1 : 1;
        if (valA > valB) return dir === 'asc' ? 1 : -1;
        return 0;
      });
    },
    _getBulkFlatList() {
      const list = [];
      for (const sku of this.bulkSelectedItems) {
        const item = this.masterItems.find(i => i.sku === sku);
        if (!item) continue;
        const qty = parseInt(this.bulkPrintQty[sku]) || 1;
        for (let i = 0; i < qty; i++) list.push(item);
      }
      return list;
    },
    async printBulkLabels() {
      const list = this._getBulkFlatList();
      if (list.length === 0) return this.addToast('Pilih minimal 1 barang untuk dicetak!', 'warning');
      await this._renderLabelWindow(list, false);
    },
    async previewBulkLabels() {
      const list = this._getBulkFlatList();
      if (list.length === 0) return this.addToast('Pilih minimal 1 barang untuk dipratinjau!', 'warning');
      await this._renderLabelWindow(list, true);
    },

    async downloadA4PDFLabels() {
      const flatList = this._getBulkFlatList();
      if (flatList.length === 0) return this.addToast('Pilih minimal 1 barang untuk diunduh!', 'warning');
      await this.ensureBarcodeLibraries();
      if (!this.librariesLoaded.pdf) {
        this.addToast('Memuat library PDF...', 'warning');
        await LibraryLoader.loadMultiple([
          { name: 'jspdf', url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js' },
          { name: 'autotable', url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.28/jspdf.plugin.autotable.min.js' }
        ]);
        this.librariesLoaded.pdf = true;
      }
      const isF4 = (this.a4GridLayout === 'f4_2x3' || this.a4GridLayout === 'f4_2x3_kosong');
      const isKosong = (this.a4GridLayout === '2x7_kosong' || this.a4GridLayout === 'f4_2x3_kosong');
      const { jsPDF } = window.jspdf;
      let doc, labelWidth = 100, labelHeight = 40, gapX = 0, gapY = 0, marginLeft = 5, marginTop = 8, cols = 2, rows = 7;

      if (isF4) {
        doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [215, 330] });
        labelWidth = 150; labelHeight = 65; cols = 2; rows = 3; marginLeft = 15; marginTop = 10;
      } else {
        doc = new jsPDF('p', 'mm', 'a4');
        if (this.a4GridLayout === '3x8') { labelWidth = 63; labelHeight = 31; gapX = 3; gapY = 2; marginLeft = 8; marginTop = 14; cols = 3; rows = 8; }
        else if (this.a4GridLayout === '4x10') { labelWidth = 46; labelHeight = 25; gapX = 3; gapY = 2; marginLeft = 8; marginTop = 13; cols = 4; rows = 10; }
      }
      const itemsPerPage = cols * rows;

      for (let i = 0; i < flatList.length; i++) {
        const item = flatList[i], pageItemIndex = i % itemsPerPage;
        if (i > 0 && pageItemIndex === 0) doc.addPage();
        const x = marginLeft + (pageItemIndex % cols) * (labelWidth + gapX);
        const y = marginTop + Math.floor(pageItemIndex / cols) * (labelHeight + gapY);

        doc.setDrawColor(0, 0, 0); doc.setLineWidth(isF4 ? 0.5 : 0.3); doc.rect(x, y, labelWidth, labelHeight);
        const nameAreaH = labelHeight * 0.35, lokasiW = isF4 ? 18 : 11, nameW = labelWidth - lokasiW;
        doc.setFont('Helvetica', 'bold'); doc.setFontSize(isF4 ? 13 : 9.5); doc.setTextColor(0, 0, 0);
        const lines = doc.splitTextToSize(this.getLabelName(item), nameW - 4).slice(0, 2);
        doc.text(lines, x + nameW / 2, isF4 ? (lines.length === 1 ? y + 12 : y + 9) : (lines.length === 1 ? y + 6.5 : y + 4.5), { align: 'center' });

        doc.setLineDashPattern([1, 1], 0);
        doc.line(x + nameW, y, x + nameW, y + nameAreaH);
        doc.setFontSize(isF4 ? 7 : 5); doc.setFont('Helvetica', 'normal');
        doc.text('RAK', x + nameW + lokasiW / 2, isF4 ? y + 6 : y + 3, { align: 'center' });
        doc.setFontSize(isF4 ? 10 : 7); doc.setFont('Helvetica', 'bold');
        doc.text(doc.splitTextToSize(item.lokasi || '-', lokasiW - 1).slice(0, 2), x + nameW + lokasiW / 2, isF4 ? y + 13 : y + 7, { align: 'center' });
        doc.line(x, y + nameAreaH, x + labelWidth, y + nameAreaH);

        const colW = labelWidth / 2, contentY = y + nameAreaH;
        doc.line(x + colW, contentY, x + colW, y + labelHeight);
        doc.setLineDashPattern([], 0);

        const brandH = isF4 ? 5.5 : 3.8, brandY = y + labelHeight - brandH, skuFs = isF4 ? 10.5 : (labelWidth > 50 ? 7.5 : 5.8);
        const imgData = await this.generateCodeImage(item.sku);
        if (imgData) {
          if (this.labelSettings.barcodeType === 'qrcode') {
            const qrMm = isF4 ? 21 : (labelHeight * 0.32);
            doc.addImage(imgData, 'PNG', x + (colW - qrMm) / 2, contentY + (isF4 ? 2 : 1), qrMm, qrMm);
          } else {
            doc.addImage(imgData, 'PNG', x + (isF4 ? 4 : 2), contentY + (isF4 ? 2 : 1), colW - (isF4 ? 8 : 4), isF4 ? 18 : (labelHeight * 0.28));
          }
        }
        doc.setFont('Helvetica', 'bold'); doc.setFontSize(skuFs); doc.setTextColor(0, 0, 0);
        doc.text('KODE: ' + item.sku, x + colW / 2, brandY - (isF4 ? 2 : 1.2), { align: 'center' });
        doc.setFillColor(0, 0, 0); doc.rect(x, brandY, colW, brandH, 'F');
        doc.setTextColor(255, 255, 255); doc.text('CV ALMANAR HERBAFIT', x + colW / 2, brandY + (isF4 ? 3.8 : 2.7), { align: 'center' });
        doc.setTextColor(0, 0, 0);

        doc.setFontSize(isF4 ? 11 : (labelWidth > 50 ? 8 : 6));
        doc.text('HASIL SO', x + colW + colW / 2, contentY + (isF4 ? 7 : 4), { align: 'center' });
        if (!isKosong) {
          doc.setFontSize(isF4 ? 18 : (labelWidth > 50 ? 12 : 9));
          doc.text(item.last_so_qty !== null ? item.last_so_qty + ' ' + item.satuan : '.......', x + colW + colW / 2, contentY + (isF4 ? 18 : 11), { align: 'center' });
          doc.setFont('Helvetica', 'normal'); doc.setFontSize(isF4 ? 9 : (labelWidth > 50 ? 7 : 5));
          doc.text(item.last_so_date ? this.formatDate(item.last_so_date).split(',')[0] : 'Tgl: __/__/__', x + colW + colW / 2, y + labelHeight - (isF4 ? 4 : 2), { align: 'center' });
        } else {
          doc.setFontSize(isF4 ? 10 : (labelWidth > 50 ? 7 : 5));
          doc.text('TGL:', x + colW + 4, y + labelHeight - (isF4 ? 4 : 2), { align: 'left' });
        }
      }
      doc.save('Label_' + (isF4 ? 'F4_' : 'A4_') + Date.now() + '.pdf');
      this.addToast('Berhasil mengunduh PDF Label!', 'success');
    },

    // ================= THERMAL PRINTER ENGINE (XPrinter 420B — 60x40mm) =================
    async openThermalPrintModal() {
      this.thermalSearch = ''; this.thermalSelectedItems = []; this.thermalPrintQty = {};
      await this.ensureBarcodeLibraries();
      this.masterItems.forEach(item => { this.thermalPrintQty[item.sku] = 1; });
      this.showThermalModal = true;
    },
    getFilteredThermalItems() {
      const q = this.thermalSearch.trim().toLowerCase();
      return !q ? this.masterItems : this.masterItems.filter(i => i.nama.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q));
    },
    toggleThermalItem(sku) {
      this.thermalSelectedItems = this.thermalSelectedItems.includes(sku)
        ? this.thermalSelectedItems.filter(s => s !== sku)
        : [...this.thermalSelectedItems, sku];
    },
    toggleAllThermalItems(filteredItems) {
      const skus = filteredItems.map(i => i.sku);
      const allSelected = skus.every(s => this.thermalSelectedItems.includes(s));
      if (allSelected) this.thermalSelectedItems = this.thermalSelectedItems.filter(s => !skus.includes(s));
      else skus.forEach(s => { if (!this.thermalSelectedItems.includes(s)) this.thermalSelectedItems.push(s); });
    },
    getThermalTotalLabels() {
      return this.thermalSelectedItems.reduce((sum, sku) => sum + (parseInt(this.thermalPrintQty[sku]) || 1), 0);
    },
    _buildThermalLabelHtml(item, codeImgSrc) {
      const s = this.thermalSettings;
      const cleanName = this.getLabelName(item);
      const lokasi = item.lokasi || '-';
      const lastSoQtyStr = (item.last_so_qty !== null && item.last_so_qty !== undefined) ? (item.last_so_qty + ' ' + (item.satuan || '')) : '----';
      const rawDate = item.last_so_date ? this.formatDate(item.last_so_date).split(',')[0] : '--/--/----';

      return `<div class="thermal-label"><div class="tl-kiri">` +
        (s.showLokasi ? `<div class="tl-rak-box"><span class="tl-rak-label">RAK</span><span class="tl-rak-val">${lokasi}</span></div>` : '') +
        `<div class="tl-barcode-box">${codeImgSrc ? `<img class="tl-code-img" src="${codeImgSrc}" />` : ''}<div class="tl-sku">${item.sku}</div></div></div>` +
        `<div class="tl-kanan"><div class="tl-brand">CV ALMANAR HERBAFIT</div><div class="tl-nama-box"><span class="tl-nama">${cleanName}</span></div>` +
        (s.showSoResult ? `<div class="tl-so-section"><div class="tl-so-inner"><span class="tl-so-title">HASIL STOCK OPNAME</span><span class="tl-so-qty">${lastSoQtyStr}</span>${s.showDate ? `<span class="tl-so-tgl">TGL: ${rawDate}</span>` : ''}</div></div>` : `<div class="tl-so-blank-box"></div>`) +
        `</div></div>`;
    },
    _buildThermalCSS() {
      return `@page{size:60mm 40mm;margin:1.5mm}*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}` +
        `body{width:57mm;font-family:Arial,Helvetica,sans-serif;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
        `.thermal-label{width:57mm;height:37mm;display:flex;flex-direction:row;overflow:hidden;page-break-after:always;break-after:page;background:#fff;border:1pt solid #000}` +
        `.thermal-label:last-child{page-break-after:auto;break-after:auto}` +
        `.tl-kiri{width:20mm;min-width:20mm;max-width:20mm;height:37mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:0.8mm;border-right:1pt solid #000;overflow:hidden}` +
        `.tl-rak-box{width:100%;border:1.2pt solid #000;border-radius:0.8mm;padding:0.8mm 0.5mm;display:flex;flex-direction:column;align-items:center}` +
        `.tl-rak-label{font-size:5.5pt;font-weight:800;text-transform:uppercase;line-height:1}.tl-rak-val{font-size:11pt;font-weight:900;line-height:1.1;margin-top:0.4mm;word-break:break-all;text-align:center;max-width:18mm}` +
        `.tl-barcode-box{flex:1;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;margin-top:0.5mm}` +
        `.tl-code-img{max-width:18.5mm;max-height:20mm;object-fit:contain;display:block}` +
        `.tl-sku{font-size:4.8pt;font-weight:700;margin-top:0.5mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:18.5mm;text-align:center}` +
        `.tl-brand{width:100%;background:#000;color:#fff;font-size:4.8pt;font-weight:700;text-align:center;padding:0.6mm 0;letter-spacing:0.3mm}` +
        `.tl-kanan{flex:1;height:37mm;display:flex;flex-direction:column;overflow:hidden}` +
        `.tl-nama-box{flex:1.2;display:flex;align-items:center;justify-content:center;padding:1.2mm 2mm;border-bottom:0.8pt dashed #000;overflow:hidden}` +
        `.tl-nama{font-size:9.5pt;font-weight:800;text-align:center;line-height:1.25;word-break:break-word;max-height:21mm;overflow:hidden}` +
        `.tl-so-section{height:15mm;min-height:15mm;display:flex;align-items:center;justify-content:center;background:#fafafa;padding:0.8mm 1.5mm;overflow:hidden}` +
        `.tl-so-inner{width:100%;display:flex;flex-direction:column;align-items:center}.tl-so-title{font-size:6pt;font-weight:700;color:#333;text-transform:uppercase}` +
        `.tl-so-qty{font-size:14pt;font-weight:900;line-height:1.1;margin:0.3mm 0;white-space:nowrap;overflow:hidden;max-width:35mm}.tl-so-tgl{font-size:6.5pt;font-weight:700;color:#222}` +
        `.tl-so-blank-box{height:15mm;min-height:15mm;border-top:0.8pt dashed #000}`;
    },
    async _executeThermalPrint(isPreview) {
      if (this.thermalSelectedItems.length === 0) return this.addToast('Pilih minimal 1 barang!', 'warning');
      const flatList = [];
      this.thermalSelectedItems.forEach(sku => {
        const item = this.masterItems.find(i => i.sku === sku);
        if (!item) return;
        const qty = parseInt(this.thermalPrintQty[sku]) || 1;
        for (let q = 0; q < qty; q++) flatList.push(item);
      });
      if (flatList.length === 0) return;

      const printWindow = window.open('', '_blank', 'width=360,height=500');
      if (!printWindow) return this.addToast('Gagal membuka jendela cetak. Izinkan popup di browser!', 'danger');
      printWindow.document.open();
      printWindow.document.write('<!DOCTYPE html><html><body style="font-family:sans-serif;padding:20px;text-align:center;"><h4>Menyiapkan Label Thermal...</h4></body></html>');
      printWindow.document.close();

      await this.ensureBarcodeLibraries();
      const codeImages = await Promise.all(flatList.map(itm => this._generateThermalCodeImage(itm.sku)));
      let labelsHtml = '';
      for (let i = 0; i < flatList.length; i++) labelsHtml += this._buildThermalLabelHtml(flatList[i], codeImages[i]);

      let css = this._buildThermalCSS(), previewBar = '';
      if (isPreview) {
        css += `@media print{.thermal-toolbar{display:none!important}}.thermal-toolbar{position:fixed;top:0;left:0;right:0;z-index:9999;background:#1d4ed8;color:#fff;padding:8px 12px;display:flex;justify-content:space-between;align-items:center;font-size:11px}` +
          `.thermal-toolbar button{border:none;padding:6px 12px;font-weight:700;border-radius:6px;cursor:pointer;font-size:11px}.btn-p{background:#fbbf24;color:#000}.btn-c{background:#dc2626;color:#fff;margin-left:6px}` +
          `@media screen{body{width:auto;padding-top:44px;background:#f3f4f6!important}.thermal-label{margin:8px auto;border:1.5px solid #1d4ed8!important;box-shadow:0 2px 8px rgba(0,0,0,0.15)}}`;
        previewBar = `<div class="thermal-toolbar"><b>Pratinjau 60x40mm (${flatList.length})</b><div><button class="btn-p" onclick="window.print()">Cetak</button><button class="btn-c" onclick="window.close()">Tutup</button></div></div>`;
      }
      const autoScript = isPreview ? '' : '<script>window.onload=function(){setTimeout(function(){window.print();window.close();},600);};<\/script>';
      printWindow.document.open();
      printWindow.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Thermal 60x40mm</title><style>${css}</style></head><body>${previewBar}${labelsHtml}${autoScript}</body></html>`);
      printWindow.document.close();
    },
    printThermalLabels() { this._executeThermalPrint(false); },
    previewThermalLabels() { this._executeThermalPrint(true); },
    _generateThermalCodeImage(sku) {
      return new Promise((resolve) => {
        const s = this.thermalSettings;
        try {
          if (s.codeType === 'qrcode' && typeof QRCode !== 'undefined') {
            QRCode.toDataURL(sku, { width: 110, margin: 1 }, (err, url) => resolve(err ? '' : url));
          } else if (typeof JsBarcode !== 'undefined') {
            const canvas = document.createElement('canvas');
            JsBarcode(canvas, sku, { format: 'CODE128', width: 1.1, height: 52, displayValue: false, margin: 1 });
            resolve(canvas.toDataURL('image/png'));
          } else resolve('');
        } catch (e) { resolve(''); }
      });
    },

    // ================= FORMATTERS =================
    formatSelisih(val) {
      if (val === null || val === undefined || isNaN(val)) return '0';
      return parseFloat(val).toFixed(2).replace(/\.00$/, '');
    },
    formatDate(isoString) {
      if (!isoString) return '';
      try {
        const date = new Date(isoString);
        if (isNaN(date.getTime())) return '';
        return date.toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      } catch (e) { return ''; }
    }
  };
}
