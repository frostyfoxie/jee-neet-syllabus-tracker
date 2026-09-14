import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getDatabase, ref, set, update, get, remove, onValue } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-database.js";
import { SYLLABUS } from './data/syllabus.js';

// Firebase Configuration
const firebaseConfig = {
    apiKey: "AIzaSyB6QqnyYGCjojK_oUUPGQcnE0A5NMgfcBE",
    authDomain: "jee-group-fdea8.firebaseapp.com",
    databaseURL: "https://jee-group-fdea8-default-rtdb.firebaseio.com",
    projectId: "jee-group-fdea8",
    storageBucket: "jee-group-fdea8.firebasestorage.app",
    messagingSenderId: "1027906117440",
    appId: "1:1027906117440:web:9b9aa3333b4cae9c74e4a5",
    measurementId: "G-TDDJV8MLC2"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

const PYQ_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];

// User Credentials & Exam Profile stored locally
// Keep the legacy jee_* keys for backward compatibility, but use a neutral examType key
// as the canonical source so a NEET profile does not fall back to JEE on refresh.
function normalizeExamType(value) {
    return String(value || '').toUpperCase() === 'NEET' ? 'NEET' : 'JEE';
}

function getStoredExamType() {
    const canonical = localStorage.getItem('examType');
    const legacy = localStorage.getItem('jee_examType');
    return normalizeExamType(canonical || legacy || 'JEE');
}

function persistExamType(type) {
    const normalized = normalizeExamType(type);
    localStorage.setItem('examType', normalized);
    // Preserve the old key so existing installations/data continue to work.
    localStorage.setItem('jee_examType', normalized);
    return normalized;
}

let userProfile = {
    username: localStorage.getItem('jee_username') || 'Student',
    passcode: localStorage.getItem('jee_passcode') || '1234',
    targetYear: localStorage.getItem('jee_targetYear') || '2027',
    examType: getStoredExamType(), // 'JEE' or 'NEET'
    isLoggedIn: localStorage.getItem('jee_isLoggedIn') === 'true'
};

// Isolated state objects for JEE & NEET
let jeeUserState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
let neetUserState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };

let currentTab = 'dashboard';
let currentSubjectView = '';
let collapsedChapters = {};

let currentPyqSubject = '';
let currentPyqChapter = '';
let currentPyqExamType = 'mains'; // 'mains', 'adv', or 'neet'
let tempPyqSelection = { mains: [], adv: [], neet: [] };

let currentActiveNoteChapter = '';

// Firebase listener/sync guards. Keep exactly one listener per resource and serialize
// writes so rapid progress edits cannot race each other or trigger render storms.
let stopUserDataListener = null;
let stopLeaderboardListener = null;
let firebaseSyncQueue = Promise.resolve();
let firebaseSyncGeneration = 0;
let firebaseSyncPending = 0;
let subjectRenderTimer = null;
let localSyncInProgress = false;

// 10-Tier Metallic Rank System Engine
function getStudentLevel(xp) {
    if (xp >= 9200) return { level: 10, title: "Grandmaster", icon: "fa-crown", color: "text-amber-500", bg: "bg-amber-500/10", border: "border-amber-500/30", nextXp: 9200, currentBaseXp: 9200 };
    if (xp >= 7200) return { level: 9,  title: "Master", icon: "fa-chess-knight", color: "text-purple-500", bg: "bg-purple-500/10", border: "border-purple-500/30", nextXp: 9200, currentBaseXp: 7200 };
    if (xp >= 5500) return { level: 8,  title: "Diamond", icon: "fa-gem", color: "text-cyan-500", bg: "bg-cyan-500/10", border: "border-cyan-500/30", nextXp: 7200, currentBaseXp: 5500 };
    if (xp >= 4000) return { level: 7,  title: "Platinum", icon: "fa-shield-halved", color: "text-teal-500", bg: "bg-teal-500/10", border: "border-teal-500/30", nextXp: 5500, currentBaseXp: 4000 };
    if (xp >= 2800) return { level: 6,  title: "Gold II", icon: "fa-circle-nodes", color: "text-amber-600", bg: "bg-amber-500/10", border: "border-amber-500/30", nextXp: 4000, currentBaseXp: 2800 };
    if (xp >= 1800) return { level: 5,  title: "Gold I", icon: "fa-trophy", color: "text-amber-500", bg: "bg-amber-500/10", border: "border-amber-500/30", nextXp: 2800, currentBaseXp: 1800 };
    if (xp >= 1000) return { level: 4,  title: "Silver II", icon: "fa-medal", color: "text-slate-400", bg: "bg-slate-500/10", border: "border-slate-400/30", nextXp: 1800, currentBaseXp: 1000 };
    if (xp >= 500)  return { level: 3,  title: "Silver I", icon: "fa-award", color: "text-slate-400", bg: "bg-slate-500/10", border: "border-slate-400/30", nextXp: 1000, currentBaseXp: 500 };
    if (xp >= 200)  return { level: 2,  title: "Bronze II", icon: "fa-shield", color: "text-amber-700", bg: "bg-amber-700/10", border: "border-amber-700/30", nextXp: 500, currentBaseXp: 200 };
    return { level: 1, title: "Bronze I", icon: "fa-shield", color: "text-slate-500", bg: "bg-slate-500/10", border: "border-slate-500/30", nextXp: 200, currentBaseXp: 0 };
}

// Boot Application
window.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    updateExamThemeUI();
    updateProfileUI();
    updateExamCountdowns();
    syncExamStreamInputs();

    listenRealtimeLeaderboard();

    if (userProfile.isLoggedIn && userProfile.username && userProfile.username !== 'Student') {
        renderDynamicTabHeader();
        renderActiveTab();
        listenRealtimeUserData();
    } else {
        renderDynamicTabHeader();
        renderActiveTab();
        openSyncModal();
    }

    // Release the pre-paint guard only after the first correct exam-specific render.
    document.documentElement.classList.remove('app-booting');

    setInterval(updateExamCountdowns, 60000);
});

// Helper to get active exam syllabus strictly
function getActiveSyllabus() {
    if (!SYLLABUS) return {};
    return userProfile.examType === 'NEET' ? (SYLLABUS.NEET || {}) : (SYLLABUS.JEE || {});
}

// Helper to get active user state strictly
function getActiveState() {
    return userProfile.examType === 'NEET' ? neetUserState : jeeUserState;
}

// Real-time listener for User Data strictly from Firebase RLDB
function listenRealtimeUserData() {
    if (typeof stopUserDataListener === 'function') {
        stopUserDataListener();
        stopUserDataListener = null;
    }
    if (!userProfile.isLoggedIn || !userProfile.username || userProfile.username === 'Student') return;

    const sanitizedUsername = userProfile.username.replace(/[.#$/\[\]]/g, '_');
    const userRef = ref(db, 'users/' + sanitizedUsername);
    const storedExamType = localStorage.getItem('examType') || localStorage.getItem('jee_examType');
    const hasLocalExamType = !!storedExamType;

    stopUserDataListener = onValue(userRef, (snapshot) => {
        // While local writes are still settling, keep the local state authoritative.
        // This prevents a stale onValue event from rolling back the user's latest click.
        if (localSyncInProgress) return;

        if (snapshot.exists()) {
            const val = snapshot.val() || {};
            if (val.examType && !hasLocalExamType) {
                userProfile.examType = normalizeExamType(val.examType);
                persistExamType(userProfile.examType);
            }
            if (val.targetYear) userProfile.targetYear = val.targetYear;

            jeeUserState = val.jee_userState || { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
            neetUserState = val.neet_userState || { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
        }

        updateExamThemeUI();
        renderDynamicTabHeader();
        renderActiveTab();
    }, (err) => {
        console.error("Firebase User Listener Error:", err);
    });
}

function buildFirebaseUserPayload() {
    const jeeStats = calculateUserXP(jeeUserState, 'JEE');
    const neetStats = calculateUserXP(neetUserState, 'NEET');
    return {
        username: userProfile.username,
        passcode: userProfile.passcode,
        targetYear: userProfile.targetYear,
        examType: userProfile.examType,

        jee_totalXP: jeeStats.totalXP,
        jee_syllabusXP: jeeStats.syllabusXP,
        jee_pyqXP: jeeStats.pyqXP,
        jee_completedSubtopics: jeeStats.completedSubtopics,
        jee_focusCount: jeeStats.focusCount,
        jee_userState: jeeUserState,

        neet_totalXP: neetStats.totalXP,
        neet_syllabusXP: neetStats.syllabusXP,
        neet_pyqXP: neetStats.pyqXP,
        neet_completedSubtopics: neetStats.completedSubtopics,
        neet_focusCount: neetStats.focusCount,
        neet_userState: neetUserState,

        lastUpdated: Date.now()
    };
}

async function retryFirebaseOperation(operation, attempts = 3) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await operation();
        } catch (err) {
            lastError = err;
            if (attempt < attempts) {
                await new Promise(resolve => setTimeout(resolve, 250 * attempt));
            }
        }
    }
    throw lastError;
}

// Serialized, non-destructive Firebase sync.
// `update()` preserves any unrelated fields that may exist on the user's record.
function syncUserToFirebase() {
    if (!userProfile.isLoggedIn || !userProfile.username || userProfile.username === 'Student') {
        return Promise.resolve();
    }

    const sanitizedUsername = userProfile.username.replace(/[.#$/\[\]]/g, '_');
    const userRef = ref(db, 'users/' + sanitizedUsername);
    const generation = ++firebaseSyncGeneration;
    firebaseSyncPending += 1;
    localSyncInProgress = true;

    const run = async () => {
        const payload = buildFirebaseUserPayload();
        const syncStatusEl = document.getElementById('syncStatus');
        if (syncStatusEl && generation === firebaseSyncGeneration) syncStatusEl.textContent = "Syncing...";
        await retryFirebaseOperation(() => update(userRef, payload), 3);
    };

    firebaseSyncQueue = firebaseSyncQueue
        .catch(() => {})
        .then(run)
        .then(() => {
            firebaseSyncPending = Math.max(0, firebaseSyncPending - 1);
            if (firebaseSyncPending === 0) {
                localSyncInProgress = false;
                const syncStatusEl = document.getElementById('syncStatus');
                if (syncStatusEl) syncStatusEl.textContent = "Synced";
            }
        })
        .catch((err) => {
            firebaseSyncPending = Math.max(0, firebaseSyncPending - 1);
            if (firebaseSyncPending === 0) localSyncInProgress = false;
            console.error("Firebase Sync Error:", err);
            const syncStatusEl = document.getElementById('syncStatus');
            if (syncStatusEl && firebaseSyncPending === 0) syncStatusEl.textContent = "Sync error";
            throw err;
        });

    return firebaseSyncQueue;
}

// Dynamic Theme Adjustment for JEE (Blue) vs NEET (Emerald)
function updateExamThemeUI() {
    const isNeet = userProfile.examType === 'NEET';
    
    const logoBadge = document.getElementById('appLogoBadge');
    if (logoBadge) {
        logoBadge.className = isNeet
            ? "w-11 h-11 rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-600 to-amber-500 flex items-center justify-center text-white font-black text-lg shadow-lg shadow-emerald-500/20"
            : "w-11 h-11 rounded-2xl bg-gradient-to-tr from-brand-600 via-indigo-600 to-amber-500 flex items-center justify-center text-white font-black text-lg shadow-lg shadow-brand-500/20";
    }

    const titleText = document.getElementById('appTitleText');
    if (titleText) titleText.textContent = isNeet ? "NEET Tracker" : "JEE Tracker";

    const pill = document.getElementById('activeExamPill');
    if (pill) {
        pill.textContent = isNeet ? "NEET MODE" : "JEE MODE";
        pill.className = isNeet 
            ? "text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 uppercase tracking-wider"
            : "text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-brand-100 text-brand-700 uppercase tracking-wider";
    }

    const bannerIcon = document.getElementById('bannerExamIcon');
    if (bannerIcon) bannerIcon.className = isNeet ? "fa-solid fa-notes-medical text-emerald-600" : "fa-solid fa-bullseye text-blue-600";
}

// Render Header Navigation Tabs dynamically based on Exam Stream
function renderDynamicTabHeader() {
    const container = document.getElementById('dynamicTabNav');
    if (!container) return;

    const activeSyllabus = getActiveSyllabus();
    const subjects = Object.keys(activeSyllabus);
    if (!currentSubjectView || !subjects.includes(currentSubjectView)) {
        currentSubjectView = subjects[0] || '';
    }

    let html = `
        <button onclick="switchTab('dashboard')" id="tab-dashboard" class="nav-tab px-5 py-2.5 rounded-2xl font-bold transition-all duration-200 flex items-center gap-2 ${currentTab === 'dashboard' ? 'bg-brand-600 text-white shadow-md' : 'text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'} shrink-0">
            <i class="fa-solid fa-chart-pie"></i> Analytics
        </button>
        <button onclick="switchTab('leaderboard')" id="tab-leaderboard" class="nav-tab px-5 py-2.5 rounded-2xl font-bold transition-all duration-200 flex items-center gap-2 ${currentTab === 'leaderboard' ? 'bg-brand-600 text-white shadow-md' : 'text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'} shrink-0">
            <i class="fa-solid fa-trophy text-amber-500"></i> Leaderboard
        </button>
        <button onclick="switchTab('chapters')" id="tab-chapters" class="nav-tab px-5 py-2.5 rounded-2xl font-bold transition-all duration-200 flex items-center gap-2 ${currentTab === 'chapters' ? 'bg-brand-600 text-white shadow-md' : 'text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'} shrink-0">
            <i class="fa-solid fa-heart-pulse text-rose-500"></i> Chapter Health
        </button>
    `;

    const icons = {
        "Physics": "fa-atom text-blue-600",
        "Physical Chemistry": "fa-vial text-cyan-600",
        "Inorganic Chemistry": "fa-flask text-emerald-600",
        "Organic Chemistry": "fa-dna text-purple-600",
        "Mathematics": "fa-calculator text-amber-600",
        "Botany": "fa-plant-wilt text-emerald-600",
        "Zoology": "fa-paw text-teal-600"
    };

    subjects.forEach(sub => {
        const tabId = `tab-sub-${sub.replace(/\s+/g, '_')}`;
        const isActive = currentTab === 'subject' && currentSubjectView === sub;
        html += `
            <button onclick="switchSubjectTab('${sub}')" id="${tabId}" class="nav-tab px-5 py-2.5 rounded-2xl font-bold transition-all duration-200 flex items-center gap-2 ${isActive ? 'bg-brand-600 text-white shadow-md' : 'text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'} shrink-0">
                <i class="fa-solid ${icons[sub] || 'fa-book'}"></i> ${sub}
            </button>
        `;
    });

    container.innerHTML = html;

    const filterSelect = document.getElementById('subjectFilter');
    if (filterSelect) {
        let options = `<option value="ALL">All Subjects</option>`;
        subjects.forEach(sub => { options += `<option value="${sub}">${sub}</option>`; });
        filterSelect.innerHTML = options;
    }
}

// Balanced XP Economy Calculation Logic
function calculateUserXP(state = getActiveState(), stream = userProfile.examType) {
    let totalSubtopics = 0, completedSubtopics = 0, masteredCount = 0, developingCount = 0, focusCount = 0, revisedCount = 0;
    let syllabusXP = 0, pyqXP = 0, notesXP = 0;

    const activeSyllabus = SYLLABUS ? (stream === 'NEET' ? SYLLABUS.NEET : SYLLABUS.JEE) : null;
    if (!activeSyllabus) return { totalSubtopics: 0, completedSubtopics: 0, masteredCount: 0, developingCount: 0, focusCount: 0, revisedCount: 0, syllabusXP: 0, pyqXP: 0, notesXP: 0, totalXP: 0 };

    Object.keys(activeSyllabus).forEach(sub => {
        activeSyllabus[sub].forEach(chap => {
            chap.subtopics.forEach(st => {
                totalSubtopics++;
                const key = `${sub}|${chap.name}|${st}`;
                const status = (state.statuses && state.statuses[key]) ? state.statuses[key] : 'Unexplored';
                const isFocus = (state.focusMarked && state.focusMarked[key]) || false;
                const revs = (state.revisions && state.revisions[key]) ? state.revisions[key] : [];

                if (revs.length > 0) {
                    revisedCount++;
                    syllabusXP += (revs.length * 10);
                }

                if (status === 'Mastered') {
                    masteredCount++;
                    completedSubtopics++;
                    syllabusXP += 50;
                } else if (status === 'Developing') {
                    developingCount++;
                    syllabusXP += 20;
                } else if (status === 'In Progress') {
                    syllabusXP += 10;
                } else if (status === 'Focus Needed' || isFocus) {
                    focusCount++;
                }
            });

            // Calculate PYQ XP
            const pyqData = (state.pyq && state.pyq[chap.name]) || { mains: [], adv: [], neet: [] };
            if (stream === 'NEET') {
                const neetSolved = Array.isArray(pyqData) ? pyqData.length : (pyqData.neet || []).length;
                pyqXP += (neetSolved * 15);
            } else {
                const mainsSolved = Array.isArray(pyqData) ? pyqData.length : (pyqData.mains || []).length;
                const advSolved = Array.isArray(pyqData) ? 0 : (pyqData.adv || []).length;
                pyqXP += (mainsSolved * 15) + (advSolved * 30);
            }

            // Calculate Chapter Notes XP
            if (state.chapterNotes && state.chapterNotes[chap.name] && state.chapterNotes[chap.name].trim().length > 0) {
                notesXP += 5;
            }
        });
    });

    const totalXP = syllabusXP + pyqXP + notesXP;
    return { totalSubtopics, completedSubtopics, masteredCount, developingCount, focusCount, revisedCount, syllabusXP, pyqXP, notesXP, totalXP };
}

window.switchTab = function(tab) {
    currentTab = tab;
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));

    if (tab === 'dashboard') {
        document.getElementById('sec-dashboard')?.classList.remove('hidden');
        renderDashboard();
    } else if (tab === 'leaderboard') {
        document.getElementById('sec-leaderboard')?.classList.remove('hidden');
        renderLeaderboard();
    } else if (tab === 'chapters') {
        document.getElementById('sec-chapters')?.classList.remove('hidden');
        renderChaptersTable();
    }
    renderDynamicTabHeader();
};

window.switchSubjectTab = function(sub) {
    currentTab = 'subject';
    currentSubjectView = sub;
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.getElementById('sec-subject-view')?.classList.remove('hidden');
    renderDynamicTabHeader();
    renderSubjectSubtopics();
};

function renderActiveTab() {
    if (currentTab === 'dashboard') renderDashboard();
    else if (currentTab === 'leaderboard') renderLeaderboard();
    else if (currentTab === 'chapters') renderChaptersTable();
    else if (currentTab === 'subject') renderSubjectSubtopics();
}

function updateExamCountdowns() {
    const container = document.getElementById('examCountdownContainer');
    if (!container) return;

    const targetYear = parseInt(userProfile.targetYear) || 2027;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    function getDaysLeft(targetDateStr) {
        const target = new Date(targetDateStr);
        target.setHours(0, 0, 0, 0);
        const diff = target - today;
        return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
    }

    if (userProfile.examType === 'NEET') {
        const neetDate = `${targetYear}-05-02T00:00:00`;
        container.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-800/90 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700 flex items-center justify-between shadow-xs col-span-3">
                <div>
                    <span class="text-[10px] font-extrabold text-emerald-600 uppercase tracking-wider block">NEET UG Exam</span>
                    <span class="text-xs font-extrabold text-slate-900 dark:text-white">May ${targetYear}</span>
                </div>
                <span class="text-2xl font-black text-emerald-600">${getDaysLeft(neetDate)} Days Remaining</span>
            </div>
        `;
    } else {
        const mains1Date = `${targetYear}-01-21T00:00:00`;
        const mains2Date = `${targetYear}-04-05T00:00:00`;
        const advDate = `${targetYear}-05-25T00:00:00`;

        container.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-800/90 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700 flex items-center justify-between shadow-xs">
                <div>
                    <span class="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">JEE Mains S1</span>
                    <span class="text-xs font-extrabold text-slate-900 dark:text-white">Jan ${targetYear}</span>
                </div>
                <span class="text-xl font-black text-blue-600">${getDaysLeft(mains1Date)} Days</span>
            </div>
            <div class="bg-white/90 dark:bg-slate-800/90 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700 flex items-center justify-between shadow-xs">
                <div>
                    <span class="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">JEE Mains S2</span>
                    <span class="text-xs font-extrabold text-slate-900 dark:text-white">Apr ${targetYear}</span>
                </div>
                <span class="text-xl font-black text-indigo-600">${getDaysLeft(mains2Date)} Days</span>
            </div>
            <div class="bg-white/90 dark:bg-slate-800/90 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700 flex items-center justify-between shadow-xs">
                <div>
                    <span class="text-[10px] font-extrabold text-amber-600 uppercase tracking-wider block">JEE Advanced</span>
                    <span class="text-xs font-extrabold text-slate-900 dark:text-white">May ${targetYear}</span>
                </div>
                <span class="text-xl font-black text-amber-600">${getDaysLeft(advDate)} Days</span>
            </div>
        `;
    }
}

function renderSpacedRepetitionAnalytics() {
    const guidanceCard = document.getElementById('smartGuidanceCard');
    const repetitionCard = document.getElementById('spacedRepetitionCard');
    if (!guidanceCard || !repetitionCard) return;

    const ONE_DAY = 24 * 60 * 60 * 1000;
    let oldestTopic = null, maxTimeDiff = 0, focusSubCount = 0, targetFocusSub = '';

    const activeSyllabus = getActiveSyllabus();
    const activeState = getActiveState();

    if (activeSyllabus) {
        Object.keys(activeSyllabus).forEach(sub => {
            let subFocus = 0;
            activeSyllabus[sub].forEach(chap => {
                chap.subtopics.forEach(st => {
                    const key = `${sub}|${chap.name}|${st}`;
                    const status = (activeState.statuses && activeState.statuses[key]) || 'Unexplored';
                    const isFocus = activeState.focusMarked && activeState.focusMarked[key];
                    const timestamp = (activeState.timestamps && activeState.timestamps[key]) || 0;

                    if (isFocus || status === 'Focus Needed') subFocus++;
                    if (timestamp > 0 && status !== 'Unexplored') {
                        const diff = now - timestamp;
                        if (diff > maxTimeDiff) {
                            maxTimeDiff = diff;
                            oldestTopic = { sub, chapter: chap.name, st, daysAgo: Math.floor(diff / ONE_DAY) };
                        }
                    }
                });
            });
            if (subFocus > focusSubCount) {
                focusSubCount = subFocus;
                targetFocusSub = sub;
            }
        });
    }

    if (!targetFocusSub) targetFocusSub = Object.keys(activeSyllabus)[0] || 'Physics';

    guidanceCard.innerHTML = `
        <div>
            <span class="text-[10px] font-extrabold text-brand-600 uppercase tracking-wider block mb-1">Recommended Focus</span>
            <h3 class="text-base font-extrabold text-slate-900 dark:text-white">
                ${focusSubCount > 0 ? `Focus needed on <span class="text-rose-600">${targetFocusSub}</span> (${focusSubCount} weak topics)` : `Boost mastery in <span class="text-brand-600">${targetFocusSub}</span>`}
            </h3>
            <p class="text-xs text-slate-500 mt-1">Clearing weak concepts daily drives faster rank improvements.</p>
        </div>
        <button onclick="switchSubjectTab('${targetFocusSub}')" class="mt-4 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-2xl font-bold text-xs transition shadow-xs w-fit">
            Open Subject <i class="fa-solid fa-arrow-right text-[10px] ml-1"></i>
        </button>
    `;

    if (oldestTopic && oldestTopic.daysAgo >= 3) {
        repetitionCard.innerHTML = `
            <div>
                <span class="text-[10px] font-extrabold text-amber-600 uppercase tracking-wider block mb-1">🧠 Spaced Repetition Due</span>
                <h3 class="text-base font-extrabold text-slate-900 dark:text-white">
                    Review Due: <span class="text-amber-600">${oldestTopic.st}</span>
                </h3>
                <p class="text-xs text-slate-500 mt-1">It's been <strong class="text-slate-700 dark:text-slate-300">${oldestTopic.daysAgo} days</strong> since your last review. A quick recap preserves memory retention!</p>
            </div>
            <button onclick="switchSubjectTab('${oldestTopic.sub}')" class="mt-4 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-2xl font-bold text-xs transition shadow-xs w-fit">
                Revise Now <i class="fa-solid fa-rotate-right text-[10px] ml-1"></i>
            </button>
        `;
    } else {
        repetitionCard.innerHTML = `
            <div>
                <span class="text-[10px] font-extrabold text-emerald-600 uppercase tracking-wider block mb-1">🧠 Spaced Repetition</span>
                <h3 class="text-base font-extrabold text-slate-900 dark:text-white">Memory Retention Active</h3>
                <p class="text-xs text-slate-500 mt-1">All topics are freshly revised. Keep logging progress!</p>
            </div>
            <div class="mt-4 inline-flex items-center gap-1.5 text-xs text-emerald-600 font-bold">
                <i class="fa-solid fa-circle-check"></i> Memory Peak
            </div>
        `;
    }
}

function renderDashboard() {
    const stats = calculateUserXP();
    const activeSyllabus = getActiveSyllabus();
    const activeState = getActiveState();
    const levelInfo = getStudentLevel(stats.totalXP);

    if (document.getElementById('targetYearDisplay')) document.getElementById('targetYearDisplay').textContent = `Target ${userProfile.examType} ${userProfile.targetYear}`;
    if (document.getElementById('bannerYearTag')) document.getElementById('bannerYearTag').textContent = `Target ${userProfile.examType} ${userProfile.targetYear}`;
    if (document.getElementById('stat-mastered-count')) document.getElementById('stat-mastered-count').textContent = stats.masteredCount;
    if (document.getElementById('stat-developing-count')) document.getElementById('stat-developing-count').textContent = stats.developingCount;
    if (document.getElementById('stat-focus-count')) document.getElementById('stat-focus-count').textContent = stats.focusCount;

    // Render Metallic Rank Badge on Banner
    if (document.getElementById('dashboardRankBadge')) {
        const badgeEl = document.getElementById('dashboardRankBadge');
        badgeEl.className = `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold ${levelInfo.bg} ${levelInfo.color} border ${levelInfo.border}`;
        if (document.getElementById('dashboardRankIcon')) document.getElementById('dashboardRankIcon').className = `fa-solid ${levelInfo.icon} text-[11px]`;
        if (document.getElementById('dashboardRankTitle')) document.getElementById('dashboardRankTitle').textContent = levelInfo.title;
    }

    // Render Level Progress Bar
    if (document.getElementById('levelProgressLabel')) document.getElementById('levelProgressLabel').textContent = `Rank: ${levelInfo.title} (Lv. ${levelInfo.level})`;
    if (document.getElementById('levelProgressXpText')) document.getElementById('levelProgressXpText').textContent = `${stats.totalXP} / ${levelInfo.nextXp} XP`;
    if (document.getElementById('levelProgressBar')) {
        const spanXp = levelInfo.nextXp - levelInfo.currentBaseXp;
        const gainedInLevel = Math.max(0, stats.totalXP - levelInfo.currentBaseXp);
        const levelPct = spanXp > 0 ? Math.min(100, Math.round((gainedInLevel / spanXp) * 100)) : 100;
        document.getElementById('levelProgressBar').style.width = `${levelPct}%`;
    }

    const overallPct = stats.totalSubtopics > 0 ? Math.round((stats.completedSubtopics / stats.totalSubtopics) * 100) : 0;
    if (document.getElementById('stat-overall-comp')) document.getElementById('stat-overall-comp').textContent = `${overallPct}%`;
    if (document.getElementById('ring-overall-text')) document.getElementById('ring-overall-text').textContent = `${overallPct}%`;
    if (document.getElementById('stat-completed-ratio')) document.getElementById('stat-completed-ratio').textContent = `${stats.completedSubtopics} of ${stats.totalSubtopics} Completed`;

    const strokeDash = 238.76;
    const overallOffset = strokeDash - (strokeDash * overallPct) / 100;
    if (document.getElementById('ring-overall')) document.getElementById('ring-overall').style.strokeDashoffset = overallOffset;

    let totalChaptersCount = 0, totalSolvedYearsCount = 0;
    Object.keys(activeSyllabus).forEach(s => {
        activeSyllabus[s].forEach(chap => {
            totalChaptersCount++;
            const pData = (activeState.pyq && activeState.pyq[chap.name]) || { mains: [], adv: [], neet: [] };
            if (userProfile.examType === 'NEET') {
                totalSolvedYearsCount += (Array.isArray(pData) ? pData.length : (pData.neet || []).length);
            } else {
                totalSolvedYearsCount += (Array.isArray(pData) ? pData.length : (pData.mains || []).length) + (Array.isArray(pData) ? 0 : (pData.adv || []).length);
            }
        });
    });

    const maxPossiblePYQs = totalChaptersCount * (userProfile.examType === 'NEET' ? 10 : 20);
    const pyqPct = maxPossiblePYQs > 0 ? Math.round((totalSolvedYearsCount / maxPossiblePYQs) * 100) : 0;
    if (document.getElementById('stat-overall-pyq')) document.getElementById('stat-overall-pyq').textContent = `${pyqPct}%`;
    if (document.getElementById('ring-pyq-text')) document.getElementById('ring-pyq-text').textContent = `${pyqPct}%`;
    if (document.getElementById('stat-pyq-ratio')) document.getElementById('stat-pyq-ratio').textContent = `${totalSolvedYearsCount} Solved Year Sets`;

    const pyqOffset = strokeDash - (strokeDash * pyqPct) / 100;
    if (document.getElementById('ring-pyq')) document.getElementById('ring-pyq').style.strokeDashoffset = pyqOffset;

    const masteredPct = stats.totalSubtopics > 0 ? Math.round((stats.masteredCount / stats.totalSubtopics) * 100) : 0;
    const developingPct = stats.totalSubtopics > 0 ? Math.round((stats.developingCount / stats.totalSubtopics) * 100) : 0;

    if (document.getElementById('bar-mastered')) document.getElementById('bar-mastered').style.width = `${masteredPct}%`;
    if (document.getElementById('bar-mastered-pct')) document.getElementById('bar-mastered-pct').textContent = `${masteredPct}%`;
    if (document.getElementById('bar-developing')) document.getElementById('bar-developing').style.width = `${developingPct}%`;
    if (document.getElementById('bar-developing-pct')) document.getElementById('bar-developing-pct').textContent = `${developingPct}%`;

    renderSpacedRepetitionAnalytics();

    const subjectCardsContainer = document.getElementById('subject-cards-container');
    const subjectTableTbody = document.getElementById('dashboard-subject-tbody');
    if (!subjectCardsContainer || !subjectTableTbody) return;

    let subjectCardsHTML = '';
    let subjectTableHTML = '';
    const subjectIcons = {
        "Physics": { icon: "fa-atom", color: "blue", bg: "from-blue-600 to-indigo-700" },
        "Physical Chemistry": { icon: "fa-vial", color: "cyan", bg: "from-cyan-600 to-teal-700" },
        "Inorganic Chemistry": { icon: "fa-flask", color: "emerald", bg: "from-emerald-600 to-green-700" },
        "Organic Chemistry": { icon: "fa-dna", color: "purple", bg: "from-purple-600 to-indigo-800" },
        "Mathematics": { icon: "fa-calculator", color: "amber", bg: "from-amber-500 to-orange-600" },
        "Botany": { icon: "fa-plant-wilt", color: "emerald", bg: "from-emerald-600 to-teal-700" },
        "Zoology": { icon: "fa-paw", color: "teal", bg: "from-teal-600 to-cyan-700" }
    };

    Object.keys(activeSyllabus).forEach(sub => {
        let sTotal = 0, sCompleted = 0, sUnexplored = 0, sInProg = 0, sFocus = 0, sMastered = 0, sPyqYears = 0;
        activeSyllabus[sub].forEach(chap => {
            chap.subtopics.forEach(st => {
                sTotal++;
                const key = `${sub}|${chap.name}|${st}`;
                const stState = (activeState.statuses && activeState.statuses[key]) || 'Unexplored';
                const isF = activeState.focusMarked && activeState.focusMarked[key];
                if (stState === 'Mastered') { sMastered++; sCompleted++; }
                else if (stState === 'Developing' || stState === 'In Progress') { sInProg++; }
                else { sUnexplored++; }
                if (isF || stState === 'Focus Needed') sFocus++;
            });
            const pD = (activeState.pyq && activeState.pyq[chap.name]) || { mains: [], adv: [], neet: [] };
            if (userProfile.examType === 'NEET') {
                sPyqYears += (Array.isArray(pD) ? pD.length : (pD.neet || []).length);
            } else {
                sPyqYears += (Array.isArray(pD) ? pD.length : (pD.mains || []).length) + (Array.isArray(pD) ? 0 : (pD.adv || []).length);
            }
        });

        const sCompPct = sTotal > 0 ? Math.round((sCompleted / sTotal) * 100) : 0;
        const meta = subjectIcons[sub] || { icon: "fa-book", color: "blue", bg: "from-blue-600 to-indigo-700" };
        const maxPyqForSub = activeSyllabus[sub].length * (userProfile.examType === 'NEET' ? 10 : 20);

        subjectCardsHTML += `
            <div onclick="switchSubjectTab('${sub}')" class="cursor-pointer metallic-panel rounded-3xl p-5 shadow-xs hover:shadow-md transition-all duration-300 ui-card flex flex-col justify-between">
                <div>
                    <div class="flex items-center justify-between mb-4">
                        <span class="w-10 h-10 rounded-2xl bg-gradient-to-tr ${meta.bg} text-white flex items-center justify-center font-bold text-sm shadow-xs">
                            <i class="fa-solid ${meta.icon}"></i>
                        </span>
                        <span class="text-xs font-black bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-xl">${sCompPct}%</span>
                    </div>
                    <h4 class="text-sm font-extrabold text-slate-900 dark:text-white line-clamp-1">${sub}</h4>
                    <p class="text-xs text-slate-500 mt-1 font-medium">${sCompleted}/${sTotal} Topics Done</p>
                </div>
                <div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span class="text-slate-400 font-medium">PYQs: <strong class="text-emerald-600">${maxPyqForSub > 0 ? Math.round((sPyqYears / maxPyqForSub) * 100) : 0}%</strong></span>
                    <span class="text-brand-600 font-bold hover:underline">Open <i class="fa-solid fa-chevron-right text-[10px]"></i></span>
                </div>
            </div>
        `;

        subjectTableHTML += `
            <tr class="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition">
                <td class="px-6 py-4 font-bold text-slate-900 dark:text-white flex items-center gap-2.5 whitespace-nowrap">
                    <i class="fa-solid ${meta.icon} text-${meta.color}-500"></i> ${sub}
                </td>
                <td class="px-4 py-4 text-center font-bold">${sTotal}</td>
                <td class="px-4 py-4 text-center text-slate-500">${sUnexplored}</td>
                <td class="px-4 py-4 text-center text-blue-600 font-bold">${sInProg}</td>
                <td class="px-4 py-4 text-center text-rose-600 font-bold">${sFocus}</td>
                <td class="px-4 py-4 text-center text-emerald-600 font-black">${sMastered}</td>
                <td class="px-4 py-4 text-center font-bold">${sCompPct}%</td>
                <td class="px-4 py-4 text-center font-bold text-emerald-600">${maxPyqForSub > 0 ? Math.round((sPyqYears / maxPyqForSub) * 100) : 0}%</td>
            </tr>
        `;
    });

    subjectCardsContainer.innerHTML = subjectCardsHTML;
    subjectTableTbody.innerHTML = subjectTableHTML;
    if (document.getElementById('userXpScoreDisplay')) document.getElementById('userXpScoreDisplay').textContent = `${stats.totalXP} XP`;
}

window.renderChaptersTable = function() {
    const tbody = document.getElementById('chapters-tbody');
    const activeSyllabus = getActiveSyllabus();
    const activeState = getActiveState();
    if (!tbody || !activeSyllabus) return;

    const searchQuery = (document.getElementById('chapterSearch')?.value || '').toLowerCase();
    const subjectFilter = document.getElementById('subjectFilter')?.value || 'ALL';
    let rowsHTML = '';
    let chaptersList = [];

    Object.keys(activeSyllabus).forEach(sub => {
        if (subjectFilter !== 'ALL' && subjectFilter !== sub) return;
        activeSyllabus[sub].forEach(chap => {
            if (searchQuery && !chap.name.toLowerCase().includes(searchQuery)) return;

            let totalSt = chap.subtopics.length, unexplored = 0, inProg = 0, mastered = 0, focusCount = 0;
            chap.subtopics.forEach(st => {
                const key = `${sub}|${chap.name}|${st}`;
                const status = (activeState.statuses && activeState.statuses[key]) || 'Unexplored';
                const isF = activeState.focusMarked && activeState.focusMarked[key];
                if (status === 'Mastered') mastered++;
                else if (status === 'Developing' || status === 'In Progress') inProg++;
                else unexplored++;
                if (isF || status === 'Focus Needed') focusCount++;
            });

            const compPct = totalSt > 0 ? Math.round((mastered / totalSt) * 100) : 0;
            const pyqData = (activeState.pyq && activeState.pyq[chap.name]) || { mains: [], adv: [], neet: [] };
            const solvedYears = userProfile.examType === 'NEET'
                ? (Array.isArray(pyqData) ? pyqData.length : (pyqData.neet || []).length)
                : ((Array.isArray(pyqData) ? pyqData.length : (pyqData.mains || []).length) + (Array.isArray(pyqData) ? 0 : (pyqData.adv || []).length));
            const pyqPct = Math.round((solvedYears / (userProfile.examType === 'NEET' ? 10 : 20)) * 100);

            let healthBadge = '';
            if (focusCount > 0) healthBadge = `<span class="badge-focus"><i class="fa-solid fa-triangle-exclamation"></i> Weak Zone</span>`;
            else if (compPct >= 80) healthBadge = `<span class="badge-mastered"><i class="fa-solid fa-shield-check"></i> Strong</span>`;
            else if (compPct >= 40) healthBadge = `<span class="badge-developing"><i class="fa-solid fa-bolt"></i> Moderate</span>`;
            else healthBadge = `<span class="badge-unexplored"><i class="fa-solid fa-circle"></i> Unexplored</span>`;

            const chapNote = (activeState.chapterNotes && activeState.chapterNotes[chap.name]) || '';
            const hasNote = chapNote.trim().length > 0;

            chaptersList.push({ subject: sub, chapterName: chap.name, unexplored, inProg, mastered, compPct, focusCount, pyqPct, healthBadge, hasNote });
        });
    });

    chaptersList.sort((a, b) => b.focusCount - a.focusCount || a.compPct - b.compPct);
    chaptersList.forEach(c => {
        rowsHTML += `
            <tr class="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition">
                <td class="px-5 py-4 font-semibold text-slate-500">${c.subject}</td>
                <td class="px-5 py-4 font-bold text-slate-900 dark:text-white">${c.chapterName}</td>
                <td class="px-4 py-4 text-center text-slate-500 font-medium">${c.unexplored}</td>
                <td class="px-4 py-4 text-center text-blue-600 font-bold">${c.inProg}</td>
                <td class="px-4 py-4 text-center text-emerald-600 font-black">${c.mastered}</td>
                <td class="px-4 py-4 text-center font-bold">${c.compPct}%</td>
                <td class="px-4 py-4 text-center text-rose-600 font-black">${c.focusCount > 0 ? c.focusCount : '-'}</td>
                <td class="px-4 py-4 text-center font-bold text-emerald-600">${c.pyqPct}%</td>
                <td class="px-5 py-4 text-center">${c.healthBadge}</td>
                <td class="px-4 py-4 text-center">
                    <div class="inline-flex items-center gap-1.5">
                        <button onclick="openChapterNoteModal('${encodeURIComponent(c.chapterName)}')" class="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs hover:border-amber-400 transition" title="Mistake Vault">
                            <i class="fa-solid ${c.hasNote ? 'fa-bookmark text-amber-500' : 'fa-pen-to-square text-slate-400'}"></i>
                        </button>
                        <button onclick="openPyqModal('${encodeURIComponent(c.subject)}', '${encodeURIComponent(c.chapterName)}')" class="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-xl font-bold text-xs transition shadow-xs">PYQs</button>
                    </div>
                </td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHTML || `<tr><td colspan="10" class="px-6 py-8 text-center text-slate-400">No matching chapters found.</td></tr>`;
};

// -------------------------------------------------------------
// SUBTOPIC TABLE GENERATOR (WITH FLUID 4-DOT STATUS TRACKER)
// -------------------------------------------------------------
window.renderSubjectSubtopics = function() {
    const tbody = document.getElementById('subtopics-tbody');
    const activeSyllabus = getActiveSyllabus();
    const activeState = getActiveState();
    if (!tbody || !activeSyllabus) return;

    if (document.getElementById('subjectViewTitle')) {
        document.getElementById('subjectViewTitle').innerHTML = `<i class="fa-solid fa-book-open text-brand-600"></i> ${currentSubjectView}`;
    }

    const filterStatus = document.getElementById('filterStatus')?.value || 'ALL';
    const subSearch = (document.getElementById('subtopicSearch')?.value || '').toLowerCase();
    const chapters = activeSyllabus[currentSubjectView] || [];
    let totalSubInSub = 0, completedSubInSub = 0, html = '';

    // Status Configurations for 4-Dot Fluid Track (Default to Unexplored)
    const statusConfigs = [
        { name: 'Unexplored', activeClass: 'active-unexplored', fillColor: '#94a3b8', pct: '0%' },
        { name: 'Focus Needed', activeClass: 'active-focus', fillColor: '#f43f5e', pct: '33%' },
        { name: 'Developing', activeClass: 'active-developing', fillColor: '#eab308', pct: '66%' },
        { name: 'Mastered', activeClass: 'active-mastered', fillColor: '#10b981', pct: '100%' }
    ];

    chapters.forEach(chap => {
        let chapterSubtopicsHTML = '', chapTotal = chap.subtopics.length, chapMastered = 0;
        chap.subtopics.forEach(st => {
            totalSubInSub++;
            const key = `${currentSubjectView}|${chap.name}|${st}`;
            const safeKey = encodeURIComponent(key);

            // Fetch state from Firebase / Local Storage (Default to 'Unexplored')
            const status = (activeState.statuses && activeState.statuses[key]) || 'Unexplored';
            const isFocus = activeState.focusMarked && activeState.focusMarked[key];
            const revs = (activeState.revisions && activeState.revisions[key]) || [];

            if (status === 'Mastered') { completedSubInSub++; chapMastered++; }
            if (filterStatus !== 'ALL') {
                if (filterStatus === 'Focus Needed' && !isFocus && status !== 'Focus Needed') return;
                if (filterStatus !== 'Focus Needed' && status !== filterStatus) return;
            }
            if (subSearch && !st.toLowerCase().includes(subSearch)) return;

            // Calculate active fluid track fill position & color
            let activeIdx = statusConfigs.findIndex(s => s.name === status);
            if (activeIdx === -1) activeIdx = 0; // Default fallback to Unexplored
            const activeCfg = statusConfigs[activeIdx];

            // Render Fluid Connected 4-Dot Selector
            const statusDotsHtml = `
                <div class="fluid-track" data-subtopic-track="${safeKey}">
                    <div class="fluid-channel-bg">
                        <div class="fluid-channel-fill" style="width: ${activeCfg.pct}; background-color: ${activeCfg.fillColor};"></div>
                    </div>
                    ${statusConfigs.map((cfg) => {
                        const isActive = status === cfg.name;
                        return `
                            <div class="relative group flex items-center justify-center">
                                <button 
                                    type="button" 
                                    onclick="updateSubtopicStatusDirect('${safeKey}', '${cfg.name}')"
                                    class="fluid-node ${isActive ? cfg.activeClass : ''}"
                                    data-status="${cfg.name}"
                                    aria-label="${cfg.name}">
                                </button>
                                <div class="absolute bottom-full mb-2.5 hidden group-hover:flex flex-col items-center pointer-events-none z-30">
                                    <span class="px-2 py-1 text-[10px] font-extrabold text-white bg-slate-900/90 dark:bg-slate-800 rounded-md shadow-lg whitespace-nowrap">
                                        ${cfg.name}
                                    </span>
                                    <div class="w-1.5 h-1.5 bg-slate-900/90 dark:bg-slate-800 rotate-45 -mt-1"></div>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;

            const r1 = revs.includes('R1'), r2 = revs.includes('R2'), r3 = revs.includes('R3');
            chapterSubtopicsHTML += `
                <tr class="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition">
                    <td class="px-6 py-4 pl-10">
                        <div class="flex items-center gap-3">
                            <button onclick="toggleFocusMark(this, '${safeKey}')" class="text-slate-300 hover:text-amber-500 transition ${isFocus ? 'text-amber-500' : ''}" title="Flag Focus Zone">
                                <i class="fa-solid fa-star text-sm"></i>
                            </button>
                            <span class="font-semibold text-slate-800 dark:text-slate-200 text-xs sm:text-sm">${st}</span>
                        </div>
                    </td>
                    <td class="px-4 py-4 text-center">
                        ${statusDotsHtml}
                    </td>
                    <td class="px-4 py-4 text-center">
                        <div class="inline-flex items-center gap-2">
                            <button onclick="toggleRevisionMilestone(this, '${safeKey}', 'R1')" class="px-2.5 py-1 rounded-xl text-xs font-bold border transition ${r1 ? 'bg-emerald-500 text-white border-emerald-600 shadow-xs' : 'bg-slate-100 text-slate-500 border-slate-200 dark:border-slate-700'}">R1</button>
                            <button onclick="toggleRevisionMilestone(this, '${safeKey}', 'R2')" class="px-2.5 py-1 rounded-xl text-xs font-bold border transition ${r2 ? 'bg-emerald-500 text-white border-emerald-600 shadow-xs' : 'bg-slate-100 text-slate-500 border-slate-200 dark:border-slate-700'}">R2</button>
                            <button onclick="toggleRevisionMilestone(this, '${safeKey}', 'R3')" class="px-2.5 py-1 rounded-xl text-xs font-bold border transition ${r3 ? 'bg-emerald-500 text-white border-emerald-600 shadow-xs' : 'bg-slate-100 text-slate-500 border-slate-200 dark:border-slate-700'}">R3</button>
                        </div>
                    </td>
                </tr>
            `;
        });

        const chapCompPct = chapTotal > 0 ? Math.round((chapMastered / chapTotal) * 100) : 0;
        const isCollapsed = collapsedChapters[chap.name] || false;
        const pyqData = (activeState.pyq && activeState.pyq[chap.name]) || { mains: [], adv: [], neet: [] };
        
        let pyqBadgeText = '';
        if (userProfile.examType === 'NEET') {
            const nCount = (Array.isArray(pyqData) ? pyqData.length : (pyqData.neet || []).length);
            pyqBadgeText = `PYQs (${nCount} Solved)`;
        } else {
            const mCount = (Array.isArray(pyqData) ? pyqData.length : (pyqData.mains || []).length);
            const aCount = (Array.isArray(pyqData) ? 0 : (pyqData.adv || []).length);
            pyqBadgeText = `PYQs (${mCount}M / ${aCount}A)`;
        }

        const chapNote = (activeState.chapterNotes && activeState.chapterNotes[chap.name]) || '';
        const hasNote = chapNote.trim().length > 0;

        html += `
            <tr class="bg-slate-100/90 dark:bg-slate-800/80 border-y border-slate-200/80 dark:border-slate-700">
                <td colspan="3" class="px-6 py-3.5">
                    <div class="flex items-center justify-between flex-wrap gap-3">
                        <div class="flex items-center gap-3">
                            <button onclick="toggleChapterCollapse('${encodeURIComponent(chap.name)}')" class="text-slate-500 p-1">
                                <i class="fa-solid ${isCollapsed ? 'fa-chevron-right' : 'fa-chevron-down'} text-xs"></i>
                            </button>
                            <h3 class="font-extrabold text-slate-900 dark:text-white text-xs sm:text-sm">
                                ${chap.name} <span class="text-xs font-semibold text-slate-500">(${chapMastered}/${chapTotal} Mastered)</span>
                            </h3>
                        </div>
                        <div class="flex items-center gap-3">
                            <button onclick="openChapterNoteModal('${encodeURIComponent(chap.name)}')" class="px-3 py-1.5 rounded-2xl bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-extrabold text-xs shadow-xs hover:border-amber-400 transition flex items-center gap-1.5">
                                <i class="fa-solid ${hasNote ? 'fa-bookmark text-amber-500' : 'fa-pen-to-square text-slate-400'}"></i>
                                <span>${hasNote ? 'Note Saved' : 'Add Note'}</span>
                            </button>

                            <button onclick="openPyqModal('${encodeURIComponent(currentSubjectView)}', '${encodeURIComponent(chap.name)}')" class="px-3.5 py-1.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-900 font-extrabold text-xs shadow-xs transition">
                                ${pyqBadgeText}
                            </button>
                            <span class="text-xs font-black text-slate-700 dark:text-slate-300">${chapCompPct}%</span>
                        </div>
                    </div>
                </td>
            </tr>
        `;
        if (!isCollapsed) html += chapterSubtopicsHTML;
    });

    if (document.getElementById('subjectProgressBadge')) {
        document.getElementById('subjectProgressBadge').textContent = `${totalSubInSub > 0 ? Math.round((completedSubInSub / totalSubInSub) * 100) : 0}% Done`;
    }
    tbody.innerHTML = html || `<tr><td colspan="3" class="px-6 py-8 text-center text-slate-400">No topics match filters.</td></tr>`;
};

// Immediate Mutation Handlers + Instant Firebase Sync
window.toggleRevisionMilestone = function(btn, safeKey, rTag) {
    const key = decodeURIComponent(safeKey);
    const activeState = getActiveState();
    if (!activeState.revisions) activeState.revisions = {};
    if (!activeState.timestamps) activeState.timestamps = {};
    if (!activeState.revisions[key]) activeState.revisions[key] = [];

    const idx = activeState.revisions[key].indexOf(rTag);
    let isActive = false;

    if (idx > -1) {
        activeState.revisions[key].splice(idx, 1);
        isActive = false;
    } else {
        activeState.revisions[key].push(rTag);
        isActive = true;
    }
    activeState.timestamps[key] = Date.now();

    if (btn) {
        btn.className = isActive 
            ? "px-2.5 py-1 rounded-xl text-xs font-bold border transition bg-emerald-500 text-white border-emerald-600 shadow-xs" 
            : "px-2.5 py-1 rounded-xl text-xs font-bold border transition bg-slate-100 text-slate-500 border-slate-200 dark:border-slate-700";
    }

    syncUserToFirebase();
    showToast(`Revision ${rTag} ${isActive ? 'marked done' : 'removed'}`, 'fa-circle-check', 'emerald');
};

window.toggleFocusMark = function(btn, safeKey) {
    const key = decodeURIComponent(safeKey);
    const activeState = getActiveState();
    if (!activeState.focusMarked) activeState.focusMarked = {};
    activeState.focusMarked[key] = !activeState.focusMarked[key];

    const isFocus = activeState.focusMarked[key];

    if (btn) {
        if (isFocus) {
            btn.classList.add('text-amber-500');
            btn.classList.remove('text-slate-300');
        } else {
            btn.classList.add('text-slate-300');
            btn.classList.remove('text-amber-500');
        }
    }

    syncUserToFirebase();
    showToast(isFocus ? 'Marked as Focus Zone' : 'Removed Focus', 'fa-star', 'amber');
};

function scheduleSubjectRender() {
    clearTimeout(subjectRenderTimer);
    subjectRenderTimer = setTimeout(() => {
        subjectRenderTimer = null;
        renderSubjectSubtopics();
    }, 120);
}

function updateStatusTrackUI(safeKey, newStatus) {
    const track = document.querySelector(`[data-subtopic-track="${safeKey}"]`);
    if (!track) return;

    const configs = {
        'Unexplored': { activeClass: 'active-unexplored', fillColor: '#94a3b8', pct: '0%' },
        'Focus Needed': { activeClass: 'active-focus', fillColor: '#f43f5e', pct: '33%' },
        'Developing': { activeClass: 'active-developing', fillColor: '#eab308', pct: '66%' },
        'Mastered': { activeClass: 'active-mastered', fillColor: '#10b981', pct: '100%' }
    };
    const cfg = configs[newStatus] || configs.Unexplored;
    const fill = track.querySelector('.fluid-channel-fill');
    if (fill) {
        fill.style.width = cfg.pct;
        fill.style.backgroundColor = cfg.fillColor;
    }
    track.querySelectorAll('.fluid-node').forEach((node) => {
        node.classList.remove('active-unexplored', 'active-focus', 'active-developing', 'active-mastered');
        if (node.dataset.status === newStatus) node.classList.add(cfg.activeClass);
    });
}

// Direct 1-Click Status Update Handler. Mutate local state immediately, update only
// the affected control immediately, then coalesce one heavier subject render per burst.
window.updateSubtopicStatusDirect = function(safeKey, newStatus) {
    const key = decodeURIComponent(safeKey);
    const activeState = getActiveState();
    if (!activeState.statuses) activeState.statuses = {};
    if (!activeState.timestamps) activeState.timestamps = {};

    activeState.statuses[key] = newStatus;
    activeState.timestamps[key] = Date.now();

    updateStatusTrackUI(safeKey, newStatus);
    scheduleSubjectRender();
    syncUserToFirebase().catch(() => {});
    showToast(`Status set to ${newStatus}`, 'fa-circle-dot', 'emerald');
};

// Legacy compatibility wrapper
window.updateSubtopicStatus = function(selectEl, safeKey) {
    if (selectEl && selectEl.value) {
        window.updateSubtopicStatusDirect(safeKey, selectEl.value);
    }
};

window.toggleChapterCollapse = function(safeChapName) {
    const chapName = decodeURIComponent(safeChapName);
    collapsedChapters[chapName] = !collapsedChapters[chapName];
    renderSubjectSubtopics();
};

window.expandAllChapters = function() { collapsedChapters = {}; renderSubjectSubtopics(); };
window.collapseAllChapters = function() {
    const activeSyllabus = getActiveSyllabus();
    if (activeSyllabus && activeSyllabus[currentSubjectView]) {
        activeSyllabus[currentSubjectView].forEach(c => { collapsedChapters[c.name] = true; });
    }
    renderSubjectSubtopics();
};

// Chapter Note Modal Logic
window.openChapterNoteModal = function(safeChapName) {
    const chapName = decodeURIComponent(safeChapName);
    currentActiveNoteChapter = chapName;
    const activeState = getActiveState();
    const existingNote = (activeState.chapterNotes && activeState.chapterNotes[chapName]) || '';

    if (document.getElementById('chapterNoteModalTitle')) {
        document.getElementById('chapterNoteModalTitle').textContent = `Note: ${chapName}`;
    }
    if (document.getElementById('chapterNoteTextarea')) {
        document.getElementById('chapterNoteTextarea').value = existingNote;
    }
    document.getElementById('chapterNoteModal')?.classList.remove('hidden');
};

window.closeChapterNoteModal = function() {
    document.getElementById('chapterNoteModal')?.classList.add('hidden');
    currentActiveNoteChapter = '';
};

window.saveChapterNote = function() {
    if (!currentActiveNoteChapter) return;
    const noteVal = document.getElementById('chapterNoteTextarea')?.value || '';
    const activeState = getActiveState();
    if (!activeState.chapterNotes) activeState.chapterNotes = {};

    activeState.chapterNotes[currentActiveNoteChapter] = noteVal.trim();
    closeChapterNoteModal();
    syncUserToFirebase();
    renderActiveTab();
    showToast(`Personal note saved for ${currentActiveNoteChapter}`, 'fa-bookmark', 'amber');
};

window.clearChapterNote = function() {
    if (!currentActiveNoteChapter) return;
    const activeState = getActiveState();
    if (activeState.chapterNotes && activeState.chapterNotes[currentActiveNoteChapter]) {
        delete activeState.chapterNotes[currentActiveNoteChapter];
    }
    if (document.getElementById('chapterNoteTextarea')) document.getElementById('chapterNoteTextarea').value = '';
    closeChapterNoteModal();
    syncUserToFirebase();
    renderActiveTab();
    showToast('Personal note cleared', 'fa-trash', 'rose');
};

// PYQ Modal Logic (Adapts dynamically to JEE vs NEET)
window.openPyqModal = function(subject, chapterName) {
    try { subject = decodeURIComponent(subject); chapterName = decodeURIComponent(chapterName); } catch(e) {}
    currentPyqSubject = subject;
    currentPyqChapter = chapterName;
    
    const activeState = getActiveState();
    const existingData = activeState.pyq && activeState.pyq[chapterName];
    
    let mains = [], adv = [], neet = [];
    if (existingData) {
        if (Array.isArray(existingData)) {
            if (userProfile.examType === 'NEET') neet = existingData;
            else mains = existingData;
        } else {
            mains = Array.isArray(existingData.mains) ? existingData.mains : [];
            adv = Array.isArray(existingData.adv) ? existingData.adv : [];
            neet = Array.isArray(existingData.neet) ? existingData.neet : [];
        }
    }

    tempPyqSelection = { mains: [...mains], adv: [...adv], neet: [...neet] };

    if (userProfile.examType === 'NEET') {
        currentPyqExamType = 'neet';
        document.getElementById('pyqJeeTabGroup')?.classList.add('hidden');
        document.getElementById('pyqNeetHeaderGroup')?.classList.remove('hidden');
    } else {
        currentPyqExamType = 'mains';
        document.getElementById('pyqJeeTabGroup')?.classList.remove('hidden');
        document.getElementById('pyqNeetHeaderGroup')?.classList.add('hidden');
    }

    if (document.getElementById('pyqModalTitle')) document.getElementById('pyqModalTitle').textContent = chapterName;
    updatePyqModalTabUI();
    renderPyqYearsGrid();
    document.getElementById('pyqModal').classList.remove('hidden');
};

window.closePyqModal = function() { document.getElementById('pyqModal').classList.add('hidden'); };
window.switchPyqExamType = function(type) { currentPyqExamType = type; updatePyqModalTabUI(); renderPyqYearsGrid(); };

function updatePyqModalTabUI() {
    if (userProfile.examType === 'NEET') {
        if (document.getElementById('pyqNeetBadge')) document.getElementById('pyqNeetBadge').textContent = `${(tempPyqSelection.neet || []).length} Solved`;
        return;
    }

    const btnMains = document.getElementById('pyqTabMains');
    const btnAdv = document.getElementById('pyqTabAdv');
    if (document.getElementById('pyqMainsBadge')) document.getElementById('pyqMainsBadge').textContent = (tempPyqSelection.mains || []).length;
    if (document.getElementById('pyqAdvBadge')) document.getElementById('pyqAdvBadge').textContent = (tempPyqSelection.adv || []).length;

    if (currentPyqExamType === 'mains') {
        if (btnMains) btnMains.className = "flex-1 py-2.5 font-bold rounded-xl transition bg-white dark:bg-slate-700 text-brand-600 shadow-xs flex items-center justify-center gap-1.5";
        if (btnAdv) btnAdv.className = "flex-1 py-2.5 font-bold rounded-xl transition text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5";
    } else {
        if (btnAdv) btnAdv.className = "flex-1 py-2.5 font-bold rounded-xl transition bg-white dark:bg-slate-700 text-amber-600 shadow-xs flex items-center justify-center gap-1.5";
        if (btnMains) btnMains.className = "flex-1 py-2.5 font-bold rounded-xl transition text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5";
    }
}

function renderPyqYearsGrid() {
    const grid = document.getElementById('pyqYearsGrid');
    if (!grid) return;
    const selectedYears = tempPyqSelection[currentPyqExamType] || [];
    let html = '';
    PYQ_YEARS.forEach(yr => {
        const isSelected = selectedYears.includes(yr);
        const activeClasses = isSelected 
            ? (currentPyqExamType === 'neet' ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs font-black' : (currentPyqExamType === 'mains' ? 'bg-brand-600 text-white border-brand-700 shadow-xs font-black' : 'bg-amber-500 text-slate-900 border-amber-600 shadow-xs font-black'))
            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';

        html += `<button onclick="togglePyqYear(${yr})" class="py-2.5 rounded-2xl border text-xs font-extrabold transition flex flex-col items-center justify-center gap-1 ${activeClasses}"><span>${yr}</span></button>`;
    });
    grid.innerHTML = html;
}

window.togglePyqYear = function(yr) {
    if (!tempPyqSelection[currentPyqExamType]) tempPyqSelection[currentPyqExamType] = [];
    const arr = tempPyqSelection[currentPyqExamType];
    const idx = arr.indexOf(yr);
    if (idx > -1) arr.splice(idx, 1);
    else arr.push(yr);
    updatePyqModalTabUI();
    renderPyqYearsGrid();
};

window.pyqModalSelectAll = function() { tempPyqSelection[currentPyqExamType] = [...PYQ_YEARS]; updatePyqModalTabUI(); renderPyqYearsGrid(); };
window.pyqModalClearAll = function() { tempPyqSelection[currentPyqExamType] = []; updatePyqModalTabUI(); renderPyqYearsGrid(); };

window.savePyqModal = function() {
    if (!currentPyqChapter) return;
    const activeState = getActiveState();
    if (!activeState.pyq) activeState.pyq = {};
    
    if (userProfile.examType === 'NEET') {
        activeState.pyq[currentPyqChapter] = { neet: [...(tempPyqSelection.neet || [])] };
    } else {
        activeState.pyq[currentPyqChapter] = { 
            mains: [...(tempPyqSelection.mains || [])], 
            adv: [...(tempPyqSelection.adv || [])] 
        };
    }
    
    closePyqModal();
    syncUserToFirebase();
    showToast(`PYQ saved for ${currentPyqChapter}`, 'fa-fire', 'amber');
};

// Account Modal Sub-Tab Switching
window.switchModalTab = function(tab) {
    if (tab === 'login') syncExamStreamInputs();
    ['login', 'profile', 'danger'].forEach(t => {
        document.getElementById(`modalSec-${t}`)?.classList.add('hidden');
        const btn = document.getElementById(`modalTab-${t}`);
        if (btn) btn.className = "text-slate-400 hover:text-slate-600 pb-1 font-bold";
    });

    document.getElementById(`modalSec-${tab}`)?.classList.remove('hidden');
    const activeBtn = document.getElementById(`modalTab-${tab}`);
    if (activeBtn) {
        if (tab === 'danger') activeBtn.className = "text-rose-600 border-b-2 border-rose-600 pb-1 font-bold";
        else activeBtn.className = "text-brand-600 border-b-2 border-brand-600 pb-1 font-bold";
    }
};

function syncExamStreamInputs() {
    const selectedExam = normalizeExamType(userProfile.examType);
    document.querySelectorAll('input[name="examStreamInput"]').forEach(input => {
        input.checked = input.value === selectedExam;
    });
}

window.openSyncModal = function() {
    if (document.getElementById('syncUsernameInput')) document.getElementById('syncUsernameInput').value = userProfile.username !== 'Student' ? userProfile.username : '';
    if (document.getElementById('syncPasswordInput')) document.getElementById('syncPasswordInput').value = userProfile.passcode;
    if (document.getElementById('syncYearInput')) document.getElementById('syncYearInput').value = userProfile.targetYear;
    syncExamStreamInputs();
    switchModalTab('login');
    document.getElementById('syncModal')?.classList.remove('hidden');
};

window.closeSyncModal = function() { document.getElementById('syncModal')?.classList.add('hidden'); };

window.handleAccountSync = async function(e) {
    e.preventDefault();
    const un = document.getElementById('syncUsernameInput').value.trim();
    const pw = document.getElementById('syncPasswordInput').value.trim();
    const yr = document.getElementById('syncYearInput').value;
    const stream = document.querySelector('input[name="examStreamInput"]:checked')?.value || 'JEE';

    if (un.length < 3 || pw.length < 4) {
        showToast('Username min 3 chars, password min 4 chars', 'fa-triangle-exclamation', 'rose');
        return;
    }

    const sanitizedUsername = un.replace(/[.#$/\[\]]/g, '_');
    const userRef = ref(db, 'users/' + sanitizedUsername);

    try {
        const snapshot = await get(userRef);
        if (snapshot.exists()) {
            const existingData = snapshot.val();
            if (existingData.passcode && existingData.passcode !== pw) {
                showToast('Incorrect password!', 'fa-lock', 'rose');
                return;
            }
            jeeUserState = existingData.jee_userState || { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
            neetUserState = existingData.neet_userState || { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
        } else {
            jeeUserState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
            neetUserState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
        }

        userProfile.username = un;
        userProfile.passcode = pw;
        userProfile.targetYear = yr;
        userProfile.examType = stream;
        userProfile.isLoggedIn = true;

        localStorage.setItem('jee_username', un);
        localStorage.setItem('jee_passcode', pw);
        localStorage.setItem('jee_targetYear', yr);
        persistExamType(stream);
        localStorage.setItem('jee_isLoggedIn', 'true');

        updateProfileUI();
        updateExamThemeUI();
        renderDynamicTabHeader();
        renderActiveTab();

        listenRealtimeUserData();
        listenRealtimeLeaderboard();

        closeSyncModal();

        // Existing accounts can log in as soon as their cloud record is read. A
        // temporary write outage must not make the login panel report a false login
        // failure or trap the student in the modal. New accounts still require the
        // initial cloud write before they are considered created.
        if (snapshot.exists()) {
            syncUserToFirebase().catch((err) => {
                console.error("Background account sync failed:", err);
                const syncStatusEl = document.getElementById('syncStatus');
                if (syncStatusEl) syncStatusEl.textContent = "Sync pending";
            });
        } else {
            try {
                await syncUserToFirebase();
            } catch (err) {
                console.error("New account creation sync failed:", err);
                // Do not leave a local-only account that appears to be cloud-synced.
                handleLogout();
                showToast('Could not create cloud account. Please retry.', 'fa-triangle-exclamation', 'rose');
                return;
            }
        }

        showToast(`Welcome back, ${un}!`, 'fa-user-check', 'emerald');
    } catch (err) {
        console.error("Account sync error:", err);
        const reason = err?.message ? String(err.message) : 'Unknown Firebase error';
        console.error("Firebase login failure detail:", reason);
        showToast('Unable to reach your cloud account. Please retry.', 'fa-triangle-exclamation', 'rose');
    }
};

window.handleUpdatePassword = async function(e) {
    e.preventDefault();
    const newPw = document.getElementById('newPasswordInput').value.trim();
    if (newPw.length < 4) {
        showToast('Password min 4 chars', 'fa-triangle-exclamation', 'rose');
        return;
    }

    userProfile.passcode = newPw;
    localStorage.setItem('jee_passcode', newPw);
    syncUserToFirebase();
    showToast('Password updated successfully!', 'fa-key', 'emerald');
    document.getElementById('newPasswordInput').value = '';
};

window.handleRenameUsername = async function(e) {
    e.preventDefault();
    const newUn = document.getElementById('newUsernameInput').value.trim();
    if (newUn.length < 3) {
        showToast('Username min 3 chars', 'fa-triangle-exclamation', 'rose');
        return;
    }

    const oldSanitized = userProfile.username.replace(/[.#$/\[\]]/g, '_');
    const newSanitized = newUn.replace(/[.#$/\[\]]/g, '_');

    if (oldSanitized === newSanitized) return;

    try {
        const newRef = ref(db, `users/${newSanitized}`);
        const snapshot = await get(newRef);
        if (snapshot.exists()) {
            showToast('Username already taken!', 'fa-triangle-exclamation', 'rose');
            return;
        }

        const oldRef = ref(db, `users/${oldSanitized}`);
        const oldData = (await get(oldRef)).val() || {};
        oldData.username = newUn;

        await set(newRef, oldData);
        await remove(oldRef);

        userProfile.username = newUn;
        localStorage.setItem('jee_username', newUn);

        updateProfileUI();
        showToast(`Username changed to ${newUn}`, 'fa-id-card', 'emerald');
        document.getElementById('newUsernameInput').value = '';
        closeSyncModal();
    } catch (err) {
        console.error("Migration error:", err);
        showToast('Rename failed. Try again.', 'fa-triangle-exclamation', 'rose');
    }
};

window.handleDeleteAccount = async function() {
    if (!confirm("Are you SURE you want to delete your entire account permanently? This cannot be undone!")) return;

    const sanitizedUsername = userProfile.username.replace(/[.#$/\[\]]/g, '_');
    const userRef = ref(db, 'users/' + sanitizedUsername);

    try {
        await remove(userRef);
        handleLogout();
        showToast('Account deleted permanently.', 'fa-trash', 'rose');
    } catch (err) {
        console.error("Delete error:", err);
        showToast('Failed to delete account.', 'fa-triangle-exclamation', 'rose');
    }
};

window.handleLogout = function() {
    if (typeof stopUserDataListener === 'function') { stopUserDataListener(); stopUserDataListener = null; }
    if (typeof stopLeaderboardListener === 'function') { stopLeaderboardListener(); stopLeaderboardListener = null; }
    firebaseSyncGeneration += 1;
    firebaseSyncPending = 0;
    localSyncInProgress = false;
    localStorage.removeItem('jee_username');
    localStorage.removeItem('jee_passcode');
    localStorage.removeItem('jee_isLoggedIn');

    userProfile.username = 'Student';
    userProfile.passcode = '1234';
    userProfile.isLoggedIn = false;

    jeeUserState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
    neetUserState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };

    updateProfileUI();
    renderDynamicTabHeader();
    renderActiveTab();
    closeSyncModal();
    showToast('Logged out to Guest Mode', 'fa-right-from-bracket', 'blue');
};

function updateProfileUI() {
    if (userProfile.isLoggedIn && userProfile.username) {
        if (document.getElementById('userProfileDisplay')) document.getElementById('userProfileDisplay').textContent = `Account: ${userProfile.username}`;
        if (document.getElementById('currentAccountTag')) document.getElementById('currentAccountTag').textContent = `Profile: ${userProfile.username} (${userProfile.examType})`;
    } else {
        if (document.getElementById('userProfileDisplay')) document.getElementById('userProfileDisplay').textContent = `Account: Guest`;
        if (document.getElementById('currentAccountTag')) document.getElementById('currentAccountTag').textContent = `Profile: Guest`;
    }
}

// Strictly Isolated Leaderboards
let leaderboardShowAll = false;
let latestLeaderboardData = null;

// A student is considered "active" for the default leaderboard only when at least
// one real progress data point for the selected exam stream is strictly greater than 1.
// This is intentionally NOT based on last-seen, login, timestamps, or account age.
function isLeaderboardUserActive(u, isNeet) {
    if (!u || typeof u !== 'object') return false;

    const prefix = isNeet ? 'neet_' : 'jee_';
    const progressKeys = [
        `${prefix}totalXP`,
        `${prefix}syllabusXP`,
        `${prefix}pyqXP`,
        `${prefix}completedSubtopics`,
        `${prefix}focusCount`,
        `${prefix}revisedCount`,
        `${prefix}notesXP`,
        `${prefix}masteredCount`,
        `${prefix}developingCount`
    ];

    // Also support the older unprefixed aggregate fields used by existing records.
    const legacyKeys = [
        'totalXP', 'syllabusXP', 'pyqXP', 'completedSubtopics',
        'focusCount', 'revisedCount', 'notesXP', 'masteredCount', 'developingCount'
    ];

    const numericProgress = [...progressKeys, ...legacyKeys].some(key => {
        const value = Number(u[key]);
        return Number.isFinite(value) && value > 1;
    });
    if (numericProgress) return true;

    // Derive progress from the existing per-exam state when aggregate counters are
    // absent. Timestamps are deliberately ignored because they are not progress data.
    const stateKeys = isNeet ? ['neet_userState', 'userState'] : ['jee_userState', 'userState'];
    for (const stateKey of stateKeys) {
        const state = u[stateKey];
        if (!state || typeof state !== 'object') continue;

        const collectionLengths = [
            state.revisions, state.pyq, state.focusMarked, state.chapterNotes
        ].map(value => value && typeof value === 'object' ? Object.keys(value).length : 0);

        if (collectionLengths.some(count => count > 1)) return true;

        // More than one recorded revision/answer inside a single collection also
        // counts as a progress data point > 1.
        const revisions = state.revisions;
        if (revisions && typeof revisions === 'object' && Object.values(revisions).some(v => Array.isArray(v) && v.length > 1)) return true;

        const pyq = state.pyq;
        if (pyq && typeof pyq === 'object' && Object.values(pyq).some(v => {
            if (Array.isArray(v)) return v.length > 1;
            if (v && typeof v === 'object') return Object.values(v).some(arr => Array.isArray(arr) && arr.length > 1);
            return false;
        })) return true;
    }

    return false;
}

function getLeaderboardXp(u, isNeet) {
    return Number(isNeet ? (u?.neet_totalXP ?? u?.totalXP ?? 0) : (u?.jee_totalXP ?? u?.totalXP ?? 0)) || 0;
}

function toggleLeaderboardExpanded() {
    leaderboardShowAll = !leaderboardShowAll;
    renderLeaderboardFromData(latestLeaderboardData);
}
window.toggleLeaderboardExpanded = toggleLeaderboardExpanded;

function listenRealtimeLeaderboard() {
    if (typeof stopLeaderboardListener === 'function') {
        stopLeaderboardListener();
        stopLeaderboardListener = null;
    }
    const usersRef = ref(db, 'users');
    stopLeaderboardListener = onValue(usersRef, (snapshot) => {
        renderLeaderboardFromData(snapshot.exists() ? snapshot.val() : null);
    }, (err) => {
        console.error("Firebase Leaderboard Listener Error:", err);
    });
}

function renderLeaderboard() {
    get(ref(db, 'users')).then((snapshot) => {
        renderLeaderboardFromData(snapshot.exists() ? snapshot.val() : null);
    }).catch(() => renderLeaderboardFromData(null));
}

function renderLeaderboardFromData(data) {
    const tbody = document.getElementById('leaderboardTbody');
    if (!tbody) return;

    latestLeaderboardData = data;
    const isNeet = userProfile.examType === 'NEET';

    if (document.getElementById('leaderboardHeaderTitle')) {
        document.getElementById('leaderboardHeaderTitle').textContent = `${userProfile.examType} Live Leaderboard`;
    }
    if (document.getElementById('leaderboardStreamPill')) {
        document.getElementById('leaderboardStreamPill').textContent = userProfile.examType;
        document.getElementById('leaderboardStreamPill').className = isNeet
            ? "text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 uppercase"
            : "text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-brand-100 text-brand-700 uppercase";
    }

    let rawUsers = (data && typeof data === 'object') ? Object.values(data) : [];

    // Filter strictly by target exam stream.
    let filteredUsers = rawUsers.filter(u => {
        if (!u || !u.username) return false;
        const uStream = u.examType || 'JEE';
        return uStream === userProfile.examType;
    });

    // Keep the current student's live calculated values in the leaderboard without
    // changing the stored record. This ensures the active filter sees the latest
    // local progress immediately after a study action.
    if (userProfile.isLoggedIn && userProfile.username && userProfile.username !== 'Student') {
        const myStats = calculateUserXP();
        const myIndex = filteredUsers.findIndex(u => u && u.username === userProfile.username);
        const myLiveData = {
            username: userProfile.username,
            targetYear: userProfile.targetYear || '2027',
            examType: userProfile.examType,
            totalXP: myStats.totalXP || 0,
            syllabusXP: myStats.syllabusXP || 0,
            pyqXP: myStats.pyqXP || 0,
            completedSubtopics: myStats.completedSubtopics || 0,
            focusCount: myStats.focusCount || 0
        };
        if (myIndex !== -1) {
            filteredUsers[myIndex] = { ...filteredUsers[myIndex], ...myLiveData };
        } else {
            filteredUsers.push(myLiveData);
        }
    }

    filteredUsers.sort((a, b) => getLeaderboardXp(b, isNeet) - getLeaderboardXp(a, isNeet));

    // The default view contains only students with at least one progress data point > 1.
    // This is display-only: no account is deleted, modified, hidden in Firebase, or reset.
    const activeUsers = filteredUsers.filter(u => {
        return isLeaderboardUserActive(u, isNeet);
    });
    const displayUsers = leaderboardShowAll ? filteredUsers : activeUsers;
    const hiddenCount = Math.max(0, filteredUsers.length - activeUsers.length);

    let myRank = '--';
    let html = '';

    displayUsers.forEach((u) => {
        // Rank is calculated against the same set the user is viewing. This keeps the
        // default active leaderboard contiguous, while "Show More" reveals the full set.
        const rank = displayUsers.indexOf(u) + 1;
        const isMe = u.username === userProfile.username;
        if (isMe) myRank = `#${rank}`;

        const xp = getLeaderboardXp(u, isNeet);
        const sylXp = Number(isNeet ? (u.neet_syllabusXP ?? u.syllabusXP ?? 0) : (u.jee_syllabusXP ?? u.syllabusXP ?? 0)) || 0;
        const pyqXp = Number(isNeet ? (u.neet_pyqXP ?? u.pyqXP ?? 0) : (u.jee_pyqXP ?? u.pyqXP ?? 0)) || 0;
        const finished = Number(isNeet ? (u.neet_completedSubtopics ?? u.completedSubtopics ?? 0) : (u.jee_completedSubtopics ?? u.completedSubtopics ?? 0)) || 0;
        const focusNeeds = Number(isNeet ? (u.neet_focusCount ?? u.focusCount ?? 0) : (u.jee_focusCount ?? u.focusCount ?? 0)) || 0;

        const lvl = getStudentLevel(xp);
        const rankBadgeHTML = `
            <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${lvl.bg} ${lvl.color} border ${lvl.border}">
                <i class="fa-solid ${lvl.icon} text-[10px]"></i> ${lvl.title}
            </span>
        `;

        html += `
            <tr class="${isMe ? 'bg-amber-500/10 dark:bg-amber-500/20 font-bold border-l-4 border-amber-500' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'} transition">
                <td class="px-5 py-4 text-center font-extrabold text-slate-400">#${rank}</td>
                <td class="px-5 py-4 font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    ${u.username} ${isMe ? '<span class="text-[9px] bg-amber-500 text-slate-900 px-2 py-0.5 rounded-md font-black">YOU</span>' : ''}
                </td>
                <td class="px-4 py-4 text-center">${rankBadgeHTML}</td>
                <td class="px-4 py-4 text-center font-bold text-rose-600">
                    ${focusNeeds > 0 ? `<span class="bg-rose-100 dark:bg-rose-950/50 text-rose-600 px-2.5 py-1 rounded-full text-xs"><i class="fa-solid fa-triangle-exclamation"></i> ${focusNeeds}</span>` : '<span class="text-slate-400">-</span>'}
                </td>
                <td class="px-4 py-4 text-center font-bold text-emerald-600">${finished} Topics</td>
                <td class="px-4 py-4 text-center text-emerald-600 font-bold">+${sylXp}</td>
                <td class="px-4 py-4 text-center text-amber-600 font-bold">+${pyqXp}</td>
                <td class="px-5 py-4 text-right font-black text-slate-900 dark:text-white">${xp} XP</td>
            </tr>
        `;
    });

    const showMoreButton = document.getElementById('leaderboardShowMoreButton');
    if (showMoreButton) {
        showMoreButton.classList.toggle('hidden', hiddenCount === 0);
        showMoreButton.textContent = leaderboardShowAll ? 'Show Less' : `Show More${hiddenCount ? ` (${hiddenCount})` : ''}`;
        showMoreButton.setAttribute('aria-expanded', leaderboardShowAll ? 'true' : 'false');
    }

    // Update Sticky User Banner.
    const myStats = calculateUserXP();
    const myLvl = getStudentLevel(myStats.totalXP);
    if (document.getElementById('stickyUserRank')) document.getElementById('stickyUserRank').textContent = myRank;
    if (document.getElementById('stickyUsername')) document.getElementById('stickyUsername').innerHTML = `${userProfile.username} <span class="bg-amber-500 text-slate-900 text-[9px] px-2 py-0.5 rounded font-black">YOU</span>`;
    if (document.getElementById('stickyUserExamYear')) document.getElementById('stickyUserExamYear').textContent = `${userProfile.examType} Target ${userProfile.targetYear}`;

    if (document.getElementById('stickyUserRankTag')) {
        const tagEl = document.getElementById('stickyUserRankTag');
        tagEl.className = `inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${myLvl.bg} ${myLvl.color} border ${myLvl.border}`;
        if (document.getElementById('stickyUserRankTagIcon')) document.getElementById('stickyUserRankTagIcon').className = `fa-solid ${myLvl.icon} text-[9px]`;
        if (document.getElementById('stickyUserRankTagTitle')) document.getElementById('stickyUserRankTagTitle').textContent = myLvl.title;
    }

    if (document.getElementById('stickyUserMastered')) document.getElementById('stickyUserMastered').textContent = `${myStats.completedSubtopics} Topics`;
    if (document.getElementById('stickyUserFocus')) document.getElementById('stickyUserFocus').textContent = `${myStats.focusCount} Topics`;
    if (document.getElementById('stickyUserXp')) document.getElementById('stickyUserXp').textContent = `${myStats.totalXP} XP`;

    tbody.innerHTML = html || `<tr><td colspan="8" class="px-5 py-8 text-center text-slate-400">No students on ${userProfile.examType} leaderboard yet.</td></tr>`;
}

// Toast Notifications
window.showToast = function(msg, icon = 'fa-circle-check', color = 'emerald') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `pointer-events-auto flex items-center gap-3 px-5 py-3 rounded-2xl bg-slate-900 text-white border border-slate-700 shadow-2xl text-xs font-semibold transform transition-all duration-300 translate-y-4 opacity-0`;
    toast.innerHTML = `<i class="fa-solid ${icon} text-${color}-400 text-sm"></i> <span>${msg}</span>`;
    container.appendChild(toast);

    setTimeout(() => { toast.classList.remove('translate-y-4', 'opacity-0'); }, 10);
    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
};

// Theme Toggle
window.toggleTheme = function() {
    const html = document.documentElement;
    const isDark = html.classList.contains('dark');
    if (isDark) {
        html.classList.remove('dark');
        localStorage.setItem('jee_theme', 'light');
        if (document.getElementById('themeIcon')) document.getElementById('themeIcon').className = 'fa-solid fa-sun text-amber-500';
        if (document.getElementById('themeText')) document.getElementById('themeText').textContent = 'Light';
    } else {
        html.classList.add('dark');
        localStorage.setItem('jee_theme', 'dark');
        if (document.getElementById('themeIcon')) document.getElementById('themeIcon').className = 'fa-solid fa-moon text-sky-400';
        if (document.getElementById('themeText')) document.getElementById('themeText').textContent = 'Dark';
    }
};

function initTheme() {
    const savedTheme = localStorage.getItem('jee_theme') || 'light';
    if (savedTheme === 'dark') {
        document.documentElement.classList.add('dark');
        if (document.getElementById('themeIcon')) document.getElementById('themeIcon').className = 'fa-solid fa-moon text-sky-400';
        if (document.getElementById('themeText')) document.getElementById('themeText').textContent = 'Dark';
    } else {
        document.documentElement.classList.remove('dark');
        if (document.getElementById('themeIcon')) document.getElementById('themeIcon').className = 'fa-solid fa-sun text-amber-500';
        if (document.getElementById('themeText')) document.getElementById('themeText').textContent = 'Light';
    }
}

// Backup & Data Export / Import
window.exportData = function() {
    const backup = { userProfile, jeeUserState, neetUserState, exportDate: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${userProfile.examType}_Backup_${userProfile.username}.json`;
    a.click();
    showToast('Backup exported!', 'fa-download', 'emerald');
};

window.importData = function(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const parsed = JSON.parse(e.target.result);
            if (parsed.jeeUserState) jeeUserState = parsed.jeeUserState;
            if (parsed.neetUserState) neetUserState = parsed.neetUserState;
            if (parsed.userProfile) userProfile = parsed.userProfile;
            syncUserToFirebase();
            showToast('Import successful!', 'fa-circle-check', 'emerald');
        } catch (err) {
            showToast('Invalid JSON file!', 'fa-triangle-exclamation', 'rose');
        }
    };
    reader.readAsText(file);
};

window.resetAllData = function() {
    if (confirm(`Reset all ${userProfile.examType} syllabus and PYQ progress?`)) {
        if (userProfile.examType === 'NEET') {
            neetUserState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
        } else {
            jeeUserState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, chapterNotes: {}, timestamps: {} };
        }
        syncUserToFirebase();
        closeSyncModal();
        showToast('Reset complete.', 'fa-trash', 'rose');
    }
};
