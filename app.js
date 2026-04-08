(function(){
  'use strict';

  function getEl(id){
    return document.getElementById(id);
  }

  function setHidden(el, hidden){
    if (!el) return;
    el.hidden = Boolean(hidden);
  }

  function showError(el, msg){
    if (!el) return;
    el.textContent = msg || 'An error occurred';
    el.hidden = false;
  }

  function clearError(el){
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  }

  function normalizeTitle(s){
    return String(s || '').trim();
  }

  function normalizeEmail(s){
    return String(s || '').trim().toLowerCase();
  }

  function isValidEmail(email){
    // Reasonable check; Firebase also validates.
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function normalizePhone(raw){
    var s = String(raw || '').trim();
    if (!s) return '';
    s = s.replace(/[^\d+]/g, '');

    // If user enters 10 digits, assume India (+91)
    if (/^\d{10}$/.test(s)) return '+91' + s;

    // Basic E.164: + followed by 10-15 digits
    if (/^\+\d{10,15}$/.test(s)) return s;

    return '';
  }

  function passwordStrength(pw){
    var s = String(pw || '');
    var reasons = [];

    var len = s.length;
    var hasLower = /[a-z]/.test(s);
    var hasUpper = /[A-Z]/.test(s);
    var hasDigit = /\d/.test(s);
    var hasSpecial = /[^A-Za-z0-9]/.test(s);

    if (len < 8) reasons.push('Use at least 8 characters.');
    if (!hasLower) reasons.push('Add a lowercase letter (a-z).');
    if (!hasUpper) reasons.push('Add an uppercase letter (A-Z).');
    if (!hasDigit) reasons.push('Add a number (0-9).');
    if (!hasSpecial) reasons.push('Add a special character (example: ! @ #).');

    var score = 0;
    if (len >= 8) score += 1;
    if (len >= 12) score += 1;
    if (hasLower) score += 1;
    if (hasUpper) score += 1;
    if (hasDigit) score += 1;
    if (hasSpecial) score += 1;

    var label = 'Weak';
    if (score >= 5) label = 'Strong';
    else if (score >= 3) label = 'Medium';

    // Strength percent: 0..100
    var percent = Math.min(100, Math.round((score / 6) * 100));

    return { score: score, label: label, percent: percent, reasons: reasons };
  }

  function pad2(n){
    return String(n).padStart(2, '0');
  }

  function toInputValue(ms){
    var d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ''+':' + pad2(d.getMinutes());
  }

  function fromInputValue(value){
    if (!value) return NaN;
    return new Date(value).getTime();
  }

  function formatDue(ms){
    var d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { year:'numeric', month:'short', day:'2-digit', hour:'2-digit', minute:'2-digit' });
  }

  var ui = {
    globalError: getEl('global-error'),
    authError: getEl('auth-error'),

    authView: getEl('auth-view'),
    signInView: getEl('sign-in-view'),
    signUpView: getEl('sign-up-view'),
    todoView: getEl('todo-view'),

    signOutBtn: getEl('sign-out-btn'),

    goToSignUp: getEl('go-to-sign-up'),
    goToSignIn: getEl('go-to-sign-in'),
    toggleSignInPassword: getEl('toggle-sign-in-password'),
    toggleSignUpPassword: getEl('toggle-sign-up-password'),

    signInEmail: getEl('sign-in-email'),
    signInPassword: getEl('sign-in-password'),
    signInBtn: getEl('sign-in-btn'),

    signUpUsername: getEl('sign-up-username'),
    signUpEmail: getEl('sign-up-email'),
    signUpPassword: getEl('sign-up-password'),
    signUpPhone: getEl('sign-up-phone'),
    signUpBtn: getEl('sign-up-btn'),

    pwStrengthBar: getEl('pw-strength-bar'),
    pwStrengthLabel: getEl('pw-strength-label'),
    pwStrengthReasons: getEl('pw-strength-reasons'),

    welcome: getEl('welcome'),

    newTitle: getEl('new-todo-title'),
    newDue: getEl('new-todo-due'),
    addBtn: getEl('add-btn'),

    list: getEl('todo-list'),
    emptyState: getEl('empty-state'),

    itemsCount: getEl('items-count'),
    activeCount: getEl('active-count'),

    filterButtons: Array.prototype.slice.call(document.querySelectorAll('.filter[data-filter]')),
    clearCompleted: getEl('clear-completed'),
  };

  var firebaseConfig = window.firebaseConfig;
  if (!firebaseConfig || !firebaseConfig.apiKey) {
    showError(ui.globalError, 'Missing firebase-config.js. Paste your Firebase config first.');
    setHidden(ui.authView, false);
    setHidden(ui.todoView, true);
    return;
  }

  if (typeof firebase === 'undefined') {
    showError(ui.globalError, 'Firebase SDK did not load (check CDN scripts).');
    return;
  }

  firebase.initializeApp(firebaseConfig);
  var auth = firebase.auth();
  var db = firebase.firestore();

  var currentUser = null;
  var todos = [];
  var filter = 'all';
  var unsubscribeTodos = null;

  var editingId = null;
  var editingDraft = { title: '', dueAt: NaN };
  var currentProfile = null;
  var pendingPostSignupSignOut = false;
  var postSignupMessage = '';
  var reminderTimer = null;
  var remindedTodoIds = new Set();

  function showSignIn(){
    setHidden(ui.signInView, false);
    setHidden(ui.signUpView, true);
  }

  function showSignUp(){
    setHidden(ui.signInView, true);
    setHidden(ui.signUpView, false);
    updatePasswordStrengthUi(ui.signUpPassword.value);
  }

  function reminderStorageKey(){
    if (!currentUser) return '';
    return 'todo_reminded_' + currentUser.uid;
  }

  function loadReminderState(){
    remindedTodoIds = new Set();
    var key = reminderStorageKey();
    if (!key) return;
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i]) remindedTodoIds.add(String(arr[i]));
      }
    } catch (_) {}
  }

  function saveReminderState(){
    var key = reminderStorageKey();
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify(Array.from(remindedTodoIds)));
    } catch (_) {}
  }

  function markReminded(todoId){
    if (!todoId) return;
    remindedTodoIds.add(String(todoId));
    saveReminderState();
  }

  function unmarkReminded(todoId){
    if (!todoId) return;
    remindedTodoIds.delete(String(todoId));
    saveReminderState();
  }

  function notifyReminder(todo){
    var message = 'Reminder: "' + (todo.title || 'Todo') + '" is due at ' + formatDue(todo.dueAt) + '.';
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification('Todo reminder (10 min)', { body: message });
        return;
      } catch (_) {}
    }
    // Free fallback when browser notifications are blocked/unsupported.
    alert(message);
  }

  function checkDueSoonReminders(){
    if (!currentUser || !Array.isArray(todos) || todos.length === 0) return;
    var now = Date.now();
    for (var i = 0; i < todos.length; i++) {
      var t = todos[i];
      if (!t || t.completed) continue;
      if (!Number.isFinite(t.dueAt)) continue;
      if (remindedTodoIds.has(String(t.id))) continue;
      var msLeft = t.dueAt - now;
      // Trigger once when task enters the "within 10 minutes" window.
      if (msLeft > 0 && msLeft <= 10 * 60 * 1000) {
        notifyReminder(t);
        markReminded(t.id);
      }
    }
  }

  function startReminderLoop(){
    stopReminderLoop();
    checkDueSoonReminders();
    reminderTimer = setInterval(checkDueSoonReminders, 30000);
  }

  function stopReminderLoop(){
    if (!reminderTimer) return;
    clearInterval(reminderTimer);
    reminderTimer = null;
  }

  function setPasswordVisibility(input, makeVisible){
    if (!input) return;
    input.type = makeVisible ? 'text' : 'password';
  }

  function updatePasswordStrengthUi(pw){
    var s = passwordStrength(pw);
    if (ui.pwStrengthBar) ui.pwStrengthBar.style.width = s.percent + '%';
    if (ui.pwStrengthLabel) ui.pwStrengthLabel.textContent = 'Strength: ' + s.label;
    if (ui.pwStrengthReasons) {
      ui.pwStrengthReasons.innerHTML = '';
      for (var i = 0; i < s.reasons.length; i++) {
        var li = document.createElement('li');
        li.textContent = s.reasons[i];
        ui.pwStrengthReasons.appendChild(li);
      }
    }
    return s;
  }

  function visibleTodos(){
    if (filter === 'active') return todos.filter(function(t){ return !t.completed; });
    if (filter === 'completed') return todos.filter(function(t){ return t.completed; });
    return todos;
  }

  function updateStats(){
    var total = todos.length;
    var active = todos.reduce(function(acc, t){ return acc + (t.completed ? 0 : 1); }, 0);
    ui.itemsCount.textContent = total + ' item' + (total === 1 ? '' : 's');
    ui.activeCount.textContent = active + ' active';
  }

  function todoDocRef(id){
    return db.collection('users').doc(currentUser.uid).collection('todos').doc(id);
  }

  function setFilter(next){
    filter = next;
    ui.filterButtons.forEach(function(b){
      b.classList.toggle('is-active', b.dataset.filter === next);
    });
    render();
  }

  function startEdit(todo){
    editingId = todo.id;
    editingDraft = { title: todo.title || '', dueAt: typeof todo.dueAt === 'number' ? todo.dueAt : NaN };
    render();
  }

  function cancelEdit(){
    editingId = null;
    editingDraft = { title: '', dueAt: NaN };
    render();
  }

  async function addTodo(){
    clearError(ui.globalError);
    if (!currentUser) return;

    var title = normalizeTitle(ui.newTitle.value);
    var dueAt = fromInputValue(ui.newDue.value);

    if (!title) return showError(ui.globalError, 'Please enter what needs to be done.');
    if (!Number.isFinite(dueAt)) return showError(ui.globalError, 'Please choose a due date/time.');

    await db.collection('users').doc(currentUser.uid).collection('todos').add({
      title: title,
      dueAt: dueAt,
      completed: false,
      createdAt: Date.now(),
    });

    ui.newTitle.value = '';
    ui.newDue.value = '';
  }

  async function updateTodo(id, patch){
    await todoDocRef(id).update(patch);
  }

  async function toggleTodo(id, completed){
    await updateTodo(id, { completed: completed });
  }

  async function deleteTodo(id){
    await todoDocRef(id).delete();
  }

  async function commitEdit(){
    clearError(ui.globalError);
    if (!editingId) return;

    var title = normalizeTitle(editingDraft.title);
    var dueAt = editingDraft.dueAt;

    if (!title) {
      await deleteTodo(editingId);
      cancelEdit();
      return;
    }

    if (!Number.isFinite(dueAt)) {
      showError(ui.globalError, 'Please choose a valid due date/time.');
      return;
    }

    await updateTodo(editingId, { title: title, dueAt: dueAt });
    unmarkReminded(editingId);
    cancelEdit();
  }

  async function clearCompleted(){
    clearError(ui.globalError);
    if (!currentUser) return;

    var completed = todos.filter(function(t){ return t.completed; });
    if (completed.length === 0) return;

    await Promise.all(completed.map(function(t){ return deleteTodo(t.id); }));
  }

  async function loadProfile(){
    if (!currentUser) return null;
    var ref = db.collection('profiles').doc(currentUser.uid);
    var snap = await ref.get();
    if (!snap.exists) return null;
    return snap.data() || null;
  }

  async function ensureProfileBasics(){
    if (!currentUser) return;
    var ref = db.collection('profiles').doc(currentUser.uid);
    var snap = await ref.get();
    if (snap.exists) return;
    await ref.set({ email: currentUser.email || '' }, { merge: true });
  }

  function render(){
    clearError(ui.globalError);

    var visible = visibleTodos();
    ui.list.innerHTML = '';

    for (var i = 0; i < visible.length; i++) {
      var t = visible[i];

      var li = document.createElement('li');
      li.className = 'todo' + (t.completed ? ' completed' : '');
      li.dataset.id = t.id;

      var checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'toggle';
      checkbox.checked = Boolean(t.completed);
      checkbox.disabled = (editingId !== null && editingId !== t.id);
      checkbox.setAttribute('aria-label', t.completed ? 'Mark as active' : 'Mark as completed');

      if (editingId === t.id) {
        var titleInput = document.createElement('input');
        titleInput.type = 'text';
        titleInput.className = 'todo-edit';
        titleInput.value = editingDraft.title || '';
        titleInput.setAttribute('aria-label', 'Edit todo text');
        titleInput.addEventListener('input', function(ev){
          editingDraft.title = ev.target.value;
        });

        var dueInput = document.createElement('input');
        dueInput.type = 'datetime-local';
        dueInput.className = 'todo-due-edit';
        dueInput.value = Number.isFinite(editingDraft.dueAt) ? toInputValue(editingDraft.dueAt) : '';
        dueInput.setAttribute('aria-label', 'Edit due date');
        dueInput.addEventListener('input', function(ev){
          editingDraft.dueAt = fromInputValue(ev.target.value);
        });

        function onEditKey(ev){
          if (ev.key === 'Escape') {
            ev.preventDefault();
            cancelEdit();
            return;
          }
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commitEdit().catch(function(err){ showError(ui.globalError, err && err.message ? err.message : String(err)); });
          }
        }

        titleInput.addEventListener('keydown', onEditKey);
        dueInput.addEventListener('keydown', onEditKey);

        var saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'delete';
        saveBtn.dataset.action = 'edit-save';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', function(){
          commitEdit().catch(function(err){ showError(ui.globalError, err && err.message ? err.message : String(err)); });
        });

        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'delete';
        cancelBtn.dataset.action = 'edit-cancel';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', function(){
          cancelEdit();
        });

        li.appendChild(checkbox);
        li.appendChild(titleInput);
        li.appendChild(dueInput);
        li.appendChild(saveBtn);
        li.appendChild(cancelBtn);
      } else {
        var titleSpan = document.createElement('span');
        titleSpan.className = 'todo-title';
        titleSpan.textContent = t.title;
        titleSpan.dataset.action = 'start-edit';

        var dueSpan = document.createElement('span');
        dueSpan.className = 'todo-due';
        dueSpan.textContent = 'Due: ' + formatDue(t.dueAt);

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'delete';
        delBtn.dataset.action = 'delete';
        delBtn.textContent = 'Delete';
        delBtn.disabled = editingId !== null;

        li.appendChild(checkbox);
        li.appendChild(titleSpan);
        li.appendChild(dueSpan);
        li.appendChild(delBtn);
      }

      ui.list.appendChild(li);
    }

    updateStats();
    ui.emptyState.hidden = visible.length > 0;
  }

  function wireEvents(){
    // Sign in / sign up navigation
    ui.goToSignUp.addEventListener('click', function(){
      clearError(ui.authError);
      clearError(ui.globalError);
      showSignUp();
    });

    ui.goToSignIn.addEventListener('click', function(){
      clearError(ui.authError);
      clearError(ui.globalError);
      showSignIn();
    });

    ui.toggleSignInPassword.addEventListener('click', function(){
      var makeVisible = ui.signInPassword.type === 'password';
      setPasswordVisibility(ui.signInPassword, makeVisible);
      ui.toggleSignInPassword.textContent = makeVisible ? 'Hide' : 'Show';
    });

    ui.toggleSignUpPassword.addEventListener('click', function(){
      var makeVisible = ui.signUpPassword.type === 'password';
      setPasswordVisibility(ui.signUpPassword, makeVisible);
      ui.toggleSignUpPassword.textContent = makeVisible ? 'Hide' : 'Show';
    });

    ui.signUpPassword.addEventListener('input', function(){
      updatePasswordStrengthUi(ui.signUpPassword.value);
    });

    ui.signInBtn.addEventListener('click', function(){
      clearError(ui.authError);
      clearError(ui.globalError);

      var email = normalizeEmail(ui.signInEmail.value);
      var pw = ui.signInPassword.value;
      if (!email || !pw) return showError(ui.authError, 'Enter email and password.');
      if (!isValidEmail(email)) return showError(ui.authError, 'Enter a valid email address.');

      auth.signInWithEmailAndPassword(email, pw).catch(function(e){
        showError(ui.authError, e && e.message ? e.message : String(e));
      });
    });

    ui.signUpBtn.addEventListener('click', function(){
      clearError(ui.authError);
      clearError(ui.globalError);

      var username = normalizeTitle(ui.signUpUsername.value);
      var email = normalizeEmail(ui.signUpEmail.value);
      var pw = ui.signUpPassword.value;
      var phoneNumber = normalizePhone(ui.signUpPhone.value);

      if (!username || username.length < 3) return showError(ui.authError, 'Username must be at least 3 characters.');
      if (!email || !pw) return showError(ui.authError, 'Enter email and password.');
      if (!isValidEmail(email)) return showError(ui.authError, 'Enter a valid email address.');
      if (!phoneNumber) return showError(ui.authError, 'Enter a valid phone number (example: +919876543210).');

      var strength = updatePasswordStrengthUi(pw);
      if (pw.length < 8 || strength.score < 3) return showError(ui.authError, 'Password is too weak. Please follow the suggestions.');

      pendingPostSignupSignOut = true;
      postSignupMessage = 'Account created. Please sign in.';
      auth.createUserWithEmailAndPassword(email, pw)
        .then(function(cred){
          return db.collection('profiles').doc(cred.user.uid).set({
            email: email,
            username: username,
            phoneNumber: phoneNumber,
          }, { merge: true });
        })
        .then(function(){
          // Force user back to sign-in after account creation.
          return auth.signOut();
        })
        .then(function(){
          ui.signUpUsername.value = '';
          ui.signUpEmail.value = '';
          ui.signUpPassword.value = '';
          ui.signUpPhone.value = '';
          updatePasswordStrengthUi('');
          showSignIn();
          showError(ui.authError, postSignupMessage || 'Account created. Please sign in.');
        })
        .catch(function(e){
          pendingPostSignupSignOut = false;
          postSignupMessage = '';
          showError(ui.authError, e && e.message ? e.message : String(e));
        });
    });

    ui.signOutBtn.addEventListener('click', function(){
      auth.signOut().catch(function(e){});
    });

    ui.addBtn.addEventListener('click', function(){
      addTodo().catch(function(e){ showError(ui.globalError, e && e.message ? e.message : String(e)); });
    });

    ui.newTitle.addEventListener('keydown', function(e){
      if (e.key === 'Enter') {
        e.preventDefault();
        addTodo().catch(function(err){ showError(ui.globalError, err && err.message ? err.message : String(err)); });
      }
    });

    ui.filterButtons.forEach(function(b){
      b.addEventListener('click', function(){
        setFilter(b.dataset.filter);
      });
    });

    ui.clearCompleted.addEventListener('click', function(){
      clearCompleted().catch(function(e){ showError(ui.globalError, e && e.message ? e.message : String(e)); });
    });

    ui.list.addEventListener('change', function(e){
      var target = e.target;
      if (!target || !target.classList || !target.classList.contains('toggle')) return;
      if (target.disabled) return;

      var li = target.closest ? target.closest('li.todo') : null;
      if (!li || !li.dataset) return;

      toggleTodo(li.dataset.id, target.checked).catch(function(err){
        showError(ui.globalError, err && err.message ? err.message : String(err));
      });
    });

    ui.list.addEventListener('dblclick', function(e){
      var target = e.target;
      if (!target || !target.dataset || target.dataset.action !== 'start-edit') return;
      if (editingId !== null) return;
      var li = target.closest ? target.closest('li.todo') : null;
      if (!li || !li.dataset || !li.dataset.id) return;
      var todo = todos.find(function(t){ return t.id === li.dataset.id; });
      if (!todo) return;
      startEdit(todo);
    });

    ui.list.addEventListener('click', function(e){
      var target = e.target;
      if (!target || !target.dataset || !target.dataset.action) return;
      var action = target.dataset.action;
      if (action !== 'delete') return;
      if (target.disabled) return;
      var li = target.closest ? target.closest('li.todo') : null;
      if (!li || !li.dataset || !li.dataset.id) return;
      deleteTodo(li.dataset.id).catch(function(err){ showError(ui.globalError, err && err.message ? err.message : String(err)); });
    });
  }

  function showLoggedIn(){
    setHidden(ui.authView, true);
    setHidden(ui.todoView, false);
    ui.signOutBtn.hidden = false;
  }

  function showLoggedOut(){
    setHidden(ui.todoView, true);
    setHidden(ui.authView, false);
    ui.signOutBtn.hidden = true;
    showSignIn();
  }

  function init(){
    wireEvents();

    auth.onAuthStateChanged(function(user){
      currentUser = user;

      if (user && pendingPostSignupSignOut) {
        showLoggedOut();
        showSignIn();
        auth.signOut()
          .then(function(){
            showError(ui.authError, postSignupMessage || 'Account created. Please sign in.');
          })
          .finally(function(){
            pendingPostSignupSignOut = false;
            postSignupMessage = '';
          });
        return;
      }

      if (!user) {
        if (unsubscribeTodos) unsubscribeTodos();
        unsubscribeTodos = null;
        stopReminderLoop();
        todos = [];
        editingId = null;
        filter = 'all';
        ui.newTitle.value = '';
        ui.newDue.value = '';
        currentProfile = null;
        showLoggedOut();
        render();
        return;
      }

      showLoggedIn();
      ui.welcome.textContent = 'Signed in as ' + (user.email || user.uid);
      loadReminderState();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        Notification.requestPermission().catch(function(){});
      }

      if (unsubscribeTodos) unsubscribeTodos();
      unsubscribeTodos = null;

      ensureProfileBasics()
        .then(function(){ return loadProfile(); })
        .then(function(profile){
          currentProfile = profile;
          if (profile && profile.username) {
            ui.welcome.textContent = 'Welcome, ' + profile.username + ' (' + (user.email || user.uid) + ')';
          }
        })
        .catch(function(){})
        .finally(function(){
        var query = db.collection('users').doc(currentUser.uid).collection('todos').orderBy('dueAt', 'asc');
        unsubscribeTodos = query.onSnapshot(function(snap){
          todos = snap.docs.map(function(d){
            var data = d.data() || {};
            return {
              id: d.id,
              title: data.title || '',
              dueAt: typeof data.dueAt === 'number' ? data.dueAt : (data.dueAt && data.dueAt.toMillis ? data.dueAt.toMillis() : NaN),
              completed: Boolean(data.completed),
            };
          });

          if (editingId && !todos.some(function(t){ return t.id === editingId; })) {
            cancelEdit();
          }

          render();
          checkDueSoonReminders();
        });
        startReminderLoop();
      });
    });

    showLoggedOut();
    render();
  }

  init();
})();