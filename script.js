// ==================== FIREBASE CONFIG ====================
const firebaseConfig = {
    apiKey: "AIzaSyA62EssKAIl4VgKjXRbbtzh22zvfdF6Kmw",
    authDomain: "login-chat-app-37332.firebaseapp.com",
    databaseURL: "https://login-chat-app-37332-default-rtdb.firebaseio.com",
    projectId: "login-chat-app-37332",
    storageBucket: "login-chat-app-37332.firebasestorage.app",
    messagingSenderId: "1072085391280",
    appId: "1:1072085391280:web:262de106cca529fcd9e875"
};

// Initialize Firebase
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const auth = firebase.auth();
const db = firebase.database();

// ==================== GLOBAL STATE ====================
let currentUser = null;
let currentChatPartner = null; // { uid, name, username, status }
let localStream = null;
let remoteStream = null;
let peerConnection = null;
let currentCallId = null;
let isVideoCall = false;
let isMicMuted = false;
let isCameraOff = false;

// WebRTC Configuration
const rtcConfig = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

// DOM Elements
const views = {
    auth: document.getElementById('auth-view'),
    main: document.getElementById('main-view'),
    chat: document.getElementById('chat-view'),
    videoCall: document.getElementById('video-call-view'),
    voiceCall: document.getElementById('voice-call-view')
};

const modals = {
    profileSetup: document.getElementById('profile-setup-modal'),
    addFriend: document.getElementById('add-friend-modal'),
    profileView: document.getElementById('profile-view-modal'),
    incomingCall: document.getElementById('incoming-call-modal')
};

// Audio
const ringtone = document.getElementById('ringtone');

// ==================== AVATAR UTILS ====================
// Placeholder avatars from a free CDN or local assets logic
const AVATARS = {
    male: "https://avatar.iran.liara.run/public/boy",
    female: "https://avatar.iran.liara.run/public/girl",
    default: "https://avatar.iran.liara.run/public" // fallback
};

function getAvatarUrl(gender) {
    if (gender === 'male') return AVATARS.male;
    if (gender === 'female') return AVATARS.female;
    return AVATARS.default;
}

function renderAvatar(element, user) {
    if (!element) return;
    // Check if element is img or div
    // If we are using img tags for avatars now:
    // element.src = getAvatarUrl(user.gender);

    // But existing code uses divs with initials. Let's switch to IMG or background-image.
    // To minimize refactor, let's keep DIV but set background image.

    const url = getAvatarUrl(user.gender || 'male'); // default to male if undefined? or random?
    // Using background image for the div
    element.innerHTML = '';
    element.style.backgroundImage = `url('${url}?username=${user.username}')`; // Add username query to randomize variation if API supports, or just unique URL
    element.style.backgroundSize = 'cover';
    element.style.backgroundPosition = 'center';
    element.style.backgroundColor = '#ccc';
}

// ==================== UTILITY FUNCTIONS ====================
function showView(viewName) {
    Object.values(views).forEach(view => view.classList.add('hidden'));
    views[viewName].classList.remove('hidden');
}

function showModal(modalName) {
    modals[modalName].classList.remove('hidden');
}

function hideModal(modalName) {
    modals[modalName].classList.add('hidden');
}

function showPanel(panelId) {
    document.querySelectorAll('.content-panel').forEach(p => p.classList.add('hidden'));
    document.getElementById(panelId).classList.remove('hidden');

    document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
    if (panelId === 'home-content') document.getElementById('nav-home').classList.add('active');
    if (panelId === 'notifications-content') document.getElementById('nav-notifications').classList.add('active');
    if (panelId === 'calls-content') document.getElementById('nav-calls').classList.add('active');
}

function formatTime(timestamp) {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ==================== AUTHENTICATION & PRESENCE ====================
auth.onAuthStateChanged(user => {
    if (user) {
        currentUser = user;
        checkProfile();
        setupPresence();
    } else {
        currentUser = null;
        showView('auth');
    }
});

function setupPresence() {
    const userStatusDatabaseRef = db.ref(`/users/${currentUser.uid}/status`);
    const isOfflineForDatabase = {
        state: 'offline',
        last_changed: firebase.database.ServerValue.TIMESTAMP,
    };
    const isOnlineForDatabase = {
        state: 'online',
        last_changed: firebase.database.ServerValue.TIMESTAMP,
    };

    db.ref('.info/connected').on('value', (snapshot) => {
        if (snapshot.val() == false) {
            return;
        }
        userStatusDatabaseRef.onDisconnect().set(isOfflineForDatabase).then(() => {
            userStatusDatabaseRef.set(isOnlineForDatabase);
        });
    });
}

function checkProfile() {
    db.ref(`users/${currentUser.uid}`).once('value', snapshot => {
        if (snapshot.exists()) {
            initApp();
        } else {
            showView('main');
            showModal('profileSetup');
        }
    });
}

// Login
document.getElementById('login-form').addEventListener('submit', e => {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const pass = document.getElementById('login-password').value;
    auth.signInWithEmailAndPassword(email, pass).catch(err => {
        document.getElementById('login-error').innerText = err.message;
    });
});

// Signup
document.getElementById('signup-form').addEventListener('submit', e => {
    e.preventDefault();
    const email = document.getElementById('signup-email').value;
    const pass = document.getElementById('signup-password').value;
    auth.createUserWithEmailAndPassword(email, pass).catch(err => {
        document.getElementById('signup-error').innerText = err.message;
    });
});

// Toggle Auth Forms
document.getElementById('switch-to-signup').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('signup-form').classList.remove('hidden');
});

document.getElementById('switch-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('signup-form').classList.add('hidden');
    document.getElementById('login-form').classList.remove('hidden');
});

// Logout
document.getElementById('logout-btn').addEventListener('click', () => {
    // Set offline before signing out
    db.ref(`/users/${currentUser.uid}/status`).set({
        state: 'offline',
        last_changed: firebase.database.ServerValue.TIMESTAMP,
    }).then(() => {
        auth.signOut();
        hideModal('profileView');
        window.location.reload();
    });
});

// ==================== PROFILE MANAGEMENT ====================
document.getElementById('save-profile-btn').addEventListener('click', () => {
    const username = document.getElementById('setup-username').value.trim().toLowerCase();
    const displayName = document.getElementById('setup-displayname').value.trim();
    const gender = document.getElementById('setup-gender').value;

    if (!username || !displayName || !gender) return alert("Please fill all fields");

    db.ref(`usernames/${username}`).once('value', snapshot => {
        if (snapshot.exists()) {
            alert("Username already taken. Please choose another.");
        } else {
            const updates = {};
            updates[`users/${currentUser.uid}`] = {
                username: username,
                displayName: displayName,
                gender: gender,
                uid: currentUser.uid,
                email: currentUser.email,
                photoURL: "", // Placeholder
                status: { state: 'online', last_changed: firebase.database.ServerValue.TIMESTAMP }
            };
            updates[`usernames/${username}`] = currentUser.uid;

            db.ref().update(updates).then(() => {
                hideModal('profileSetup');
                initApp();
            });
        }
    });
});

document.getElementById('update-profile-btn').addEventListener('click', () => {
    const displayName = document.getElementById('edit-displayname').value.trim();
    const gender = document.getElementById('edit-gender').value;

    if (!displayName || !gender) return alert("Please fill all fields");

    const updates = {};
    updates[`users/${currentUser.uid}/displayName`] = displayName;
    updates[`users/${currentUser.uid}/gender`] = gender;

    db.ref().update(updates).then(() => {
        alert("Profile Updated!");
        hideModal('profileView');
    }).catch(err => alert("Error: " + err.message));
});

// Auto-update avatar on gender change in modal
document.getElementById('edit-gender').addEventListener('change', (e) => {
    const newGender = e.target.value;
    const username = document.getElementById('edit-username').value.replace('@', '').trim();

    const avatarImg = document.getElementById('profile-view-avatar');
    const avatarPlaceholder = document.getElementById('profile-view-avatar-placeholder');

    if (newGender && username) {
        avatarImg.src = `${getAvatarUrl(newGender)}?username=${username}`;
        avatarImg.style.display = 'block';
        avatarPlaceholder.style.display = 'none';
    }
});

document.getElementById('menu-btn').addEventListener('click', () => {
    db.ref(`users/${currentUser.uid}`).once('value', snapshot => {
        const data = snapshot.val();

        // Populate fields
        document.getElementById('edit-displayname').value = data.displayName;
        document.getElementById('edit-username').value = "@" + data.username;
        document.getElementById('edit-gender').value = data.gender || 'male';

        // Avatar Preview
        const avatarImg = document.getElementById('profile-view-avatar');
        const avatarPlaceholder = document.getElementById('profile-view-avatar-placeholder');

        if (data.gender) {
            avatarImg.src = `${getAvatarUrl(data.gender)}?username=${data.username}`;
            avatarImg.style.display = 'block';
            avatarPlaceholder.style.display = 'none';
        } else {
            avatarImg.style.display = 'none';
            avatarPlaceholder.style.display = 'flex';
            avatarPlaceholder.innerText = data.displayName[0];
        }

        showModal('profileView');
    });
});

document.getElementById('close-profile-modal').addEventListener('click', () => hideModal('profileView'));

// ==================== MAIN APP LOGIC ====================
function initApp() {
    showView('main');
    loadChats();
    loadRequests();
    listenForIncomingCalls();
    listenForCallAnswers();
}

function listenForCallAnswers() {
    db.ref(`calls/${currentUser.uid}/answer`).on('value', snapshot => {
        if (snapshot.exists() && peerConnection && peerConnection.signalingState !== 'stable') {
            const answer = snapshot.val();
            peerConnection.setRemoteDescription(new RTCSessionDescription(answer));

            db.ref(`iceCandidates/${currentCallId}/callee`).on('child_added', snap => {
                const candidate = new RTCIceCandidate(snap.val());
                peerConnection.addIceCandidate(candidate);
            });
        }
    });
}

// Navigation
document.getElementById('nav-home').addEventListener('click', () => showPanel('home-content'));
document.getElementById('nav-notifications').addEventListener('click', () => showPanel('notifications-content'));
document.getElementById('nav-calls').addEventListener('click', () => showPanel('calls-content'));

// ==================== FRIEND SYSTEM ====================
document.getElementById('add-friend-btn').addEventListener('click', () => {
    document.getElementById('friend-username').value = '';
    showModal('addFriend');
});
document.getElementById('cancel-add-friend').addEventListener('click', () => hideModal('addFriend'));

document.getElementById('confirm-add-friend').addEventListener('click', () => {
    const targetUsername = document.getElementById('friend-username').value.trim().toLowerCase();
    if (!targetUsername) return;

    db.ref(`usernames/${targetUsername}`).once('value', snapshot => {
        if (snapshot.exists()) {
            const targetUid = snapshot.val();
            if (targetUid === currentUser.uid) return alert("You cannot add yourself.");

            db.ref(`requests/${targetUid}/${currentUser.uid}`).set({
                from: currentUser.uid,
                timestamp: Date.now()
            }).then(() => {
                alert("Friend request sent!");
                hideModal('addFriend');
            });
        } else {
            alert("User not found.");
        }
    });
});

function loadRequests() {
    db.ref(`requests/${currentUser.uid}`).on('value', snapshot => {
        const container = document.getElementById('notifications-content');
        container.innerHTML = '';
        const count = snapshot.numChildren();
        document.querySelector('#nav-notifications .badge').innerText = count;
        document.querySelector('#nav-notifications .badge').classList.toggle('hidden', count === 0);

        if (count === 0) {
            container.innerHTML = '<div class="empty-state">No new updates</div>';
            return;
        }

        snapshot.forEach(child => {
            const fromUid = child.key;
            db.ref(`users/${fromUid}`).once('value', userSnap => {
                const user = userSnap.val();
                const div = document.createElement('div');
                div.className = 'list-item';
                div.innerHTML = `
                    <div class="avatar" style="background-image: url('${getAvatarUrl(user.gender)}?username=${user.username}'); background-size: cover;"></div>
                    <div class="item-details">
                        <div class="item-title">${user.displayName}</div>
                        <div class="item-subtitle">@${user.username} sent a friend request</div>
                    </div>
                    <div>
                        <button class="primary-btn" style="width:auto; padding: 6px 12px; margin-right:5px; font-size: 0.8rem;" onclick="acceptRequest('${fromUid}')">Accept</button>
                        <button class="danger-btn" style="width:auto; padding: 5px 10px; font-size: 0.8rem;" onclick="rejectRequest('${fromUid}')">Reject</button>
                    </div>
                `;
                container.appendChild(div);
            });
        });
    });
}

window.acceptRequest = function (fromUid) {
    const updates = {};
    updates[`friends/${currentUser.uid}/${fromUid}`] = true;
    updates[`friends/${fromUid}/${currentUser.uid}`] = true;
    updates[`requests/${currentUser.uid}/${fromUid}`] = null;
    db.ref().update(updates);
};

window.rejectRequest = function (fromUid) {
    db.ref(`requests/${currentUser.uid}/${fromUid}`).remove();
};

function loadChats() {
    db.ref(`friends/${currentUser.uid}`).on('value', snapshot => {
        const container = document.getElementById('home-content');
        container.innerHTML = '';

        if (!snapshot.exists()) {
            container.innerHTML = '<div class="empty-state">Tap + to start a new chat</div>';
            return;
        }

        snapshot.forEach(child => {
            const friendUid = child.key;
            db.ref(`users/${friendUid}`).on('value', userSnap => {
                const user = userSnap.val();
                let div = document.getElementById(`chat-list-item-${friendUid}`);
                if (!div) {
                    div = document.createElement('div');
                    div.id = `chat-list-item-${friendUid}`;
                    div.className = 'list-item';
                    div.onclick = () => openChat(user);
                    container.appendChild(div);
                }

                // Initial Structure
                div.innerHTML = `
                    <div class="avatar" style="background-image: url('${getAvatarUrl(user.gender)}?username=${user.username}'); background-size: cover;"></div>
                    <div class="item-details" style="width: 100%;">
                        <div class="item-list-row">
                             <div style="display: flex; align-items: center; gap: 8px;">
                                <div class="item-title">${user.displayName}</div>
                                <div class="unread-badge hidden" id="badge-${friendUid}">0</div>
                             </div>
                             <span class="item-meta" id="last-msg-time-${friendUid}"></span>
                        </div>
                        <div class="item-list-row">
                             <div class="item-subtitle" id="last-msg-${friendUid}">Tap to chat</div>
                        </div>
                    </div>
                `;

                // Fetch messages for Last Message & Unread Count
                const chatId = [currentUser.uid, friendUid].sort().join('_');

                // Limit to last 50 to avoid heavy load, assuming unread are recent
                db.ref(`messages/${chatId}`).limitToLast(50).on('value', msgSnap => {
                    let unreadCount = 0;
                    let lastMsg = null;

                    msgSnap.forEach(child => {
                        const msg = child.val();
                        lastMsg = msg;

                        // Mark as delivered if I am receiver and status is sent
                        if (msg.sender !== currentUser.uid && msg.status === 'sent') {
                            db.ref(`messages/${chatId}/${child.key}`).update({ status: 'delivered' });
                        }

                        if (msg.sender !== currentUser.uid && msg.status !== 'seen') {
                            unreadCount++;
                        }
                    });

                    // Update UI
                    if (lastMsg) {
                        const subtitle = document.getElementById(`last-msg-${friendUid}`);
                        const timeMeta = document.getElementById(`last-msg-time-${friendUid}`);
                        if (subtitle) subtitle.innerText = lastMsg.text;
                        if (timeMeta) timeMeta.innerText = formatTime(lastMsg.timestamp);
                    }

                    const badge = document.getElementById(`badge-${friendUid}`);
                    if (badge) {
                        badge.innerText = unreadCount;
                        if (unreadCount > 0) {
                            badge.classList.remove('hidden');
                        } else {
                            badge.classList.add('hidden');
                        }
                    }
                });
            });
        });
    });
}

// ==================== MESSAGING ====================
let messagesListener = null;

function openChat(user) {
    currentChatPartner = user;
    if (messagesListener) {
        messagesListener.off(); // Detach previous listener if any
    }

    showView('chat');
    document.getElementById('chat-name').innerText = user.displayName;
    // document.getElementById('chat-avatar').innerText = user.displayName[0];
    const avatar = document.getElementById('chat-avatar');
    avatar.innerText = '';
    avatar.style.backgroundImage = `url('${getAvatarUrl(user.gender)}?username=${user.username}')`;
    avatar.style.backgroundSize = 'cover';
    avatar.style.backgroundPosition = 'center';

    // Listen to partner's presence
    db.ref(`users/${user.uid}/status`).on('value', snap => {
        const statusData = snap.val();
        const statusEl = document.getElementById('chat-status');
        if (statusData && statusData.state === 'online') {
            statusEl.innerText = 'Online';
        } else if (statusData && statusData.last_changed) {
            statusEl.innerText = 'Last seen ' + new Date(statusData.last_changed).toLocaleString();
        } else {
            statusEl.innerText = '';
        }
    });

    loadMessages();
}

document.getElementById('chat-back-btn').addEventListener('click', () => {
    currentChatPartner = null;
    showView('main');
    // Stop listening to status?
});

function getChatId() {
    return [currentUser.uid, currentChatPartner.uid].sort().join('_');
}

function loadMessages() {
    const chatId = getChatId();
    const container = document.getElementById('chat-messages');
    container.innerHTML = '';

    const messagesRef = db.ref(`messages/${chatId}`);

    messagesRef.limitToLast(50).on('child_added', snapshot => {
        const msg = snapshot.val();
        const msgKey = snapshot.key;
        renderMessage(msg, msgKey, container);

        // If I am the receiver and message is not seen, mark as seen
        if (msg.sender !== currentUser.uid && msg.status !== 'seen') {
            db.ref(`messages/${chatId}/${msgKey}`).update({ status: 'seen' });
        }
    });

    // Listen for status updates (delivered/seen)
    messagesRef.limitToLast(50).on('child_changed', snapshot => {
        const msg = snapshot.val();
        const msgKey = snapshot.key;
        updateMessageStatus(msgKey, msg.status);
    });
}

// SVG Icons for Ticks
const TICKS = {
    sent: `<svg viewBox="0 0 16 15" width="16" height="15"><path fill="currentColor" d="M15.01 3.316l-.478-.372a.365.365 0 0 0-.51.063L4.566 14.879l-.208.261-2.909-3.743a.365.365 0 0 0-.063-.51l.478-.372a.363.363 0 0 0 .51-.063l2.25 2.895L13.9 2.866a.363.363 0 0 0 .063-.51l.192.203.855.757z"></path></svg>`,
    delivered: `<svg viewBox="0 0 16 15" width="16" height="15"><path fill="currentColor" d="M15.01 3.316l-.478-.372a.365.365 0 0 0-.51.063L4.566 14.879l-.208.261-2.909-3.743a.365.365 0 0 0-.063-.51l.478-.372a.363.363 0 0 0 .51-.063l2.25 2.895L13.9 2.866a.363.363 0 0 0 .063-.51l.192.203.855.757z"></path><path fill="currentColor" d="M11.33 3.32l-.478-.372a.365.365 0 0 0-.51.063L4.566 10.19 1.95 6.82a.365.365 0 0 0-.063-.51l.478-.372a.363.363 0 0 0 .51-.063l2.25 2.895 5.542-7.11a.363.363 0 0 0 .063-.51l.192.203.408.43z"></path></svg>`,
    seen: `<svg viewBox="0 0 24 15" width="24" height="15">
             <path fill="currentColor" d="M15.01 3.316l-.478-.372a.365.365 0 0 0-.51.063L4.566 14.879l-.208.261-2.909-3.743a.365.365 0 0 0-.063-.51l.478-.372a.363.363 0 0 0 .51-.063l2.25 2.895L13.9 2.866a.363.363 0 0 0 .063-.51l.192.203.855.757z"></path>
             <path fill="currentColor" d="M11.33 3.32l-.478-.372a.365.365 0 0 0-.51.063L4.566 10.19 1.95 6.82a.365.365 0 0 0-.063-.51l.478-.372a.363.363 0 0 0 .51-.063l2.25 2.895 5.542-7.11a.363.363 0 0 0 .063-.51l.192.203.408.43z"></path>
             <path fill="currentColor" d="M19.33 3.32l-.478-.372a.365.365 0 0 0-.51.063L12.566 10.19 9.95 6.82a.365.365 0 0 0-.063-.51l.478-.372a.363.363 0 0 0 .51-.063l2.25 2.895 5.542-7.11a.363.363 0 0 0 .063-.51l.192.203.408.43z"></path>
           </svg>` // 3 Ticks for Seen
};

function getTickHtml(status) {
    if (status === 'sent') return `<span class="msg-tick tick-sent" style="color: #444;">${TICKS.sent}</span>`;
    if (status === 'delivered') return `<span class="msg-tick tick-delivered" style="color: #444;">${TICKS.delivered}</span>`;
    if (status === 'seen') return `<span class="msg-tick tick-seen" style="color: #444;">${TICKS.seen}</span>`; // Black/Dark Grey as per request ("black colour k 2 tick" -> assuming seen is also distinct or same)
    // Wait, use asked for "3 tich aayen" for seen. I am using TICKS.seen which has 3 paths.
    return '';
}

function renderMessage(msg, key, container) {
    const div = document.createElement('div');
    div.className = `message-bubble ${msg.sender === currentUser.uid ? 'message-sent' : 'message-received'}`;
    div.id = `msg-${key}`;

    let metaHtml = `<div class="msg-meta">
                        <span>${formatTime(msg.timestamp)}</span>`;

    if (msg.sender === currentUser.uid) {
        metaHtml += `<span class="status-icon">${getTickHtml(msg.status)}</span>`;
    }
    metaHtml += `</div>`;

    div.innerHTML = `${msg.text} ${metaHtml}`;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

function updateMessageStatus(key, status) {
    const msgEl = document.getElementById(`msg-${key}`);
    if (msgEl) {
        const iconContainer = msgEl.querySelector('.status-icon');
        if (iconContainer) {
            iconContainer.innerHTML = getTickHtml(status);
        }
    }
}

document.getElementById('chat-send-btn').addEventListener('click', sendMessage);
document.getElementById('chat-input').addEventListener('keypress', e => {
    if (e.key === 'Enter') sendMessage();
});

// Update send button color on type
document.getElementById('chat-input').addEventListener('input', (e) => {
    const btn = document.getElementById('chat-send-btn');
    if (e.target.value.trim().length > 0) {
        btn.classList.add('has-text');
    } else {
        btn.classList.remove('has-text');
    }
});

function sendMessage() {
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if (!text || !currentChatPartner) return;

    const chatId = getChatId();
    db.ref(`messages/${chatId}`).push({
        sender: currentUser.uid,
        text: text,
        timestamp: Date.now(),
        status: 'sent' // sent, delivered, seen
    });
    input.value = '';
    document.getElementById('chat-send-btn').classList.remove('has-text');
}

// ==================== CALL TIMER LOGIC ====================
let callTimer = null;
let callStartTime = 0;

function startTimer() {
    stopTimer(); // Reset if exists
    callStartTime = Date.now();

    document.getElementById('video-timer').classList.remove('hidden');
    document.getElementById('voice-timer').classList.remove('hidden');

    callTimer = setInterval(() => {
        const delta = Math.floor((Date.now() - callStartTime) / 1000);
        const mins = Math.floor(delta / 60).toString().padStart(2, '0');
        const secs = (delta % 60).toString().padStart(2, '0');
        const timeString = `${mins}:${secs}`;

        document.getElementById('video-time-display').innerText = timeString;
        document.getElementById('voice-time-display').innerText = timeString;
    }, 1000);
}

function stopTimer() {
    if (callTimer) {
        clearInterval(callTimer);
        callTimer = null;
    }
    const timerDisplay = "00:00";
    if (document.getElementById('video-time-display')) document.getElementById('video-time-display').innerText = timerDisplay;
    if (document.getElementById('voice-time-display')) document.getElementById('voice-time-display').innerText = timerDisplay;

    if (document.getElementById('video-timer')) document.getElementById('video-timer').classList.add('hidden');
    if (document.getElementById('voice-timer')) document.getElementById('voice-timer').classList.add('hidden');
}

// ==================== WEBRTC CALLING ====================
// Logic: 
// - Call Offer: `calls/{calleeUid}`
// - Call Answer: `calls/{callerUid}/answer` (Caller listens here)
// - ICE Candidates: `iceCandidates/{callId}/{caller|callee}`

document.getElementById('voice-call-btn').addEventListener('click', () => startCall(false));
document.getElementById('video-call-btn').addEventListener('click', () => startCall(true));
document.getElementById('end-video-call-btn').addEventListener('click', () => endCall(true));
document.getElementById('end-voice-call-btn').addEventListener('click', () => endCall(true));
document.getElementById('reject-call-btn').addEventListener('click', rejectCall);
document.getElementById('accept-call-btn').addEventListener('click', acceptCall);

// Call Controls
document.getElementById('toggle-camera-btn').addEventListener('click', toggleCamera);
document.getElementById('toggle-mic-btn').addEventListener('click', toggleMic);
document.getElementById('toggle-mic-voice-btn').addEventListener('click', toggleMic);

const audioConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true
};

const videoConstraints = {
    width: { ideal: 640 },
    height: { ideal: 480 },
    frameRate: { ideal: 20, max: 30 }
};

function toggleMic() {
    if (localStream) {
        const audioTrack = localStream.getAudioTracks()[0];
        if (audioTrack) {
            audioTrack.enabled = !audioTrack.enabled;
            isMicMuted = !audioTrack.enabled;
            // Update UI buttons
            document.querySelectorAll('#toggle-mic-btn, #toggle-mic-voice-btn').forEach(btn => {
                btn.classList.toggle('active', !isMicMuted);
                btn.style.backgroundColor = isMicMuted ? '#ea0038' : ''; // Red if muted
                btn.style.color = isMicMuted ? '#fff' : '';
                // Optional: Change icon or slash through it
            });
        }
    }
}

function toggleCamera() {
    if (localStream && isVideoCall) {
        const videoTrack = localStream.getVideoTracks()[0];
        if (videoTrack) {
            videoTrack.enabled = !videoTrack.enabled;
            isCameraOff = !videoTrack.enabled;
            const btn = document.getElementById('toggle-camera-btn');
            btn.classList.toggle('active', !isCameraOff);
            btn.style.backgroundColor = isCameraOff ? '#ea0038' : '';
            btn.style.color = isCameraOff ? '#fff' : '';
        }
    }
}

async function startCall(video) {
    isVideoCall = video;
    const callId = getChatId();
    currentCallId = callId;

    try {
        const constraints = {
            video: video ? videoConstraints : false,
            audio: audioConstraints
        };
        localStream = await navigator.mediaDevices.getUserMedia(constraints);

        if (video) {

            document.getElementById('video-call-view').classList.remove('hidden');
            document.getElementById('local-video').srcObject = localStream;
            // document.getElementById('video-caller-name').innerText = currentChatPartner.displayName; // UI changed
        } else {
            document.getElementById('voice-call-view').classList.remove('hidden');
            document.getElementById('voice-caller-name').innerText = currentChatPartner.displayName;
            document.getElementById('voice-caller-avatar').innerText = currentChatPartner.displayName[0];
            document.getElementById('voice-call-status').innerText = "Calling...";
        }

        peerConnection = new RTCPeerConnection(rtcConfig);

        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });

        peerConnection.ontrack = event => {
            const stream = event.streams[0];
            if (video) {
                document.getElementById('remote-video').srcObject = stream;
            } else {
                document.getElementById('remote-audio').srcObject = stream;
            }
        };

        peerConnection.onicecandidate = event => {
            if (event.candidate) {
                db.ref(`iceCandidates/${callId}/caller`).push(event.candidate.toJSON());
            }
        };

        // Handle connection state changes for UI feedback
        peerConnection.onconnectionstatechange = () => {
            if (peerConnection.connectionState === 'connected') {
                if (!video) document.getElementById('voice-call-status').innerText = "Connected";
                startTimer();
            }
        };

        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);

        db.ref(`calls/${currentChatPartner.uid}`).set({
            caller: currentUser.uid,
            callerName: currentUser.displayName,
            type: video ? 'video' : 'voice',
            offer: {
                type: offer.type,
                sdp: offer.sdp
            },
            callId: callId
        });

    } catch (err) {
        console.error("Error starting call:", err);
        alert("Could not start call. Make sure you have allowed camera/microphone access.");
    }
}

function listenForIncomingCalls() {
    db.ref(`calls/${currentUser.uid}`).on('value', snapshot => {
        const data = snapshot.val();
        if (data) {
            document.getElementById('incoming-caller-name').innerText = data.callerName;
            document.getElementById('incoming-call-type').innerText = data.type === 'video' ? 'Video Call' : 'Voice Call';
            showModal('incomingCall');
            ringtone.play().catch(e => console.log("Audio play failed:", e));

            window.pendingCallData = data;
        } else {
            hideModal('incomingCall');
            ringtone.pause();
            ringtone.currentTime = 0;
            // Also close active call windows if remote ended it
            endCall(false);
        }
    });
}

async function acceptCall() {
    hideModal('incomingCall');
    ringtone.pause();

    const data = window.pendingCallData;
    currentCallId = data.callId;
    currentChatPartner = { uid: data.caller, displayName: data.callerName };
    isVideoCall = data.type === 'video';

    try {
        const constraints = {
            video: isVideoCall ? videoConstraints : false,
            audio: audioConstraints
        };
        localStream = await navigator.mediaDevices.getUserMedia(constraints);

        if (isVideoCall) {
            document.getElementById('video-call-view').classList.remove('hidden');
            document.getElementById('local-video').srcObject = localStream;
            document.getElementById('video-caller-name').innerText = data.callerName;
        } else {
            document.getElementById('voice-call-view').classList.remove('hidden');
            document.getElementById('voice-caller-name').innerText = data.callerName;
            document.getElementById('voice-caller-avatar').innerText = data.callerName[0];
            document.getElementById('voice-call-status').innerText = "Connected";
        }

        peerConnection = new RTCPeerConnection(rtcConfig);

        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });

        // Connection state for Callee
        peerConnection.onconnectionstatechange = () => {
            if (peerConnection.connectionState === 'connected') {
                if (!isVideoCall) document.getElementById('voice-call-status').innerText = "Connected";
                startTimer();
            }
        };

        peerConnection.ontrack = event => {
            const stream = event.streams[0];
            if (isVideoCall) {
                document.getElementById('remote-video').srcObject = stream;
            } else {
                document.getElementById('remote-audio').srcObject = stream;
            }
        };

        peerConnection.onicecandidate = event => {
            if (event.candidate) {
                db.ref(`iceCandidates/${currentCallId}/callee`).push(event.candidate.toJSON());
            }
        };

        await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);

        db.ref(`calls/${data.caller}/answer`).set({
            type: answer.type,
            sdp: answer.sdp
        });

        db.ref(`iceCandidates/${currentCallId}/caller`).on('child_added', snapshot => {
            const candidate = new RTCIceCandidate(snapshot.val());
            peerConnection.addIceCandidate(candidate);
        });

    } catch (err) {
        console.error("Error accepting call:", err);
    }
}

function rejectCall() {
    const data = window.pendingCallData;
    db.ref(`calls/${currentUser.uid}`).remove();
    hideModal('incomingCall');
    ringtone.pause();
}

function endCall(notifyDb = true) {
    stopTimer(); // Stop and reset timer

    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
        localStream = null;
    }

    document.getElementById('video-call-view').classList.add('hidden');
    document.getElementById('voice-call-view').classList.add('hidden');

    // Reset controls
    isMicMuted = false;
    isCameraOff = false;
    document.querySelectorAll('.call-btn.active').forEach(btn => {
        btn.classList.add('active'); // Reset to active state (white)
        btn.style.backgroundColor = '';
        btn.style.color = '';
    });

    if (notifyDb && currentChatPartner) {
        db.ref(`calls/${currentChatPartner.uid}`).remove();
        db.ref(`calls/${currentUser.uid}`).remove();
    }
}
