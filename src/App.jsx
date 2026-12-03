import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Wallet, PlusCircle, CheckCircle, AlertCircle,
  Edit2, Trash2, Loader2, RefreshCw, FileText, Calendar,
  Search, ChevronLeft, ChevronRight, Lock, KeyRound, User,
  Camera, Image as ImageIcon, Link as LinkIcon,
  PieChart, Lightbulb,
  Download, Printer, LogOut, Eye, EyeOff, ShieldCheck,
  ArrowUpRight, ArrowDownLeft, Percent,
  ClipboardList, Clock, Receipt, Copy, Share2, Ban, ThumbsUp, XCircle
} from 'lucide-react';
import { Field, Segmented, Modal, StatTile, MoneyInput } from './ui';
import MonthlyTrend from './MonthlyTrend';

import {
  fetchAllTransactions, saveTransaction, removeTransaction,
  subscribeAuth, login, logout, fetchReceipt,
  fetchAllRequests, createRequest, updateRequest, approveRequest, completeRequest
} from './firebase';
import { compressImage } from './compressImage';
import { toFirebaseEmail } from './loginAccount';

// Sandi manager untuk akun bersama admin: membuka edit, hapus, approve, tolak, dan pemasukan.
// Hanya dicek di browser, bukan pengaman database.
const EDIT_PASSWORD = 'Agats@123';
// Login dengan username "manager" langsung mendapat semua akses tanpa sandi tambahan
const MANAGER_EMAIL = toFirebaseEmail('manager');

const CRITERIA_LIST = [
  "Pemeliharaan kendaraan bermotor, bahan bakar kendaraan bermotor, dan biaya tol",
  "Pembelian material kecil untuk pemeliharaan yang bersifat emergency",
  "Pemakaian perkakas dan peralatan",
  "Gas dan Air",
  "Pos dan Telekomunikasi",
  "Bahan makanan dan Konsumsi",
  "Alat dan Keperluan Kantor",
  "Barang Cetakan",
  "Pajak dan Retribusi",
  "Iuran, Abonemen, dan Iklan",
  "Penerbitan",
  "Biaya Keamanan",
  "Biaya Pemeliharaan Gedung",
  "Operasional",
  "Lain-Lain",
  "Pemasukan Kas"
];
const EXPENSE_CRITERIA = CRITERIA_LIST.filter(c => c !== 'Pemasukan Kas');

const TL_LIST = ['TL Teknik', 'TL Pelayanan Pelanggan', 'TL Transaksi Energi', 'TL K3L'];

// Sejak Desember 2026 hanya ada satu dompet. Nilai lama di database tidak diubah;
// transaksi lama tetap tampil dengan label dompet asalnya.
const MAIN_WALLET = 'cashcard';
const LEGACY_WALLETS = { 'Cash Card': 'Ops Kantor', 'Taktis': 'Taktis', 'Lisdes': 'Lisdes' };

const STATUS = {
  pending: { label: 'Menunggu approval', tone: 'bg-amber/15 text-amber', icon: Clock },
  approved: { label: 'Menunggu kwitansi', tone: 'bg-violet/15 text-violet', icon: Receipt },
  done: { label: 'Selesai', tone: 'bg-up/15 text-up', icon: CheckCircle },
  rejected: { label: 'Ditolak', tone: 'bg-down/15 text-down', icon: XCircle },
  cancelled: { label: 'Dibatalkan', tone: 'bg-white/10 text-muted', icon: Ban }
};

const REQUEST_FILTERS = [
  { value: 'pending', label: 'Menunggu' },
  { value: 'approved', label: 'Perlu kwitansi' },
  { value: 'done', label: 'Selesai' },
  { value: 'closed', label: 'Ditolak/batal' }
];

// Tanggal lokal (WIT), bukan UTC, supaya pagi hari tidak tercatat sebagai hari kemarin
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const emptyRequestForm = (requester = '') => ({
  requester, date: todayLocal(), criteria: 'Bahan makanan dan Konsumsi', description: '', amount: ''
});
const emptyIncomeForm = () => ({ date: todayLocal(), description: '', amount: '' });
const emptyExpenseForm = () => ({ date: todayLocal(), criteria: 'Bahan makanan dan Konsumsi', description: '', amount: '', photo: null });
const closedAuthModal = { show: false, pendingAction: null, data: null, password: '', error: '' };

export default function PettyCashApp() {
  // Login State
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isManager, setIsManager] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [loginData, setLoginData] = useState({ username: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // App States
  const [transactions, setTransactions] = useState([]);
  const [requests, setRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isScanning, setIsScanning] = useState(false);

  const [entryMode, setEntryMode] = useState('request');
  const [requestForm, setRequestForm] = useState(emptyRequestForm());
  const [incomeForm, setIncomeForm] = useState(emptyIncomeForm());
  const [expenseForm, setExpenseForm] = useState(emptyExpenseForm());
  const expenseFileInputRef = useRef(null);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const [mainMenu, setMainMenu] = useState('input');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;
  const [requestFilter, setRequestFilter] = useState('pending');
  const [requestTL, setRequestTL] = useState('all');

  const [isAuthorized, setIsAuthorized] = useState(false);
  const [authModal, setAuthModal] = useState(closedAuthModal);
  const [deleteModal, setDeleteModal] = useState({ show: false, id: null });
  const [editModal, setEditModal] = useState({ show: false, data: null });
  const [receiptPreview, setReceiptPreview] = useState({ show: false, dataUrl: null });
  const [hideBalance, setHideBalance] = useState(false);
  // Foto di jendela edit: url = yang ditampilkan, newPhoto = foto baru yang belum disimpan
  const [editReceipt, setEditReceipt] = useState({ url: null, newPhoto: null, isLoading: false, error: false });
  const editFileInputRef = useRef(null);

  // Jendela alur pengajuan
  const [waModal, setWaModal] = useState({ show: false, request: null, isNew: false });
  const [approveModal, setApproveModal] = useState({ show: false, request: null });
  const [rejectModal, setRejectModal] = useState({ show: false, request: null, reason: '', error: '' });
  const [cancelModal, setCancelModal] = useState({ show: false, request: null });
  const [completeModal, setCompleteModal] = useState({ show: false, request: null, amount: '', photo: null, error: '' });
  const completeFileInputRef = useRef(null);

  const currentDate = new Date();
  const [filterMonth, setFilterMonth] = useState(currentDate.getMonth() + 1);
  const [filterYear, setFilterYear] = useState(currentDate.getFullYear());

  const months = [
    { value: 1, label: 'Januari' }, { value: 2, label: 'Februari' }, { value: 3, label: 'Maret' },
    { value: 4, label: 'April' }, { value: 5, label: 'Mei' }, { value: 6, label: 'Juni' },
    { value: 7, label: 'Juli' }, { value: 8, label: 'Agustus' }, { value: 9, label: 'September' },
    { value: 10, label: 'Oktober' }, { value: 11, label: 'November' }, { value: 12, label: 'Desember' }
  ];

  const years = Array.from({ length: 5 }, (_, i) => currentDate.getFullYear() - 2 + i);

  useEffect(() => subscribeAuth((user) => {
    const manager = user?.email === MANAGER_EMAIL;
    setIsLoggedIn(!!user);
    setIsManager(manager);
    setEntryMode(manager ? 'expense' : 'request');
    setIsAuthReady(true);
    if (!user) {
      setIsAuthorized(false);
      setTransactions([]);
      setRequests([]);
    }
  }), []);

  useEffect(() => {
    if (isLoggedIn) refreshAll();
  }, [isLoggedIn]);

  useEffect(() => { setCurrentPage(1); }, [filterMonth, filterYear, searchQuery]);

  // Muat foto yang sudah ada saat jendela edit dibuka
  const editingTransaction = editModal.show ? editModal.data : null;
  const editingId = editingTransaction?.id;
  useEffect(() => {
    if (!editingId) {
      setEditReceipt({ url: null, newPhoto: null, isLoading: false, error: false });
      return undefined;
    }
    const { hasReceipt, receiptUrl } = editingTransaction;
    if (typeof receiptUrl === 'string' && receiptUrl.startsWith('http')) {
      setEditReceipt({ url: receiptUrl, newPhoto: null, isLoading: false, error: false });
      return undefined;
    }
    if (!hasReceipt) {
      setEditReceipt({ url: null, newPhoto: null, isLoading: false, error: false });
      return undefined;
    }
    let cancelled = false;
    setEditReceipt({ url: null, newPhoto: null, isLoading: true, error: false });
    fetchReceipt(editingId)
      .then(url => { if (!cancelled) setEditReceipt(prev => ({ ...prev, url, isLoading: false })); })
      .catch(error => {
        console.error("Gagal memuat foto:", error);
        if (!cancelled) setEditReceipt(prev => ({ ...prev, isLoading: false, error: true }));
      });
    return () => { cancelled = true; };
  }, [editingId]);

  const authErrorMessage = (error) => {
    if (error.code === 'auth/too-many-requests') return 'Terlalu banyak percobaan. Coba lagi nanti.';
    if (error.code === 'auth/network-request-failed') return 'Koneksi gagal. Periksa jaringan Anda.';
    return 'Username atau password salah.';
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setLoginError('');
    try {
      await login(loginData.username, loginData.password);
      setLoginData({ username: '', password: '' });
    } catch (error) {
      setLoginError(authErrorMessage(error));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error("Gagal keluar:", error);
      showToast("Gagal keluar. Periksa jaringan Anda.", "error");
    }
  };

  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: '', type: 'success' }), 4000);
  };

  const fetchTransactions = async () => {
    const data = await fetchAllTransactions();
    setTransactions(data.map(t => ({ ...t, id: t.id.toString(), amount: parseFloat(t.amount) })));
  };

  const fetchRequests = async () => {
    const data = await fetchAllRequests();
    setRequests(data.map(r => ({ ...r, amount: parseFloat(r.amount) })));
  };

  const refreshAll = async () => {
    setIsLoading(true);
    try {
      await Promise.all([fetchTransactions(), fetchRequests()]);
    } catch (error) {
      console.error("Gagal memuat:", error);
      showToast("Koneksi gagal. Periksa jaringan Anda.", "error");
    } finally {
      setIsLoading(false);
    }
  };

  // Jalankan satu perubahan data, tampilkan hasilnya, lalu muat ulang data
  const runAction = async (label, work, successMessage) => {
    setIsLoading(true);
    try {
      await work();
      showToast(successMessage, "success");
      await Promise.all([fetchTransactions(), fetchRequests()]);
      return true;
    } catch (error) {
      console.error(`Gagal ${label}:`, error);
      showToast(`Gagal: ${error.message}`, "error");
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const openReceipt = async (t) => {
    if (typeof t.receiptUrl === 'string' && t.receiptUrl.startsWith('http')) {
      setReceiptPreview({ show: true, dataUrl: t.receiptUrl });
      return;
    }
    setIsLoading(true);
    try {
      const dataUrl = await fetchReceipt(t.id);
      if (dataUrl) setReceiptPreview({ show: true, dataUrl });
      else showToast("Foto kwitansi tidak ditemukan.", "error");
    } catch (error) {
      console.error("Gagal memuat foto:", error);
      showToast("Gagal memuat foto kwitansi.", "error");
    } finally {
      setIsLoading(false);
    }
  };

  // ---------- Sandi manager ----------

  const openProtected = (action, item) => {
    if (action === 'edit') setEditModal({ show: true, data: item });
    if (action === 'delete') setDeleteModal({ show: true, id: item.id });
    if (action === 'approve') setApproveModal({ show: true, request: item });
    if (action === 'reject') setRejectModal({ show: true, request: item, reason: '', error: '' });
    if (action === 'income') setEntryMode('income');
  };

  const handleAuthSubmit = (e) => {
    e.preventDefault();
    if (authModal.password !== EDIT_PASSWORD) {
      setAuthModal(prev => ({ ...prev, error: 'Sandi salah.' }));
      return;
    }
    setIsAuthorized(true);
    const { pendingAction, data } = authModal;
    setAuthModal(closedAuthModal);
    openProtected(pendingAction, data);
    showToast("Akses diizinkan!", "success");
  };

  const triggerProtectedAction = (action, item) => {
    if (isManager || isAuthorized) openProtected(action, item);
    else setAuthModal({ ...closedAuthModal, show: true, pendingAction: action, data: item ?? null });
  };

  const changeEntryMode = (mode) => {
    if (mode === 'income') triggerProtectedAction('income');
    else if (mode === 'expense' && isManager) setEntryMode('expense');
    else setEntryMode('request');
  };

  // ---------- Teks WhatsApp ----------

  const plainRp = (value) => formatRp(value).replace(/ /g, ' ');

  const waText = (r) => {
    const lines = [
      '*PENGAJUAN CASH CARD*',
      `No: ${r.code}`,
      `Status: ${STATUS[r.status]?.label ?? r.status}`,
      '',
      `Pengaju: ${r.requester}`,
      `Tanggal: ${shortDate(r.date)}`,
      `Kriteria: ${r.criteria}`,
      `Uraian: ${r.description}`,
      `Nominal: ${plainRp(r.amount)}`
    ];
    if (r.approvedAt) lines.push(`Disetujui: ${shortDate(r.approvedAt)}`);
    if (r.status === 'done') {
      lines.push(`Nominal riil: ${plainRp(r.actualAmount)}`);
      if (r.amount - r.actualAmount > 0) lines.push(`Selisih kembali ke kas: ${plainRp(r.amount - r.actualAmount)}`);
    }
    if (r.status === 'rejected' && r.rejectReason) lines.push(`Alasan ditolak: ${r.rejectReason}`);
    if (r.status === 'cancelled' && r.cancelReason) lines.push(`Keterangan: ${r.cancelReason}`);
    lines.push('', `Cek aplikasi: ${window.location.origin}`);
    return lines.join('\n');
  };

  const copyWaText = async (r) => {
    const text = waText(r);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Cadangan untuk browser lama atau tanpa izin clipboard
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      if (!ok) { showToast("Gagal menyalin. Salin teksnya secara manual.", "error"); return; }
    }
    showToast("Teks disalin. Tempel di grup WA pengajuan.", "success");
  };

  const shareWaText = async (r) => {
    try {
      await navigator.share({ text: waText(r) });
    } catch (error) {
      if (error.name !== 'AbortError') copyWaText(r);
    }
  };

  // ---------- Pengajuan ----------

  const handleRequestSubmit = async (e) => {
    e.preventDefault();
    if (!requestForm.requester) { showToast("Pilih nama TL yang mengajukan.", "error"); return; }
    const amount = parseFloat(requestForm.amount);
    if (!requestForm.description.trim() || !(amount > 0)) { showToast("Isi uraian dan nominal pengajuan.", "error"); return; }

    const id = Date.now().toString();
    const [y, m, d] = todayLocal().split('-');
    const request = {
      id,
      code: `CC-${y.slice(2)}${m}${d}-${id.slice(-4)}`,
      requester: requestForm.requester,
      date: requestForm.date,
      criteria: requestForm.criteria,
      description: requestForm.description.trim(),
      amount,
      status: 'pending',
      createdAt: new Date().toISOString()
    };
    const saved = await runAction('mengajukan', () => createRequest(request), "Pengajuan terkirim. Menunggu approval.");
    if (saved) {
      setRequestForm(emptyRequestForm(requestForm.requester));
      setWaModal({ show: true, request, isNew: true });
    }
  };

  const handleIncomeSubmit = async (e) => {
    e.preventDefault();
    const amount = parseFloat(incomeForm.amount);
    if (!incomeForm.description.trim() || !(amount > 0)) { showToast("Isi uraian dan nominal pemasukan.", "error"); return; }
    const transaction = {
      id: Date.now().toString(),
      date: incomeForm.date,
      type: 'Pemasukan',
      wallet: MAIN_WALLET,
      petugas: 'Manager',
      criteria: 'Pemasukan Kas',
      amount,
      description: incomeForm.description.trim(),
      timestamp: new Date().toISOString(),
      hasReceipt: false
    };
    const saved = await runAction('mencatat pemasukan', () => saveTransaction(transaction), "Pemasukan tercatat!");
    if (saved) setIncomeForm(emptyIncomeForm());
  };

  // Pengeluaran langsung oleh manager: tanpa pengajuan dan approval, foto opsional
  const handleExpensePhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      setIsScanning(true);
      const photo = await compressImage(file);
      setExpenseForm(prev => ({ ...prev, photo }));
    } catch (error) {
      console.error("Gagal memproses foto:", error);
      showToast("Gagal memproses gambar.", "error");
    } finally {
      setIsScanning(false);
      if (expenseFileInputRef.current) expenseFileInputRef.current.value = '';
    }
  };

  const handleExpenseSubmit = async (e) => {
    e.preventDefault();
    if (!isManager) return;
    const amount = parseFloat(expenseForm.amount);
    if (!expenseForm.description.trim() || !(amount > 0)) { showToast("Isi uraian dan nominal pengeluaran.", "error"); return; }
    const transaction = {
      id: Date.now().toString(),
      date: expenseForm.date,
      type: 'Pengeluaran',
      wallet: MAIN_WALLET,
      petugas: 'Manager',
      criteria: expenseForm.criteria,
      amount,
      description: expenseForm.description.trim(),
      timestamp: new Date().toISOString(),
      hasReceipt: !!expenseForm.photo,
      receiptUrl: ''
    };
    const saved = await runAction('mencatat pengeluaran', () => saveTransaction(transaction, expenseForm.photo), "Pengeluaran tercatat!");
    if (saved) setExpenseForm(prev => ({ ...emptyExpenseForm(), criteria: prev.criteria }));
  };

  const confirmApprove = async () => {
    const r = approveModal.request;
    const transaction = {
      id: `req-${r.id}`,
      date: todayLocal(),
      type: 'Pengeluaran',
      wallet: MAIN_WALLET,
      petugas: r.requester,
      criteria: r.criteria,
      amount: r.amount,
      description: r.description,
      timestamp: new Date().toISOString(),
      requestId: r.id,
      requestCode: r.code,
      hasReceipt: false,
      receiptUrl: ''
    };
    const saved = await runAction('approve', () => approveRequest(r.id, transaction), "Pengajuan disetujui. Saldo sudah dipotong.");
    if (saved) {
      setApproveModal({ show: false, request: null });
      setWaModal({ show: true, request: { ...r, status: 'approved', approvedAt: new Date().toISOString() }, isNew: false });
    }
  };

  const confirmReject = async (e) => {
    e.preventDefault();
    const reason = rejectModal.reason.trim();
    if (!reason) { setRejectModal(prev => ({ ...prev, error: 'Isi alasan penolakan.' })); return; }
    const r = rejectModal.request;
    const fields = { status: 'rejected', rejectReason: reason, rejectedAt: new Date().toISOString() };
    const saved = await runAction('menolak', () => updateRequest(r.id, fields), "Pengajuan ditolak.");
    if (saved) {
      setRejectModal({ show: false, request: null, reason: '', error: '' });
      setWaModal({ show: true, request: { ...r, ...fields }, isNew: false });
    }
  };

  const confirmCancel = async () => {
    const r = cancelModal.request;
    const fields = { status: 'cancelled', cancelledAt: new Date().toISOString(), cancelReason: 'Dibatalkan oleh pengaju' };
    const saved = await runAction('membatalkan', () => updateRequest(r.id, fields), "Pengajuan dibatalkan.");
    if (saved) setCancelModal({ show: false, request: null });
  };

  const openComplete = (r) => setCompleteModal({ show: true, request: r, amount: String(r.amount), photo: null, error: '' });

  const handleCompletePhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      setIsScanning(true);
      const photo = await compressImage(file);
      setCompleteModal(prev => ({ ...prev, photo, error: '' }));
    } catch (error) {
      console.error("Gagal memproses foto:", error);
      showToast("Gagal memproses gambar.", "error");
    } finally {
      setIsScanning(false);
      if (completeFileInputRef.current) completeFileInputRef.current.value = '';
    }
  };

  const confirmComplete = async (e) => {
    e.preventDefault();
    const r = completeModal.request;
    const actual = parseFloat(completeModal.amount);
    if (!completeModal.photo) { setCompleteModal(prev => ({ ...prev, error: 'Ambil foto kwitansi dulu.' })); return; }
    if (!(actual > 0)) { setCompleteModal(prev => ({ ...prev, error: 'Isi nominal sesuai kwitansi.' })); return; }
    if (actual > r.amount) { setCompleteModal(prev => ({ ...prev, error: `Nominal riil tidak boleh lebih dari ${formatRp(r.amount)}. Ajukan lagi untuk kekurangannya.` })); return; }
    const saved = await runAction('menyimpan kwitansi', () => completeRequest(r, actual, completeModal.photo), "Kwitansi tersimpan. Pengajuan selesai.");
    if (saved) {
      setCompleteModal({ show: false, request: null, amount: '', photo: null, error: '' });
      setWaModal({ show: true, request: { ...r, status: 'done', actualAmount: actual }, isNew: false });
    }
  };

  // ---------- Jurnal ----------

  const handleEditPhoto = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      setIsScanning(true);
      const newPhoto = await compressImage(file);
      setEditReceipt(prev => ({ ...prev, newPhoto, error: false }));
    } catch (error) {
      console.error("Gagal memproses foto:", error);
      showToast("Gagal memproses gambar.", "error");
    } finally {
      setIsScanning(false);
      if (editFileInputRef.current) editFileInputRef.current.value = '';
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    const updatedData = {
      ...editModal.data,
      amount: parseFloat(editModal.data.amount),
      criteria: editModal.data.type === 'Pemasukan' ? 'Pemasukan Kas' : editModal.data.criteria,
      timestamp: new Date().toISOString()
    };
    if (editReceipt.newPhoto) {
      updatedData.hasReceipt = true;
      updatedData.receiptUrl = ''; // Foto baru menggantikan link ImgBB lama, kalau ada
    }
    const saved = await runAction('mengedit', () => saveTransaction(updatedData, editReceipt.newPhoto), "Transaksi diperbarui!");
    // Jendela tetap terbuka kalau gagal, supaya isian dan foto baru tidak hilang
    if (saved) setEditModal({ show: false, data: null });
  };

  const confirmDelete = async () => {
    const t = transactions.find(x => x.id === deleteModal.id);
    if (!t) return;
    const saved = await runAction('menghapus', () => removeTransaction(t.id, t.requestId), "Transaksi dihapus!");
    if (saved) setDeleteModal({ show: false, id: null });
  };

  const periodData = useMemo(() => {
    const allDataUpToPeriod = [...transactions].sort((a, b) => new Date(a.date) - new Date(b.date));
    const filteredJournal = allDataUpToPeriod.filter(t => {
      const tDate = new Date(t.date);
      return tDate.getMonth() + 1 === filterMonth && tDate.getFullYear() === filterYear;
    });

    const summary = { pemasukan: 0, pengeluaran: 0 };
    filteredJournal.forEach(t => {
      if (t.type === 'Pemasukan') summary.pemasukan += t.amount;
      else summary.pengeluaran += t.amount;
    });
    return { allDataUpToPeriod, filteredJournal, summary };
  }, [transactions, filterMonth, filterYear]);

  const processedJournalData = useMemo(() => {
    const query = searchQuery.toLowerCase();
    const searched = periodData.filteredJournal.filter(t =>
      t.description.toLowerCase().includes(query) ||
      (t.criteria && t.criteria.toLowerCase().includes(query)) ||
      (t.petugas && t.petugas.toLowerCase().includes(query)) ||
      (t.requestCode && t.requestCode.toLowerCase().includes(query))
    );
    // Tampilan jurnal: terbaru di atas. Ekspor dan cetak (all) tetap urut kronologis.
    const newestFirst = [...searched].sort((a, b) => (new Date(b.date) - new Date(a.date)) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    const totalPages = Math.ceil(searched.length / ITEMS_PER_PAGE) || 1;
    const paginated = newestFirst.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);
    return { all: searched, data: paginated, totalPages, totalItems: searched.length };
  }, [periodData, searchQuery, currentPage]);

  // Saldo satu dompet = semua transaksi (termasuk tiga dompet lama) sampai akhir periode
  const balance = useMemo(() => {
    const endOfPeriod = new Date(filterYear, filterMonth, 0, 23, 59, 59);
    return transactions.reduce((sum, t) => (new Date(t.date) <= endOfPeriod ? sum + (t.type === 'Pemasukan' ? t.amount : -t.amount) : sum), 0);
  }, [transactions, filterMonth, filterYear]);

  const currentBalance = useMemo(
    () => transactions.reduce((sum, t) => sum + (t.type === 'Pemasukan' ? t.amount : -t.amount), 0),
    [transactions]
  );

  const requestCounts = useMemo(() => {
    const counts = { pending: 0, approved: 0, pendingAmount: 0 };
    requests.forEach(r => {
      if (r.status === 'pending') { counts.pending += 1; counts.pendingAmount += r.amount; }
      if (r.status === 'approved') counts.approved += 1;
    });
    return counts;
  }, [requests]);

  const visibleRequests = useMemo(() => {
    const inPeriod = (r) => {
      const d = new Date(r.date);
      return d.getMonth() + 1 === filterMonth && d.getFullYear() === filterYear;
    };
    return requests
      .filter(r => {
        if (requestTL !== 'all' && r.requester !== requestTL) return false;
        if (requestFilter === 'pending' || requestFilter === 'approved') return r.status === requestFilter;
        if (requestFilter === 'done') return r.status === 'done' && inPeriod(r);
        return (r.status === 'rejected' || r.status === 'cancelled') && inPeriod(r);
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [requests, requestFilter, requestTL, filterMonth, filterYear]);

  const analysisData = useMemo(() => {
    const totalPengeluaran = periodData.summary.pengeluaran;
    const totalPemasukan = periodData.summary.pemasukan;
    const kriteriaMap = {};
    const tlMap = {};
    periodData.filteredJournal.forEach(t => {
      if (t.type !== 'Pengeluaran') return;
      kriteriaMap[t.criteria] = (kriteriaMap[t.criteria] || 0) + t.amount;
      const who = TL_LIST.includes(t.petugas) ? t.petugas
        : t.petugas === 'Manager' ? 'Manager (input langsung)'
        : 'Data lama (sebelum pengajuan)';
      tlMap[who] = (tlMap[who] || 0) + t.amount;
    });
    const toList = (map) => Object.entries(map).map(([name, amount]) => ({
      name, amount, percentage: totalPengeluaran > 0 ? (amount / totalPengeluaran) * 100 : 0
    })).sort((a, b) => b.amount - a.amount);
    const kriteriaList = toList(kriteriaMap);
    const tlList = toList(tlMap);
    return {
      totalPengeluaran, totalPemasukan, kriteriaList, tlList,
      topKriteria: kriteriaList[0] ?? null,
      topTL: tlList.find(item => TL_LIST.includes(item.name)) ?? null
    };
  }, [periodData]);

  const monthlyTrend = useMemo(() => {
    const totals = months.map(() => 0);
    transactions.forEach(t => {
      const tDate = new Date(t.date);
      if (t.type === 'Pengeluaran' && tDate.getFullYear() === filterYear) totals[tDate.getMonth()] += t.amount;
    });
    const now = new Date();
    return months.map((m, i) => ({
      label: m.label.slice(0, 3),
      fullLabel: `${m.label} ${filterYear}`,
      // Bulan yang belum berjalan tidak digambar sebagai nol
      value: filterYear > now.getFullYear() || (filterYear === now.getFullYear() && i > now.getMonth()) ? null : totals[i]
    }));
  }, [transactions, filterYear]);

  const formatRp = (num) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(num);
  const shortDate = (value) => new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  const monthLabel = months.find(m => m.value === filterMonth).label;

  // Saldo berjalan satu dompet untuk setiap baris
  const withRunningBalance = (rows) => rows.map(t => {
    const tDate = new Date(t.date);
    let runBal = 0;
    periodData.allDataUpToPeriod.forEach(pt => {
      const ptDate = new Date(pt.date);
      if (ptDate < tDate || (ptDate.getTime() === tDate.getTime() && pt.id <= t.id)) runBal += pt.type === 'Pemasukan' ? pt.amount : -pt.amount;
    });
    return { ...t, runBal };
  });

  const escapeHtml = (text) => String(text ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  const handleExportExcel = () => {
    const dataToExport = withRunningBalance(processedJournalData.all);
    let csvContent = "﻿Tanggal,Uraian,Kriteria,Pengaju,Pemasukan,Pengeluaran,Saldo Akhir\n";
    dataToExport.forEach(row => {
      const date = new Date(row.date).toLocaleDateString('id-ID');
      const desc = `"${row.description.replace(/"/g, '""')}"`;
      const crit = `"${row.criteria && row.criteria !== 'Pemasukan Kas' ? row.criteria : ''}"`;
      const who = `"${(row.petugas || LEGACY_WALLETS[row.wallet] || '').replace(/"/g, '""')}"`;
      const pem = row.type === 'Pemasukan' ? row.amount : 0;
      const peng = row.type === 'Pengeluaran' ? row.amount : 0;
      csvContent += `${date},${desc},${crit},${who},${pem},${peng},${row.runBal}\n`;
    });
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.setAttribute("href", URL.createObjectURL(blob));
    link.setAttribute("download", `Jurnal_Cash_Card_${monthLabel}_${filterYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast("Data diekspor ke Excel!", "success");
  };

  const handleExportPDF = () => {
    const dataToExport = withRunningBalance(processedJournalData.all);
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
      <html>
        <head>
          <title>Jurnal Cash Card - ${monthLabel} ${filterYear}</title>
          <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 30px; color: #333; }
            .header { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #0f766e; padding-bottom: 15px; }
            .header h1 { margin: 0; color: #0f766e; font-size: 22px; }
            .header p { margin: 5px 0 0; font-size: 14px; color: #666; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; }
            th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
            th { background-color: #f8fafc; color: #0f766e; }
            .text-right { text-align: right; }
            .font-bold { font-weight: bold; }
            .text-green { color: #16a34a; }
            .text-red { color: #dc2626; }
            .criteria { display: block; font-size: 10px; color: #64748b; margin-top: 4px; }
            @media print { body { padding: 0; } @page { margin: 1cm; } }
          </style>
        </head>
        <body>
          <div class="header"><h1>Buku Jurnal Kas Kecil - Cash Card</h1><p>Periode: ${monthLabel} ${filterYear}</p></div>
          <table>
            <thead>
              <tr><th width="12%">Tanggal</th><th width="40%">Uraian / Keterangan</th><th width="16%" class="text-right">Pemasukan</th><th width="16%" class="text-right">Pengeluaran</th><th width="16%" class="text-right">Saldo Akhir</th></tr>
            </thead>
            <tbody>
              ${dataToExport.length === 0 ? `<tr><td colspan="5" style="text-align:center">Tidak ada transaksi pada periode ini.</td></tr>` : ''}
              ${dataToExport.map(t => `
                <tr>
                  <td>${shortDate(t.date)}</td>
                  <td><span class="font-bold">${escapeHtml(t.description)}</span>${t.criteria && t.criteria !== 'Pemasukan Kas' ? `<span class="criteria">${escapeHtml(t.criteria)}${t.petugas ? ` · ${escapeHtml(t.petugas)}` : ''}</span>` : ''}</td>
                  <td class="text-right text-green">${t.type === 'Pemasukan' ? formatRp(t.amount) : '-'}</td>
                  <td class="text-right text-red">${t.type === 'Pengeluaran' ? formatRp(t.amount) : '-'}</td>
                  <td class="text-right font-bold">${formatRp(t.runBal)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <p style="text-align: right; margin-top: 30px; font-size: 11px; color: #94a3b8;">Dicetak pada: ${new Date().toLocaleString('id-ID')}</p>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => { printWindow.print(); printWindow.close(); }, 300);
  };

  const brandMark = () => (
    <div className="w-12 h-12 flex-none rounded-2xl bg-lime text-ink flex items-center justify-center">
      <Wallet className="w-6 h-6" />
    </div>
  );

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-lime animate-spin" />
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="enter w-full max-w-[400px] card p-7 sm:p-9">
          {brandMark()}
          <h1 className="mt-6 text-2xl font-bold tracking-tight">Petty Cash ULP</h1>
          <p className="mt-1 text-sm text-muted">Sistem pengelolaan kas kecil Agats</p>

          <form onSubmit={handleLogin} className="mt-8 space-y-5">
            <Field label="Username" htmlFor="login-username">
              <div className="relative">
                <User className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
                <input id="login-username" type="text" required autoComplete="username" value={loginData.username} onChange={e => setLoginData({ ...loginData, username: e.target.value })} className="input !pl-11" placeholder="Masukkan username" />
              </div>
            </Field>
            <Field label="Password" htmlFor="login-password">
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
                <input id="login-password" type={showPassword ? "text" : "password"} required autoComplete="current-password" value={loginData.password} onChange={e => setLoginData({ ...loginData, password: e.target.value })} className="input !pl-11 !pr-12" placeholder="••••••••" />
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'} className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-faint hover:text-fg">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </Field>

            {loginError && (
              <div role="alert" className="p-3 bg-down/10 rounded-xl flex items-center gap-2 text-down text-sm font-medium">
                <AlertCircle className="w-4 h-4 flex-none" /> {loginError}
              </div>
            )}

            <button type="submit" disabled={isLoggingIn} className="btn-primary w-full">
              {isLoggingIn ? <Loader2 className="w-5 h-5 animate-spin" /> : <ShieldCheck className="w-5 h-5" />}
              {isLoggingIn ? 'Memverifikasi...' : 'Masuk'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const money = (value) => (hideBalance ? 'Rp ••••••' : formatRp(value));
  const hasReceipt = (t) => t.hasReceipt || (typeof t.receiptUrl === 'string' && t.receiptUrl.startsWith('http'));
  const journalRows = withRunningBalance(processedJournalData.data);
  const netFlow = analysisData.totalPemasukan - analysisData.totalPengeluaran;
  const absorption = analysisData.totalPemasukan > 0 ? (analysisData.totalPengeluaran / analysisData.totalPemasukan) * 100 : 0;
  const pendingBadge = requestCounts.pending > 0 ? (
    <span className="tabular min-w-5 h-5 px-1.5 rounded-full bg-down text-ink text-[11px] font-bold inline-flex items-center justify-center">{requestCounts.pending}</span>
  ) : null;

  const navItems = [
    { value: 'input', icon: PlusCircle, label: 'Ajukan' },
    { value: 'requests', icon: ClipboardList, label: <>Pengajuan{pendingBadge}</> },
    { value: 'journal', icon: FileText, label: 'Jurnal' },
    { value: 'analysis', icon: PieChart, label: 'Analisa' }
  ];

  const openRequests = (filter) => {
    setRequestFilter(filter);
    setMainMenu('requests');
  };

  const periodPicker = (className) => (
    <div className={`flex items-center gap-2 h-11 px-3.5 bg-raised rounded-2xl ${className}`}>
      <Calendar className="w-4 h-4 flex-none text-lime" />
      <select aria-label="Bulan" value={filterMonth} onChange={(e) => setFilterMonth(parseInt(e.target.value))} className="flex-1 min-w-0 bg-transparent text-sm font-semibold outline-none">
        {months.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
      </select>
      <span className="w-px h-4 bg-line" />
      <select aria-label="Tahun" value={filterYear} onChange={(e) => setFilterYear(parseInt(e.target.value))} className="bg-transparent text-sm font-semibold outline-none">
        {years.map(y => <option key={y} value={y}>{y}</option>)}
      </select>
    </div>
  );

  const statusBadge = (status) => {
    const meta = STATUS[status] ?? STATUS.pending;
    const Icon = meta.icon;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${meta.tone}`}>
        <Icon className="w-3.5 h-3.5" /> {meta.label}
      </span>
    );
  };

  const rowActions = (t) => (
    <div className="flex items-center gap-1.5">
      <button onClick={() => triggerProtectedAction('edit', t)} aria-label={`Edit ${t.description}`} title="Edit" className="icon-btn !w-10 !h-10 !bg-transparent hover:!bg-raised text-muted hover:text-fg"><Edit2 className="w-4 h-4" /></button>
      <button onClick={() => triggerProtectedAction('delete', t)} aria-label={`Hapus ${t.description}`} title="Hapus" className="icon-btn !w-10 !h-10 !bg-transparent hover:!bg-down/15 text-muted hover:text-down"><Trash2 className="w-4 h-4" /></button>
    </div>
  );

  const receiptButton = (t) => hasReceipt(t) ? (
    <button onClick={() => openReceipt(t)} aria-label={`Lihat kwitansi ${t.description}`} title="Lihat foto kwitansi" className="icon-btn !w-10 !h-10 !bg-lime/10 text-lime hover:!bg-lime/20">
      <ImageIcon className="w-4 h-4" />
    </button>
  ) : t.type === 'Pengeluaran' ? (
    <button onClick={() => triggerProtectedAction('edit', t)} aria-label={`Tambah foto kwitansi ${t.description}`} title="Tambah foto kwitansi" className="icon-btn !w-10 !h-10 !bg-transparent hover:!bg-raised text-muted hover:text-fg">
      <Camera className="w-4 h-4" />
    </button>
  ) : null;

  // Label kecil di jurnal: kode pengajuan untuk data baru, nama dompet untuk data lama
  const sourceTag = (t) => {
    if (t.requestCode) return <span className="px-1.5 py-0.5 rounded-md bg-lime/10 text-lime text-[11px] font-semibold">{t.requestCode}</span>;
    if (LEGACY_WALLETS[t.wallet]) return <span className="px-1.5 py-0.5 rounded-md bg-white/[0.07] text-muted text-[11px] font-semibold">{LEGACY_WALLETS[t.wallet]}</span>;
    return null;
  };

  const requestCard = (r) => {
    const waButton = (
      <button onClick={() => setWaModal({ show: true, request: r, isNew: false })} className="btn-quiet !min-h-11 !px-3.5 !text-[13px]" aria-label={`Salin teks WA ${r.code}`}>
        <Copy className="w-4 h-4 text-lime" /> Teks WA
      </button>
    );
    return (
      <li key={r.id} className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-muted">{r.code}</span>
          {statusBadge(r.status)}
        </div>
        <div className="mt-3 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-semibold break-words">{r.description}</p>
            <p className="mt-1 text-xs text-muted">{r.requester} · {shortDate(r.date)}</p>
            <p className="mt-0.5 text-xs text-faint">{r.criteria}</p>
          </div>
          <div className="flex-none text-right">
            <p className="tabular text-lg font-bold">{formatRp(r.status === 'done' ? r.actualAmount : r.amount)}</p>
            {r.status === 'done' && r.amount !== r.actualAmount && (
              <p className="tabular text-xs text-muted">dari {formatRp(r.amount)}<span className="block text-up">kembali {formatRp(r.amount - r.actualAmount)}</span></p>
            )}
          </div>
        </div>

        {(r.approvedAt || r.rejectReason || r.cancelReason) && (
          <div className="mt-3 text-xs text-muted space-y-0.5">
            {r.approvedAt && <p>Disetujui {shortDate(r.approvedAt)}{r.completedAt ? ` · Kwitansi masuk ${shortDate(r.completedAt)}` : ''}</p>}
            {r.status === 'rejected' && r.rejectReason && <p className="text-down">Alasan ditolak: {r.rejectReason}</p>}
            {r.status === 'cancelled' && r.cancelReason && <p>{r.cancelReason}</p>}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {r.status === 'pending' && (
            <>
              <button onClick={() => triggerProtectedAction('approve', r)} className="btn-primary !min-h-11 !px-4 !text-[13px]"><ThumbsUp className="w-4 h-4" /> Approve</button>
              <button onClick={() => triggerProtectedAction('reject', r)} className="btn-quiet !min-h-11 !px-3.5 !text-[13px] hover:!text-down"><XCircle className="w-4 h-4" /> Tolak</button>
              <button onClick={() => setCancelModal({ show: true, request: r })} className="btn-quiet !min-h-11 !px-3.5 !text-[13px] !bg-transparent hover:!bg-raised text-muted"><Ban className="w-4 h-4" /> Batalkan</button>
            </>
          )}
          {r.status === 'approved' && (
            <button onClick={() => openComplete(r)} className="btn-primary !min-h-11 !px-4 !text-[13px]"><Camera className="w-4 h-4" /> Unggah kwitansi</button>
          )}
          {r.status === 'done' && r.transactionId && (
            <button onClick={() => openReceipt({ id: r.transactionId })} className="btn-quiet !min-h-11 !px-3.5 !text-[13px]"><ImageIcon className="w-4 h-4 text-lime" /> Lihat kwitansi</button>
          )}
          <span className="sm:ml-auto">{waButton}</span>
        </div>
      </li>
    );
  };

  const approveTarget = approveModal.request;
  const completeTarget = completeModal.request;
  const completeActual = parseFloat(completeModal.amount) || 0;

  return (
    <div className="min-h-screen pb-28 md:pb-12">
      <input type="file" accept="image/*" ref={completeFileInputRef} onChange={handleCompletePhoto} className="hidden" />

      <header className="max-w-[1240px] mx-auto px-4 sm:px-6 pt-5 md:pt-7">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 lg:w-[280px]">
            {brandMark()}
            <div className="min-w-0">
              <h1 className="text-base font-bold truncate">Cash Card</h1>
              <p className="text-xs text-muted truncate">{isManager ? <span className="text-lime font-semibold">Masuk sebagai Manager</span> : 'Petty Cash ULP Agats'}</p>
            </div>
          </div>

          <Segmented label="Menu utama" className="hidden md:flex flex-none" value={mainMenu} onChange={setMainMenu} options={navItems} />

          <div className="flex items-center justify-end gap-2 lg:w-[280px]">
            {periodPicker('hidden lg:flex')}
            <button onClick={handleLogout} className="icon-btn hover:!text-down" aria-label="Keluar dari akun" title="Keluar dari akun"><LogOut className="w-[18px] h-[18px]" /></button>
          </div>
        </div>
        {periodPicker('lg:hidden mt-4')}
      </header>

      <main className="max-w-[1240px] mx-auto px-4 sm:px-6 mt-5 md:mt-7">

        {mainMenu === 'input' && (
          <div className="enter grid grid-cols-1 lg:grid-cols-[400px_minmax(0,1fr)] gap-5 items-start">
            <div className="space-y-4 min-w-0 lg:sticky lg:top-6">
              <section aria-label="Saldo Cash Card" className="card-hero p-5 sm:p-6">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-fg/75">Saldo Cash Card</p>
                  <button onClick={() => setHideBalance(!hideBalance)} aria-label={hideBalance ? 'Tampilkan saldo' : 'Sembunyikan saldo'} className="w-9 h-9 -mr-1.5 flex items-center justify-center text-fg/70 hover:text-fg">
                    {hideBalance ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                  </button>
                </div>
                <p className={`tabular mt-1 text-[34px] sm:text-[38px] leading-tight font-bold tracking-tight ${balance < 0 && !hideBalance ? 'text-down' : ''}`}>{money(balance)}</p>
                <p className="mt-1 text-xs text-fg/65">Sampai akhir {monthLabel} {filterYear}</p>

                <div className="mt-5 grid grid-cols-2 gap-4">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-fg/70"><ArrowDownLeft className="w-3.5 h-3.5 text-up" /> Masuk bulan ini</p>
                    <p className="tabular mt-1 text-sm font-bold truncate">{money(periodData.summary.pemasukan)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-fg/70"><ArrowUpRight className="w-3.5 h-3.5 text-down" /> Keluar bulan ini</p>
                    <p className="tabular mt-1 text-sm font-bold truncate">{money(periodData.summary.pengeluaran)}</p>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-4 gap-px rounded-2xl overflow-hidden">
                  {[
                    isManager
                      ? { label: 'Keluar', icon: ArrowUpRight, onClick: () => setEntryMode('expense') }
                      : { label: 'Ajukan', icon: PlusCircle, onClick: () => setEntryMode('request') },
                    { label: 'Masuk', icon: ArrowDownLeft, onClick: () => changeEntryMode('income') },
                    { label: 'Pengajuan', icon: ClipboardList, onClick: () => setMainMenu('requests') },
                    { label: 'Jurnal', icon: FileText, onClick: () => setMainMenu('journal') }
                  ].map(action => (
                    <button key={action.label} onClick={action.onClick} className="flex flex-col items-center justify-center gap-1.5 h-[68px] bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold transition-colors">
                      <action.icon className="w-[18px] h-[18px] text-lime" />
                      {action.label}
                    </button>
                  ))}
                </div>
              </section>

              <section aria-label="Status pengajuan" className="grid grid-cols-2 gap-2.5">
                <button onClick={() => openRequests('pending')} className="card !rounded-[20px] p-4 text-left hover:bg-raised transition-colors">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-muted"><Clock className="w-3.5 h-3.5 text-amber" /> Menunggu approval</span>
                  <span className="tabular block mt-1.5 text-2xl font-bold">{requestCounts.pending}</span>
                  <span className="tabular block text-xs text-muted truncate">{formatRp(requestCounts.pendingAmount)}</span>
                </button>
                <button onClick={() => openRequests('approved')} className="card !rounded-[20px] p-4 text-left hover:bg-raised transition-colors">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-muted"><Receipt className="w-3.5 h-3.5 text-violet" /> Menunggu kwitansi</span>
                  <span className="tabular block mt-1.5 text-2xl font-bold">{requestCounts.approved}</span>
                  <span className="block text-xs text-muted truncate">Sudah memotong saldo</span>
                </button>
              </section>
            </div>

            <section className="card p-5 sm:p-7 min-w-0">
              <div className="overflow-x-auto hide-scrollbar -mx-1 px-1">
                <Segmented label="Jenis input" className="min-w-max" value={entryMode} onChange={changeEntryMode} options={[
                  ...(isManager ? [{ value: 'expense', label: 'Pengeluaran' }] : []),
                  { value: 'request', label: 'Pengajuan TL' },
                  { value: 'income', label: 'Pemasukan', icon: isManager || isAuthorized ? null : Lock }
                ]} />
              </div>

              {entryMode === 'expense' && isManager ? (
                <form onSubmit={handleExpenseSubmit} className="mt-6 space-y-5">
                  <div>
                    <h2 className="text-lg font-bold">Catat pengeluaran</h2>
                    <p className="mt-0.5 text-xs text-muted">Langsung memotong saldo, tanpa pengajuan dan approval.</p>
                  </div>

                  <div>
                    <label htmlFor="expense-amount" className="block text-xs font-semibold text-muted mb-2">Nominal</label>
                    <div className="flex items-baseline gap-2 px-4 py-3 bg-raised rounded-2xl border border-transparent focus-within:border-lime transition-colors">
                      <span className="text-xl font-bold text-faint">Rp</span>
                      <MoneyInput id="expense-amount" required placeholder="0" value={expenseForm.amount} onChange={amount => setExpenseForm({ ...expenseForm, amount })} className="tabular w-full min-w-0 bg-transparent text-[28px] font-bold tracking-tight outline-none placeholder:text-faint" />
                    </div>
                  </div>

                  <Field label="Uraian / keterangan" htmlFor="expense-description">
                    <input id="expense-description" type="text" required placeholder="Contoh: Beli token listrik kantor" value={expenseForm.description} onChange={e => setExpenseForm({ ...expenseForm, description: e.target.value })} className="input" />
                  </Field>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <Field label="Tanggal" htmlFor="expense-date">
                      <input id="expense-date" type="date" required value={expenseForm.date} onChange={e => setExpenseForm({ ...expenseForm, date: e.target.value })} className="input" />
                    </Field>
                    <Field label="Kriteria pengeluaran" htmlFor="expense-criteria">
                      <select id="expense-criteria" value={expenseForm.criteria} onChange={e => setExpenseForm({ ...expenseForm, criteria: e.target.value })} className="input">
                        {EXPENSE_CRITERIA.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </Field>
                  </div>

                  <input type="file" accept="image/*" ref={expenseFileInputRef} onChange={handleExpensePhoto} className="hidden" />
                  {expenseForm.photo ? (
                    <div className="flex items-center gap-3 p-3 bg-raised rounded-2xl">
                      <img src={expenseForm.photo} alt="Foto kwitansi terlampir" className="w-14 h-14 flex-none rounded-xl object-cover" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold">Kwitansi terlampir</p>
                        <p className="mt-0.5 text-xs text-muted">Ikut tersimpan bersama transaksi.</p>
                      </div>
                      <button type="button" onClick={() => setExpenseForm(prev => ({ ...prev, photo: null }))} aria-label="Hapus foto kwitansi" className="icon-btn !bg-transparent hover:!bg-down/15 hover:text-down"><XCircle className="w-5 h-5" /></button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => expenseFileInputRef.current?.click()} disabled={isScanning} className="w-full min-h-[60px] flex items-center justify-center gap-2.5 rounded-2xl border border-dashed border-white/20 text-sm font-semibold text-muted hover:text-fg hover:border-lime transition-colors disabled:opacity-60">
                      {isScanning ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5 text-lime" />}
                      {isScanning ? 'Memproses foto...' : 'Foto kwitansi (opsional)'}
                    </button>
                  )}

                  <button type="submit" disabled={isLoading || isScanning} className="btn-primary w-full">
                    {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                    {isLoading ? 'Menyimpan...' : 'Simpan pengeluaran'}
                  </button>
                </form>
              ) : entryMode === 'request' ? (
                <form onSubmit={handleRequestSubmit} className="mt-6 space-y-5">
                  <div>
                    <h2 className="text-lg font-bold">Ajukan pengeluaran</h2>
                    <p className="mt-0.5 text-xs text-muted">Saldo baru dipotong setelah manager approve.</p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-muted mb-2">Pengaju</p>
                    <div className="flex flex-wrap gap-2">
                      {TL_LIST.map(tl => (
                        <button key={tl} type="button" aria-pressed={requestForm.requester === tl} onClick={() => setRequestForm({ ...requestForm, requester: tl })} className={`min-h-11 px-4 rounded-full text-sm font-semibold border transition-colors ${requestForm.requester === tl ? 'bg-lime/15 border-lime text-lime' : 'border-line text-muted hover:text-fg hover:border-white/20'}`}>{tl}</button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="amount" className="block text-xs font-semibold text-muted mb-2">Nominal yang diajukan</label>
                    <div className="flex items-baseline gap-2 px-4 py-3 bg-raised rounded-2xl border border-transparent focus-within:border-lime transition-colors">
                      <span className="text-xl font-bold text-faint">Rp</span>
                      <MoneyInput id="amount" required placeholder="0" value={requestForm.amount} onChange={amount => setRequestForm({ ...requestForm, amount })} className="tabular w-full min-w-0 bg-transparent text-[28px] font-bold tracking-tight outline-none placeholder:text-faint" />
                    </div>
                  </div>

                  <Field label="Uraian / keperluan" htmlFor="description">
                    <input id="description" type="text" required placeholder="Contoh: Beli oli genset PLTD" value={requestForm.description} onChange={e => setRequestForm({ ...requestForm, description: e.target.value })} className="input" />
                  </Field>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <Field label="Tanggal pengajuan" htmlFor="date">
                      <input id="date" type="date" required value={requestForm.date} onChange={e => setRequestForm({ ...requestForm, date: e.target.value })} className="input" />
                    </Field>
                    <Field label="Kriteria pengeluaran" htmlFor="criteria">
                      <select id="criteria" value={requestForm.criteria} onChange={e => setRequestForm({ ...requestForm, criteria: e.target.value })} className="input">
                        {EXPENSE_CRITERIA.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </Field>
                  </div>

                  <button type="submit" disabled={isLoading} className="btn-primary w-full">
                    {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                    {isLoading ? 'Mengirim...' : 'Kirim pengajuan'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleIncomeSubmit} className="mt-6 space-y-5">
                  <div>
                    <h2 className="text-lg font-bold">Catat pemasukan</h2>
                    <p className="mt-0.5 text-xs text-muted">Khusus manager, misalnya dropping dana bulanan.</p>
                  </div>

                  <div>
                    <label htmlFor="income-amount" className="block text-xs font-semibold text-muted mb-2">Nominal</label>
                    <div className="flex items-baseline gap-2 px-4 py-3 bg-raised rounded-2xl border border-transparent focus-within:border-lime transition-colors">
                      <span className="text-xl font-bold text-faint">Rp</span>
                      <MoneyInput id="income-amount" required placeholder="0" value={incomeForm.amount} onChange={amount => setIncomeForm({ ...incomeForm, amount })} className="tabular w-full min-w-0 bg-transparent text-[28px] font-bold tracking-tight outline-none placeholder:text-faint" />
                    </div>
                  </div>

                  <Field label="Uraian / keterangan" htmlFor="income-description">
                    <input id="income-description" type="text" required placeholder="Contoh: Dropping Cash Card bulan Desember" value={incomeForm.description} onChange={e => setIncomeForm({ ...incomeForm, description: e.target.value })} className="input" />
                  </Field>

                  <Field label="Tanggal" htmlFor="income-date">
                    <input id="income-date" type="date" required value={incomeForm.date} onChange={e => setIncomeForm({ ...incomeForm, date: e.target.value })} className="input" />
                  </Field>

                  <button type="submit" disabled={isLoading} className="btn-primary w-full">
                    {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                    {isLoading ? 'Menyimpan...' : 'Simpan pemasukan'}
                  </button>
                </form>
              )}
            </section>
          </div>
        )}

        {mainMenu === 'requests' && (
          <section className="enter space-y-4">
            <div className="card p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">Pengajuan Cash Card</h2>
                  <p className="mt-0.5 text-xs text-muted">{requestFilter === 'done' || requestFilter === 'closed' ? `${monthLabel} ${filterYear}` : 'Semua periode'} · Saldo saat ini <span className={`tabular font-semibold ${currentBalance < 0 ? 'text-down' : 'text-fg'}`}>{formatRp(currentBalance)}</span></p>
                </div>
                <div className="flex items-center gap-2">
                  <select aria-label="Filter TL" value={requestTL} onChange={e => setRequestTL(e.target.value)} className="input !min-h-11 !py-2 !w-auto">
                    <option value="all">Semua TL</option>
                    {TL_LIST.map(tl => <option key={tl} value={tl}>{tl}</option>)}
                  </select>
                  <button onClick={refreshAll} className="icon-btn" title="Muat ulang" aria-label="Muat ulang"><RefreshCw className={`w-[18px] h-[18px] ${isLoading ? 'animate-spin' : ''}`} /></button>
                </div>
              </div>
              <div className="overflow-x-auto hide-scrollbar -mx-1 px-1">
                <Segmented label="Status pengajuan" className="min-w-max" value={requestFilter} onChange={setRequestFilter} options={REQUEST_FILTERS.map(f => ({
                  ...f,
                  label: <>{f.label}{f.value === 'pending' && requestCounts.pending > 0 ? <span className="tabular text-xs opacity-80">({requestCounts.pending})</span> : null}{f.value === 'approved' && requestCounts.approved > 0 ? <span className="tabular text-xs opacity-80">({requestCounts.approved})</span> : null}</>
                }))} />
              </div>
            </div>

            {isLoading && requests.length === 0 ? (
              <div className="card py-20 text-center text-sm text-muted"><Loader2 className="w-7 h-7 animate-spin mx-auto mb-3 text-lime" /> Memuat pengajuan...</div>
            ) : visibleRequests.length === 0 ? (
              <div className="card py-16 px-4 text-center">
                <ClipboardList className="w-8 h-8 mx-auto text-faint" />
                <p className="mt-3 text-sm font-medium text-muted">Tidak ada pengajuan di sini.</p>
                {requestFilter === 'pending' && <button onClick={() => { setEntryMode('request'); setMainMenu('input'); }} className="btn-quiet mt-4"><PlusCircle className="w-4 h-4 text-lime" /> Buat pengajuan</button>}
              </div>
            ) : (
              <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">{visibleRequests.map(requestCard)}</ul>
            )}
          </section>
        )}

        {mainMenu === 'journal' && (
          <section className="enter space-y-4">
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <StatTile label="Saldo akhir" value={formatRp(balance)} icon={Wallet} tone="text-lime" />
              <StatTile label="Masuk" value={formatRp(periodData.summary.pemasukan)} icon={ArrowDownLeft} tone="text-up" />
              <StatTile label="Keluar" value={formatRp(periodData.summary.pengeluaran)} icon={ArrowUpRight} tone="text-down" />
            </div>

            <div className="card overflow-hidden">
              <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold">Buku jurnal Cash Card</h2>
                  <p className="mt-0.5 text-xs text-muted">{monthLabel} {filterYear} · {processedJournalData.totalItems} transaksi</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 lg:w-64 lg:flex-none">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
                    <input type="text" aria-label="Cari transaksi" placeholder="Cari transaksi, TL, atau kode" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="input !min-h-11 !py-2 !pl-10" />
                  </div>
                  <button onClick={handleExportExcel} className="icon-btn" title="Ekspor ke Excel" aria-label="Ekspor ke Excel"><Download className="w-[18px] h-[18px]" /></button>
                  <button onClick={handleExportPDF} className="icon-btn" title="Cetak" aria-label="Cetak"><Printer className="w-[18px] h-[18px]" /></button>
                  <button onClick={refreshAll} className="icon-btn" title="Muat ulang" aria-label="Muat ulang"><RefreshCw className={`w-[18px] h-[18px] ${isLoading ? 'animate-spin' : ''}`} /></button>
                </div>
              </div>

              {isLoading && transactions.length === 0 ? (
                <div className="py-20 text-center text-sm text-muted"><Loader2 className="w-7 h-7 animate-spin mx-auto mb-3 text-lime" /> Memuat data...</div>
              ) : journalRows.length === 0 ? (
                <div className="py-20 px-4 text-center">
                  <FileText className="w-8 h-8 mx-auto text-faint" />
                  <p className="mt-3 text-sm font-medium text-muted">{searchQuery ? 'Tidak ada hasil pencarian.' : `Belum ada transaksi di ${monthLabel} ${filterYear}.`}</p>
                </div>
              ) : (
                <>
                  {/* Tabel untuk layar lebar */}
                  <div className="hidden lg:block">
                    <table className="w-full table-fixed text-sm text-left">
                      <thead className="text-xs font-semibold text-muted">
                        <tr className="border-y border-line">
                          <th scope="col" className="pl-5 pr-3 py-3 font-semibold w-[116px]">Tanggal</th>
                          <th scope="col" className="px-3 py-3 font-semibold">Uraian</th>
                          <th scope="col" className="px-3 py-3 font-semibold text-right w-[132px]">Pemasukan</th>
                          <th scope="col" className="px-3 py-3 font-semibold text-right w-[132px]">Pengeluaran</th>
                          <th scope="col" className="px-3 py-3 font-semibold text-right w-[140px]">Saldo</th>
                          <th scope="col" className="pl-3 pr-4 py-3 font-semibold w-[148px]"><span className="sr-only">Aksi</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {journalRows.map(t => {
                          const isPemasukan = t.type === 'Pemasukan';
                          const meta = [t.criteria && t.criteria !== 'Pemasukan Kas' ? t.criteria : null, TL_LIST.includes(t.petugas) || t.petugas === 'Manager' ? t.petugas : null].filter(Boolean).join(' · ');
                          return (
                            <tr key={t.id} className="hover:bg-white/[0.025] transition-colors">
                              <td className="pl-5 pr-3 py-3.5 text-muted whitespace-nowrap">{shortDate(t.date)}</td>
                              <td className="px-3 py-3.5 min-w-0">
                                <p className="font-semibold truncate" title={t.description}>{t.description}</p>
                                <p className="mt-1 flex items-center gap-1.5 min-w-0 text-xs text-muted">{sourceTag(t)}<span className="truncate" title={meta}>{meta}</span></p>
                              </td>
                              <td className="tabular px-3 py-3.5 text-right font-semibold text-up">{isPemasukan ? formatRp(t.amount) : <span className="text-faint">-</span>}</td>
                              <td className="tabular px-3 py-3.5 text-right font-semibold text-down">{!isPemasukan ? formatRp(t.amount) : <span className="text-faint">-</span>}</td>
                              <td className={`tabular px-3 py-3.5 text-right font-bold ${t.runBal < 0 ? 'text-down' : ''}`}>{formatRp(t.runBal)}</td>
                              <td className="pl-3 pr-4 py-2">
                                <div className="flex items-center justify-end gap-1.5">{receiptButton(t)}{rowActions(t)}</div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Daftar untuk ponsel */}
                  <ul className="lg:hidden divide-y divide-line border-t border-line">
                    {journalRows.map(t => {
                      const isPemasukan = t.type === 'Pemasukan';
                      return (
                        <li key={t.id} className="p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold break-words">{t.description}</p>
                              <p className="mt-1 text-xs text-muted">{shortDate(t.date)}{t.criteria && t.criteria !== 'Pemasukan Kas' ? ` · ${t.criteria}` : ''}{TL_LIST.includes(t.petugas) || t.petugas === 'Manager' ? ` · ${t.petugas}` : ''}</p>
                              {sourceTag(t) && <p className="mt-1.5">{sourceTag(t)}</p>}
                            </div>
                            <p className={`tabular flex-none text-sm font-bold ${isPemasukan ? 'text-up' : 'text-down'}`}>{isPemasukan ? '+' : '−'}{formatRp(t.amount)}</p>
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-3">
                            <p className="text-xs text-muted">Saldo <span className={`tabular font-semibold ${t.runBal < 0 ? 'text-down' : 'text-fg'}`}>{formatRp(t.runBal)}</span></p>
                            <div className="flex items-center gap-1 -mr-2">{receiptButton(t)}{rowActions(t)}</div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}

              <div className="p-4 sm:px-5 border-t border-line flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted">
                <a href="https://drive.google.com/drive/folders/1HGEo0hp1Dv63K20Wudu_BFbn_A7zq_aa?usp=drive_link" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 min-h-10 font-semibold hover:text-lime transition-colors">
                  <LinkIcon className="w-3.5 h-3.5" /> Folder kwitansi (Google Drive)
                </a>
                {processedJournalData.totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} aria-label="Halaman sebelumnya" className="icon-btn disabled:opacity-40 disabled:cursor-not-allowed"><ChevronLeft className="w-4 h-4" /></button>
                    <span className="tabular px-2 font-semibold text-fg">{currentPage} / {processedJournalData.totalPages}</span>
                    <button onClick={() => setCurrentPage(p => Math.min(processedJournalData.totalPages, p + 1))} disabled={currentPage === processedJournalData.totalPages} aria-label="Halaman berikutnya" className="icon-btn disabled:opacity-40 disabled:cursor-not-allowed"><ChevronRight className="w-4 h-4" /></button>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {mainMenu === 'analysis' && (
          <section className="enter space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatTile label="Pemasukan" value={formatRp(analysisData.totalPemasukan)} icon={ArrowDownLeft} tone="text-up" hint={`${monthLabel} ${filterYear}`} />
              <StatTile label="Pengeluaran" value={formatRp(analysisData.totalPengeluaran)} icon={ArrowUpRight} tone="text-down" hint={`${monthLabel} ${filterYear}`} />
              <StatTile label="Selisih" value={formatRp(netFlow)} icon={Wallet} tone="text-lime" hint={netFlow >= 0 ? 'Surplus' : 'Defisit'} />
              <StatTile label="Serapan dana" value={`${absorption.toFixed(1)}%`} icon={Percent} tone="text-lime" hint="Dari pemasukan" />
            </div>

            <div className="card p-5 sm:p-6">
              <h3 className="text-base font-bold">Pengeluaran per bulan</h3>
              <p className="mt-0.5 mb-4 text-xs text-muted">Tahun {filterYear}</p>
              <MonthlyTrend data={monthlyTrend} selectedIndex={filterMonth - 1} formatValue={formatRp} seriesLabel="pengeluaran" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <div className="space-y-4 min-w-0">
                <div className="card p-5 sm:p-6">
                  <h3 className="text-base font-bold">Pengeluaran per TL</h3>
                  <p className="mt-0.5 text-xs text-muted">{monthLabel} {filterYear}</p>
                  {analysisData.tlList.length === 0 ? (
                    <div className="mt-5 py-10 text-center text-sm text-muted rounded-2xl border border-dashed border-line">Belum ada pengeluaran di bulan ini.</div>
                  ) : (
                    <div className="mt-5 space-y-5">
                      {analysisData.tlList.map(item => (
                        <div key={item.name} title={`${item.name}: ${formatRp(item.amount)}, ${item.percentage.toFixed(1)}%`}>
                          <p className="text-xs font-medium text-muted">{item.name}</p>
                          <div className="mt-1.5 flex items-baseline justify-between gap-3">
                            <span className="tabular text-sm font-bold">{formatRp(item.amount)}</span>
                            <span className="tabular text-xs font-semibold text-muted">{item.percentage.toFixed(1)}%</span>
                          </div>
                          <div className="mt-2 h-2 rounded-full bg-raised overflow-hidden">
                            <div className="h-full rounded-full bg-lime" style={{ width: `${item.percentage}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="card p-5 sm:p-6">
                  <h3 className="text-base font-bold flex items-center gap-2"><Lightbulb className="w-[18px] h-[18px] text-lime" /> Evaluasi {monthLabel}</h3>
                  {periodData.filteredJournal.length === 0 ? (
                    <p className="mt-4 text-sm text-muted">Belum ada data untuk dievaluasi pada periode ini.</p>
                  ) : (
                    <ul className="mt-4 divide-y divide-line text-sm">
                      <li className="py-3 first:pt-0 flex items-start justify-between gap-4">
                        <span className="text-muted">Status keuangan</span>
                        <span className={`flex-none px-2.5 py-1 rounded-full text-xs font-bold ${netFlow >= 0 ? 'bg-up/15 text-up' : 'bg-down/15 text-down'}`}>{netFlow >= 0 ? 'Surplus (aman)' : 'Defisit (perhatian)'}</span>
                      </li>
                      {analysisData.topTL && (
                        <li className="py-3 flex items-start justify-between gap-4">
                          <span className="text-muted">Pengeluaran TL tertinggi</span>
                          <span className="text-right font-semibold">{analysisData.topTL.name}<span className="tabular block text-xs font-medium text-muted">{formatRp(analysisData.topTL.amount)}</span></span>
                        </li>
                      )}
                      {analysisData.topKriteria && (
                        <li className="py-3 last:pb-0 flex items-start justify-between gap-4">
                          <span className="flex-none text-muted">Beban terbesar</span>
                          <span className="text-right font-semibold">{analysisData.topKriteria.name}<span className="tabular block text-xs font-medium text-muted">{analysisData.topKriteria.percentage.toFixed(1)}% dari pengeluaran</span></span>
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              </div>

              <div className="card p-5 sm:p-6 min-w-0">
                <h3 className="text-base font-bold">Pengeluaran per kriteria</h3>
                <p className="mt-0.5 text-xs text-muted">{monthLabel} {filterYear}</p>
                {analysisData.kriteriaList.length === 0 ? (
                  <div className="mt-5 py-12 text-center text-sm text-muted rounded-2xl border border-dashed border-line">Belum ada pengeluaran di bulan ini.</div>
                ) : (
                  <div className="mt-5 space-y-5">
                    {analysisData.kriteriaList.map(item => (
                      <div key={item.name} title={`${item.name}: ${formatRp(item.amount)}, ${item.percentage.toFixed(1)}%`}>
                        <p className="text-xs font-medium text-muted">{item.name}</p>
                        <div className="mt-1.5 flex items-baseline justify-between gap-3">
                          <span className="tabular text-sm font-bold">{formatRp(item.amount)}</span>
                          <span className="tabular text-xs font-semibold text-muted">{item.percentage.toFixed(1)}%</span>
                        </div>
                        <div className="mt-2 h-2 rounded-full bg-raised overflow-hidden">
                          <div className="h-full rounded-full bg-lime" style={{ width: `${item.percentage}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Navigasi bawah untuk ponsel */}
      <nav aria-label="Menu utama" className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-surface/95 backdrop-blur-md border-t border-line pb-safe">
        <div className="flex">
          {navItems.map(item => {
            const active = mainMenu === item.value;
            return (
              <button key={item.value} aria-current={active ? 'page' : undefined} onClick={() => setMainMenu(item.value)} className={`relative flex-1 h-[66px] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${active ? 'text-lime' : 'text-faint'}`}>
                {active && <span className="absolute top-0 inset-x-5 h-[3px] rounded-b-full bg-lime" />}
                <span className="relative">
                  <item.icon className="w-[22px] h-[22px]" />
                  {item.value === 'requests' && requestCounts.pending > 0 && (
                    <span className="tabular absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-down text-ink text-[10px] font-bold flex items-center justify-center">{requestCounts.pending}</span>
                  )}
                </span>
                {item.value === 'requests' ? 'Pengajuan' : item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Notifikasi */}
      <div role="status" className={`fixed top-4 inset-x-4 sm:inset-x-auto sm:top-auto sm:bottom-6 sm:right-6 transition-all duration-300 ${toast.show ? 'translate-y-0 opacity-100' : '-translate-y-8 sm:translate-y-8 opacity-0 pointer-events-none'} z-[80]`}>
        <div className="flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-raised border border-line shadow-2xl">
          {toast.type === 'success' ? <CheckCircle className="w-5 h-5 flex-none text-up" /> : <AlertCircle className="w-5 h-5 flex-none text-down" />}
          <span className="text-sm font-semibold">{toast.message}</span>
        </div>
      </div>

      {authModal.show && (
        <Modal title="Otorisasi manager" size="max-w-sm" onClose={() => setAuthModal(closedAuthModal)}>
          <div className="w-12 h-12 rounded-2xl bg-lime/15 text-lime flex items-center justify-center"><KeyRound className="w-6 h-6" /></div>
          <p className="mt-4 text-sm text-muted">Masukkan sandi khusus manager untuk melanjutkan.</p>
          <form onSubmit={handleAuthSubmit} className="mt-4">
            <input type="password" autoFocus aria-label="Sandi khusus" placeholder="••••••••" value={authModal.password} onChange={e => setAuthModal({ ...authModal, password: e.target.value, error: '' })} className="input" />
            {authModal.error && <p role="alert" className="mt-2 text-xs font-semibold text-down">{authModal.error}</p>}
            <button type="submit" className="btn-primary w-full mt-5">Buka kunci</button>
          </form>
        </Modal>
      )}

      {waModal.show && waModal.request && (
        <Modal title={waModal.isNew ? 'Pengajuan terkirim' : 'Teks untuk grup WA'} size="max-w-md" zIndex="z-[65]" onClose={() => setWaModal({ show: false, request: null, isNew: false })}>
          {waModal.isNew && <p className="text-sm text-muted">Salin teks ini lalu tempel di grup WA pengajuan Cash Card supaya manager bisa mengecek.</p>}
          <pre className={`${waModal.isNew ? 'mt-4' : ''} p-4 bg-raised rounded-2xl text-[13px] leading-relaxed whitespace-pre-wrap break-words font-sans select-all`}>{waText(waModal.request)}</pre>
          <div className={`mt-4 grid gap-2.5 ${typeof navigator.share === 'function' ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <button onClick={() => copyWaText(waModal.request)} className="btn-primary !min-h-12 !text-sm"><Copy className="w-4 h-4" /> Salin teks</button>
            {typeof navigator.share === 'function' && (
              <button onClick={() => shareWaText(waModal.request)} className="btn-quiet"><Share2 className="w-4 h-4 text-lime" /> Bagikan</button>
            )}
          </div>
        </Modal>
      )}

      {approveModal.show && approveTarget && (
        <Modal title="Approve pengajuan?" size="max-w-md" onClose={() => setApproveModal({ show: false, request: null })}>
          <div className="p-4 bg-raised rounded-2xl">
            <p className="text-xs font-semibold text-muted">{approveTarget.code} · {approveTarget.requester}</p>
            <p className="mt-1 font-semibold break-words">{approveTarget.description}</p>
            <p className="mt-0.5 text-xs text-muted">{approveTarget.criteria}</p>
            <p className="tabular mt-3 text-2xl font-bold">{formatRp(approveTarget.amount)}</p>
          </div>
          <dl className="mt-4 text-sm space-y-2">
            <div className="flex justify-between gap-4"><dt className="text-muted">Saldo sekarang</dt><dd className="tabular font-semibold">{formatRp(currentBalance)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">Saldo setelah approve</dt><dd className={`tabular font-bold ${currentBalance - approveTarget.amount < 0 ? 'text-down' : ''}`}>{formatRp(currentBalance - approveTarget.amount)}</dd></div>
          </dl>
          {currentBalance - approveTarget.amount < 0 && (
            <p role="alert" className="mt-3 p-3 rounded-xl bg-down/10 text-down text-xs font-semibold flex gap-2"><AlertCircle className="w-4 h-4 flex-none" /> Saldo akan minus setelah approve.</p>
          )}
          <p className="mt-3 text-xs text-muted">Saldo langsung dipotong dan transaksi masuk Jurnal hari ini. Status menjadi menunggu kwitansi.</p>
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button onClick={() => setApproveModal({ show: false, request: null })} className="btn-quiet">Batal</button>
            <button onClick={confirmApprove} disabled={isLoading} className="btn-primary !min-h-12 !text-sm">{isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />} Approve</button>
          </div>
        </Modal>
      )}

      {rejectModal.show && rejectModal.request && (
        <Modal title="Tolak pengajuan?" size="max-w-md" onClose={() => setRejectModal({ show: false, request: null, reason: '', error: '' })}>
          <p className="text-sm text-muted">{rejectModal.request.code} · {rejectModal.request.requester} · <span className="tabular">{formatRp(rejectModal.request.amount)}</span></p>
          <form onSubmit={confirmReject} className="mt-4">
            <Field label="Alasan penolakan" htmlFor="reject-reason">
              <textarea id="reject-reason" autoFocus rows={3} value={rejectModal.reason} onChange={e => setRejectModal({ ...rejectModal, reason: e.target.value, error: '' })} placeholder="Contoh: Belum ada rincian kebutuhan" className="input resize-none" />
            </Field>
            {rejectModal.error && <p role="alert" className="mt-2 text-xs font-semibold text-down">{rejectModal.error}</p>}
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => setRejectModal({ show: false, request: null, reason: '', error: '' })} className="btn-quiet">Batal</button>
              <button type="submit" disabled={isLoading} className="min-h-12 rounded-[14px] bg-down text-ink text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">Tolak</button>
            </div>
          </form>
        </Modal>
      )}

      {cancelModal.show && cancelModal.request && (
        <Modal title="Batalkan pengajuan?" size="max-w-sm" onClose={() => setCancelModal({ show: false, request: null })}>
          <p className="text-sm text-muted">{cancelModal.request.code} · {cancelModal.request.description} · <span className="tabular">{formatRp(cancelModal.request.amount)}</span></p>
          <p className="mt-2 text-sm text-muted">Pengajuan tidak bisa diaktifkan lagi. Buat pengajuan baru kalau masih diperlukan.</p>
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button onClick={() => setCancelModal({ show: false, request: null })} className="btn-quiet">Kembali</button>
            <button onClick={confirmCancel} disabled={isLoading} className="min-h-12 rounded-[14px] bg-down text-ink text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">Ya, batalkan</button>
          </div>
        </Modal>
      )}

      {completeModal.show && completeTarget && (
        <Modal title="Unggah kwitansi" size="max-w-md" onClose={() => setCompleteModal({ show: false, request: null, amount: '', photo: null, error: '' })}>
          <p className="text-sm text-muted">{completeTarget.code} · {completeTarget.requester}</p>
          <p className="mt-1 font-semibold break-words">{completeTarget.description}</p>
          <form onSubmit={confirmComplete} className="mt-4 space-y-4">
            {completeModal.photo ? (
              <div className="flex items-center gap-3 p-3 bg-raised rounded-2xl">
                <img src={completeModal.photo} alt="Foto kwitansi" className="w-14 h-14 flex-none rounded-xl object-cover" />
                <p className="flex-1 min-w-0 text-sm font-semibold">Foto kwitansi siap</p>
                <button type="button" onClick={() => completeFileInputRef.current?.click()} disabled={isScanning} className="btn-quiet !min-h-11 !px-3.5 !bg-white/10 hover:!bg-white/15">Ganti</button>
              </div>
            ) : (
              <button type="button" onClick={() => completeFileInputRef.current?.click()} disabled={isScanning} className="w-full min-h-[72px] flex items-center justify-center gap-2.5 rounded-2xl border border-dashed border-white/20 text-sm font-semibold text-muted hover:text-fg hover:border-lime transition-colors disabled:opacity-60">
                {isScanning ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5 text-lime" />}
                {isScanning ? 'Memproses foto...' : 'Foto kwitansi'}
              </button>
            )}

            <Field label={`Nominal sesuai kwitansi (maks. ${formatRp(completeTarget.amount)})`} htmlFor="complete-amount">
              <MoneyInput id="complete-amount" required value={completeModal.amount} onChange={amount => setCompleteModal({ ...completeModal, amount, error: '' })} className="input tabular !text-base font-bold" />
            </Field>
            {completeActual > 0 && completeActual < completeTarget.amount && (
              <p className="text-xs text-up">Selisih {formatRp(completeTarget.amount - completeActual)} kembali ke saldo Cash Card.</p>
            )}
            {completeModal.error && <p role="alert" className="text-xs font-semibold text-down">{completeModal.error}</p>}

            <button type="submit" disabled={isLoading || isScanning} className="btn-primary w-full">
              {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
              Simpan kwitansi
            </button>
          </form>
        </Modal>
      )}

      {deleteModal.show && (
        <Modal title="Hapus transaksi?" size="max-w-sm" onClose={() => setDeleteModal({ show: false, id: null })}>
          <div className="w-12 h-12 rounded-2xl bg-down/15 text-down flex items-center justify-center"><AlertCircle className="w-6 h-6" /></div>
          <p className="mt-4 text-sm text-muted">Tindakan ini permanen dan akan memengaruhi saldo. Kalau transaksi ini berasal dari pengajuan, pengajuannya ikut ditandai batal.</p>
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <button onClick={() => setDeleteModal({ show: false, id: null })} className="btn-quiet">Batal</button>
            <button onClick={confirmDelete} disabled={isLoading} className="min-h-12 rounded-[14px] bg-down text-ink text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-60">Ya, hapus</button>
          </div>
        </Modal>
      )}

      {editModal.show && editModal.data && (
        <Modal title="Edit transaksi" size="max-w-lg" onClose={() => setEditModal({ show: false, data: null })}>
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tanggal" htmlFor="edit-date"><input id="edit-date" type="date" required value={editModal.data.date.split('T')[0]} onChange={e => setEditModal({ ...editModal, data: { ...editModal.data, date: e.target.value } })} className="input" /></Field>
              <Field label="Jenis" htmlFor="edit-type">
                <select id="edit-type" value={editModal.data.type} onChange={e => setEditModal({ ...editModal, data: { ...editModal.data, type: e.target.value } })} className="input">
                  <option value="Pengeluaran">Pengeluaran</option><option value="Pemasukan">Pemasukan</option>
                </select>
              </Field>
            </div>
            {editModal.data.type === 'Pengeluaran' && (
              <Field label="Kriteria" htmlFor="edit-criteria">
                <select id="edit-criteria" value={editModal.data.criteria} onChange={e => setEditModal({ ...editModal, data: { ...editModal.data, criteria: e.target.value } })} className="input">
                  {EXPENSE_CRITERIA.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
            )}
            <Field label="Uraian / keterangan" htmlFor="edit-description"><input id="edit-description" type="text" required value={editModal.data.description} onChange={e => setEditModal({ ...editModal, data: { ...editModal.data, description: e.target.value } })} className="input" /></Field>
            <Field label="Nominal (Rp)" htmlFor="edit-amount"><MoneyInput id="edit-amount" required value={editModal.data.amount} onChange={amount => setEditModal({ ...editModal, data: { ...editModal.data, amount } })} className="input tabular !text-base font-bold" /></Field>

            {(editModal.data.type === 'Pengeluaran' || editReceipt.url || editReceipt.newPhoto) && (
              <div>
                <p className="text-xs font-semibold text-muted mb-2">Foto kwitansi</p>
                <input type="file" accept="image/*" ref={editFileInputRef} onChange={handleEditPhoto} className="hidden" />
                <div className="flex items-center gap-3 p-3 bg-raised rounded-2xl">
                  {editReceipt.newPhoto || editReceipt.url ? (
                    <button type="button" onClick={() => setReceiptPreview({ show: true, dataUrl: editReceipt.newPhoto || editReceipt.url })} aria-label="Perbesar foto kwitansi" className="flex-none rounded-xl overflow-hidden">
                      <img src={editReceipt.newPhoto || editReceipt.url} alt="Foto kwitansi" className="w-14 h-14 object-cover" />
                    </button>
                  ) : (
                    <span className="w-14 h-14 flex-none rounded-xl bg-white/5 flex items-center justify-center text-faint">
                      {editReceipt.isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImageIcon className="w-5 h-5" />}
                    </span>
                  )}
                  <p className="flex-1 min-w-0 text-xs text-muted">
                    {editReceipt.newPhoto ? 'Foto baru tersimpan setelah Anda klik Simpan perubahan.'
                      : editReceipt.isLoading ? 'Memuat foto...'
                      : editReceipt.error ? 'Foto gagal dimuat. Anda tetap bisa menggantinya.'
                      : editReceipt.url ? 'Foto tersimpan.'
                      : 'Belum ada foto.'}
                  </p>
                  <button type="button" onClick={() => editFileInputRef.current?.click()} disabled={isScanning} className="btn-quiet !min-h-11 !px-3.5 flex-none !bg-white/10 hover:!bg-white/15 disabled:opacity-60">
                    {isScanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4 text-lime" />}
                    {editReceipt.url || editReceipt.newPhoto || editReceipt.error ? 'Ganti' : 'Tambah'}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button type="button" onClick={() => setEditModal({ show: false, data: null })} className="btn-quiet">Batal</button>
              <button type="submit" disabled={isLoading || isScanning || editReceipt.isLoading} className="btn-primary !min-h-12 !text-sm">
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Simpan perubahan'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {receiptPreview.show && (
        <Modal title="Foto kwitansi" size="max-w-3xl" zIndex="z-[70]" onClose={() => setReceiptPreview({ show: false, dataUrl: null })}>
          {receiptPreview.dataUrl?.startsWith('http') && (
            <a href={receiptPreview.dataUrl} target="_blank" rel="noreferrer" className="mb-3 inline-flex items-center gap-1.5 min-h-10 text-xs font-semibold text-lime"><LinkIcon className="w-3.5 h-3.5" /> Buka di tab baru</a>
          )}
          <div className="flex justify-center rounded-2xl bg-raised p-3">
            <img src={receiptPreview.dataUrl} alt="Bukti kwitansi" className="max-w-full max-h-[68vh] object-contain rounded-xl" />
          </div>
        </Modal>
      )}
    </div>
  );
}
