import React, { useState, useEffect } from 'react';
import { BookOpen, Search, FileText, Send, CheckCircle, BarChart2, Shield, X, Plus, LogOut, TrendingUp, AlertCircle, Star, Database, Link2, RefreshCw } from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { getFirestore, collection, addDoc, getDocs, onSnapshot, updateDoc, deleteDoc, doc, serverTimestamp, query, where, limit } from 'firebase/firestore';

import firebaseConfig from '../firebase-applet-config.json';

// --- FIREBASE INITIALIZATION ---
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, "ai-studio-23ce37a8-ec06-4f02-89e4-3b3fe109c6ec");
const appId = firebaseConfig.projectId;

// --- ERROR HANDLING ---
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errCode = error && typeof error === 'object' && 'code' in error ? (error as any).code : '';
  const errMsg = error instanceof Error ? error.message : String(error);
  
  const isQuota = errCode === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit');
  const isPermission = errCode === 'permission-denied' || errMsg.toLowerCase().includes('permission') || errMsg.toLowerCase().includes('insufficient');
  
  if (isQuota) {
    console.warn('[Firebase Quota] Had kuota harian Firestore telah dipenuhi. Menunggu reset harian esok atau beralih ke Google Sheets.');
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }

  if (isPermission) {
    console.warn('Firestore Error Detailed Logs (Quota check): ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  } else {
    console.warn('Firestore Non-Security Error:', errMsg);
  }
}

// --- DATA PEMBELAJARAN & TETAPAN ---
const SENARAI_NEGERI = ["Johor", "Kedah", "Kelantan", "Melaka", "Negeri Sembilan", "Pahang", "Perak", "Perlis", "Pulau Pinang", "Sabah", "Sarawak", "Selangor", "Terengganu", "WP Kuala Lumpur", "MRSM", "SBP", "YIK"];
const SENARAI_KERTAS = ["Kertas 1", "Kertas 2", "Kertas 3", "Kertas 4"];
const SENARAI_TAHUN = ["2021", "2022", "2023", "2024", "2025", "2026"];

export default function App() {
  const [user, setUser] = useState<any>(null);
  
  // App State
  const [questions, setQuestions] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('spm_portal_cache_questions');
      return cached ? JSON.parse(cached) : [];
    } catch (_) {
      return [];
    }
  });
  const [submissions, setSubmissions] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('spm_portal_cache_submissions');
      return cached ? JSON.parse(cached) : [];
    } catch (_) {
      return [];
    }
  });
  const [isTeacher, setIsTeacher] = useState(false);
  const [showTeacherLogin, setShowTeacherLogin] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingGrading, setIsSavingGrading] = useState(false);
  const [isAddingQuestion, setIsAddingQuestion] = useState(false);
  
  // System Errors State
  const [dbError, setDbError] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [isQuotaExceeded, setIsQuotaExceeded] = useState(false);
  
  // Student State
  const [filterTahun, setFilterTahun] = useState('');
  const [filterNegeri, setFilterNegeri] = useState('');
  const [filterKertas, setFilterKertas] = useState('');
  const [selectedQuestion, setSelectedQuestion] = useState<any>(null);
  
  const [studentForm, setStudentForm] = useState({ nama: '', maktab: '', kelas: '', bahagian: '', jawapan: '' });
  const [searchMaktab, setSearchMaktab] = useState('');
  const [studentArchive, setStudentArchive] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('spm_portal_cache_archive');
      return cached ? JSON.parse(cached) : [];
    } catch (_) {
      return [];
    }
  });
  const [studentArchiveLoading, setStudentArchiveLoading] = useState(false);
  const [notification, setNotification] = useState({ show: false, message: '', type: 'success' });

  // Automatic Cache Updating Effects
  useEffect(() => {
    if (questions && questions.length > 0) {
      try {
        localStorage.setItem('spm_portal_cache_questions', JSON.stringify(questions));
      } catch (_) {}
    }
  }, [questions]);

  useEffect(() => {
    if (submissions && submissions.length > 0) {
      try {
        localStorage.setItem('spm_portal_cache_submissions', JSON.stringify(submissions));
      } catch (_) {}
    }
  }, [submissions]);

  useEffect(() => {
    if (studentArchive && studentArchive.length > 0) {
      try {
        localStorage.setItem('spm_portal_cache_archive', JSON.stringify(studentArchive));
      } catch (_) {}
    }
  }, [studentArchive]);

  // Teacher State
  const [newQuestion, setNewQuestion] = useState({ tahun: '2024', negeri: 'Selangor', kertas: 'Kertas 1', pautan: '' });
  const [gradingSubmission, setGradingSubmission] = useState<any>(null);
  const [gradingForm, setGradingForm] = useState({ bintang: '', kekuatan: '', kelemahan: '', intervensi: '' });
  const [teacherTab, setTeacherTab] = useState('semakan');
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // --- INTEGRASI GOOGLE SHEETS & DRIVE ---
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [useGoogleSheets, setUseGoogleSheets] = useState<boolean>(() => {
    return localStorage.getItem('spm_portal_use_sheets') === 'true';
  });
  const [spreadsheetId, setSpreadsheetId] = useState<string>(() => {
    return localStorage.getItem('spm_portal_spreadsheet_id') || '';
  });
  const [spreadsheetName, setSpreadsheetName] = useState<string>('');
  const [sheetsLoading, setSheetsLoading] = useState<boolean>(false);

  // --- FIREBASE & GOOGLE AUTHENTICATION ---
  const handleGoogleLogin = async () => {
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    const provider = new GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/spreadsheets');
    provider.addScope('https://www.googleapis.com/auth/drive.file');
    try {
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential && credential.accessToken) {
        setGoogleAccessToken(credential.accessToken);
        showToast("Berjaya Log Masuk & Hubung Google Sheets!");
      } else {
        showToast("Berjaya Log Masuk dengan Google");
      }
      setAuthError(false);
    } catch (err: any) {
      if (err.code === 'auth/popup-closed-by-user') {
        showToast("Log masuk dibatalkan.", "info");
      } else {
        console.warn("Google Login Error:", err);
        const errMsg = err?.message || String(err);
        showToast(`Gagal Log Masuk dengan Google: ${err.code || errMsg}`, "error");
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  // --- GOOGLE SHEETS API UTILITIES & ENDPOINTS ---
  const fetchPublicSheetData = async (sheetId: string, sheetName: string) => {
    const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?sheet=${encodeURIComponent(sheetName)}&tqx=out:json`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("Gagal membaca Google Sheets.");
    const text = await res.text();
    const match = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\)/);
    if (!match) throw new Error("Gagal parsing respons.");
    const json = JSON.parse(match[1]);
    const rows = json.table.rows;
    const mapped = rows.map((r: any) => {
      if (!r || !r.c) return [];
      return r.c.map((cell: any) => {
        if (!cell) return '';
        if (cell.v !== undefined) {
          if (typeof cell.v === 'string' && cell.v.startsWith('Date(')) {
            return cell.f || cell.v;
          }
          return cell.v;
        }
        return '';
      });
    });
    // Filter out rows that represent the column header (e.g. where the first cell is exactly 'id')
    return mapped.filter((row: any) => row.length > 0 && String(row[0]).trim().toLowerCase() !== 'id');
  };

  const fetchQuestionsFromSheets = async (targetSpreadsheetId: string, token: string) => {
    try {
      const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${targetSpreadsheetId}/values/Soalan!A2:F200`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) return [];
      const data = await res.json();
      if (data.values) {
        const cleanRows = data.values.filter((row: any) => row.length > 0 && row[0] && String(row[0]).trim().toLowerCase() !== 'id');
        const formattedQ = cleanRows.map((row: any, idx: number) => ({
          id: row[0] !== undefined && row[0] !== null ? String(row[0]).trim() : `sheet_q_${idx}`,
          tahun: row[1] !== undefined && row[1] !== null ? String(row[1]).trim() : '',
          negeri: row[2] !== undefined && row[2] !== null ? String(row[2]).trim() : '',
          kertas: row[3] !== undefined && row[3] !== null ? String(row[3]).trim() : '',
          pautan: row[4] !== undefined && row[4] !== null ? String(row[4]).trim() : '',
          isFromSheets: true
        }));
        setQuestions(formattedQ);
        return formattedQ;
      }
      return [];
    } catch (err) {
      console.warn("Questions Fetch Error:", err);
      return [];
    }
  };

  const fetchSubmissionsFromSheets = async (targetSpreadsheetId: string, token: string) => {
    try {
      const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${targetSpreadsheetId}/values/Jawapan!A2:O1000`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) return [];
      const data = await res.json();
      if (data.values) {
        const cleanRows = data.values.filter((row: any) => row.length > 0 && row[0] && String(row[0]).trim().toLowerCase() !== 'id');
        const formattedSubmissions = cleanRows.map((row: any, idx: number) => {
          return {
            id: row[0] || `sheet_s_${idx}`,
            questionId: row[1] || '',
            soalanInfo: row[2] || '',
            nama: row[3] || '',
            maktab: row[4] || '',
            kelas: row[5] || '',
            bahagian: row[6] || '',
            jawapan: row[7] || '',
            status: row[8] || 'Dihantar',
            bintang: row[9] || null,
            komen: {
              kekuatan: row[10] || '',
              kelemahan: row[11] || '',
              intervensi: row[12] || ''
            },
            timestamp: {
              toDate: () => new Date(row[13] || Date.now()),
              toMillis: () => new Date(row[13] || Date.now()).getTime()
            },
            rowIndex: idx + 2,
            isFromSheets: true
          };
        });
        formattedSubmissions.sort((a: any, b: any) => b.timestamp.toMillis() - a.timestamp.toMillis());
        setSubmissions(formattedSubmissions);
        return formattedSubmissions;
      }
      return [];
    } catch (err) {
      console.warn("Submissions Fetch Error:", err);
      return [];
    }
  };

  const handleCreateGoogleSheetDB = async () => {
    if (!googleAccessToken) {
      return showToast("Sila hubungkan Google dahulu untuk memperoleh token kebenaran.", "error");
    }
    setSheetsLoading(true);
    try {
      showToast("Sedang membina Spreadsheet dwi-arah di Drive anda...", "info");
      
      const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${googleAccessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name: "Portal Cemerlang SPM - Database",
          mimeType: "application/vnd.google-apps.spreadsheet"
        })
      });
      if (!createRes.ok) {
        const errDetails = await createRes.text();
        throw new Error(`Google API Gagal: ${errDetails}`);
      }
      const fileData = await createRes.json();
      const newSheetId = fileData.id;
      
      const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${newSheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${googleAccessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: { title: "Soalan" }
              }
            },
            {
              addSheet: {
                properties: { title: "Jawapan" }
              }
            }
          ]
        })
      });
      if (!updateRes.ok) throw new Error("Gagal menstruktur lembaran.");

      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${newSheetId}/values/Soalan!A1:F1?valueInputOption=USER_ENTERED`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${googleAccessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          values: [["id", "tahun", "negeri", "kertas", "pautan", "timestamp"]]
        })
      });

      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${newSheetId}/values/Jawapan!A1:N1?valueInputOption=USER_ENTERED`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${googleAccessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          values: [["id", "questionId", "soalanInfo", "nama", "maktab", "kelas", "bahagian", "jawapan", "status", "bintang", "komenKekuatan", "komenKelemahan", "komenIntervensi", "timestamp"]]
        })
      });

      await fetch(`https://www.googleapis.com/drive/v3/files/${newSheetId}/permissions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${googleAccessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          role: "writer",
          type: "anyone"
        })
      });

      setSpreadsheetId(newSheetId);
      localStorage.setItem('spm_portal_spreadsheet_id', newSheetId);
      setUseGoogleSheets(true);
      localStorage.setItem('spm_portal_use_sheets', 'true');
      
      showToast("Berjaya mencipta Google Sheets Database! Semua data kini disambung ke Drive.");
    } catch (err: any) {
      console.warn("Create Spreadsheet Error:", err);
      showToast(err.message || "Gagal membina spreadsheet.", "error");
    } finally {
      setSheetsLoading(false);
    }
  };

  const handleSyncFirestoreToSheets = async () => {
    if (!googleAccessToken || !spreadsheetId) {
      return showToast("Sila pastikan anda login dengan Google dan pautkan/bina Spreadsheet dahulu.", "error");
    }
    setSheetsLoading(true);
    try {
      showToast("Sedang memuat turun data dari Firebase Firestore...", "info");
      
      let dbQuestions: any[] = [];
      let dbSubmissions: any[] = [];

      // 1. Try questions
      try {
        const qPath = `artifacts/${appId}/public/data/questions`;
        const qRef = collection(db, qPath);
        const qSnapshot = await getDocs(qRef);
        dbQuestions = qSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() as any }));
      } catch (err: any) {
        console.warn("Gagal membaca Soalan dari Firestore, beralih ke cache data aplikasi:", err);
        // Use loaded questions states or fallback to cache
        dbQuestions = questions || [];
        const errMsg = err?.message || String(err);
        if (err.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
          setIsQuotaExceeded(true);
        }
      }

      // 2. Try submissions
      try {
        const sPath = `artifacts/${appId}/public/data/submissions`;
        const sRef = collection(db, sPath);
        const sSnapshot = await getDocs(sRef);
        dbSubmissions = sSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() as any }));
      } catch (err: any) {
        console.warn("Gagal membaca Jawapan dari Firestore, beralih ke cache data aplikasi:", err);
        // Use loaded submissions state or sandbox studentArchive
        dbSubmissions = submissions || [];
        if (dbSubmissions.length === 0 && studentArchive.length > 0) {
          dbSubmissions = studentArchive;
        }
        const errMsg = err?.message || String(err);
        if (err.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
          setIsQuotaExceeded(true);
        }
      }

      // If they are still empty, try to get from local backup cache specifically
      if (dbQuestions.length === 0) {
        try {
          const cachedQ = localStorage.getItem('spm_portal_cache_questions');
          if (cachedQ) dbQuestions = JSON.parse(cachedQ);
        } catch (_) {}
      }
      if (dbSubmissions.length === 0) {
        try {
          const cachedS = localStorage.getItem('spm_portal_cache_submissions');
          if (cachedS) dbSubmissions = JSON.parse(cachedS);
        } catch (_) {}
      }

      showToast(`Menyegerak: ${dbQuestions.length} soalan, ${dbSubmissions.length} jawapan. Menulis ke Google Sheets...`, "info");
      
      // Upload questions
      if (dbQuestions.length > 0) {
        const rowsQ = dbQuestions.map(q => [
          q.id,
          q.tahun || '',
          q.negeri || '',
          q.kertas || '',
          q.pautan || '',
          new Date().toISOString()
        ]);
        
        await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Soalan!A2?valueInputOption=USER_ENTERED`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ values: rowsQ })
        });
      }

      // Upload submissions
      if (dbSubmissions.length > 0) {
        const rowsS = dbSubmissions.map(s => {
          let commentExt = s.komen || {};
          let timestampIso = new Date().toISOString();
          if (s.timestamp) {
            try {
              if (s.timestamp.toDate) {
                timestampIso = s.timestamp.toDate().toISOString();
              } else if (s.timestamp.toMillis) {
                timestampIso = new Date(s.timestamp.toMillis()).toISOString();
              } else if (typeof s.timestamp === 'string') {
                timestampIso = s.timestamp;
              } else if (s.timestamp.seconds) {
                timestampIso = new Date(s.timestamp.seconds * 1000).toISOString();
              }
            } catch (e) {
              console.warn(e);
            }
          }
          return [
            s.id,
            s.questionId || '',
            s.soalanInfo || '',
            s.nama || '',
            s.maktab || '',
            s.kelas || '',
            s.bahagian || '',
            s.jawapan || '',
            s.status || 'Dihantar',
            s.bintang || '',
            commentExt.kekuatan || '',
            commentExt.kelemahan || '',
            commentExt.intervensi || '',
            timestampIso
          ];
        });

        await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Jawapan!A2?valueInputOption=USER_ENTERED`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ values: rowsS })
        });
      }

      if (dbQuestions.length === 0 && dbSubmissions.length === 0) {
        showToast("Selesai, namun tiada rekod dalam cache ditemui untuk dimuat naik sekarang.", "info");
      } else {
        showToast(`Penyegerakan Berjaya! ${dbQuestions.length} soalan & ${dbSubmissions.length} rekod lama dipindahkan ke Google Sheets anda.`, "success");
      }
    } catch (err: any) {
      console.warn("Sync Data Error:", err);
      showToast("Ralat menyegerakkan data: " + (err.message || String(err)), "error");
    } finally {
      setSheetsLoading(false);
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      // Wait for the initial auth state to be determined
      const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
        setUser(currentUser);
        
        if (!currentUser) {
          try {
            if (typeof window !== 'undefined' && (window as any).__initial_auth_token) {
              await signInWithCustomToken(auth, (window as any).__initial_auth_token);
            } else {
              await signInAnonymously(auth);
            }
          } catch (err: any) {
            // Only log if it's not a known configuration error
            if (err.code !== 'auth/operation-not-allowed' && err.code !== 'auth/admin-restricted-operation') {
              console.warn("Auth error:", err);
            }
            
            if (err.code === 'auth/operation-not-allowed' || err.code === 'auth/admin-restricted-operation') {
              setAuthError(true);
            }
          }
        }
      });
      return unsubscribe;
    };
    
    const authUnsubscribePromise = initAuth();
    return () => {
      authUnsubscribePromise.then(unsub => unsub());
    };
  }, []);

  // --- AUTO-SWITCH TO GOOGLE SHEETS ON FIRESTORE QUOTA EXCEEDED ---
  useEffect(() => {
    if (isQuotaExceeded && spreadsheetId) {
      if (!useGoogleSheets) {
        setUseGoogleSheets(true);
        localStorage.setItem('spm_portal_use_sheets', 'true');
        showToast("Sistem mengesan kuota harian Firebase telah dipenuhi. Menukar ke pangkalan data Google Sheets secara automatik!", "success");
      }
    }
  }, [isQuotaExceeded, spreadsheetId, useGoogleSheets]);

  // --- FETCH QUESTIONS ---
  useEffect(() => {
    if (!user) return;
    if (useGoogleSheets) return;
    setDbError(false);

    const qPath = `artifacts/${appId}/public/data/questions`;
    const qRef = collection(db, qPath);
    const unsubQ = onSnapshot(qRef, (snapshot) => {
      const qData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setQuestions(qData);
    }, (err: any) => {
      console.warn("Firebase Questions Error:", err);
      const errMsg = err?.message || String(err);
      if (err.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setIsQuotaExceeded(true);
      } else if (err.code === 'permission-denied' || errMsg.toLowerCase().includes('permission')) {
        setDbError(true);
      }
      handleFirestoreError(err, OperationType.GET, qPath);
    });

    return () => unsubQ();
  }, [user, useGoogleSheets]);

  // --- FETCH SUBMISSIONS FOR TEACHERS (LIMIT TO 150 TO SAVE QUOTAS) ---
  useEffect(() => {
    if (!user || !isTeacher) {
      setSubmissions([]);
      return;
    }
    if (useGoogleSheets) return;
    setDbError(false);

    const sPath = `artifacts/${appId}/public/data/submissions`;
    const sRef = collection(db, sPath);
    // Limit to latest 150 to keep read operations low and avoid quota limits
    const qs = query(sRef, limit(150));

    const unsubS = onSnapshot(qs, (snapshot) => {
      const allData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      const uniqueData: any[] = [];
      const seen = new Set();
      
      allData.forEach((item: any) => {
        const ts = item.timestamp?.toMillis() || 0;
        const key = `${item.nama}-${item.maktab}-${item.kelas}-${item.soalanInfo}-${ts}`;
        
        if (!seen.has(key)) {
          seen.add(key);
          uniqueData.push(item);
        } else {
          const existingIdx = uniqueData.findIndex(u => {
            const uTs = u.timestamp?.toMillis() || 0;
            return `${u.nama}-${u.maktab}-${u.kelas}-${u.soalanInfo}-${uTs}` === key;
          });
          
          if (existingIdx !== -1 && item.status === 'Disemak' && uniqueData[existingIdx].status !== 'Disemak') {
            uniqueData[existingIdx] = item;
          }
        }
      });

      uniqueData.sort((a: any, b: any) => (b.timestamp?.toMillis() || 0) - (a.timestamp?.toMillis() || 0));
      setSubmissions(uniqueData);
    }, (err: any) => {
      console.warn("Firebase Submissions Error:", err);
      const errMsg = err?.message || String(err);
      if (err.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setIsQuotaExceeded(true);
      } else if (err.code === 'permission-denied' || errMsg.toLowerCase().includes('permission')) {
        setDbError(true);
      }
      handleFirestoreError(err, OperationType.GET, sPath);
    });

    return () => unsubS();
  }, [user, isTeacher, useGoogleSheets]);

  // --- FETCH STUDENT SPECIFIC SUBMISSIONS (SAVES 99% OF QUOTAS FOR STUDENTS) ---
  useEffect(() => {
    if (!user) return;
    if (useGoogleSheets) return;
    const trimmed = searchMaktab.trim();
    if (!trimmed || trimmed.length < 3) {
      setStudentArchive([]);
      return;
    }

    setStudentArchiveLoading(true);
    const sPath = `artifacts/${appId}/public/data/submissions`;
    const sRef = collection(db, sPath);
    // Query directly for only the matched maktab, rather than downloading everything!
    const qStudent = query(sRef, where("maktab", "==", trimmed), limit(50));

    const unsubStudent = onSnapshot(qStudent, (snapshot) => {
      const allData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      const uniqueData: any[] = [];
      const seen = new Set();
      
      allData.forEach((item: any) => {
        const ts = item.timestamp?.toMillis() || 0;
        const key = `${item.nama}-${item.maktab}-${item.kelas}-${item.soalanInfo}-${ts}`;
        
        if (!seen.has(key)) {
          seen.add(key);
          uniqueData.push(item);
        } else {
          const existingIdx = uniqueData.findIndex(u => {
            const uTs = u.timestamp?.toMillis() || 0;
            return `${u.nama}-${u.maktab}-${u.kelas}-${u.soalanInfo}-${uTs}` === key;
          });
          
          if (existingIdx !== -1 && item.status === 'Disemak' && uniqueData[existingIdx].status !== 'Disemak') {
            uniqueData[existingIdx] = item;
          }
        }
      });

      uniqueData.sort((a: any, b: any) => (b.timestamp?.toMillis() || 0) - (a.timestamp?.toMillis() || 0));
      setStudentArchive(uniqueData);
      setStudentArchiveLoading(false);
    }, (err: any) => {
      console.warn("Firebase Student Archive Error:", err);
      const errMsg = err?.message || String(err);
      if (err.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setIsQuotaExceeded(true);
      }
      setStudentArchiveLoading(false);
      handleFirestoreError(err, OperationType.GET, sPath);
    });

    return () => unsubStudent();
  }, [user, searchMaktab, useGoogleSheets]);

  // --- GOOGLE SHEETS CONTINUOUS SYNC / LOAD ---
  useEffect(() => {
    if (!useGoogleSheets || !spreadsheetId) return;

    const loadDataFromSheets = async () => {
      setSheetsLoading(true);
      
      // 1. Load questions (Soalan)
      try {
        const rowsQ = await fetchPublicSheetData(spreadsheetId, "Soalan");
        if (rowsQ && rowsQ.length > 0) {
          const formattedQ = rowsQ.map((row: any, idx: number) => ({
            id: row[0] !== undefined && row[0] !== null ? String(row[0]).trim() : `sheet_q_${idx}`,
            tahun: row[1] !== undefined && row[1] !== null ? String(row[1]).trim() : '',
            negeri: row[2] !== undefined && row[2] !== null ? String(row[2]).trim() : '',
            kertas: row[3] !== undefined && row[3] !== null ? String(row[3]).trim() : '',
            pautan: row[4] !== undefined && row[4] !== null ? String(row[4]).trim() : '',
            isFromSheets: true
          }));
          setQuestions(formattedQ);
        }
      } catch (errQ) {
        console.warn("Failed fetching public questions range from sheets, trying authenticated:", errQ);
        if (googleAccessToken) {
          await fetchQuestionsFromSheets(spreadsheetId, googleAccessToken);
        }
      }

      // 2. Load submissions
      if (isTeacher && googleAccessToken) {
        await fetchSubmissionsFromSheets(spreadsheetId, googleAccessToken);
      } else if (searchMaktab.trim().length >= 3) {
        try {
          const rowsS = await fetchPublicSheetData(spreadsheetId, "Jawapan");
          if (rowsS && rowsS.length > 0) {
            const formattedS = rowsS.map((row: any, idx: number) => ({
              id: row[0] || `sheet_s_${idx}`,
              questionId: row[1] || '',
              soalanInfo: row[2] || '',
              nama: row[3] || '',
              maktab: row[4] || '',
              kelas: row[5] || '',
              bahagian: row[6] || '',
              jawapan: row[7] || '',
              status: row[8] || 'Dihantar',
              bintang: row[9] || null,
              komen: {
                kekuatan: row[10] || '',
                kelemahan: row[11] || '',
                intervensi: row[12] || ''
              },
              timestamp: {
                toDate: () => new Date(row[13] || Date.now()),
                toMillis: () => new Date(row[13] || Date.now()).getTime()
              },
              rowIndex: idx + 2,
              isFromSheets: true
            }));
            const filtered = formattedS.filter((s: any) => s.maktab.trim() === searchMaktab.trim());
            filtered.sort((a: any, b: any) => b.timestamp.toMillis() - a.timestamp.toMillis());
            setStudentArchive(filtered);
          }
        } catch (errS) {
          console.warn("Failed loading public submissions, trying authenticated:", errS);
          if (googleAccessToken) {
            const subs = await fetchSubmissionsFromSheets(spreadsheetId, googleAccessToken);
            const filtered = subs.filter((s: any) => s.maktab.trim() === searchMaktab.trim());
            setStudentArchive(filtered);
          }
        }
      }
      setSheetsLoading(false);
    };

    loadDataFromSheets();
  }, [useGoogleSheets, spreadsheetId, googleAccessToken, isTeacher, searchMaktab]);

  // --- HELPER FUNCTIONS ---
  const showToast = (message: string, type: string = 'success') => {
    setNotification({ show: true, message, type });
    setTimeout(() => setNotification({ show: false, message: '', type: 'success' }), 3000);
  };

  const convertDriveLinkToPreview = (link: string) => {
    if (!link) return '';
    if (link.includes('/view')) return link.replace(/\/view.*/, '/preview');
    if (link.includes('/edit')) return link.replace(/\/edit.*/, '/preview');
    return link;
  };

  // --- STUDENT ACTIONS ---
  const handleStudentSubmit = async () => {
    if (isSubmitting) return;
    if (!selectedQuestion) return showToast("Sila pilih soalan dahulu", "error");
    
    let bahagianWajib = false;
    if (selectedQuestion.kertas === 'Kertas 1' || selectedQuestion.kertas === 'Kertas 2' || selectedQuestion.kertas === 'Kertas 3') {
      bahagianWajib = true;
    }

    if (!studentForm.nama || !studentForm.maktab || !studentForm.kelas || !studentForm.jawapan || (bahagianWajib && !studentForm.bahagian)) {
      return showToast("Sila lengkapkan butiran, bahagian soalan dan jawapan anda.", "error");
    }

    setIsSubmitting(true);
    try {
      const infoBahagian = studentForm.bahagian ? ` [${studentForm.bahagian}]` : '';
      const soalanInfo = `${selectedQuestion.negeri} - ${selectedQuestion.kertas} (${selectedQuestion.tahun})${infoBahagian}`;

      if (useGoogleSheets && spreadsheetId) {
        if (!googleAccessToken) {
          throw new Error("Sila log masuk dengan akaun Google anda terlebih dahulu untuk menghantar.");
        }
        const sId = `sheet_s_${Date.now()}`;
        const newRow = [
          sId,
          selectedQuestion.id,
          soalanInfo,
          studentForm.nama,
          studentForm.maktab,
          studentForm.kelas,
          studentForm.bahagian,
          studentForm.jawapan,
          'Dihantar',
          '',
          '',
          '',
          '',
          new Date().toISOString()
        ];
        
        const appendRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Jawapan!A2:N2:append?valueInputOption=USER_ENTERED`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ values: [newRow] })
        });
        if (!appendRes.ok) {
          throw new Error("Gagal menyimpan ke Google Sheets Guru.");
        }
        
        const localS = {
          id: sId,
          questionId: selectedQuestion.id,
          soalanInfo,
          nama: studentForm.nama,
          maktab: studentForm.maktab,
          kelas: studentForm.kelas,
          bahagian: studentForm.bahagian,
          jawapan: studentForm.jawapan,
          status: 'Dihantar',
          bintang: null,
          komen: { kekuatan: '', kelemahan: '', intervensi: '' },
          timestamp: {
            toDate: () => new Date(),
            toMillis: () => Date.now()
          },
          isFromSheets: true
        };
        setStudentArchive(prev => [localS, ...prev]);
        setSubmissions(prev => [localS, ...prev]);
        setStudentForm({ ...studentForm, bahagian: '', jawapan: '' });
        showToast("Jawapan berjaya dihantar ke Google Sheets.");
        return;
      }

      const sPath = `artifacts/${appId}/public/data/submissions`;
      const sRef = collection(db, sPath);
      
      await addDoc(sRef, {
        questionId: selectedQuestion.id,
        soalanInfo,
        nama: studentForm.nama,
        maktab: studentForm.maktab,
        kelas: studentForm.kelas,
        bahagian: studentForm.bahagian,
        jawapan: studentForm.jawapan,
        status: 'Dihantar',
        bintang: null,
        komen: null,
        timestamp: serverTimestamp()
      });
      setStudentForm({ ...studentForm, bahagian: '', jawapan: '' });
      showToast("Jawapan berjaya dihantar! Sila rujuk ruangan arkib.");
    } catch (error: any) {
      console.warn("Submission error:", error);
      const errMsg = error?.message || String(error);
      if (error.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setIsQuotaExceeded(true);
        showToast("Had kuota pangkalan data harian dikesan. Sila hubungi guru anda.", "error");
      } else if (error.code === 'permission-denied' || (error.message && error.message.includes('permission'))) {
        showToast("Gagal dihantar: Sila baiki 'Firestore Rules' di Firebase.", "error");
      } else {
        showToast("Gagal menghantar jawapan.", "error");
      }
      const sPath = `artifacts/${appId}/public/data/submissions`;
      handleFirestoreError(error, OperationType.WRITE, sPath);
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- TEACHER ACTIONS ---
  const handleTeacherLogin = (e: any) => {
    e.preventDefault();
    const pwd = e.target.password.value;
    if (pwd === 'GuruBMcuba') {
      setIsTeacher(true);
      setShowTeacherLogin(false);
      showToast("Berjaya Log Masuk sebagai Guru");
    } else {
      showToast("Kata laluan salah!", "error");
    }
  };

  const handleAddQuestion = async () => {
    if (isAddingQuestion) return;
    if (!newQuestion.pautan) return showToast("Sila masukkan pautan Google Drive", "error");
    
    setIsAddingQuestion(true);
    const qPath = `artifacts/${appId}/public/data/questions`;
    try {
      if (useGoogleSheets && spreadsheetId) {
        if (!googleAccessToken) {
          throw new Error("Sila sambungkan semula akaun Google anda.");
        }
        const qId = `sheet_q_${Date.now()}`;
        const newRow = [
          qId,
          newQuestion.tahun,
          newQuestion.negeri,
          newQuestion.kertas,
          newQuestion.pautan,
          new Date().toISOString()
        ];
        
        const appendRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Soalan!A2:F2:append?valueInputOption=USER_ENTERED`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ values: [newRow] })
        });
        if (!appendRes.ok) throw new Error("Gagal menambah soalan ke Google Sheets.");
        
        const localQ = {
          id: qId,
          ...newQuestion,
          isFromSheets: true
        };
        setQuestions(prev => [...prev, localQ]);
        setNewQuestion({ ...newQuestion, pautan: '' });
        showToast("Soalan baharu berjaya ditambah ke Google Sheets!");
        return;
      }

      const qRef = collection(db, qPath);
      await addDoc(qRef, {
        ...newQuestion,
        timestamp: serverTimestamp()
      });
      setNewQuestion({ ...newQuestion, pautan: '' });
      showToast("Soalan baharu berjaya ditambah!");
    } catch (error: any) {
      const errMsg = error?.message || String(error);
      if (error.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setIsQuotaExceeded(true);
        showToast("Had kuota pangkalan data dikesan. Sila pautkan/aktifkan Google Sheets.", "error");
      } else if (error.code === 'permission-denied' || (error.message && error.message.includes('permission'))) {
        showToast("Gagal: Akses Firebase disekat.", "error");
      } else {
        showToast(error.message || "Ralat menambah soalan.", "error");
      }
      handleFirestoreError(error, OperationType.WRITE, qPath);
    } finally {
      setIsAddingQuestion(false);
    }
  };

  const findRowIndexForQuestion = async (qId: string) => {
    if (!spreadsheetId || !googleAccessToken) {
      throw new Error("Sila sambungkan akaun Google.");
    }
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Soalan!A1:A200`, {
      headers: { 'Authorization': `Bearer ${googleAccessToken}` }
    });
    if (!res.ok) throw new Error("Gagal menyemak baris soalan di Google Sheets.");
    const data = await res.json();
    if (data.values) {
      const rowIdx = data.values.findIndex((row: any) => row[0] === qId);
      if (rowIdx !== -1) {
        return rowIdx + 1; // 1-based index (e.g. A1 is row 1)
      }
    }
    throw new Error("ID soalan tidak dijumpai di Google Sheets.");
  };

  const handleUpdateQuestion = async () => {
    if (isAddingQuestion || !editingQuestionId) return;
    if (!newQuestion.pautan) return showToast("Sila masukkan pautan Google Drive", "error");

    setIsAddingQuestion(true);
    const qPath = `artifacts/${appId}/public/data/questions`;
    try {
      if (useGoogleSheets && spreadsheetId) {
        if (!googleAccessToken) {
          throw new Error("Sila sambungkan semula akaun Google anda.");
        }
        
        // Find row index dynamically to prevent collision
        const rowNum = await findRowIndexForQuestion(editingQuestionId);
        
        const targetRow = [
          editingQuestionId,
          newQuestion.tahun,
          newQuestion.negeri,
          newQuestion.kertas,
          newQuestion.pautan,
          new Date().toISOString()
        ];
        
        const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Soalan!A${rowNum}:F${rowNum}?valueInputOption=USER_ENTERED`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ values: [targetRow] })
        });
        if (!updateRes.ok) throw new Error("Gagal mengemaskini Google Sheets.");

        setQuestions(prev => prev.map(q => q.id === editingQuestionId ? {
          ...q,
          ...newQuestion
        } : q));
        
        setNewQuestion({ tahun: '2024', negeri: 'Selangor', kertas: 'Kertas 1', pautan: '' });
        setEditingQuestionId(null);
        showToast("Soalan berjaya dikemaskini di Google Sheets!");
        return;
      }

      // Firestore
      const qDocRef = doc(db, qPath, editingQuestionId);
      await updateDoc(qDocRef, {
        ...newQuestion,
        timestamp: serverTimestamp()
      });
      setNewQuestion({ tahun: '2024', negeri: 'Selangor', kertas: 'Kertas 1', pautan: '' });
      setEditingQuestionId(null);
      showToast("Soalan berjaya dikemaskini!");
    } catch (error: any) {
      const errMsg = error?.message || String(error);
      if (error.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setIsQuotaExceeded(true);
        showToast("Had kuota pangkalan data dikesan. Sila pautkan/aktifkan Google Sheets.", "error");
      } else {
        showToast(error.message || "Ralat mengemaskini soalan.", "error");
      }
      handleFirestoreError(error, OperationType.WRITE, qPath);
    } finally {
      setIsAddingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (qId: string) => {
    setIsAddingQuestion(true); // show loading state while deleting
    const qPath = `artifacts/${appId}/public/data/questions`;
    try {
      if (useGoogleSheets && spreadsheetId) {
        if (!googleAccessToken) {
          throw new Error("Sila sambungkan semula akaun Google anda.");
        }
        
        // Find row index dynamically to prevent collision
        const rowNum = await findRowIndexForQuestion(qId);
        
        // Clear the row by updating it to empty strings so it's ignored
        const emptyRow = ["", "", "", "", "", ""];
        const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Soalan!A${rowNum}:F${rowNum}?valueInputOption=USER_ENTERED`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ values: [emptyRow] })
        });
        if (!updateRes.ok) throw new Error("Gagal memadam dari Google Sheets.");

        setQuestions(prev => prev.filter(q => q.id !== qId));
        setDeleteConfirmId(null);
        showToast("Soalan berjaya dipadamkan dari Google Sheets!");
        return;
      }

      // Firestore
      const qDocRef = doc(db, qPath, qId);
      await deleteDoc(qDocRef);
      setDeleteConfirmId(null);
      showToast("Soalan berjaya dipadamkan!");
    } catch (error: any) {
      const errMsg = error?.message || String(error);
      if (error.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setIsQuotaExceeded(true);
        showToast("Had kuota pangkalan data dikesan. Sila pautkan/aktifkan Google Sheets.", "error");
      } else {
        showToast(error.message || "Ralat memadam soalan.", "error");
      }
      handleFirestoreError(error, OperationType.DELETE, `${qPath}/${qId}`);
    } finally {
      setIsAddingQuestion(false);
    }
  };

  const saveGrading = async () => {
    if (isSavingGrading) return;
    if (!gradingSubmission) return;
    if (!gradingForm.bintang) return showToast("Sila pilih penilaian bintang.", "error");
    
    setIsSavingGrading(true);
    const sPath = `artifacts/${appId}/public/data/submissions/${gradingSubmission.id}`;
    try {
      if (useGoogleSheets && spreadsheetId && gradingSubmission.isFromSheets) {
        if (!googleAccessToken) {
          throw new Error("Sila sambungkan semula akaun Google anda.");
        }
        const rowNum = gradingSubmission.rowIndex;
        const targetRow = [
          gradingSubmission.id,
          gradingSubmission.questionId,
          gradingSubmission.soalanInfo,
          gradingSubmission.nama,
          gradingSubmission.maktab,
          gradingSubmission.kelas,
          gradingSubmission.bahagian,
          gradingSubmission.jawapan,
          'Disemak',
          gradingForm.bintang,
          gradingForm.kekuatan || '',
          gradingForm.kelemahan || '',
          gradingForm.intervensi || '',
          new Date(gradingSubmission.timestamp.toMillis()).toISOString()
        ];
        
        const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Jawapan!A${rowNum}:N${rowNum}?valueInputOption=USER_ENTERED`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ values: [targetRow] })
        });
        if (!updateRes.ok) throw new Error("Gagal mengemaskini Google Sheets.");

        setSubmissions(prev => prev.map(s => s.id === gradingSubmission.id ? {
          ...s,
          status: 'Disemak',
          bintang: gradingForm.bintang,
          komen: {
            kekuatan: gradingForm.kekuatan,
            kelemahan: gradingForm.kelemahan,
            intervensi: gradingForm.intervensi
          }
        } : s));
        
        setGradingSubmission(null);
        showToast("Semakan berjaya disimpan ke Google Sheets!");
        return;
      }

      const docRef = doc(db, sPath);
      await updateDoc(docRef, {
        status: 'Disemak',
        bintang: gradingForm.bintang,
        komen: {
          kekuatan: gradingForm.kekuatan,
          kelemahan: gradingForm.kelemahan,
          intervensi: gradingForm.intervensi
        },
        disemakPada: serverTimestamp()
      });
      setGradingSubmission(null);
      showToast("Semakan berjaya direkodkan!");
    } catch (error: any) {
      const errMsg = error?.message || String(error);
      if (error.code === 'resource-exhausted' || errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setIsQuotaExceeded(true);
        showToast("Had kuota pangkalan data dikesan. Sila pautkan/aktifkan Google Sheets.", "error");
      } else if (error.code === 'permission-denied' || (error.message && error.message.includes('permission'))) {
        showToast("Gagal menyimpan: Akses Firebase disekat.", "error");
      } else {
        showToast(error.message || "Ralat menyimpan semakan.", "error");
      }
      handleFirestoreError(error, OperationType.WRITE, sPath);
    } finally {
      setIsSavingGrading(false);
    }
  };

  const filteredQuestions = questions.filter(q => {
    const qTahun = q.tahun !== undefined && q.tahun !== null ? String(q.tahun).trim() : '';
    const qNegeri = q.negeri !== undefined && q.negeri !== null ? String(q.negeri).trim() : '';
    const qKertas = q.kertas !== undefined && q.kertas !== null ? String(q.kertas).trim() : '';

    return (!filterTahun || qTahun === String(filterTahun).trim()) &&
           (!filterNegeri || qNegeri === String(filterNegeri).trim()) &&
           (!filterKertas || qKertas === String(filterKertas).trim());
  });

  // Component to render stars safely
  const RenderStars = ({ count }: { count: any }) => {
    const stars = [];
    const num = parseInt(count) || 0;
    for (let i = 0; i < num; i++) stars.push(<Star key={i} className="text-yellow-500 fill-current inline-block" size={18} />);
    for (let i = num; i < 6; i++) stars.push(<Star key={`e${i}`} className="text-slate-300 inline-block" size={18} />);
    return <div className="flex space-x-1">{stars}</div>;
  };

  // --- RENDERERS ---
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans">
      {/* HEADER */}
      <header className="bg-blue-800 text-white shadow-md sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 py-3 flex justify-between items-center">
          <div 
            className="flex items-center space-x-3 cursor-pointer select-none"
            onDoubleClick={() => !isTeacher && setShowTeacherLogin(true)}
            title="Dwiklik untuk akses guru"
          >
            <BookOpen size={28} className="text-yellow-400" />
            <div>
              <h1 className="text-xl font-bold leading-tight">Portal Cemerlang SPM</h1>
              <p className="text-xs text-blue-200">Latihan & Unjuran Prestasi</p>
            </div>
          </div>
          {isTeacher && (
            <button 
              onClick={() => setIsTeacher(false)}
              className="flex items-center space-x-1 text-sm bg-blue-700 hover:bg-blue-600 px-3 py-1.5 rounded transition-colors"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Log Keluar Guru</span>
            </button>
          )}
        </div>
      </header>

      {/* GOOGLE SHEETS INTEGRATION STATUS BAR */}
      {isTeacher && user && (
        <div className="bg-gradient-to-r from-teal-50 to-emerald-50 border-b border-teal-200 px-4 py-2 shadow-xs">
          <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between text-xs sm:text-sm text-teal-800 gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${useGoogleSheets ? 'bg-emerald-100 text-emerald-850 border border-emerald-300' : 'bg-slate-100 text-slate-700 border border-slate-300'}`}>
                <Database size={12} className="mr-1" />
                {useGoogleSheets ? "Hubungan Google Sheets Aktif (Bebas Quota)" : "Pangkalan Data: Firebase Firestore"}
              </span>
              {spreadsheetId && (
                <a
                  href={`https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-emerald-700 font-medium hover:underline flex items-center space-x-1 text-xs"
                >
                  <Link2 size={13} className="inline mr-1" />
                  <span>Lihat Database Google Sheets Guru ↗</span>
                </a>
              )}
            </div>
            <div className="flex items-center space-x-3">
              {isTeacher && (
                <div className="flex items-center space-x-2 bg-white/80 px-2 py-1 rounded border border-teal-200 text-xs">
                  <span className="font-semibold text-teal-900">Mod Google Sheets:</span>
                  <button
                    onClick={() => {
                      if (!spreadsheetId) {
                        showToast("Sila bina atau pautkan Google Sheet database terlebih dahulu di Tab Integrasi.", "error");
                        return;
                      }
                      const nextVal = !useGoogleSheets;
                      setUseGoogleSheets(nextVal);
                      localStorage.setItem('spm_portal_use_sheets', String(nextVal));
                      showToast(`Mod Google Sheets diaktifkan: ${nextVal ? 'Ya (Sistem dwi-arah diputar)' : 'Tidak'}`);
                    }}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${useGoogleSheets ? 'bg-emerald-500' : 'bg-slate-300'}`}
                  >
                    <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${useGoogleSheets ? 'translate-x-4' : 'translate-x-0'}`} />
                  </button>
                </div>
              )}
              
              {isTeacher && (
                <>
                  {googleAccessToken ? (
                    <span className="text-emerald-600 font-semibold flex items-center bg-white px-2 py-1 rounded border border-emerald-250 text-xs shadow-xs">
                      ● Sambungan Google Berjaya
                    </span>
                  ) : (
                    <button
                      onClick={handleGoogleLogin}
                      className="bg-emerald-650 hover:bg-emerald-700 text-black font-bold px-3 py-1 rounded text-xs transition duration-150 flex items-center shadow-xs cursor-pointer"
                    >
                      Sambung Akaun Google
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Ralat Auth Firebase */}
      {authError && (
        <div className="bg-orange-100 border-l-4 border-orange-500 text-orange-900 p-6 mx-4 mt-4 rounded-xl shadow-lg max-w-7xl md:mx-auto">
          <div className="flex items-start space-x-4">
            <div className="bg-orange-500 p-2 rounded-full text-white">
              <Shield size={24} />
            </div>
            <div className="flex-1">
              <h3 className="font-bold text-xl">Akses Terhad (Authentication Required)</h3>
              <p className="mt-2 text-sm leading-relaxed">
                Sistem tidak dapat log masuk sebagai "Pelawat" secara automatik kerana tetapan keselamatan Firebase. 
                Sila pilih salah satu cara di bawah untuk meneruskan:
              </p>
              
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button 
                  onClick={handleGoogleLogin}
                  disabled={isLoggingIn}
                  className={`bg-white border-2 border-slate-200 text-slate-700 px-6 py-3 rounded-xl font-bold flex items-center justify-center transition-all shadow-sm group ${isLoggingIn ? 'opacity-50 cursor-not-allowed' : 'hover:bg-slate-50 hover:border-blue-400'}`}
                >
                  <img src="https://www.gstatic.com/firebase/anonymous-scan.png" className={`w-6 h-6 mr-3 ${isLoggingIn ? '' : 'group-hover:scale-110'} transition-transform`} alt="Google" referrerPolicy="no-referrer" />
                  {isLoggingIn ? 'Sila tunggu...' : 'Log Masuk dengan Google'}
                </button>
                
                <div className="bg-white/50 p-4 rounded-xl border border-orange-200 text-xs text-orange-800">
                  <p className="font-bold mb-1 flex items-center"><AlertCircle size={14} className="mr-1" /> Nota untuk Pentadbir:</p>
                  <p>Untuk membenarkan log masuk pelawat (Anonymous Auth), sila aktifkan di:</p>
                  <p className="mt-1 font-mono bg-orange-200/50 p-1 rounded">Firebase Console &gt; Authentication &gt; Sign-in method &gt; Anonymous</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {!user && !authError && (
        <div className="flex flex-col items-center justify-center py-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-800"></div>
          <p className="mt-4 text-slate-500">Memulakan sistem pengesahan...</p>
        </div>
      )}

      {user && (
        <>

      {/* Ralat Kebenaran Firebase (Permission Denied) */}
      {dbError && (
        <div className="bg-red-100 border-l-4 border-red-500 text-red-900 p-4 mx-4 mt-4 rounded shadow-sm max-w-7xl md:mx-auto">
          <h3 className="font-bold text-lg flex items-center"><AlertCircle className="mr-2" size={20}/> Akses Pangkalan Data Disekat (Missing Permissions)</h3>
          <p className="mt-1 text-sm">Firebase cikgu sedang menghalang sistem daripada membaca atau menyimpan jawapan pelajar kerana tetapan <b>Firestore Rules</b> masih tertutup.</p>
          <p className="mt-2 font-semibold text-sm">Cara membaikinya di Firebase Console:</p>
          <ol className="list-decimal ml-5 text-sm mt-1">
            <li>Buka Firebase Console &gt; Build &gt; Firestore Database &gt; Pilih tab <b>Rules</b>.</li>
            <li>Padam semua kod di dalam ruangan tersebut dan tampalkan kod baharu di bawah ini:</li>
          </ol>
          <code className="block bg-white text-red-800 p-3 mt-3 rounded font-mono text-sm border border-red-200">
            rules_version = '2';<br/>
            service cloud.firestore {'{'}<br/>
            &nbsp;&nbsp;match /databases/{'{database}'}/documents {'{'}<br/>
            &nbsp;&nbsp;&nbsp;&nbsp;match /{'{document=**}'} {'{'}<br/>
            &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;allow read, write: if true;<br/>
            &nbsp;&nbsp;&nbsp;&nbsp;{'}'}<br/>
            &nbsp;&nbsp;{'}'}<br/>
            {'}'}
          </code>
          <p className="mt-3 text-sm font-semibold">Selepas itu, klik butang <b>Publish</b> dan muat semula (refresh) portal ini.</p>
        </div>
      )}

      {/* Ralat Had Kuota Harian Firebase (Quota Limit Exceeded) */}
      {isTeacher && isQuotaExceeded && (
        <div className="bg-amber-50 border-l-4 border-amber-500 text-amber-900 p-6 mx-4 mt-4 rounded-xl shadow-md max-w-7xl md:mx-auto space-y-4">
          <div className="flex items-start space-x-3">
            <div className="bg-amber-500 p-2 rounded-full text-white shrink-0">
              <Database size={24} />
            </div>
            <div className="flex-1">
              <h3 className="font-bold text-lg flex items-center">
                📢 {isTeacher ? "Peringatan Pentadbir: Had Kuota Percuma Firebase Firestore Telah Dipenuhi" : "Sistem Pangkalan Data Google Sheets Dihubungkan"}
              </h3>
              <p className="mt-1 text-sm leading-relaxed">
                {isTeacher 
                  ? "Sistem mengesan pangkalan data Firebase Firestore anda mencapai had kuota bacaan harian (Quota Exceeded) yang disediakan oleh pelan percuma Google." 
                  : "Pangkalan data harian Firestore guru anda telah mencapai had maksimum harian."}
              </p>
              
              {isTeacher && (
                <div className="mt-2 text-xs bg-white/80 p-3 rounded-lg border border-amber-200">
                  <p className="font-bold text-slate-800 mb-1">Cara Mengurus Had Kuota Pangkalan Data (Firestore):</p>
                  <p className="mb-2 text-slate-600">
                    Had percuma Firestore (Spark Plan) membenarkan sehingga 50,050 unit bacaan (reads) sehari secara percuma. Sekiranya penuh, ia akan dipulihkan secara automatik pada hari esok (hari berikutnya), atau anda boleh menaik taraf status projek database anda di Firebase Console.
                  </p>
                  <a
                    href={`https://console.firebase.google.com/project/${appId}/firestore/databases/ai-studio-23ce37a8-ec06-4f02-89e4-3b3fe109c6ec/data?openUpgradeDialog=true`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center text-xs bg-amber-600 hover:bg-amber-700 text-white font-bold py-1 px-3 rounded shadow-xs transition cursor-pointer"
                  >
                    🛠️ Urus & Naik Taraf Firestore Database di Firebase Console ➜
                  </a>
                </div>
              )}

              {spreadsheetId ? (
                <div className="mt-3 p-3 bg-emerald-50 rounded border border-emerald-300 text-xs text-emerald-850 leading-relaxed font-semibold">
                  🚀 Sistem dwi-arah Google Sheets diaktifkan secara AUTOSAVE & self-healing! Anda boleh meneruskan aktiviti pembelajaran, membuat latihan dan melakukan semakan seperti biasa tanpa sebarang gangguan.
                </div>
              ) : (
                <div className="mt-3 p-3 bg-red-50 rounded border border-red-200 text-xs text-red-800 leading-relaxed space-y-2">
                  <p className="font-bold">Sambungan Google Sheets belum dipautkan oleh Guru.</p>
                  {isTeacher ? (
                    <div>
                      <p className="mb-2">Sila selesaikan konfigurasi Google Sheets di tab tetapan guru anda untuk memastikan portal latihan SPM pelajar anda berjalan lancar 24/7 tanpa had quota!</p>
                      <button 
                        onClick={() => {
                          setTeacherTab('gsheets');
                          // Simple delay to make sure UI components are loaded
                          setTimeout(() => {
                            const el = document.getElementById('teacher-tabs-container');
                            if (el) el.scrollIntoView({ behavior: 'smooth' });
                          }, 100);
                        }}
                        className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-1.5 px-3 rounded text-xs transition duration-150 cursor-pointer shadow-sm"
                      >
                        Konfigurasi Google Sheets Sekarang ➜
                      </button>
                    </div>
                  ) : (
                    <p>Sila maklumkan kepada Guru/Cikgu subjek untuk menghubungkan fail database Google Sheets (Settings Guru &gt; Google Sheets) agar latihan pelajar boleh disimpan semula.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TOAST NOTIFICATION */}
      {notification.show && (
        <div className={`fixed top-16 left-1/2 transform -translate-x-1/2 z-50 px-4 py-2 rounded shadow-lg flex items-center space-x-2 transition-all ${notification.type === 'error' ? 'bg-red-500 text-white' : 'bg-green-500 text-white'}`}>
          {notification.type === 'error' ? <AlertCircle size={18}/> : <CheckCircle size={18}/>}
          <span>{notification.message}</span>
        </div>
      )}

      {/* MODAL LOGIN GURU */}
      {showTeacherLogin && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white p-6 rounded-xl shadow-2xl w-full max-w-sm">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold flex items-center text-blue-800"><Shield className="mr-2" size={20}/> Akses Guru</h2>
              <button onClick={() => setShowTeacherLogin(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>
            <form onSubmit={handleTeacherLogin}>
              <div className="mb-4">
                <label className="block text-sm font-semibold mb-1 text-slate-600">Kata Laluan Backdoor</label>
                <input 
                  type="password" 
                  name="password"
                  className="w-full border p-2 rounded focus:ring-2 focus:ring-blue-500 outline-none"
                  placeholder="Masukkan kata laluan"
                  autoFocus
                />
              </div>
              <button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 rounded transition-colors">
                Log Masuk
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SEMAKAN GURU */}
      {gradingSubmission && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl my-8 flex flex-col max-h-[90vh]">
            <div className="p-4 border-b bg-blue-50 flex justify-between items-center rounded-t-xl shrink-0">
              <h2 className="text-lg font-bold text-blue-800">Semakan Jawapan: {gradingSubmission.nama}</h2>
              <button onClick={() => setGradingSubmission(null)} className="text-slate-400 hover:text-red-500"><X size={24}/></button>
            </div>
            <div className="p-4 overflow-y-auto flex-grow">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <div className="mb-4 bg-slate-50 p-4 rounded border">
                    <p className="text-xs text-slate-500 mb-1">Soalan: {gradingSubmission.soalanInfo}</p>
                    <p className="text-sm font-semibold mb-2">Jawapan Pelajar:</p>
                    <p className="text-sm whitespace-pre-wrap text-slate-700">{gradingSubmission.jawapan}</p>
                  </div>
                  <div className="bg-yellow-50 p-3 rounded text-xs text-yellow-800 border border-yellow-200">
                    <p className="font-bold mb-1 flex items-center"><Star size={14} className="mr-1 fill-current" /> Panduan Bintang (1-6):</p>
                    <p>Berikan penilaian keseluruhan kualiti jawapan dari 1 Bintang (Sangat Lemah) hingga 6 Bintang (Cemerlang).</p>
                  </div>
                </div>
                
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1">Penilaian (Bintang 1-6)</label>
                    <select 
                      className="w-full border p-2 rounded text-lg bg-yellow-50 focus:ring-2 focus:ring-yellow-500 outline-none"
                      value={gradingForm.bintang}
                      onChange={(e) => setGradingForm({...gradingForm, bintang: e.target.value})}
                    >
                      <option value="">-- Pilih Bintang --</option>
                      {[1, 2, 3, 4, 5, 6].map(b => <option key={b} value={b}>{b} Bintang</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-1 text-green-700">Kekuatan</label>
                    <textarea 
                      className="w-full border p-2 rounded text-sm min-h-[60px]"
                      value={gradingForm.kekuatan}
                      onChange={(e) => setGradingForm({...gradingForm, kekuatan: e.target.value})}
                      placeholder="Cth: Laras bahasa yang baik..."
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-1 text-red-700">Kelemahan</label>
                    <textarea 
                      className="w-full border p-2 rounded text-sm min-h-[60px]"
                      value={gradingForm.kelemahan}
                      onChange={(e) => setGradingForm({...gradingForm, kelemahan: e.target.value})}
                      placeholder="Cth: Huraian kurang matang..."
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-1 text-blue-700">Cadangan Intervensi</label>
                    <textarea 
                      className="w-full border p-2 rounded text-sm min-h-[60px]"
                      value={gradingForm.intervensi}
                      onChange={(e) => setGradingForm({...gradingForm, intervensi: e.target.value})}
                      placeholder="Cth: Perbanyakkan bacaan isu semasa..."
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="p-4 border-t bg-slate-50 flex justify-end shrink-0">
              <button 
                onClick={saveGrading}
                disabled={isSavingGrading}
                className={`bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded font-semibold flex items-center ${isSavingGrading ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <CheckCircle size={18} className="mr-2" /> {isSavingGrading ? 'Menyimpan...' : 'Simpan Semakan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      <main className="max-w-7xl mx-auto px-4 py-6">
        
        {/* =========================================
            TEACHER DASHBOARD
            ========================================= */}
        {isTeacher ? (
          <div className="space-y-6">
            <div id="teacher-tabs-container" className="flex space-x-2 border-b border-slate-200">
              <button 
                className={`py-2 px-4 font-semibold transition-colors ${teacherTab === 'semakan' ? 'border-b-2 border-blue-600 text-blue-700' : 'text-slate-500 hover:text-slate-800'}`}
                onClick={() => setTeacherTab('semakan')}
              >
                Arkib & Semakan Pelajar
              </button>
              <button 
                className={`py-2 px-4 font-semibold transition-colors ${teacherTab === 'soalan' ? 'border-b-2 border-blue-600 text-blue-700' : 'text-slate-500 hover:text-slate-800'}`}
                onClick={() => setTeacherTab('soalan')}
              >
                Pengurusan Soalan
              </button>
              <button 
                className={`py-2 px-4 font-semibold transition-colors ${teacherTab === 'gsheets' ? 'border-b-2 border-blue-600 text-blue-700' : 'text-slate-500 hover:text-slate-800'}`}
                onClick={() => setTeacherTab('gsheets')}
              >
                ⚙️ Google Sheets Settings
              </button>
            </div>

            {teacherTab === 'soalan' && (
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
                <h3 className="text-lg font-bold mb-4 flex items-center">
                  <Plus size={20} className="mr-2 text-blue-600"/>
                  {editingQuestionId ? 'Kemaskini Bahan Soalan (Pautan Google Drive)' : 'Tambah Bahan Soalan (Pautan Google Drive)'}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-slate-500">Tahun</label>
                    <select className="w-full border rounded p-2 text-sm" value={newQuestion.tahun} onChange={(e) => setNewQuestion({...newQuestion, tahun: e.target.value})}>
                      {SENARAI_TAHUN.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-slate-500">Negeri/Sekolah</label>
                    <select className="w-full border rounded p-2 text-sm" value={newQuestion.negeri} onChange={(e) => setNewQuestion({...newQuestion, negeri: e.target.value})}>
                      {SENARAI_NEGERI.map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-slate-500">Kertas</label>
                    <select className="w-full border rounded p-2 text-sm" value={newQuestion.kertas} onChange={(e) => setNewQuestion({...newQuestion, kertas: e.target.value})}>
                      {SENARAI_KERTAS.map(k => <option key={k} value={k}>{k}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-slate-500">Pautan Google Drive (PDF)</label>
                    <input 
                      type="text" 
                      className="w-full border rounded p-2 text-sm" 
                      placeholder="https://drive.google.com/file/d/..."
                      value={newQuestion.pautan}
                      onChange={(e) => setNewQuestion({...newQuestion, pautan: e.target.value})}
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button 
                    onClick={editingQuestionId ? handleUpdateQuestion : handleAddQuestion} 
                    disabled={isAddingQuestion}
                    className={`bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-semibold transition-colors ${isAddingQuestion ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    {isAddingQuestion ? 'Menyimpan...' : (editingQuestionId ? 'Simpan Kemaskini' : 'Simpan Soalan')}
                  </button>
                  {editingQuestionId && (
                    <button 
                      onClick={() => {
                        setEditingQuestionId(null);
                        setNewQuestion({ tahun: '2024', negeri: 'Selangor', kertas: 'Kertas 1', pautan: '' });
                      }}
                      className="bg-slate-200 hover:bg-slate-300 text-slate-800 px-4 py-2 rounded text-sm font-semibold transition-colors"
                    >
                      Batal
                    </button>
                  )}
                </div>
                
                <div className="mt-8">
                  <h4 className="font-bold text-slate-700 mb-2">Senarai Soalan Sedia Ada ({questions.length})</h4>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm text-left text-slate-600">
                      <thead className="bg-slate-100 uppercase text-xs">
                        <tr>
                          <th className="px-4 py-2">Tahun</th>
                          <th className="px-4 py-2">Sumber</th>
                          <th className="px-4 py-2">Kertas</th>
                          <th className="px-4 py-2">Pautan & Tindakan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {questions.map((q, idx) => (
                          <tr key={q.id ? `q-${q.id}-${idx}` : `q-u-${idx}`} className="border-b">
                            <td className="px-4 py-2">{q.tahun}</td>
                            <td className="px-4 py-2">{q.negeri}</td>
                            <td className="px-4 py-2">{q.kertas}</td>
                            <td className="px-4 py-2">
                              <div className="flex items-center space-x-4">
                                <a href={q.pautan} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline flex items-center min-w-[90px]">
                                  <FileText size={14} className="mr-1"/> Buka PDF
                                </a>
                                
                                <div className="flex items-center space-x-2">
                                  {/* Edit Button */}
                                  <button
                                    onClick={() => {
                                      setEditingQuestionId(q.id);
                                      setNewQuestion({
                                        tahun: q.tahun || '2024',
                                        negeri: q.negeri || 'Selangor',
                                        kertas: q.kertas || 'Kertas 1',
                                        pautan: q.pautan || ''
                                      });
                                      window.scrollTo({ top: 300, behavior: 'smooth' });
                                    }}
                                    className="text-xs bg-amber-50 hover:bg-amber-100 text-amber-700 font-medium px-25 py-1 rounded border border-amber-200 transition-colors flex items-center cursor-pointer"
                                  >
                                    ✏️ Edit
                                  </button>

                                  {/* Delete Confirmation Logic */}
                                  {deleteConfirmId === q.id ? (
                                    <div className="flex items-center space-x-1">
                                      <button
                                        onClick={() => handleDeleteQuestion(q.id)}
                                        disabled={isAddingQuestion}
                                        className="text-xs bg-red-600 hover:bg-red-700 text-white font-medium px-2 py-1 rounded transition-colors cursor-pointer"
                                      >
                                        Ya
                                      </button>
                                      <button
                                        onClick={() => setDeleteConfirmId(null)}
                                        className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium px-2 py-1 rounded transition-colors cursor-pointer"
                                      >
                                        Batal
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => setDeleteConfirmId(q.id)}
                                      className="text-xs bg-red-50 hover:bg-red-100 text-red-700 font-medium px-25 py-1 rounded border border-red-200 transition-colors cursor-pointer"
                                    >
                                      🗑️ Padam
                                    </button>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {teacherTab === 'gsheets' && (
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 space-y-6">
                <div>
                  <h3 className="text-lg font-bold text-slate-800 flex items-center mb-1">
                    <Database size={20} className="mr-2 text-emerald-600"/>
                    Konfigurasi Pangkalan Data Google Sheets & Google Drive
                  </h3>
                  <p className="text-xs text-slate-500">
                    Apabila Firebase Firestore anda mencapai had kuota harian percuma (Quota Exceeded), anda boleh menggunakan Google Sheets peribadi sebagai database dwi-arah yang diletakkan di Google Drive anda secara percuma dan tanpa had kuota!
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="bg-emerald-50/50 p-5 rounded-xl border border-emerald-200 mt-2 space-y-4">
                    <h4 className="font-bold text-sm text-emerald-900">
                      Pilihan A: Bina Database Baharu secara Automatik
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Sistem akan membina sebuah fail Spreadsheet baru bertajuk <b>"Portal Latihan SPM - Database"</b> di dalam akaun Google Drive anda. 
                      Sistem juga akan menetapkan kebenaran supaya pelajar anda boleh menghantar latihan ke dalamnya secara automatik.
                    </p>

                    {googleAccessToken ? (
                      <button
                        onClick={handleCreateGoogleSheetDB}
                        disabled={sheetsLoading}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-4 rounded text-sm transition shadow-sm cursor-pointer"
                      >
                        {sheetsLoading ? "Sedang membina fail..." : "🚀 Bina Database Google Sheets Baharu di Drive Saya"}
                      </button>
                    ) : (
                      <div className="p-3 bg-yellow-50 border border-yellow-250 text-yellow-800 text-xs rounded leading-relaxed">
                        Sila sambung/hubungkan akaun Google anda terlebih dahulu menggunakan butang hijau di bar status atas untuk terus membina database.
                      </div>
                    )}
                  </div>

                  <div className="bg-blue-50/50 p-5 rounded-xl border border-blue-200 mt-2 space-y-4">
                    <h4 className="font-bold text-sm text-blue-900">
                      Pilihan B: Pautkan Google Sheets Sedia Ada
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Sekiranya anda sudah membina spreadsheet, tampalkan atau masukkan ID Spreadsheet anda di bawah secara manual untuk menyambungkannya.
                    </p>

                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-slate-500">Google Spreadsheet ID:</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Cth: 1A2b3C4d... (ID dari bar URL)"
                          value={spreadsheetId}
                          onChange={(e) => {
                            const val = e.target.value.trim();
                            setSpreadsheetId(val);
                            localStorage.setItem('spm_portal_spreadsheet_id', val);
                          }}
                          className="flex-1 border rounded p-2 text-xs font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                        <button
                          onClick={() => {
                            if (spreadsheetId) {
                              setUseGoogleSheets(true);
                              localStorage.setItem('spm_portal_use_sheets', 'true');
                              showToast("Google Sheets diaktifkan!");
                            } else {
                              showToast("Sila masukkan ID terlebih dahulu", "error");
                            }
                          }}
                          className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 font-semibold rounded shrink-0 cursor-pointer"
                        >
                          Simpan & Hubung
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* DATA SYNC UTILITY */}
                {spreadsheetId && (
                  <div className="bg-slate-50 p-5 rounded-xl border space-y-3">
                    <h4 className="font-bold text-sm text-slate-700 flex items-center">
                      <RefreshCw size={15} className="mr-2 text-slate-500 animate-spin-slow" />
                      Penyegerakan Data (Firebase ➜ Google Sheets)
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Selesaikan perpindahan! Salin semua koleksi soalan dan rekod lama yang sedang dipaparkan di skrin ini dari Firestore terus ke dalam Google Sheets guru anda dalam sekelip mata.
                    </p>

                    {isQuotaExceeded && (
                      <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 leading-relaxed space-y-1.5 shadow-xs">
                        <p className="font-bold flex items-center gap-1 text-amber-950">
                          ⚠️ Had Kuota Harian Firebase (Firestore) Telah Dicapai
                        </p>
                        <p>
                          Firestore telah menyekat sementara operasi membaca disebabkan had percuma <b>Spark Plan</b> harian telah dipenuhi. Walau bagaimanapun, portal ini <b>mempunyai ciri pemulihan automatik (self-healing)</b>: semua latihan, soalan dan aktiviti baharu akan disimpan terus ke Google Sheets anda tanpa sebarang gangguan kuota!
                        </p>
                        <p className="font-semibold text-amber-950">
                          Mencuba Pemulihan Cache: Anda boleh klik butang di bawah ini untuk mengimport terus rekod yang berjaya diselamatkan di dalam memori pelayar dan cache peranti anda sekarang.
                        </p>
                      </div>
                    )}

                    <button
                      onClick={handleSyncFirestoreToSheets}
                      disabled={sheetsLoading}
                      className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold py-2.5 px-4 rounded-lg transition-colors shadow-md hover:shadow-lg disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                    >
                      {sheetsLoading ? (
                        <>
                          <RefreshCw size={14} className="animate-spin" />
                          <span>Sedang menyegerak...</span>
                        </>
                      ) : (
                        <span>Pindahkan Semua Rekod Dipaparkan ke Google Sheets Sekarang</span>
                      )}
                    </button>
                  </div>
                )}

                {/* HELP BOX */}
                <div className="bg-yellow-50 border border-yellow-250 rounded-xl p-4 text-xs text-yellow-905 leading-relaxed">
                  <p className="font-bold mb-1">💡 Petunjuk Penting Pentadbir:</p>
                  <ul className="list-disc ml-4 space-y-1">
                    <li>Supaya pelajar boleh menghantar latihan dari peranti mereka, pastikan spreadsheet dwi-arah anda dikongsi di Drive sebagai <b>"Sesiapa sahaja yang mempunyai pautan boleh mengedit" (Anyone with the link can edit)</b>.</li>
                    <li>Sistem ini menggunakan kelebihan pemuatan rawak tanpa kelayakan untuk paparan indeks soalan pelajar sehinggakan ia berfungsi sepenuhnya walaupun para pelajar tidak mempunyai kelayakan Google!</li>
                  </ul>
                </div>
              </div>
            )}

            {teacherTab === 'semakan' && (
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
                <h3 className="text-lg font-bold mb-4 flex items-center"><CheckCircle size={20} className="mr-2 text-green-600"/> Arkib & Semakan Jawapan Pelajar</h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm text-left text-slate-700">
                    <thead className="bg-slate-100 uppercase text-xs text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Tarikh Hantar</th>
                        <th className="px-4 py-3">Nama Pelajar</th>
                        <th className="px-4 py-3">Kelas / No Maktab</th>
                        <th className="px-4 py-3">Latihan</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-center">Tindakan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {submissions.map((s, idx) => (
                        <tr key={s.id ? `sub-${s.id}-${idx}` : `sub-u-${idx}`} className="border-b hover:bg-slate-50 transition-colors">
                          <td className="px-4 py-3">{s.timestamp?.toDate().toLocaleString('ms-MY') || 'Baru'}</td>
                          <td className="px-4 py-3 font-semibold">{s.nama}</td>
                          <td className="px-4 py-3">{s.kelas} <br/><span className="text-xs text-slate-400">{s.maktab}</span></td>
                          <td className="px-4 py-3">{s.soalanInfo}</td>
                          <td className="px-4 py-3">
                            {s.status === 'Disemak' ? 
                              <span className="bg-green-100 text-green-800 px-2 py-1 rounded text-xs font-bold flex items-center w-fit">Disemak ({s.bintang} <Star size={12} className="ml-0.5 fill-current"/>)</span> : 
                              <span className="bg-yellow-100 text-yellow-800 px-2 py-1 rounded text-xs font-bold">Menunggu</span>
                            }
                          </td>
                          <td className="px-4 py-3 text-center">
                            <button 
                              onClick={() => {
                                setGradingSubmission(s);
                                setGradingForm({
                                  bintang: s.bintang || '',
                                  kekuatan: s.komen?.kekuatan || '',
                                  kelemahan: s.komen?.kelemahan || '',
                                  intervensi: s.komen?.intervensi || ''
                                });
                              }}
                              className="text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 rounded text-xs font-semibold shadow-sm transition-colors"
                            >
                              Semak / Lihat
                            </button>
                          </td>
                        </tr>
                      ))}
                      {submissions.length === 0 && (
                        <tr><td colSpan={6} className="text-center py-6 text-slate-400">Belum ada rekod jawapan dihantar.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          
        /* =========================================
            STUDENT DASHBOARD
            ========================================= */
          <div className="space-y-6">
            
            {/* SECTION: PEMILIHAN SOALAN */}
            <section className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
              <h2 className="text-lg font-bold mb-4 text-slate-800 flex items-center">
                <Search className="mr-2 text-blue-600" size={20} /> Cari Koleksi Soalan Percubaan
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="block text-xs font-semibold mb-1 text-slate-500">Tahun</label>
                  <select className="w-full border rounded-lg p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-slate-50" value={filterTahun} onChange={(e) => setFilterTahun(e.target.value)}>
                    <option value="">Semua Tahun</option>
                    {SENARAI_TAHUN.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-slate-500">Negeri / Sekolah Khas</label>
                  <select className="w-full border rounded-lg p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-slate-50" value={filterNegeri} onChange={(e) => setFilterNegeri(e.target.value)}>
                    <option value="">Semua Lokasi</option>
                    {SENARAI_NEGERI.map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1 text-slate-500">Jenis Kertas</label>
                  <select className="w-full border rounded-lg p-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-slate-50" value={filterKertas} onChange={(e) => setFilterKertas(e.target.value)}>
                    <option value="">Semua Kertas</option>
                    {SENARAI_KERTAS.map(k => <option key={k} value={k}>{k}</option>)}
                  </select>
                </div>
              </div>
              
              {/* Hasil Carian Soalan */}
              <div className="flex flex-wrap gap-2">
                {filteredQuestions.length > 0 ? (
                  filteredQuestions.map((q, idx) => (
                    <button
                      key={q.id ? `fq-${q.id}-${idx}` : `fq-u-${idx}`}
                      onClick={() => {
                        setSelectedQuestion(q);
                        setStudentForm(prev => ({...prev, bahagian: '', jawapan: ''})); // Reset pilihan bila tukar kertas
                      }}
                      className={`px-3 py-2 rounded-lg text-sm font-medium border transition-all ${selectedQuestion?.id === q.id ? 'bg-blue-600 text-white border-blue-600 shadow-md transform scale-105' : 'bg-white text-slate-700 hover:bg-slate-100 border-slate-300'}`}
                    >
                      {q.negeri} - {q.kertas} ({q.tahun})
                    </button>
                  ))
                ) : (
                  <p className="text-sm text-red-500 italic">Tiada soalan dijumpai untuk carian ini. Sila hubungi guru anda.</p>
                )}
              </div>
            </section>

            {/* SECTION: WORKSPACE (SPLIT VIEW) */}
            {selectedQuestion && (
              <section className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col md:flex-row h-auto md:h-[700px]">
                
                {/* PDF Viewer (Left) */}
                <div className="w-full md:w-1/2 bg-slate-200 flex flex-col border-r border-slate-200">
                  <div className="bg-slate-100 p-3 text-sm font-semibold text-slate-700 border-b flex justify-between items-center">
                    <span className="flex items-center"><FileText size={16} className="mr-2 text-blue-600"/> Paparan Soalan</span>
                    <span className="bg-blue-100 text-blue-800 px-2 py-0.5 rounded text-xs">{selectedQuestion.negeri} {selectedQuestion.tahun}</span>
                  </div>
                  <div className="flex-grow relative h-[400px] md:h-auto">
                    {selectedQuestion.pautan ? (
                      <iframe 
                        src={convertDriveLinkToPreview(selectedQuestion.pautan)} 
                        className="absolute inset-0 w-full h-full"
                        title="PDF Soalan"
                        allow="autoplay"
                      ></iframe>
                    ) : (
                      <div className="flex h-full items-center justify-center text-slate-400">Tiada pautan PDF</div>
                    )}
                  </div>
                </div>

                {/* Answer Workspace (Right) */}
                <div className="w-full md:w-1/2 flex flex-col bg-white">
                  <div className="bg-blue-50 p-3 text-sm font-semibold text-blue-800 border-b flex items-center">
                    <Send size={16} className="mr-2"/> Ruang Jawapan Pelajar
                  </div>
                  <div className="p-4 flex-grow overflow-y-auto space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold mb-1">Nama Penuh</label>
                        <input type="text" className="w-full border rounded p-2 text-sm bg-slate-50" placeholder="Ali bin Abu" value={studentForm.nama} onChange={e=>setStudentForm({...studentForm, nama: e.target.value})} />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1">No. Maktab</label>
                        <input type="text" className="w-full border rounded p-2 text-sm bg-slate-50" placeholder="MS22..." value={studentForm.maktab} onChange={e=>setStudentForm({...studentForm, maktab: e.target.value})} />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs font-semibold mb-1">Kelas</label>
                        <input type="text" className="w-full border rounded p-2 text-sm bg-slate-50" placeholder="5 Sains 1" value={studentForm.kelas} onChange={e=>setStudentForm({...studentForm, kelas: e.target.value})} />
                      </div>

                      {/* Dynamic Field Based on Kertas */}
                      {selectedQuestion.kertas === 'Kertas 1' && (
                        <div className="col-span-2">
                          <label className="block text-xs font-semibold mb-1 text-blue-700">Pilihan Karangan (Wajib)</label>
                          <select className="w-full border rounded p-2 text-sm bg-slate-50 outline-none focus:ring-2 focus:ring-blue-500" value={studentForm.bahagian} onChange={e=>setStudentForm({...studentForm, bahagian: e.target.value})}>
                            <option value="">-- Sila Pilih --</option>
                            <option value="Karangan A">Karangan A</option>
                            <option value="Karangan B">Karangan B</option>
                          </select>
                        </div>
                      )}
                      {selectedQuestion.kertas === 'Kertas 2' && (
                        <div className="col-span-2">
                          <label className="block text-xs font-semibold mb-1 text-blue-700">Pilihan Soalan (Wajib)</label>
                          <select className="w-full border rounded p-2 text-sm bg-slate-50 outline-none focus:ring-2 focus:ring-blue-500" value={studentForm.bahagian} onChange={e=>setStudentForm({...studentForm, bahagian: e.target.value})}>
                            <option value="">-- Sila Pilih (Soalan 1 hingga 9) --</option>
                            {[1,2,3,4,5,6,7,8,9].map(num => <option key={num} value={`Soalan ${num}`}>Soalan {num}</option>)}
                          </select>
                        </div>
                      )}
                      {selectedQuestion.kertas === 'Kertas 3' && (
                        <div className="col-span-2">
                          <label className="block text-xs font-semibold mb-1 text-blue-700">Jenis Ujian (Wajib)</label>
                          <select className="w-full border rounded p-2 text-sm bg-slate-50 outline-none focus:ring-2 focus:ring-blue-500" value={studentForm.bahagian} onChange={e=>setStudentForm({...studentForm, bahagian: e.target.value})}>
                            <option value="">-- Sila Pilih --</option>
                            <option value="Individu">Individu</option>
                            <option value="Berkumpulan">Berkumpulan</option>
                          </select>
                        </div>
                      )}
                    </div>
                    
                    <div className="flex flex-col h-64 md:h-[350px]">
                      <label className="block text-xs font-semibold mb-1">Taip Jawapan Anda di Sini</label>
                      <textarea 
                        className="w-full flex-grow border rounded-lg p-3 text-sm resize-none focus:ring-2 focus:ring-blue-500 outline-none"
                        placeholder="1. a) Berdasarkan petikan..."
                        value={studentForm.jawapan}
                        onChange={e=>setStudentForm({...studentForm, jawapan: e.target.value})}
                      ></textarea>
                    </div>

                    <button 
                      onClick={handleStudentSubmit}
                      disabled={isSubmitting}
                      className={`w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-lg shadow-md transition-all flex justify-center items-center ${isSubmitting ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <Send size={18} className="mr-2"/> {isSubmitting ? 'Menghantar...' : 'Hantar Jawapan'}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* SECTION: ARKIB & PRESTASI */}
            <section className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <h2 className="text-lg font-bold mb-4 text-slate-800 flex items-center">
                <TrendingUp className="mr-2 text-green-600" size={20} /> Arkib Jawapan & Unjuran Prestasi
              </h2>
              <div className="bg-slate-50 p-4 rounded-lg border mb-6 flex flex-col md:flex-row gap-4 items-center">
                <div className="flex-grow w-full">
                  <label className="block text-sm font-semibold mb-1">Masukkan No. Maktab untuk carian rekod:</label>
                  <div className="flex">
                    <input 
                      type="text" 
                      className="w-full border rounded-l-lg p-2 outline-none focus:border-blue-500" 
                      placeholder="Cth: MS22101..."
                      value={searchMaktab}
                      onChange={(e) => setSearchMaktab(e.target.value)}
                    />
                    <button className="bg-slate-800 text-white px-4 py-2 rounded-r-lg font-semibold hover:bg-slate-700">Semak</button>
                  </div>
                </div>
              </div>

              {searchMaktab && (
                <div className="space-y-6">
                  {searchMaktab.trim().length < 3 ? (
                    <p className="text-sm text-slate-500 text-center py-4 bg-slate-50 rounded-lg border border-dashed">
                      Sila masukkan sekurang-kurangnya 3 aksara No. Maktab untuk memulakan carian...
                    </p>
                  ) : studentArchiveLoading ? (
                    <div className="text-center py-8">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-2"></div>
                      <p className="text-sm text-slate-500">Mencari rekod jawapan di Cloud Storage...</p>
                    </div>
                  ) : (
                    <>
                      {/* CHART UNJURAN */}
                      {studentArchive.length > 0 ? (
                        <div className="bg-white border rounded-lg p-4">
                          <h3 className="font-bold text-sm mb-4 text-slate-700 flex items-center"><BarChart2 size={16} className="mr-1"/> Graf Prestasi Terkini</h3>
                          <div className="flex items-end h-40 gap-2 border-b border-l pb-1 pl-1">
                            {studentArchive.slice(0,10).reverse().map((s, idx) => {
                              const mark = s.bintang ? parseInt(s.bintang) : 0;
                              const heightPct = s.bintang ? Math.max(10, (mark/6)*100) : 5;
                              const isGraded = s.status === 'Disemak';
                              return (
                                <div key={idx} className="flex flex-col items-center flex-1 group relative">
                                  {isGraded && (
                                    <span className="absolute -top-6 text-xs font-bold text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-100 p-1 rounded shadow-sm z-10 whitespace-nowrap">
                                      {mark} ⭐
                                    </span>
                                  )}
                                  <div 
                                    className={`w-full max-w-[40px] rounded-t-sm transition-all ${isGraded ? 'bg-yellow-400 hover:bg-yellow-500' : 'bg-slate-200'}`} 
                                    style={{ height: `${heightPct}%` }}
                                  ></div>
                                  <span className="text-[10px] mt-1 text-slate-500 truncate w-full text-center" title={s.soalanInfo}>{s.soalanInfo.split(' ')[0]}</span>
                                </div>
                              );
                            })}
                          </div>
                          <p className="text-xs text-center text-slate-400 mt-2">*Skala berdasarkan 6 Bintang. Hover pada graf untuk melihat skor.</p>
                        </div>
                      ) : (
                        <p className="text-sm text-slate-500 text-center py-6 bg-slate-50 rounded-lg border border-dashed">
                          Tiada rekod dijumpai untuk No. Maktab "{searchMaktab}".
                        </p>
                      )}

                      {/* SENARAI ARKIB */}
                      {studentArchive.length > 0 && (
                        <div className="space-y-4">
                          {studentArchive.map((s, idx) => {
                      return (
                        <div key={s.id ? `sa-${s.id}-${idx}` : `sa-u-${idx}`} className="border border-slate-200 rounded-lg p-4 bg-white shadow-sm hover:shadow transition-shadow">
                          <div className="flex justify-between items-start mb-3 border-b pb-2">
                            <div>
                              <h4 className="font-bold text-slate-800">{s.soalanInfo}</h4>
                              <p className="text-xs text-slate-500">Dihantar pada: {s.timestamp?.toDate().toLocaleString('ms-MY')}</p>
                            </div>
                            <div className="text-right">
                              {s.status === 'Disemak' ? (
                                <div className="inline-block bg-yellow-50 text-yellow-800 px-3 py-1.5 rounded-lg border border-yellow-200 text-center shadow-sm">
                                  <RenderStars count={s.bintang} />
                                  <p className="text-[10px] font-bold mt-1 uppercase text-yellow-700">Penilaian Guru</p>
                                </div>
                              ) : (
                                <span className="bg-slate-100 text-slate-600 px-2 py-1 rounded text-xs font-bold border border-slate-200">Menunggu Semakan</span>
                              )}
                            </div>
                          </div>
                          
                          {s.status === 'Disemak' && s.komen && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
                              <div className="bg-green-50 border border-green-100 p-2 rounded">
                                <p className="text-xs font-bold text-green-800 mb-1">Kekuatan:</p>
                                <p className="text-xs text-green-900">{s.komen.kekuatan || '-'}</p>
                              </div>
                              <div className="bg-red-50 border border-red-100 p-2 rounded">
                                <p className="text-xs font-bold text-red-800 mb-1">Kelemahan:</p>
                                <p className="text-xs text-red-900">{s.komen.kelemahan || '-'}</p>
                              </div>
                              <div className="bg-blue-50 border border-blue-100 p-2 rounded">
                                <p className="text-xs font-bold text-blue-800 mb-1">Intervensi (Cadangan Guru):</p>
                                <p className="text-xs text-blue-900">{s.komen.intervensi || '-'}</p>
                              </div>
                            </div>
                          )}
                          
                          <details className="mt-3 text-sm">
                            <summary className="text-blue-600 cursor-pointer text-xs font-semibold outline-none">Lihat Jawapan Anda</summary>
                            <div className="mt-2 p-3 bg-slate-50 border rounded text-slate-700 whitespace-pre-wrap text-sm">
                              {s.jawapan}
                            </div>
                          </details>
                        </div>
                      );
                    })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
        </main>
        </>
      )}
    </div>
  );
}
