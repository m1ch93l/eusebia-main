/**
 * offline_sync.js — Persistence & Sync Utility
 */

const DB_NAME = 'EPAMNHS_OfflineDB';
const DB_VERSION = 1;
const DRAFT_STORE = 'form_drafts';
const SYNC_STORE = 'pending_submissions';

let db;

const initDB = () => {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(DRAFT_STORE)) {
                db.createObjectStore(DRAFT_STORE, { keyPath: 'fieldId' });
            }
            if (!db.objectStoreNames.contains(SYNC_STORE)) {
                db.createObjectStore(SYNC_STORE, { autoIncrement: true });
            }
        };
        request.onsuccess = (e) => { db = e.target.result; resolve(db); };
        request.onerror = (e) => reject(e);
    });
};

const saveDraft = (fieldId, value) => {
    if (!db) return;
    const tx = db.transaction(DRAFT_STORE, 'readwrite');
    tx.objectStore(DRAFT_STORE).put({ fieldId, value, timestamp: Date.now() });
};

const loadDrafts = async (form) => {
    if (!db) await initDB();
    const tx = db.transaction(DRAFT_STORE, 'readonly');
    const request = tx.objectStore(DRAFT_STORE).getAll();
    request.onsuccess = () => {
        request.result.forEach(draft => {
            const input = form.querySelector(`[name="${draft.fieldId}"]`);
            if (input && input.type !== 'password' && input.type !== 'file') {
                if (input.type === 'checkbox') input.checked = draft.value;
                else input.value = draft.value;
            }
        });
    };
};

const clearDrafts = () => {
    if (!db) return;
    db.transaction(DRAFT_STORE, 'readwrite').objectStore(DRAFT_STORE).clear();
};

const syncSubmissions = async () => {
    if (!navigator.onLine || !db) return;
    const tx = db.transaction(SYNC_STORE, 'readwrite');
    const store = tx.objectStore(SYNC_STORE);
    const request = store.openCursor();

    request.onsuccess = async (e) => {
        const cursor = e.target.result;
        if (cursor) {
            const item = cursor.value;
            const formData = new FormData();
            Object.keys(item.data).forEach(k => formData.append(key, item.data[k]));
            formData.append(item.actionName, '1'); // Trigger PHP 'isset'

            try {
                const res = await fetch(item.endpoint, { method: 'POST', body: formData });
                if (res.ok) cursor.delete();
            } catch (err) { console.warn("Sync deferred:", err); }
            cursor.continue();
        }
    };
};

const attachOfflineSync = async (formId, actionName) => {
    await initDB();
    const form = document.getElementById(formId);
    if (!form) return;

    loadDrafts(form);

    form.querySelectorAll('input, select, textarea').forEach(input => {
        if (!input.name || input.type === 'password') return;
        input.addEventListener('input', () => {
            saveDraft(input.name, input.type === 'checkbox' ? input.checked : input.value);
        });
    });

    form.addEventListener('submit', (e) => {
        if (!navigator.onLine) {
            if (!form.checkValidity()) return;
            e.preventDefault();
            const data = {};
            new FormData(form).forEach((v, k) => { if(typeof v === 'string') data[k] = v; });
            
            const tx = db.transaction(SYNC_STORE, 'readwrite');
            tx.objectStore(SYNC_STORE).add({ 
                data, 
                endpoint: window.location.href, 
                actionName 
            });
            
            alert("Offline: Data saved locally. It will upload once internet is restored.");
        } else {
            clearDrafts();
        }
    });
};

window.addEventListener('online', syncSubmissions);
window.addEventListener('load', () => {
    initDB().then(syncSubmissions);
});