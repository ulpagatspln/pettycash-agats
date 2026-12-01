import { initializeApp } from 'firebase/app';
import {
  getFirestore, collection, getDocs, getDoc, doc, setDoc, writeBatch,
} from 'firebase/firestore';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'firebase/auth';
import { toFirebaseEmail, toFirebasePassword } from './loginAccount';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
const auth = getAuth(app);

const COLLECTION = 'transactions';
const RECEIPTS = 'receipts';
const REQUESTS = 'requests';

export const subscribeAuth = (callback) => onAuthStateChanged(auth, callback);
export const login = (username, password) =>
  signInWithEmailAndPassword(auth, toFirebaseEmail(username), toFirebasePassword(password));
export const logout = () => signOut(auth);

export async function fetchAllTransactions() {
  const snap = await getDocs(collection(db, COLLECTION));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}

// Dipakai untuk tambah & edit (id dokumen = id transaksi).
// Foto disimpan di koleksi terpisah supaya daftar transaksi tetap ringan dimuat.
export async function saveTransaction(data, receiptDataUrl) {
  const { id, ...rest } = data;
  const batch = writeBatch(db);
  batch.set(doc(db, COLLECTION, String(id)), rest, { merge: true });
  if (receiptDataUrl) batch.set(doc(db, RECEIPTS, String(id)), { dataUrl: receiptDataUrl });
  await batch.commit();
}

// Kalau transaksinya berasal dari pengajuan, pengajuannya ikut ditandai batal
// supaya status pengajuan tidak terlihat masih memotong saldo.
export async function removeTransaction(id, requestId) {
  const batch = writeBatch(db);
  batch.delete(doc(db, COLLECTION, String(id)));
  batch.delete(doc(db, RECEIPTS, String(id)));
  if (requestId) {
    batch.set(doc(db, REQUESTS, String(requestId)), {
      status: 'cancelled', cancelledAt: new Date().toISOString(), cancelReason: 'Transaksi dihapus dari jurnal'
    }, { merge: true });
  }
  await batch.commit();
}

// ---------- Pengajuan Cash Card ----------

export async function fetchAllRequests() {
  const snap = await getDocs(collection(db, REQUESTS));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}

export async function createRequest(data) {
  const { id, ...rest } = data;
  await setDoc(doc(db, REQUESTS, String(id)), rest);
}

export async function updateRequest(id, fields) {
  await setDoc(doc(db, REQUESTS, String(id)), fields, { merge: true });
}

// Approve: status berubah dan transaksi pengeluaran dibuat dalam satu langkah
export async function approveRequest(requestId, transaction) {
  const { id, ...rest } = transaction;
  const batch = writeBatch(db);
  batch.set(doc(db, COLLECTION, String(id)), rest);
  batch.set(doc(db, REQUESTS, String(requestId)), {
    status: 'approved', approvedAt: new Date().toISOString(), transactionId: String(id)
  }, { merge: true });
  await batch.commit();
}

// Kwitansi masuk: foto disimpan, nominal transaksi disesuaikan dengan nominal riil
export async function completeRequest(request, actualAmount, receiptDataUrl) {
  const txId = String(request.transactionId);
  const batch = writeBatch(db);
  batch.set(doc(db, RECEIPTS, txId), { dataUrl: receiptDataUrl });
  batch.set(doc(db, COLLECTION, txId), {
    amount: actualAmount, approvedAmount: request.amount, hasReceipt: true, receiptUrl: ''
  }, { merge: true });
  batch.set(doc(db, REQUESTS, String(request.id)), {
    status: 'done', actualAmount, completedAt: new Date().toISOString()
  }, { merge: true });
  await batch.commit();
}

export async function fetchReceipt(id) {
  const snap = await getDoc(doc(db, RECEIPTS, String(id)));
  return snap.exists() ? snap.data().dataUrl : null;
}

