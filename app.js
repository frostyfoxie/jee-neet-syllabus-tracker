import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { 
    getAuth, 
    createUserWithEmailAndPassword, 
    signInWithEmailAndPassword, 
    signOut, 
    onAuthStateChanged 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
    getDatabase, 
    ref, 
    set, 
    get, 
    push, 
    onValue, 
    runTransaction 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

// Your exact Firebase Project Configuration
const firebaseConfig = {
  apiKey: "AIzaSyC48zkPwAz-4qIJ5p2i_7NnfKYRZF7CjmE",
  authDomain: "jee-doubt.firebaseapp.com",
  databaseURL: "https://jee-doubt-default-rtdb.firebaseio.com",
  projectId: "jee-doubt",
  storageBucket: "jee-doubt.firebasestorage.app",
  messagingSenderId: "1012623005550",
  appId: "1:1012623005550:web:6f49e0efe336b6bba2d37f",
  measurementId: "G-5FM08JHBQC"
};

// Initialize App & Services
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);

let currentUser = null;
let currentUserData = null;
window.authAction = 'login';

// ----------------------------------------------------
// AUTHENTICATION LISTENER
// ----------------------------------------------------
onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (user) {
        const userRef = ref(db, `users/${user.uid}`);
        const snapshot = await get(userRef);
        if (snapshot.exists()) {
            currentUserData = snapshot.val();
            updateUIForUser();
        }
    } else {
        currentUserData = null;
        updateUIForGuest();
    }
});

// ----------------------------------------------------
// LOGIN & REGISTRATION HANDLER
// ----------------------------------------------------
window.handleAuth = async (e) => {
    e.preventDefault();
    const username = document.getElementById('authUsername').value.trim();
    const password = document.getElementById('authPassword').value;
    
    // Map username to internal app email structure
    const internalEmail = `${username.toLowerCase().replace(/\s+/g, '')}@community.app`;

    try {
        if (window.authAction === 'signup') {
            const cred = await createUserWithEmailAndPassword(auth, internalEmail, password);
            const initialUserData = {
                username: username,
                xp: 0,
                isMasterSolver: false,
                createdAt: new Date().toISOString()
            };
            
            await set(ref(db, `users/${cred.user.uid}`), initialUserData);
            currentUserData = initialUserData;
        } else {
            await signInWithEmailAndPassword(auth, internalEmail, password);
        }
        window.closeModal('authModal');
    } catch (err) {
        alert("Authentication Error: " + err.message);
    }
};

// ----------------------------------------------------
// POST A DOUBT (-5 XP penalty)
// ----------------------------------------------------
window.handlePostDoubt = async (e) => {
    e.preventDefault();
    if (!currentUser) return alert("Please login to post a doubt!");

    const subject = document.getElementById('doubtSubject').value;
    const title = document.getElementById('doubtTitle').value;
    const body = document.getElementById('doubtBody').value;

    const doubtsRef = ref(db, 'doubts');
    const newDoubtRef = push(doubtsRef);

    await set(newDoubtRef, {
        authorId: currentUser.uid,
        authorName: currentUserData.username,
        isMasterAuthor: currentUserData.isMasterSolver || false,
        subject: subject,
        title: title,
        body: body,
        solved: false,
        createdAt: Date.now()
    });

    // Deduct 5 XP
    const xpRef = ref(db, `users/${currentUser.uid}/xp`);
    await runTransaction(xpRef, (currentXp) => (currentXp || 0) - 5);

    // Refresh UI
    const updatedSnap = await get(ref(db, `users/${currentUser.uid}`));
    currentUserData = updatedSnap.val();
    updateUIForUser();

    window.closeModal('askModal');
};

// ----------------------------------------------------
// REALTIME LISTENERS: DOUBTS FEED & LEADERBOARD
// ----------------------------------------------------
const doubtsRef = ref(db, 'doubts');
onValue(doubtsRef, (snapshot) => {
    const container = document.getElementById('doubtsFeedContainer');
    container.innerHTML = '';

    if (!snapshot.exists()) {
        container.innerHTML = `<p class="text-xs text-slate-400 text-center py-6">No doubts asked yet. Be the first student to post!</p>`;
        return;
    }

    const data = snapshot.val();
    const doubtsList = Object.keys(data).map(key => ({ id: key, ...data[key] }));
    doubtsList.sort((a, b) => b.createdAt - a.createdAt);

    doubtsList.forEach((d) => {
        const card = document.createElement('div');
        card.className = "bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-3";
        
        const badgeHTML = d.isMasterAuthor 
            ? `<span class="bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950 dark:text-amber-300 font-extrabold px-2.5 py-0.5 rounded-full text-[10px]"><i class="fa-solid fa-crown mr-1"></i>Master Solver</span>`
            : `<span class="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 font-bold px-2.5 py-0.5 rounded-full text-[10px]">Student</span>`;

        card.innerHTML = `
            <div class="flex items-center justify-between text-xs">
                <div class="flex items-center gap-2">
                    <span class="font-black text-slate-900 dark:text-white">${d.authorName}</span>
                    ${badgeHTML}
                </div>
                <span class="font-bold text-brand-600 bg-brand-50 dark:bg-blue-950 px-2.5 py-1 rounded-xl">${d.subject}</span>
            </div>
            <h3 class="text-base font-extrabold text-slate-900 dark:text-white">${d.title}</h3>
            <p class="text-xs text-slate-500 leading-relaxed">${d.body}</p>
        `;
        container.appendChild(card);
    });
});

// Live Leaderboard Listener
const usersRef = ref(db, 'users');
onValue(usersRef, (snapshot) => {
    const leaderboardList = document.getElementById('leaderboardList');
    if (!leaderboardList) return;
    leaderboardList.innerHTML = '';

    if (!snapshot.exists()) return;

    const users = [];
    snapshot.forEach((child) => {
        users.push(child.val());
    });

    users.sort((a, b) => (b.xp || 0) - (a.xp || 0));

    users.slice(0, 5).forEach((u, index) => {
        const item = document.createElement('div');
        item.className = "flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 p-3 rounded-2xl";
        item.innerHTML = `
            <div class="flex items-center gap-2.5">
                <span class="font-black ${index === 0 ? 'text-amber-500' : 'text-slate-400'}">#${index + 1}</span>
                <span class="font-bold text-slate-800 dark:text-slate-200">${u.username}</span>
            </div>
            <span class="font-extrabold text-brand-600">${u.xp || 0} XP</span>
        `;
        leaderboardList.appendChild(item);
    });
});

// ----------------------------------------------------
// UI HELPERS & THEME CONTROLS
// ----------------------------------------------------
function updateUIForUser() {
    document.getElementById('profileUsername').innerText = currentUserData.username;
    document.getElementById('profileXp').innerText = `${currentUserData.xp || 0} XP`;
    
    if (currentUserData.isMasterSolver || (currentUserData.xp || 0) >= 2000) {
        document.getElementById('profileBadge').innerText = "🌟 Master Solver";
        document.getElementById('masterPriorityBtn')?.classList.remove('hidden');
    } else {
        document.getElementById('profileBadge').innerText = "Aspirant";
    }

    document.getElementById('authContainer').innerHTML = `
        <button onclick="window.logoutUser()" class="px-4 py-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950 text-rose-600 font-bold border border-rose-200 dark:border-rose-800">
            Logout
        </button>
    `;
}

function updateUIForGuest() {
    document.getElementById('profileUsername').innerText = "Guest Student";
    document.getElementById('profileXp').innerText = "0 XP";
    document.getElementById('profileBadge').innerText = "Aspirant";
    document.getElementById('authContainer').innerHTML = `
        <button onclick="openAuthModal()" class="px-4 py-2.5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-bold transition shadow-md shadow-brand-600/20">
            <i class="fa-solid fa-right-to-bracket mr-1.5"></i> Student Login
        </button>
    `;
}

window.logoutUser = () => signOut(auth);
window.openAuthModal = () => document.getElementById('authModal').classList.remove('hidden');
window.openAskModal = () => document.getElementById('askModal').classList.remove('hidden');
window.closeModal = (id) => document.getElementById(id).classList.add('hidden');
window.toggleTheme = () => document.documentElement.classList.toggle('dark');
