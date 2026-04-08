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
    todoView: getEl('todo-view'),

    signOutBtn: getEl('sign-out-btn'),

    signInEmail: getEl('sign-in-email'),
    signInPassword: getEl('sign-in-password'),
    signInBtn: getEl('sign-in-btn'),

    signUpEmail: getEl('sign-up-email'),
    signUpPassword: getEl('sign-up-password'),
    signUpPhone: getEl('sign-up-phone'),
    signUpBtn: getEl('sign-up-btn'),

    welcome: getEl('welcome'),

    phoneInput: getEl('phone-input'),
    savePhoneBtn: getEl('save-phone-btn'),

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
    cancelEdit();
  }

  async function clearCompleted(){
    clearError(ui.globalError);
    if (!currentUser) return;

    var completed = todos.filter(function(t){ return t.completed; });
    if (completed.length === 0) return;

    await Promise.all(completed.map(function(t){ return deleteTodo(t.id); }));
  }

  async function loadProfilePhone(){
    if (!currentUser) return;
    var snap = await db.collection('profiles').doc(currentUser.uid).get();
    if (!snap.exists) {
      ui.phoneInput.value = '';
      return;
    }
    var data = snap.data() || {};
    ui.phoneInput.value = data.phoneNumber || '';
  }

  async function savePhone(){
    if (!currentUser) return;

    var phoneNumber = ui.phoneInput.value.trim();
    if (!phoneNumber) return showError(ui.globalError, 'Please enter phone number.');

    await db.collection('profiles').doc(currentUser.uid).set({
      email: currentUser.email || '',
      phoneNumber: phoneNumber,
    }, { merge: true });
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
        titleSpan.addEventListener('dblclick', function(){ startEdit(t); });

        var dueSpan = document.createElement('span');
        dueSpan.className = 'todo-due';
        dueSpan.textContent = 'Due: ' + formatDue(t.dueAt);

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'delete';
        delBtn.dataset.action = 'delete';
        delBtn.textContent = 'Delete';
        delBtn.disabled = editingId !== null;
        delBtn.addEventListener('click', function(){
          deleteTodo(t.id).catch(function(err){ showError(ui.globalError, err && err.message ? err.message : String(err)); });
        });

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
    ui.signInBtn.addEventListener('click', function(){
      clearError(ui.authError);
      clearError(ui.globalError);

      var email = ui.signInEmail.value.trim();
      var pw = ui.signInPassword.value;
      if (!email || !pw) return showError(ui.authError, 'Enter email and password.');

      auth.signInWithEmailAndPassword(email, pw).catch(function(e){
        showError(ui.authError, e && e.message ? e.message : String(e));
      });
    });

    ui.signUpBtn.addEventListener('click', function(){
      clearError(ui.authError);
      clearError(ui.globalError);

      var email = ui.signUpEmail.value.trim();
      var pw = ui.signUpPassword.value;
      var phoneNumber = ui.signUpPhone.value.trim();

      if (!email || !pw) return showError(ui.authError, 'Enter email and password.');
      if (!phoneNumber) return showError(ui.authError, 'Phone number is required for SMS reminders.');

      auth.createUserWithEmailAndPassword(email, pw)
        .then(function(cred){
          return db.collection('profiles').doc(cred.user.uid).set({
            email: email,
            phoneNumber: phoneNumber,
          }, { merge: true });
        })
        .catch(function(e){
          showError(ui.authError, e && e.message ? e.message : String(e));
        });
    });

    ui.signOutBtn.addEventListener('click', function(){
      auth.signOut().catch(function(e){});
    });

    ui.savePhoneBtn.addEventListener('click', function(){
      savePhone().catch(function(e){ showError(ui.globalError, e && e.message ? e.message : String(e)); });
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
  }

  function init(){
    wireEvents();

    auth.onAuthStateChanged(function(user){
      currentUser = user;

      if (!user) {
        if (unsubscribeTodos) unsubscribeTodos();
        unsubscribeTodos = null;
        todos = [];
        editingId = null;
        filter = 'all';
        ui.newTitle.value = '';
        ui.newDue.value = '';
        ui.phoneInput.value = '';
        showLoggedOut();
        render();
        return;
      }

      showLoggedIn();
      ui.welcome.textContent = 'Signed in as ' + (user.email || user.uid);

      if (unsubscribeTodos) unsubscribeTodos();
      unsubscribeTodos = null;

      loadProfilePhone().catch(function(e){}).finally(function(){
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
        });
      });
    });

    showLoggedOut();
    render();
  }

  init();
})();