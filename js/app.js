import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getDatabase, ref, set, get, child, onValue } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-database.js";
import { SYLLABUS } from '../data/syllabus.js';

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

let userProfile = {
    username: localStorage.getItem('jee_username') || 'Student',
    passcode: localStorage.getItem('jee_passcode') || '1234',
    targetYear: localStorage.getItem('jee_targetYear') || '2027',
    examType: localStorage.getItem('jee_examType') || 'JEE', // JEE, NEET, or BOTH
    isLoggedIn: localStorage.getItem('jee_isLoggedIn') === 'true'
};

let userState = JSON.parse(localStorage.getItem('jee_user_state')) || {
    statuses: {},
    revisions: {},
    pyq: {},
    focusMarked: {},
    timestamps: {}
};

let currentTab = 'dashboard';
let currentSubjectView = 'Physics';
let collapsedChapters = {};
let advOnlyFilter = false;

let currentPyqSubject = '';
let currentPyqChapter = '';
let currentPyqExamType = 'mains';
let tempPyqSelection = { mains: [], adv: [] };

// Helper to retrieve correct syllabus stream based on Exam Type (JEE, NEET, or BOTH/PCMB)
function getActiveSyllabus() {
    const isNeet = userProfile.examType === 'NEET';
    const isBoth = userProfile.examType === 'BOTH' || userProfile.examType === 'PCMB';

    if (isBoth) {
        const jee = SYLLABUS.JEE || SYLLABUS;
        const neet = SYLLABUS.NEET || {};
        return {
            ...jee,
            "Biology": neet["Biology"] || []
        };
    }

    if (isNeet) {
        return SYLLABUS.NEET || SYLLABUS;
    }
    return SYLLABUS.JEE || SYLLABUS;
}

// Dynamic Subject Tab Builder (PCM / PCB / PCMB)
function updateExamTabsUI() {
    const isNeet = userProfile.examType === 'NEET';
    const isBoth = userProfile.examType === 'BOTH' || userProfile.examType === 'PCMB';
    
    const biologyTab = document.getElementById('tab-biology');
    const mathsTab = document.getElementById('tab-maths');

    if (isBoth) {
        if (mathsTab) mathsTab.classList.remove('hidden');
        if (biologyTab) biologyTab.classList.remove('hidden');
    } else if (isNeet) {
        if (mathsTab) mathsTab.classList.add('hidden');
        if (biologyTab) biologyTab.classList.remove('hidden');
    } else {
        if (biologyTab) biologyTab.classList.add('hidden');
        if (mathsTab) mathsTab.classList.remove('hidden');
    }

    // Populate Dynamic Subject Filters in Chapter Health View
    const subjectFilter = document.getElementById('subjectFilter');
    if (subjectFilter) {
        const currentSyllabus = getActiveSyllabus();
        let options = `<option value="ALL">All Subjects</option>`;
        Object.keys(currentSyllabus).forEach(sub => {
            options += `<option value="${sub}">${sub}</option>`;
        });
        subjectFilter.innerHTML = options;
    }
}

// Boot Application
window.addEventListener('DOMContentLoaded', () => {
    initTheme();
    updateExamTabsUI();
    updateProfileUI();
    updateExamCountdowns();
    renderDashboard();
    renderLeaderboard();
    renderChaptersTable();

    if (userProfile.isLoggedIn) {
        syncUserToFirebase();
    }

    listenRealtimeLeaderboard();
    setInterval(updateExamCountdowns, 60000);

    if (!userProfile.isLoggedIn) {
        openSyncModal();
    }
});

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
        document.getElementById('themeIcon').className = 'fa-solid fa-sun text-amber-500';
        document.getElementById('themeText').textContent = 'Light';
    } else {
        html.classList.add('dark');
        localStorage.setItem('jee_theme', 'dark');
        document.getElementById('themeIcon').className = 'fa-solid fa-moon text-sky-400';
        document.getElementById('themeText').textContent = 'Dark';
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

function saveState() {
    localStorage.setItem('jee_user_state', JSON.stringify(userState));
    if (userProfile.isLoggedIn) {
        syncUserToFirebase();
    }
    renderActiveTab();
}

function renderActiveTab() {
    renderDashboard();
    if (currentTab === 'chapters') renderChaptersTable();
    if (currentTab === 'leaderboard') renderLeaderboard();
    if (currentTab !== 'dashboard' && currentTab !== 'leaderboard' && currentTab !== 'chapters') {
        renderSubjectSubtopics();
    }
}

function calculateUserXP(state = userState) {
    let totalSubtopics = 0, completedSubtopics = 0, masteredCount = 0, developingCount = 0, focusCount = 0, revisedCount = 0;
    let syllabusXP = 0, pyqXP = 0;
    const currentSyllabus = getActiveSyllabus();

    if (!currentSyllabus) return { totalSubtopics: 0, completedSubtopics: 0, masteredCount: 0, developingCount: 0, focusCount: 0, revisedCount: 0, syllabusXP: 0, pyqXP: 0, totalXP: 0 };

    Object.keys(currentSyllabus).forEach(sub => {
        currentSyllabus[sub].forEach(chap => {
            chap.subtopics.forEach(st => {
                totalSubtopics++;
                const key = `${sub}|${chap.name}|${st}`;
                const status = (state.statuses && state.statuses[key]) ? state.statuses[key] : 'Unexplored';
                const isFocus = (state.focusMarked && state.focusMarked[key]) || false;
                const revs = (state.revisions && state.revisions[key]) ? state.revisions[key] : [];

                if (revs.length > 0) revisedCount++;

                if (status === 'Mastered') {
                    masteredCount++;
                    completedSubtopics++;
                    syllabusXP += 100;
                } else if (status === 'Developing') {
                    developingCount++;
                    syllabusXP += 60;
                } else if (status === 'In Progress') {
                    syllabusXP += 30;
                } else if (status === 'Focus Needed' || isFocus) {
                    focusCount++;
                }
            });

            const pyqData = (state.pyq && state.pyq[chap.name]) || { mains: [], adv: [] };
            const mainsSolved = Array.isArray(pyqData) ? pyqData.length : (pyqData.mains || []).length;
            const advSolved = Array.isArray(pyqData) ? 0 : (pyqData.adv || []).length;
            pyqXP += (mainsSolved * 25) + (advSolved * 50);
        });
    });

    return { totalSubtopics, completedSubtopics, masteredCount, developingCount, focusCount, revisedCount, syllabusXP, pyqXP, totalXP: syllabusXP + pyqXP };
}

window.switchTab = function(tab) {
    currentTab = tab;
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('.nav-tab').forEach(btn => {
        btn.className = "nav-tab px-5 py-2.5 rounded-2xl font-bold transition-all duration-200 flex items-center gap-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800 shrink-0";
    });

    const activeBtn = document.getElementById(`tab-${tab}`);
    if (activeBtn) {
        activeBtn.className = "nav-tab px-5 py-2.5 rounded-2xl font-bold transition-all duration-200 flex items-center gap-2 bg-brand-600 text-white shadow-md shadow-brand-600/20 shrink-0";
    }

    if (tab === 'dashboard') {
        const sec = document.getElementById('sec-dashboard');
        if (sec) sec.classList.remove('hidden');
        renderDashboard();
    } else if (tab === 'leaderboard') {
        const sec = document.getElementById('sec-leaderboard');
        if (sec) sec.classList.remove('hidden');
        if (userProfile.isLoggedIn) {
            syncUserToFirebase();
        }
        renderLeaderboard();
    } else if (tab === 'chapters') {
        const sec = document.getElementById('sec-chapters');
        if (sec) sec.classList.remove('hidden');
        renderChaptersTable();
    } else {
        const subjectMap = { 
            'physics': 'Physics', 
            'physical_chem': 'Physical Chemistry', 
            'inorganic_chem': 'Inorganic Chemistry', 
            'organic_chem': 'Organic Chemistry', 
            'maths': 'Mathematics',
            'biology': 'Biology' 
        };
        currentSubjectView = subjectMap[tab] || 'Physics';
        const sec = document.getElementById('sec-subject-view');
        if (sec) sec.classList.remove('hidden');
        renderSubjectSubtopics();
    }
};

function updateExamCountdowns() {
    const container = document.getElementById('examCountdownContainer');
    if (!container) return;

    const targetYear = parseInt(userProfile.targetYear) || 2027;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    function getDaysLeft(target) {
        target.setHours(0, 0, 0, 0);
        const diff = target - today;
        return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
    }

    const isNeet = userProfile.examType === 'NEET';
    const isBoth = userProfile.examType === 'BOTH' || userProfile.examType === 'PCMB';

    if (isNeet) {
        const neetDate = new Date(`${targetYear}-05-02T00:00:00`);
        container.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-800/90 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700 flex items-center justify-between shadow-xs col-span-3">
                <div>
                    <span class="text-[10px] font-extrabold text-rose-600 uppercase tracking-wider block">NEET UG Target Exam</span>
                    <span class="text-xs font-extrabold text-slate-900 dark:text-white">May ${targetYear}</span>
                </div>
                <span class="text-2xl font-black text-rose-600">${getDaysLeft(neetDate)} Days Remaining</span>
            </div>
        `;
    } else if (isBoth) {
        const mains1Date = new Date(`${targetYear}-01-21T00:00:00`);
        const neetDate = new Date(`${targetYear}-05-02T00:00:00`);
        const advDate = new Date(`${targetYear}-05-25T00:00:00`);

        container.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-800/90 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700 flex items-center justify-between shadow-xs">
                <div>
                    <span class="text-[10px] font-extrabold text-blue-600 uppercase tracking-wider block">JEE Mains S1</span>
                    <span class="text-xs font-extrabold text-slate-900 dark:text-white">Jan ${targetYear}</span>
                </div>
                <span class="text-xl font-black text-blue-600">${getDaysLeft(mains1Date)} Days</span>
            </div>
            <div class="bg-white/90 dark:bg-slate-800/90 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700 flex items-center justify-between shadow-xs">
                <div>
                    <span class="text-[10px] font-extrabold text-rose-600 uppercase tracking-wider block">NEET UG</span>
                    <span class="text-xs font-extrabold text-slate-900 dark:text-white">May ${targetYear}</span>
                </div>
                <span class="text-xl font-black text-rose-600">${getDaysLeft(neetDate)} Days</span>
            </div>
            <div class="bg-white/90 dark:bg-slate-800/90 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700 flex items-center justify-between shadow-xs">
                <div>
                    <span class="text-[10px] font-extrabold text-amber-600 uppercase tracking-wider block">JEE Advanced</span>
                    <span class="text-xs font-extrabold text-slate-900 dark:text-white">May ${targetYear}</span>
                </div>
                <span class="text-xl font-black text-amber-600">${getDaysLeft(advDate)} Days</span>
            </div>
        `;
    } else {
        const mains1Date = new Date(`${targetYear}-01-21T00:00:00`);
        const mains2Date = new Date(`${targetYear}-04-05T00:00:00`);
        const advDate = new Date(`${targetYear}-05-25T00:00:00`);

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

    const now = Date.now();
    const ONE_DAY = 24 * 60 * 60 * 1000;
    let oldestTopic = null, maxTimeDiff = 0, focusSubCount = 0, targetFocusSub = 'Physics';

    const subjectTabMap = { 
        "Physics": "physics", 
        "Physical Chemistry": "physical_chem", 
        "Inorganic Chemistry": "inorganic_chem", 
        "Organic Chemistry": "organic_chem", 
        "Mathematics": "maths",
        "Biology": "biology"
    };

    const currentSyllabus = getActiveSyllabus();

    if (currentSyllabus) {
        Object.keys(currentSyllabus).forEach(sub => {
            let subFocus = 0;
            currentSyllabus[sub].forEach(chap => {
                chap.subtopics.forEach(st => {
                    const key = `${sub}|${chap.name}|${st}`;
                    const status = (userState.statuses && userState.statuses[key]) || 'Unexplored';
                    const isFocus = userState.focusMarked && userState.focusMarked[key];
                    const timestamp = (userState.timestamps && userState.timestamps[key]) || 0;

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

    guidanceCard.innerHTML = `
        <div>
            <span class="text-[10px] font-extrabold text-brand-600 uppercase tracking-wider block mb-1">Recommended Focus</span>
            <h3 class="text-base font-extrabold text-slate-900 dark:text-white">
                ${focusSubCount > 0 ? `Focus needed on <span class="text-rose-600">${targetFocusSub}</span> (${focusSubCount} weak topics)` : `Boost mastery in <span class="text-brand-600">${targetFocusSub}</span>`}
            </h3>
            <p class="text-xs text-slate-500 mt-1">Clearing weak concepts daily drives faster rank improvements.</p>
        </div>
        <button onclick="switchTab('${subjectTabMap[targetFocusSub]}')" class="mt-4 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-2xl font-bold text-xs transition shadow-xs w-fit">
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
            <button onclick="switchTab('${subjectTabMap[oldestTopic.sub]}')" class="mt-4 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-2xl font-bold text-xs transition shadow-xs w-fit">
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
    const currentSyllabus = getActiveSyllabus();

    const tagLabel = userProfile.examType === 'BOTH' ? 'PCMB' : userProfile.examType;
    if (document.getElementById('targetYearDisplay')) document.getElementById('targetYearDisplay').textContent = `Target ${tagLabel} ${userProfile.targetYear}`;
    if (document.getElementById('bannerYearTag')) document.getElementById('bannerYearTag').textContent = `Target ${tagLabel} ${userProfile.targetYear}`;
    if (document.getElementById('stat-mastered-count')) document.getElementById('stat-mastered-count').textContent = stats.masteredCount;
    if (document.getElementById('stat-developing-count')) document.getElementById('stat-developing-count').textContent = stats.developingCount;
    if (document.getElementById('stat-focus-count')) document.getElementById('stat-focus-count').textContent = stats.focusCount;

    const overallPct = stats.totalSubtopics > 0 ? Math.round((stats.completedSubtopics / stats.totalSubtopics) * 100) : 0;
    if (document.getElementById('stat-overall-comp')) document.getElementById('stat-overall-comp').textContent = `${overallPct}%`;
    if (document.getElementById('ring-overall-text')) document.getElementById('ring-overall-text').textContent = `${overallPct}%`;
    if (document.getElementById('stat-completed-ratio')) document.getElementById('stat-completed-ratio').textContent = `${stats.completedSubtopics} of ${stats.totalSubtopics} Completed`;

    const strokeDash = 238.76;
    const overallOffset = strokeDash - (strokeDash * overallPct) / 100;
    if (document.getElementById('ring-overall')) document.getElementById('ring-overall').style.strokeDashoffset = overallOffset;

    let totalChaptersCount = 0, totalSolvedYearsCount = 0;
    if (currentSyllabus) {
        Object.keys(currentSyllabus).forEach(s => {
            currentSyllabus[s].forEach(chap => {
                totalChaptersCount++;
                const pData = (userState.pyq && userState.pyq[chap.name]) || { mains: [], adv: [] };
                totalSolvedYearsCount += (Array.isArray(pData) ? pData.length : (pData.mains || []).length) + (Array.isArray(pData) ? 0 : (pData.adv || []).length);
            });
        });
    }

    const maxPossiblePYQs = totalChaptersCount * 20;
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
    if (!subjectCardsContainer || !subjectTableTbody || !currentSyllabus) return;

    let subjectCardsHTML = '';
    let subjectTableHTML = '';
    const subjectIcons = {
        "Physics": { icon: "fa-atom", color: "blue", bg: "from-blue-600 to-indigo-700" },
        "Physical Chemistry": { icon: "fa-vial", color: "cyan", bg: "from-cyan-600 to-teal-700" },
        "Inorganic Chemistry": { icon: "fa-flask", color: "emerald", bg: "from-emerald-600 to-green-700" },
        "Organic Chemistry": { icon: "fa-dna", color: "purple", bg: "from-purple-600 to-indigo-800" },
        "Mathematics": { icon: "fa-calculator", color: "amber", bg: "from-amber-500 to-orange-600" },
        "Biology": { icon: "fa-leaf", color: "emerald", bg: "from-emerald-500 to-teal-600" }
    };
    const subjectTabMap = { 
        "Physics": "physics", 
        "Physical Chemistry": "physical_chem", 
        "Inorganic Chemistry": "inorganic_chem", 
        "Organic Chemistry": "organic_chem", 
        "Mathematics": "maths",
        "Biology": "biology"
    };

    Object.keys(currentSyllabus).forEach(sub => {
        let sTotal = 0, sCompleted = 0, sUnexplored = 0, sInProg = 0, sFocus = 0, sMastered = 0, sPyqYears = 0;
        currentSyllabus[sub].forEach(chap => {
            chap.subtopics.forEach(st => {
                sTotal++;
                const key = `${sub}|${chap.name}|${st}`;
                const stState = (userState.statuses && userState.statuses[key]) || 'Unexplored';
                const isF = userState.focusMarked && userState.focusMarked[key];
                if (stState === 'Mastered') { sMastered++; sCompleted++; }
                else if (stState === 'Developing' || stState === 'In Progress') { sInProg++; }
                else { sUnexplored++; }
                if (isF || stState === 'Focus Needed') sFocus++;
            });
            const pD = (userState.pyq && userState.pyq[chap.name]) || { mains: [], adv: [] };
            sPyqYears += (Array.isArray(pD) ? pD.length : (pD.mains || []).length) + (Array.isArray(pD) ? 0 : (pD.adv || []).length);
        });

        const sCompPct = sTotal > 0 ? Math.round((sCompleted / sTotal) * 100) : 0;
        const meta = subjectIcons[sub] || { icon: "fa-book", color: "blue", bg: "from-blue-600 to-indigo-700" };

        subjectCardsHTML += `
            <div onclick="switchTab('${subjectTabMap[sub]}')" class="cursor-pointer bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-5 shadow-xs hover:shadow-md transition-all duration-300 ui-card flex flex-col justify-between">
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
                    <span class="text-slate-400 font-medium">PYQs: <strong class="text-emerald-600">${Math.round((sPyqYears / (currentSyllabus[sub].length * 20)) * 100)}%</strong></span>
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
                <td class="px-4 py-4 text-center font-bold text-emerald-600">${Math.round((sPyqYears / (currentSyllabus[sub].length * 20)) * 100)}%</td>
            </tr>
        `;
    });

    subjectCardsContainer.innerHTML = subjectCardsHTML;
    subjectTableTbody.innerHTML = subjectTableHTML;
    if (document.getElementById('userXpScoreDisplay')) document.getElementById('userXpScoreDisplay').textContent = `${stats.totalXP} XP`;
}

window.renderChaptersTable = function() {
    const tbody = document.getElementById('chapters-tbody');
    const currentSyllabus = getActiveSyllabus();
    if (!tbody || !currentSyllabus) return;

    const searchQuery = (document.getElementById('chapterSearch')?.value || '').toLowerCase();
    const subjectFilter = document.getElementById('subjectFilter')?.value || 'ALL';
    let rowsHTML = '';
    let chaptersList = [];

    Object.keys(currentSyllabus).forEach(sub => {
        if (subjectFilter !== 'ALL' && subjectFilter !== sub) return;
        currentSyllabus[sub].forEach(chap => {
            if (searchQuery && !chap.name.toLowerCase().includes(searchQuery)) return;

            let totalSt = chap.subtopics.length, unexplored = 0, inProg = 0, mastered = 0, focusCount = 0;
            chap.subtopics.forEach(st => {
                const key = `${sub}|${chap.name}|${st}`;
                const status = (userState.statuses && userState.statuses[key]) || 'Unexplored';
                const isF = userState.focusMarked && userState.focusMarked[key];
                if (status === 'Mastered') mastered++;
                else if (status === 'Developing' || status === 'In Progress') inProg++;
                else unexplored++;
                if (isF || status === 'Focus Needed') focusCount++;
            });

            const compPct = totalSt > 0 ? Math.round((mastered / totalSt) * 100) : 0;
            const pyqData = (userState.pyq && userState.pyq[chap.name]) || { mains: [], adv: [] };
            const solvedYears = (Array.isArray(pyqData) ? pyqData.length : (pyqData.mains || []).length) + (Array.isArray(pyqData) ? 0 : (pyqData.adv || []).length);
            const pyqPct = Math.round((solvedYears / 20) * 100);

            let healthBadge = '';
            if (focusCount > 0) healthBadge = `<span class="badge-focus"><i class="fa-solid fa-triangle-exclamation"></i> Weak Zone</span>`;
            else if (compPct >= 80) healthBadge = `<span class="badge-mastered"><i class="fa-solid fa-shield-check"></i> Strong</span>`;
            else if (compPct >= 40) healthBadge = `<span class="badge-developing"><i class="fa-solid fa-bolt"></i> Moderate</span>`;
            else healthBadge = `<span class="badge-unexplored"><i class="fa-solid fa-circle"></i> Unexplored</span>`;

            chaptersList.push({ subject: sub, chapterName: chap.name, unexplored, inProg, mastered, compPct, focusCount, pyqPct, healthBadge });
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
                    <button onclick="openPyqModal('${encodeURIComponent(c.subject)}', '${encodeURIComponent(c.chapterName)}')" class="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-xl font-bold text-xs transition shadow-xs">PYQs</button>
                </td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHTML;
};

window.renderSubjectSubtopics = function() {
    const tbody = document.getElementById('subtopics-tbody');
    const currentSyllabus = getActiveSyllabus();
    if (!tbody || !currentSyllabus) return;

    if (document.getElementById('subjectViewTitle')) {
        document.getElementById('subjectViewTitle').innerHTML = `<i class="fa-solid fa-book-open text-brand-600"></i> ${currentSubjectView}`;
    }

    const filterStatus = document.getElementById('filterStatus')?.value || 'ALL';
    const subSearch = (document.getElementById('subtopicSearch')?.value || '').toLowerCase();
    const chapters = currentSyllabus[currentSubjectView] || [];
    let totalSubInSub = 0, completedSubInSub = 0, html = '';

    chapters.forEach(chap => {
        let chapterSubtopicsHTML = '', chapTotal = chap.subtopics.length, chapMastered = 0;
        chap.subtopics.forEach(st => {
            totalSubInSub++;
            const key = `${currentSubjectView}|${chap.name}|${st}`;
            const safeKey = encodeURIComponent(key);

            const status = (userState.statuses && userState.statuses[key]) || 'Unexplored';
            const isFocus = userState.focusMarked && userState.focusMarked[key];
            const revs = (userState.revisions && userState.revisions[key]) || [];

            if (status === 'Mastered') { completedSubInSub++; chapMastered++; }
            if (filterStatus !== 'ALL') {
                if (filterStatus === 'Focus Needed' && !isFocus && status !== 'Focus Needed') return;
                if (filterStatus !== 'Focus Needed' && status !== filterStatus) return;
            }
            if (subSearch && !st.toLowerCase().includes(subSearch)) return;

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
                        <select onchange="updateSubtopicStatus(this, '${safeKey}')" class="bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-2xl px-3.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none shadow-xs">
                            <option value="Unexplored" ${status === 'Unexplored' ? 'selected' : ''}>⚪ Unexplored</option>
                            <option value="In Progress" ${status === 'In Progress' ? 'selected' : ''}>⚡ In Progress</option>
                            <option value="Focus Needed" ${status === 'Focus Needed' ? 'selected' : ''}>🔴 Focus Needed</option>
                            <option value="Developing" ${status === 'Developing' ? 'selected' : ''}>🟡 Developing</option>
                            <option value="Mastered" ${status === 'Mastered' ? 'selected' : ''}>🟢 Mastered</option>
                        </select>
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
        const pyqData = (userState.pyq && userState.pyq[chap.name]) || { mains: [], adv: [] };
        const mCount = (Array.isArray(pyqData) ? pyqData.length : (pyqData.mains || []).length);
        const aCount = (Array.isArray(pyqData) ? 0 : (pyqData.adv || []).length);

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
                        <div class="flex items-center gap-4">
                            <button onclick="openPyqModal('${encodeURIComponent(currentSubjectView)}', '${encodeURIComponent(chap.name)}')" class="px-3.5 py-1.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-900 font-extrabold text-xs shadow-xs transition">
                                PYQs (${mCount}M / ${aCount}A)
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

// Interactive State Handlers
window.toggleRevisionMilestone = function(btn, safeKey, rTag) {
    const key = decodeURIComponent(safeKey);
    if (!userState.revisions) userState.revisions = {};
    if (!userState.timestamps) userState.timestamps = {};
    if (!userState.revisions[key]) userState.revisions[key] = [];

    const idx = userState.revisions[key].indexOf(rTag);
    let isActive = false;

    if (idx > -1) {
        userState.revisions[key].splice(idx, 1);
        isActive = false;
    } else {
        userState.revisions[key].push(rTag);
        isActive = true;
    }
    userState.timestamps[key] = Date.now();

    if (btn) {
        if (isActive) {
            btn.className = "px-2.5 py-1 rounded-xl text-xs font-bold border transition bg-emerald-500 text-white border-emerald-600 shadow-xs";
        } else {
            btn.className = "px-2.5 py-1 rounded-xl text-xs font-bold border transition bg-slate-100 text-slate-500 border-slate-200 dark:border-slate-700";
        }
    }

    localStorage.setItem('jee_user_state', JSON.stringify(userState));
    try { renderDashboard(); } catch(e) {}
    
    if (userProfile.isLoggedIn) {
        try { syncUserToFirebase(); } catch(e) {}
    }

    showToast(`Revision ${rTag} ${isActive ? 'marked done' : 'removed'}`, 'fa-circle-check', 'emerald');
};

window.toggleFocusMark = function(btn, safeKey) {
    const key = decodeURIComponent(safeKey);
    if (!userState.focusMarked) userState.focusMarked = {};
    userState.focusMarked[key] = !userState.focusMarked[key];

    const isFocus = userState.focusMarked[key];

    if (btn) {
        if (isFocus) {
            btn.classList.add('text-amber-500');
            btn.classList.remove('text-slate-300');
        } else {
            btn.classList.add('text-slate-300');
            btn.classList.remove('text-amber-500');
        }
    }

    localStorage.setItem('jee_user_state', JSON.stringify(userState));
    try { renderDashboard(); } catch(e) {}
    
    if (userProfile.isLoggedIn) {
        try { syncUserToFirebase(); } catch(e) {}
    }

    showToast(isFocus ? 'Marked as Focus Zone' : 'Removed Focus', 'fa-star', 'amber');
};

window.updateSubtopicStatus = function(selectEl, safeKey) {
    const key = decodeURIComponent(safeKey);
    const val = selectEl.value;
    if (!userState.statuses) userState.statuses = {};
    if (!userState.timestamps) userState.timestamps = {};

    userState.statuses[key] = val;
    userState.timestamps[key] = Date.now();

    localStorage.setItem('jee_user_state', JSON.stringify(userState));
    try { renderDashboard(); } catch(e) {}

    if (userProfile.isLoggedIn) {
        try { syncUserToFirebase(); } catch(e) {}
    }

    showToast(`Status updated to ${val}`, 'fa-pen', 'blue');
};

window.toggleChapterCollapse = function(safeChapName) {
    const chapName = decodeURIComponent(safeChapName);
    collapsedChapters[chapName] = !collapsedChapters[chapName];
    renderSubjectSubtopics();
};

window.expandAllChapters = function() { collapsedChapters = {}; renderSubjectSubtopics(); };
window.collapseAllChapters = function() {
    const currentSyllabus = getActiveSyllabus();
    if (currentSyllabus && currentSyllabus[currentSubjectView]) {
        currentSyllabus[currentSubjectView].forEach(c => { collapsedChapters[c.name] = true; });
    }
    renderSubjectSubtopics();
};

// PYQ Modal Logic
window.openPyqModal = function(subject, chapterName) {
    try { subject = decodeURIComponent(subject); chapterName = decodeURIComponent(chapterName); } catch(e) {}
    currentPyqSubject = subject;
    currentPyqChapter = chapterName;
    currentPyqExamType = 'mains';

    const existingData = userState.pyq && userState.pyq[chapterName];
    let mains = [], adv = [];
    if (existingData) {
        if (Array.isArray(existingData)) mains = existingData;
        else { mains = Array.isArray(existingData.mains) ? existingData.mains : []; adv = Array.isArray(existingData.adv) ? existingData.adv : []; }
    }
    tempPyqSelection = { mains: [...mains], adv: [...adv] };

    if (document.getElementById('pyqModalTitle')) document.getElementById('pyqModalTitle').textContent = chapterName;
    updatePyqModalTabUI();
    renderPyqYearsGrid();
    document.getElementById('pyqModal').classList.remove('hidden');
};

window.closePyqModal = function() { document.getElementById('pyqModal').classList.add('hidden'); };
window.switchPyqExamType = function(type) { currentPyqExamType = type; updatePyqModalTabUI(); renderPyqYearsGrid(); };

function updatePyqModalTabUI() {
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
            ? (currentPyqExamType === 'mains' ? 'bg-brand-600 text-white border-brand-700 shadow-xs font-black' : 'bg-amber-500 text-slate-900 border-amber-600 shadow-xs font-black')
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
    
    if (!userState.pyq) userState.pyq = {};
    userState.pyq[currentPyqChapter] = { 
        mains: [...(tempPyqSelection.mains || [])], 
        adv: [...(tempPyqSelection.adv || [])] 
    };
    
    localStorage.setItem('jee_user_state', JSON.stringify(userState));
    closePyqModal();
    
    try {
        renderDashboard();
        if (currentTab === 'chapters') renderChaptersTable();
        if (currentTab !== 'dashboard' && currentTab !== 'leaderboard' && currentTab !== 'chapters') {
            renderSubjectSubtopics();
        }
    } catch (err) {
        console.error("UI re-render error:", err);
    }

    showToast(`PYQ saved for ${currentPyqChapter}`, 'fa-fire', 'amber');

    if (userProfile.isLoggedIn) {
        try { syncUserToFirebase(); } catch(e) {}
    }
};

// Sync & Profile Management
window.openSyncModal = function() {
    if (document.getElementById('syncUsernameInput')) document.getElementById('syncUsernameInput').value = userProfile.username !== 'Student' ? userProfile.username : '';
    if (document.getElementById('syncPasswordInput')) document.getElementById('syncPasswordInput').value = userProfile.passcode;
    if (document.getElementById('syncYearInput')) document.getElementById('syncYearInput').value = userProfile.targetYear;
    if (document.getElementById('syncExamInput')) document.getElementById('syncExamInput').value = userProfile.examType;
    document.getElementById('syncModal')?.classList.remove('hidden');
};

window.closeSyncModal = function() { document.getElementById('syncModal')?.classList.add('hidden'); };

window.handleAccountSync = async function(e) {
    e.preventDefault();
    const un = document.getElementById('syncUsernameInput').value.trim();
    const pw = document.getElementById('syncPasswordInput').value.trim();
    const yr = document.getElementById('syncYearInput').value;
    const ex = document.getElementById('syncExamInput').value;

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
            if (existingData.userState) {
                userState = existingData.userState;
                localStorage.setItem('jee_user_state', JSON.stringify(userState));
            }
        }

        userProfile.username = un;
        userProfile.passcode = pw;
        userProfile.targetYear = yr;
        userProfile.examType = ex;
        userProfile.isLoggedIn = true;

        localStorage.setItem('jee_username', un);
        localStorage.setItem('jee_passcode', pw);
        localStorage.setItem('jee_targetYear', yr);
        localStorage.setItem('jee_examType', ex);
        localStorage.setItem('jee_isLoggedIn', 'true');

        updateExamTabsUI();
        updateProfileUI();
        updateExamCountdowns();
        syncUserToFirebase();
        listenRealtimeLeaderboard();

        // Ensure active view tab is valid for newly selected stream
        if (currentTab === 'maths' && ex === 'NEET') switchTab('physics');
        else if (currentTab === 'biology' && ex === 'JEE') switchTab('physics');
        else renderActiveTab();

        closeSyncModal();
        showToast(`Welcome back, ${un}!`, 'fa-user-check', 'emerald');
    } catch (err) {
        showToast('Sync error. Try again.', 'fa-triangle-exclamation', 'rose');
    }
};

function updateProfileUI() {
    if (userProfile.isLoggedIn && userProfile.username) {
        const tagLabel = userProfile.examType === 'BOTH' ? 'PCMB' : userProfile.examType;
        if (document.getElementById('userProfileDisplay')) document.getElementById('userProfileDisplay').textContent = `${userProfile.username} (${tagLabel})`;
        if (document.getElementById('currentAccountTag')) document.getElementById('currentAccountTag').textContent = `Profile: ${userProfile.username}`;
    }
}

function syncUserToFirebase() {
    if (!userProfile.isLoggedIn || !userProfile.username || userProfile.username === 'Student') return;
    const stats = calculateUserXP();
    const sanitizedUsername = userProfile.username.replace(/[.#$/\[\]]/g, '_');
    const userRef = ref(db, 'users/' + sanitizedUsername);

    set(userRef, {
        username: userProfile.username,
        passcode: userProfile.passcode,
        targetYear: userProfile.targetYear,
        examType: userProfile.examType,
        syllabusXP: stats.syllabusXP,
        pyqXP: stats.pyqXP,
        totalXP: stats.totalXP,
        userState: userState,
        lastUpdated: Date.now()
    }).then(() => {
        if (document.getElementById('syncStatus')) document.getElementById('syncStatus').textContent = "Synced";
    }).catch(() => {});
}

function listenRealtimeLeaderboard() {
    onValue(ref(db, 'users'), (snapshot) => {
        const data = snapshot.val();
        renderLeaderboardFromData(data);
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

    let usersList = (data && typeof data === 'object') ? Object.values(data) : [];

    if (userProfile.isLoggedIn && userProfile.username && userProfile.username !== 'Student') {
        const myStats = calculateUserXP();
        const myIndex = usersList.findIndex(u => u && u.username === userProfile.username);
        
        const myLiveData = {
            username: userProfile.username,
            targetYear: userProfile.targetYear || '2027',
            examType: userProfile.examType || 'JEE',
            syllabusXP: myStats.syllabusXP || 0,
            pyqXP: myStats.pyqXP || 0,
            totalXP: myStats.totalXP || 0
        };

        if (myIndex !== -1) {
            usersList[myIndex] = myLiveData;
        } else {
            usersList.push(myLiveData);
        }
    }

    // Filter Leaderboard by current User's Exam Stream
    const filteredUsers = usersList.filter(u => u && (u.examType || 'JEE') === userProfile.examType);
    filteredUsers.sort((a, b) => ((b && b.totalXP) || 0) - ((a && a.totalXP) || 0));

    let html = '';
    filteredUsers.forEach((u, idx) => {
        if (!u || !u.username) return;
        const rank = idx + 1;
        const isMe = u.username === userProfile.username;
        const streamTag = u.examType === 'BOTH' ? 'PCMB' : (u.examType || 'JEE');
        html += `
            <tr class="${isMe ? 'bg-amber-500/10 font-bold border-l-4 border-amber-500' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'} transition">
                <td class="px-5 py-4 text-center font-extrabold text-slate-400">#${rank}</td>
                <td class="px-5 py-4 font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    ${u.username} ${isMe ? '<span class="text-[9px] bg-amber-500 text-slate-900 px-2 py-0.5 rounded-md font-black">YOU</span>' : ''}
                </td>
                <td class="px-4 py-4 text-center font-medium text-slate-500">${streamTag} ${u.targetYear || '2027'}</td>
                <td class="px-4 py-4 text-center text-emerald-600 font-bold">+${u.syllabusXP || 0}</td>
                <td class="px-4 py-4 text-center text-amber-600 font-bold">+${u.pyqXP || 0}</td>
                <td class="px-5 py-4 text-right font-black text-slate-900 dark:text-white">${u.totalXP || 0} XP</td>
            </tr>
        `;
    });

    const currentTag = userProfile.examType === 'BOTH' ? 'PCMB' : userProfile.examType;
    tbody.innerHTML = html || `<tr><td colspan="6" class="px-5 py-8 text-center text-slate-400">No students on ${currentTag} leaderboard yet.</td></tr>`;
}

// Backup & Data Export / Import
window.exportData = function() {
    const backup = { userProfile, userState, exportDate: new Date().toISOString() };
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
            if (parsed.userState) {
                userState = parsed.userState;
                if (parsed.userProfile) userProfile = parsed.userProfile;
                localStorage.setItem('jee_user_state', JSON.stringify(userState));
                localStorage.setItem('jee_username', userProfile.username);
                localStorage.setItem('jee_examType', userProfile.examType || 'JEE');
                updateExamTabsUI();
                updateProfileUI();
                renderDashboard();
                showToast('Import successful!', 'fa-circle-check', 'emerald');
            }
        } catch (err) {
            showToast('Invalid JSON file!', 'fa-triangle-exclamation', 'rose');
        }
    };
    reader.readAsText(file);
};

window.resetAllData = function() {
    if (confirm("Reset all syllabus and PYQ progress?")) {
        userState = { statuses: {}, revisions: {}, pyq: {}, focusMarked: {}, timestamps: {} };
        localStorage.removeItem('jee_user_state');
        renderDashboard();
        closeSyncModal();
        showToast('Reset complete.', 'fa-trash', 'rose');
    }
};
