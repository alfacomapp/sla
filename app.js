(function () {
  "use strict";

  const CONFIG = window.SLA_CONFIG || {};
  const DEMO_MODE = Boolean(CONFIG.DEMO_MODE || !CONFIG.API_BASE_URL);
  const SESSION_KEY = "sla_helpdesk_session_v1";
  const DEMO_DB_KEY = "sla_helpdesk_demo_db_v1";

  const ROUTES = [
    { id: "dashboard", label: "Dashboard", icon: "layout-dashboard", roles: ["all"] },
    { id: "tickets", label: "Tickets", icon: "inbox", roles: ["all"] },
    { id: "create", label: "Buat Tiket", icon: "plus-circle", roles: ["all"] },
    { id: "reports", label: "Reports", icon: "bar-chart-3", roles: ["Admin", "SLA Manager", "Supervisor", "Agent L1", "Agent L2"] },
    { id: "sla", label: "SLA Policy", icon: "timer", roles: ["Admin", "SLA Manager", "Supervisor"] },
    { id: "users", label: "Users", icon: "users", roles: ["Admin"] }
  ];

  const ROLE_LABELS = {
    Admin: "Admin",
    "SLA Manager": "SLA Manager",
    Supervisor: "Supervisor",
    "Agent L1": "Agent L1",
    "Agent L2": "Agent L2",
    Requester: "Requester"
  };

  const PRIORITIES = ["Critical", "High", "Medium", "Low"];
  const STATUSES = ["Open", "Assigned", "In Progress", "Waiting User", "Waiting Approval", "Escalated", "Resolved", "Closed", "Reopened"];
  const CATEGORIES = ["Incident", "Service Request", "Access", "Hardware", "Software", "Network", "Change", "Other"];

  const state = {
    route: "dashboard",
    user: null,
    tickets: [],
    comments: [],
    users: [],
    policies: [],
    filters: {
      search: "",
      status: "All",
      priority: "All",
      sla: "All"
    }
  };

  const refs = {};

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    cacheRefs();
    bindStaticEvents();
    if (refs.demoPanel) {
      refs.demoPanel.hidden = !DEMO_MODE;
    }

    const saved = readSession();
    if (saved && saved.sessionToken) {
      state.user = saved.user;
      bootstrap().catch(() => {
        clearSession();
        showAuth();
      });
    } else {
      showAuth();
    }

    syncIcons();
  }

  function cacheRefs() {
    refs.authView = document.getElementById("authView");
    refs.appView = document.getElementById("appView");
    refs.loginForm = document.getElementById("loginForm");
    refs.loginEmail = document.getElementById("loginEmail");
    refs.loginPassword = document.getElementById("loginPassword");
    refs.demoPanel = document.getElementById("demoPanel");
    refs.navItems = document.getElementById("navItems");
    refs.currentUserCard = document.getElementById("currentUserCard");
    refs.logoutBtn = document.getElementById("logoutBtn");
    refs.refreshBtn = document.getElementById("refreshBtn");
    refs.quickCreateBtn = document.getElementById("quickCreateBtn");
    refs.pageTitle = document.getElementById("pageTitle");
    refs.topbarMeta = document.getElementById("topbarMeta");
    refs.mainContent = document.getElementById("mainContent");
    refs.toast = document.getElementById("toast");
    refs.modalLayer = document.getElementById("modalLayer");
    refs.modalTitle = document.getElementById("modalTitle");
    refs.modalMeta = document.getElementById("modalMeta");
    refs.modalBody = document.getElementById("modalBody");
    refs.closeModalBtn = document.getElementById("closeModalBtn");
  }

  function bindStaticEvents() {
    refs.loginForm.addEventListener("submit", handleLogin);
    refs.logoutBtn.addEventListener("click", handleLogout);
    refs.refreshBtn.addEventListener("click", () => bootstrap(true));
    refs.quickCreateBtn.addEventListener("click", () => navigate("create"));
    refs.closeModalBtn.addEventListener("click", closeModal);
    refs.modalLayer.addEventListener("click", (event) => {
      if (event.target === refs.modalLayer) {
        closeModal();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !refs.modalLayer.hidden) {
        closeModal();
      }
    });
    document.querySelectorAll("[data-demo-email]").forEach((button) => {
      button.addEventListener("click", () => {
        refs.loginEmail.value = button.dataset.demoEmail;
        refs.loginPassword.value = "demo";
        refs.loginForm.requestSubmit();
      });
    });
  }

  async function handleLogin(event) {
    event.preventDefault();
    const email = refs.loginEmail.value.trim();
    const password = refs.loginPassword.value;
    setFormBusy(refs.loginForm, true);

    try {
      const response = await api("login", { email, password });
      state.user = response.user;
      saveSession(response.sessionToken, response.user);
      await bootstrap();
      notify("Login berhasil");
    } catch (error) {
      notify(error.message || "Login gagal");
    } finally {
      setFormBusy(refs.loginForm, false);
    }
  }

  async function handleLogout() {
    try {
      await api("logout", {});
    } catch (error) {
      // Ignore logout API failures so local session can still be cleared.
    }
    clearSession();
    state.user = null;
    state.tickets = [];
    state.comments = [];
    state.users = [];
    state.policies = [];
    showAuth();
  }

  async function bootstrap(silent) {
    if (!silent) {
      refs.mainContent.innerHTML = skeletonMarkup();
    }
    const response = await api("bootstrap", {});
    state.user = response.user || state.user;
    state.tickets = (response.tickets || []).map(enrichTicket);
    state.comments = response.comments || [];
    state.users = response.users || [];
    state.policies = response.policies || [];
    saveSession(readSession()?.sessionToken, state.user);
    renderShell();
    renderRoute();
    showApp();
    if (silent) {
      notify("Data diperbarui");
    }
  }

  async function api(action, payload) {
    const session = readSession();
    const requestBody = {
      action,
      ...payload
    };

    if (session && session.sessionToken) {
      requestBody.sessionToken = session.sessionToken;
    }

    if (DEMO_MODE) {
      return demoApi(action, requestBody);
    }

    const response = await fetch(CONFIG.API_BASE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(requestBody)
    });

    const data = await response.json().catch(() => ({ ok: false, error: "Response backend tidak valid" }));
    if (!response.ok || !data.ok) {
      throw new Error(data.error || "Request gagal");
    }

    return data;
  }

  function renderShell() {
    refs.navItems.innerHTML = ROUTES.filter((route) => route.roles.includes("all") || route.roles.includes(state.user.role))
      .map((route) => {
        const active = route.id === state.route ? "active" : "";
        return `
          <button class="nav-item ${active}" type="button" data-route="${route.id}">
            <i data-lucide="${route.icon}"></i>
            ${h(route.label)}
          </button>
        `;
      })
      .join("");

    refs.navItems.querySelectorAll("[data-route]").forEach((button) => {
      button.addEventListener("click", () => navigate(button.dataset.route));
    });

    refs.currentUserCard.innerHTML = `
      <strong>${h(state.user.name)}</strong>
      <span>${h(state.user.role)} | ${h(state.user.email)}</span>
    `;
    syncIcons();
  }

  function renderRoute() {
    const route = ROUTES.find((item) => item.id === state.route) || ROUTES[0];
    if (!route.roles.includes("all") && !route.roles.includes(state.user.role)) {
      state.route = "dashboard";
      return renderRoute();
    }

    setPage(route.label, roleTone(state.user.role));

    if (state.route === "dashboard") renderDashboard();
    if (state.route === "tickets") renderTickets();
    if (state.route === "create") renderCreateTicket();
    if (state.route === "reports") renderReports();
    if (state.route === "sla") renderSlaPolicies();
    if (state.route === "users") renderUsers();

    renderShell();
    refs.mainContent.focus({ preventScroll: true });
    syncIcons();
  }

  function navigate(routeId) {
    state.route = routeId;
    renderRoute();
  }

  function renderDashboard() {
    const tickets = state.tickets;
    const activeTickets = tickets.filter((ticket) => !["Resolved", "Closed"].includes(ticket.status));
    const breached = activeTickets.filter((ticket) => ticket.slaStatus === "Breached");
    const atRisk = activeTickets.filter((ticket) => ticket.slaStatus === "At Risk");
    const resolvedTickets = tickets.filter((ticket) => ["Resolved", "Closed"].includes(ticket.status));
    const metCount = resolvedTickets.filter((ticket) => ticket.slaStatus !== "Breached").length;
    const metRate = resolvedTickets.length ? Math.round((metCount / resolvedTickets.length) * 100) : 100;
    const dueSoon = activeTickets
      .slice()
      .sort((a, b) => new Date(a.resolutionDueAt || a.createdAt) - new Date(b.resolutionDueAt || b.createdAt))
      .slice(0, 6);

    refs.mainContent.innerHTML = `
      <section class="metric-grid">
        ${metricCard("Active Tickets", activeTickets.length, "Open queue", "inbox", "blue")}
        ${metricCard("At Risk", atRisk.length, "Perlu perhatian", "alert-triangle", "amber")}
        ${metricCard("Breached", breached.length, "Lewat target SLA", "shield-alert", "rose")}
        ${metricCard("SLA Met", `${metRate}%`, "Resolved queue", "badge-check", "teal")}
      </section>

      <section class="dashboard-grid">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h3>Priority Queue</h3>
              <p>Tiket yang paling dekat dengan target resolusi</p>
            </div>
            <button class="ghost-btn" type="button" data-go-tickets>
              <i data-lucide="list-filter"></i>
              Lihat Semua
            </button>
          </div>
          ${dueSoon.length ? `<div class="ticket-list">${dueSoon.map(ticketCard).join("")}</div>` : emptyState("Belum ada tiket aktif.")}
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h3>Distribusi Prioritas</h3>
              <p>Komposisi tiket aktif</p>
            </div>
          </div>
          ${barList(countBy(activeTickets, "priority"), PRIORITIES)}
        </div>
      </section>
    `;

    refs.mainContent.querySelector("[data-go-tickets]")?.addEventListener("click", () => navigate("tickets"));
    bindTicketCards();
  }

  function renderTickets() {
    const filtered = applyFilters(state.tickets);
    refs.mainContent.innerHTML = `
      <section class="table-panel">
        <div class="table-header">
          <div>
            <h3>Ticket Queue</h3>
            <p>${filtered.length} tiket sesuai filter</p>
          </div>
          <div class="toolbar">
            <input type="search" placeholder="Cari tiket" value="${h(state.filters.search)}" data-filter="search" />
            <select data-filter="status">
              ${option("All", state.filters.status, "Semua status")}
              ${STATUSES.map((status) => option(status, state.filters.status)).join("")}
            </select>
            <select data-filter="priority">
              ${option("All", state.filters.priority, "Semua priority")}
              ${PRIORITIES.map((priority) => option(priority, state.filters.priority)).join("")}
            </select>
            <select data-filter="sla">
              ${["All", "On Track", "At Risk", "Breached", "Met"].map((sla) => option(sla, state.filters.sla, sla === "All" ? "Semua SLA" : sla)).join("")}
            </select>
          </div>
        </div>
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Nomor</th>
                <th>Judul</th>
                <th>Requester</th>
                <th>Priority</th>
                <th>Status</th>
                <th>SLA</th>
                <th>Due</th>
                <th>Assignee</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length ? filtered.map(ticketTableRow).join("") : `<tr><td colspan="8">${emptyState("Tidak ada tiket untuk filter ini.")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
    `;

    refs.mainContent.querySelectorAll("[data-filter]").forEach((input) => {
      input.addEventListener(input.tagName === "INPUT" ? "input" : "change", () => {
        state.filters[input.dataset.filter] = input.value;
        renderTickets();
      });
    });
    refs.mainContent.querySelectorAll("[data-ticket-row]").forEach((row) => {
      row.addEventListener("click", () => openTicket(row.dataset.ticketRow));
    });
  }

  function renderCreateTicket() {
    refs.mainContent.innerHTML = `
      <section class="panel">
        <div class="form-header">
          <div>
            <h3>Buat Tiket Baru</h3>
            <p>Priority dapat dihitung dari impact dan urgency</p>
          </div>
        </div>
        <form id="createTicketForm">
          <div class="form-grid">
            <label class="span-2">
              Judul
              <input name="title" required maxlength="140" placeholder="Contoh: VPN tidak bisa terhubung" />
            </label>
            <label>
              Kategori
              <select name="category">
                ${CATEGORIES.map((category) => `<option value="${h(category)}">${h(category)}</option>`).join("")}
              </select>
            </label>
            <label>
              Priority
              <select name="priority">
                <option value="">Auto</option>
                ${PRIORITIES.map((priority) => `<option value="${h(priority)}">${h(priority)}</option>`).join("")}
              </select>
            </label>
            <label>
              Impact
              <select name="impact">
                ${["Low", "Medium", "High"].map((item) => `<option value="${item}">${item}</option>`).join("")}
              </select>
            </label>
            <label>
              Urgency
              <select name="urgency">
                ${["Low", "Medium", "High"].map((item) => `<option value="${item}">${item}</option>`).join("")}
              </select>
            </label>
            <label class="span-2">
              Deskripsi
              <textarea name="description" required placeholder="Tuliskan gejala, dampak, user terdampak, dan langkah yang sudah dicoba."></textarea>
            </label>
          </div>
          <div class="form-actions">
            <button class="ghost-btn" type="reset">Reset</button>
            <button class="primary-btn" type="submit">
              <i data-lucide="send"></i>
              Submit Tiket
            </button>
          </div>
        </form>
      </section>
    `;

    const form = document.getElementById("createTicketForm");
    form.addEventListener("submit", handleCreateTicket);
  }

  async function handleCreateTicket(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    setFormBusy(form, true);
    try {
      const response = await api("createTicket", payload);
      notify(`Tiket ${response.ticket.number} dibuat`);
      await bootstrap(true);
      openTicket(response.ticket.id);
    } catch (error) {
      notify(error.message || "Tiket gagal dibuat");
    } finally {
      setFormBusy(form, false);
    }
  }

  function renderReports() {
    const tickets = state.tickets;
    const activeTickets = tickets.filter((ticket) => !["Resolved", "Closed"].includes(ticket.status));
    const byStatus = countBy(tickets, "status");
    const byAgent = buildAgentStats(tickets);
    const resolvedTickets = tickets.filter((ticket) => ["Resolved", "Closed"].includes(ticket.status));
    const metCount = resolvedTickets.filter((ticket) => ticket.slaStatus !== "Breached").length;
    const metRate = resolvedTickets.length ? Math.round((metCount / resolvedTickets.length) * 100) : 100;

    refs.mainContent.innerHTML = `
      <section class="metric-grid">
        ${metricCard("Total Tickets", tickets.length, "Semua tiket", "ticket", "blue")}
        ${metricCard("Active", activeTickets.length, "Belum resolved", "activity", "amber")}
        ${metricCard("Resolved", resolvedTickets.length, "Selesai", "check-circle-2", "green")}
        ${metricCard("SLA Met", `${metRate}%`, "Resolution target", "badge-check", "teal")}
      </section>
      <section class="split-grid">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h3>Status Distribution</h3>
              <p>Seluruh tiket yang dapat Anda akses</p>
            </div>
            <button id="exportCsvBtn" type="button" class="ghost-btn">
              <i data-lucide="download"></i>
              Export CSV
            </button>
          </div>
          ${barList(byStatus, STATUSES)}
        </div>
        <div class="table-panel">
          <div class="table-header">
            <div>
              <h3>Agent Performance</h3>
              <p>Ringkasan tiket berdasarkan assignee</p>
            </div>
          </div>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Assigned</th>
                  <th>Resolved</th>
                  <th>Breached</th>
                </tr>
              </thead>
              <tbody>
                ${byAgent.map((agent) => `
                  <tr>
                    <td>${h(agent.name)}</td>
                    <td>${agent.assigned}</td>
                    <td>${agent.resolved}</td>
                    <td>${agent.breached}</td>
                  </tr>
                `).join("") || `<tr><td colspan="4">${emptyState("Belum ada data agent.")}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;
    document.getElementById("exportCsvBtn")?.addEventListener("click", exportTicketsCsv);
  }

  function renderSlaPolicies() {
    refs.mainContent.innerHTML = `
      <section class="split-grid">
        <div class="table-panel">
          <div class="table-header">
            <div>
              <h3>SLA Policies</h3>
              <p>Target response dan resolution per priority</p>
            </div>
          </div>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Priority</th>
                  <th>First Response</th>
                  <th>Resolution</th>
                  <th>Business Hours</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${state.policies.map((policy) => `
                  <tr class="clickable" data-policy-id="${h(policy.id)}">
                    <td>${h(policy.name)}</td>
                    <td>${priorityBadge(policy.priority)}</td>
                    <td>${h(policy.firstResponseMinutes)} menit</td>
                    <td>${h(policy.resolutionMinutes)} menit</td>
                    <td>${yesNo(policy.businessHours)}</td>
                    <td>${statusBadge(policy.active === "TRUE" || policy.active === true ? "Active" : "Inactive")}</td>
                  </tr>
                `).join("") || `<tr><td colspan="6">${emptyState("Belum ada policy.")}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
        <div class="panel">
          <div class="form-header">
            <div>
              <h3>Tambah / Ubah Policy</h3>
              <p>Klik policy pada tabel untuk mengubah</p>
            </div>
          </div>
          <form id="policyForm">
            <input type="hidden" name="id" />
            <div class="form-grid">
              <label class="span-2">
                Nama
                <input name="name" required placeholder="Critical - Production Down" />
              </label>
              <label>
                Priority
                <select name="priority">
                  ${PRIORITIES.map((priority) => `<option value="${priority}">${priority}</option>`).join("")}
                </select>
              </label>
              <label>
                Aktif
                <select name="active">
                  <option value="TRUE">Active</option>
                  <option value="FALSE">Inactive</option>
                </select>
              </label>
              <label>
                First Response (menit)
                <input name="firstResponseMinutes" type="number" min="1" required value="30" />
              </label>
              <label>
                Resolution (menit)
                <input name="resolutionMinutes" type="number" min="1" required value="240" />
              </label>
              <label class="span-2">
                Business Hours
                <select name="businessHours">
                  <option value="FALSE">Calendar hours</option>
                  <option value="TRUE">Business hours 08:00-17:00</option>
                </select>
              </label>
            </div>
            <div class="form-actions">
              <button class="ghost-btn" type="reset">Reset</button>
              <button class="primary-btn" type="submit">
                <i data-lucide="save"></i>
                Simpan Policy
              </button>
            </div>
          </form>
        </div>
      </section>
    `;

    refs.mainContent.querySelectorAll("[data-policy-id]").forEach((row) => {
      row.addEventListener("click", () => fillPolicyForm(row.dataset.policyId));
    });
    document.getElementById("policyForm").addEventListener("submit", handleSavePolicy);
  }

  function fillPolicyForm(policyId) {
    const policy = state.policies.find((item) => item.id === policyId);
    const form = document.getElementById("policyForm");
    if (!policy || !form) return;
    Object.entries(policy).forEach(([key, value]) => {
      if (form.elements[key]) {
        form.elements[key].value = value;
      }
    });
  }

  async function handleSavePolicy(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    setFormBusy(form, true);
    try {
      await api("savePolicy", payload);
      notify("Policy tersimpan");
      await bootstrap(true);
      renderSlaPolicies();
    } catch (error) {
      notify(error.message || "Policy gagal disimpan");
    } finally {
      setFormBusy(form, false);
    }
  }

  function renderUsers() {
    refs.mainContent.innerHTML = `
      <section class="split-grid">
        <div class="table-panel">
          <div class="table-header">
            <div>
              <h3>User Roles</h3>
              <p>Role menentukan akses tiket, laporan, dan konfigurasi</p>
            </div>
          </div>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Team</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${state.users.map((user) => `
                  <tr>
                    <td>${h(user.name)}</td>
                    <td>${h(user.email)}</td>
                    <td>${h(user.role)}</td>
                    <td>${h(user.team || "-")}</td>
                    <td>${statusBadge(user.status || "Active")}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
        <div class="panel">
          <div class="form-header">
            <div>
              <h3>Tambah User</h3>
              <p>Password dapat diganti oleh admin dari sheet atau API update</p>
            </div>
          </div>
          <form id="userForm">
            <div class="form-grid">
              <label>
                Nama
                <input name="name" required placeholder="Nama user" />
              </label>
              <label>
                Email
                <input name="email" type="email" required placeholder="user@company.com" />
              </label>
              <label>
                Role
                <select name="role">
                  ${Object.keys(ROLE_LABELS).map((role) => `<option value="${role}">${role}</option>`).join("")}
                </select>
              </label>
              <label>
                Team
                <input name="team" placeholder="IT Support" />
              </label>
              <label class="span-2">
                Password Awal
                <input name="password" type="password" minlength="8" required placeholder="Minimal 8 karakter" />
              </label>
            </div>
            <div class="form-actions">
              <button class="ghost-btn" type="reset">Reset</button>
              <button class="primary-btn" type="submit">
                <i data-lucide="user-plus"></i>
                Tambah User
              </button>
            </div>
          </form>
        </div>
      </section>
    `;
    document.getElementById("userForm").addEventListener("submit", handleCreateUser);
  }

  async function handleCreateUser(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    setFormBusy(form, true);
    try {
      await api("createUser", payload);
      notify("User dibuat");
      form.reset();
      await bootstrap(true);
      renderUsers();
    } catch (error) {
      notify(error.message || "User gagal dibuat");
    } finally {
      setFormBusy(form, false);
    }
  }

  function openTicket(ticketId) {
    const ticket = state.tickets.find((item) => item.id === ticketId);
    if (!ticket) return;
    const staff = isStaff(state.user.role);
    const requesterOwn = ticket.requesterId === state.user.id;
    const comments = state.comments
      .filter((comment) => comment.ticketId === ticket.id)
      .filter((comment) => staff || comment.visibility !== "Internal")
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    refs.modalMeta.textContent = `${ticket.number} | ${ticket.category}`;
    refs.modalTitle.textContent = ticket.title;
    refs.modalBody.innerHTML = `
      <div class="split-grid">
        <section>
          <div class="detail-grid">
            ${detailItem("Requester", ticket.requesterName || ticket.requesterEmail)}
            ${detailItem("Assignee", ticket.assigneeName || "Belum assigned")}
            ${detailItem("Priority", priorityBadge(ticket.priority), true)}
            ${detailItem("Status", statusBadge(ticket.status), true)}
            ${detailItem("SLA", slaBadge(ticket.slaStatus), true)}
            ${detailItem("Resolution Due", formatDate(ticket.resolutionDueAt))}
          </div>
          <div class="panel" style="margin-top: 14px;">
            <div class="panel-header">
              <div>
                <h3>Deskripsi</h3>
                <p>Dibuat ${formatDate(ticket.createdAt)}</p>
              </div>
            </div>
            <p>${nl2br(ticket.description)}</p>
          </div>
          ${staff ? ticketStaffForm(ticket) : ""}
          ${requesterOwn ? requesterActions(ticket) : ""}
        </section>
        <section class="panel">
          <div class="panel-header">
            <div>
              <h3>Komentar</h3>
              <p>${comments.length} aktivitas</p>
            </div>
          </div>
          <div class="comment-list">
            ${comments.map(commentCard).join("") || emptyState("Belum ada komentar.")}
          </div>
          <form id="commentForm" style="margin-top: 14px;">
            <label>
              Komentar
              <textarea name="body" required placeholder="Tulis update tiket"></textarea>
            </label>
            ${staff ? `
              <label style="margin-top: 10px;">
                Visibility
                <select name="visibility">
                  <option value="Public">Public</option>
                  <option value="Internal">Internal</option>
                </select>
              </label>
            ` : `<input type="hidden" name="visibility" value="Public" />`}
            <div class="form-actions">
              <button class="primary-btn" type="submit">
                <i data-lucide="message-square-plus"></i>
                Tambah Komentar
              </button>
            </div>
          </form>
        </section>
      </div>
    `;

    document.getElementById("commentForm").addEventListener("submit", (event) => handleAddComment(event, ticket.id));
    document.getElementById("ticketUpdateForm")?.addEventListener("submit", (event) => handleUpdateTicket(event, ticket.id));
    refs.modalBody.querySelectorAll("[data-ticket-action]").forEach((button) => {
      button.addEventListener("click", () => handleTicketAction(ticket.id, button.dataset.ticketAction));
    });

    refs.modalLayer.hidden = false;
    syncIcons();
  }

  function closeModal() {
    refs.modalLayer.hidden = true;
    refs.modalBody.innerHTML = "";
  }

  function ticketStaffForm(ticket) {
    const agents = state.users.filter((user) => ["Admin", "SLA Manager", "Supervisor", "Agent L1", "Agent L2"].includes(user.role) && (user.status || "Active") === "Active");
    return `
      <form id="ticketUpdateForm" class="panel" style="margin-top: 14px;">
        <div class="form-header">
          <div>
            <h3>Update Tiket</h3>
            <p>Perubahan tercatat di audit log</p>
          </div>
        </div>
        <div class="form-grid">
          <label>
            Status
            <select name="status">
              ${STATUSES.map((status) => option(status, ticket.status)).join("")}
            </select>
          </label>
          <label>
            Priority
            <select name="priority">
              ${PRIORITIES.map((priority) => option(priority, ticket.priority)).join("")}
            </select>
          </label>
          <label class="span-2">
            Assignee
            <select name="assigneeId">
              <option value="">Belum assigned</option>
              ${agents.map((agent) => `<option value="${h(agent.id)}" ${agent.id === ticket.assigneeId ? "selected" : ""}>${h(agent.name)} - ${h(agent.role)}</option>`).join("")}
            </select>
          </label>
        </div>
        <div class="form-actions">
          <button class="primary-btn" type="submit">
            <i data-lucide="save"></i>
            Simpan Update
          </button>
        </div>
      </form>
    `;
  }

  function requesterActions(ticket) {
    if (!["Resolved", "Closed"].includes(ticket.status)) {
      return "";
    }
    return `
      <div class="panel" style="margin-top: 14px;">
        <div class="form-header">
          <div>
            <h3>Konfirmasi Solusi</h3>
            <p>Pilih close jika solusi sudah diterima</p>
          </div>
        </div>
        <div class="form-actions">
          <button class="ghost-btn" type="button" data-ticket-action="reopen">
            <i data-lucide="rotate-ccw"></i>
            Reopen
          </button>
          <button class="primary-btn" type="button" data-ticket-action="close">
            <i data-lucide="check"></i>
            Close
          </button>
        </div>
      </div>
    `;
  }

  async function handleUpdateTicket(event, ticketId) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form).entries());
    setFormBusy(form, true);
    try {
      await api("updateTicket", { ticketId, fields });
      notify("Tiket diperbarui");
      await bootstrap(true);
      openTicket(ticketId);
    } catch (error) {
      notify(error.message || "Update gagal");
    } finally {
      setFormBusy(form, false);
    }
  }

  async function handleTicketAction(ticketId, action) {
    const fields = action === "close" ? { status: "Closed" } : { status: "Reopened" };
    try {
      await api("updateTicket", { ticketId, fields });
      notify(action === "close" ? "Tiket ditutup" : "Tiket dibuka kembali");
      await bootstrap(true);
      openTicket(ticketId);
    } catch (error) {
      notify(error.message || "Aksi gagal");
    }
  }

  async function handleAddComment(event, ticketId) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    setFormBusy(form, true);
    try {
      await api("addComment", { ticketId, ...payload });
      notify("Komentar ditambahkan");
      await bootstrap(true);
      openTicket(ticketId);
    } catch (error) {
      notify(error.message || "Komentar gagal ditambahkan");
    } finally {
      setFormBusy(form, false);
    }
  }

  function applyFilters(tickets) {
    const search = state.filters.search.trim().toLowerCase();
    return tickets
      .filter((ticket) => {
        if (!search) return true;
        return [ticket.number, ticket.title, ticket.description, ticket.requesterName, ticket.requesterEmail, ticket.assigneeName]
          .join(" ")
          .toLowerCase()
          .includes(search);
      })
      .filter((ticket) => state.filters.status === "All" || ticket.status === state.filters.status)
      .filter((ticket) => state.filters.priority === "All" || ticket.priority === state.filters.priority)
      .filter((ticket) => state.filters.sla === "All" || ticket.slaStatus === state.filters.sla)
      .sort((a, b) => new Date(a.resolutionDueAt || a.createdAt) - new Date(b.resolutionDueAt || b.createdAt));
  }

  function enrichTicket(ticket) {
    return {
      ...ticket,
      slaStatus: ticket.slaStatus || deriveSlaStatus(ticket)
    };
  }

  function deriveSlaStatus(ticket) {
    const status = ticket.status || "Open";
    const now = new Date();
    const resolutionDue = ticket.resolutionDueAt ? new Date(ticket.resolutionDueAt) : null;
    const firstResponseDue = ticket.firstResponseDueAt ? new Date(ticket.firstResponseDueAt) : null;

    if (["Resolved", "Closed"].includes(status)) {
      if (!resolutionDue || !ticket.resolvedAt) return "Met";
      return new Date(ticket.resolvedAt) <= resolutionDue ? "Met" : "Breached";
    }

    if ((resolutionDue && now > resolutionDue) || (!ticket.firstRespondedAt && firstResponseDue && now > firstResponseDue)) {
      return "Breached";
    }

    const created = ticket.createdAt ? new Date(ticket.createdAt) : now;
    const target = !ticket.firstRespondedAt && firstResponseDue ? firstResponseDue : resolutionDue;
    if (!target) return "On Track";
    const total = target - created;
    const elapsed = now - created;
    if (total > 0 && elapsed / total >= 0.8) return "At Risk";
    return "On Track";
  }

  function metricCard(label, value, helper, icon, tone) {
    return `
      <div class="metric-card is-${tone}">
        <div class="metric-head">
          <span>${h(label)}</span>
          <span class="metric-icon"><i data-lucide="${icon}"></i></span>
        </div>
        <strong>${h(value)}</strong>
        <small>${h(helper)}</small>
      </div>
    `;
  }

  function ticketCard(ticket) {
    return `
      <button class="ticket-row-card" type="button" data-ticket-card="${h(ticket.id)}">
        <div>
          <strong>${h(ticket.title)}</strong>
          <span>${h(ticket.number)} | ${h(ticket.requesterName || ticket.requesterEmail)} | Due ${formatDate(ticket.resolutionDueAt)}</span>
        </div>
        <div>
          ${priorityBadge(ticket.priority)}
          ${slaBadge(ticket.slaStatus)}
        </div>
      </button>
    `;
  }

  function bindTicketCards() {
    refs.mainContent.querySelectorAll("[data-ticket-card]").forEach((button) => {
      button.addEventListener("click", () => openTicket(button.dataset.ticketCard));
    });
  }

  function ticketTableRow(ticket) {
    return `
      <tr class="clickable" data-ticket-row="${h(ticket.id)}">
        <td class="nowrap">${h(ticket.number)}</td>
        <td><strong>${h(ticket.title)}</strong><br /><span class="text-muted">${h(ticket.category)}</span></td>
        <td>${h(ticket.requesterName || ticket.requesterEmail)}</td>
        <td>${priorityBadge(ticket.priority)}</td>
        <td>${statusBadge(ticket.status)}</td>
        <td>${slaBadge(ticket.slaStatus)}</td>
        <td class="nowrap">${formatDate(ticket.resolutionDueAt)}</td>
        <td>${h(ticket.assigneeName || "-")}</td>
      </tr>
    `;
  }

  function detailItem(label, value, allowHtml) {
    return `
      <div class="detail-item">
        <span>${h(label)}</span>
        <strong>${allowHtml ? value : h(value || "-")}</strong>
      </div>
    `;
  }

  function commentCard(comment) {
    return `
      <div class="comment-card">
        <span class="comment-meta">${h(comment.authorName || "User")} | ${h(comment.visibility || "Public")} | ${formatDate(comment.createdAt)}</span>
        <p>${nl2br(comment.body)}</p>
      </div>
    `;
  }

  function barList(counts, order) {
    const entries = order.map((key) => [key, Number(counts[key] || 0)]).filter((entry) => entry[1] > 0);
    if (!entries.length) return emptyState("Belum ada data.");
    const max = Math.max(...entries.map((entry) => entry[1]));
    return `
      <div class="bar-list">
        ${entries.map(([label, count]) => {
          const pct = max ? Math.max(8, Math.round((count / max) * 100)) : 0;
          return `
            <div class="bar-row">
              <span>${h(label)}</span>
              <div class="bar-track"><span class="bar-fill" style="width:${pct}%"></span></div>
              <span>${count}</span>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function priorityBadge(priority) {
    const map = { Critical: "rose", High: "amber", Medium: "blue", Low: "teal" };
    return `<span class="badge ${map[priority] || "neutral"}">${h(priority || "-")}</span>`;
  }

  function slaBadge(status) {
    const map = { Breached: "rose", "At Risk": "amber", "On Track": "blue", Met: "teal" };
    return `<span class="badge ${map[status] || "neutral"}">${h(status || "-")}</span>`;
  }

  function statusBadge(status) {
    const map = { Closed: "teal", Resolved: "green", Escalated: "amber", Active: "teal", Inactive: "neutral" };
    return `<span class="status-pill badge ${map[status] || "neutral"}">${h(status || "-")}</span>`;
  }

  function option(value, current, label) {
    return `<option value="${h(value)}" ${value === current ? "selected" : ""}>${h(label || value)}</option>`;
  }

  function emptyState(message) {
    return `<div class="empty-state"><strong>${h(message)}</strong></div>`;
  }

  function skeletonMarkup() {
    return `
      <section class="metric-grid">
        ${metricCard("Loading", "-", "Mengambil data", "refresh-cw", "blue")}
        ${metricCard("Loading", "-", "Mengambil data", "refresh-cw", "teal")}
        ${metricCard("Loading", "-", "Mengambil data", "refresh-cw", "amber")}
        ${metricCard("Loading", "-", "Mengambil data", "refresh-cw", "rose")}
      </section>
    `;
  }

  function setPage(title, meta) {
    refs.pageTitle.textContent = title;
    refs.topbarMeta.textContent = meta;
  }

  function showAuth() {
    refs.authView.hidden = false;
    refs.appView.hidden = true;
    syncIcons();
  }

  function showApp() {
    refs.authView.hidden = true;
    refs.appView.hidden = false;
    syncIcons();
  }

  function setFormBusy(form, busy) {
    form.querySelectorAll("button, input, textarea, select").forEach((element) => {
      element.disabled = busy;
    });
  }

  function notify(message) {
    refs.toast.textContent = message;
    refs.toast.classList.add("show");
    clearTimeout(notify.timer);
    notify.timer = setTimeout(() => refs.toast.classList.remove("show"), 2800);
  }

  function syncIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function roleTone(role) {
    if (role === "Requester") return "Requester portal";
    if (role === "Admin") return "Administration";
    return "Service operation";
  }

  function isStaff(role) {
    return ["Admin", "SLA Manager", "Supervisor", "Agent L1", "Agent L2"].includes(role);
  }

  function countBy(items, key) {
    return items.reduce((acc, item) => {
      const value = item[key] || "-";
      acc[value] = (acc[value] || 0) + 1;
      return acc;
    }, {});
  }

  function buildAgentStats(tickets) {
    const map = {};
    tickets.forEach((ticket) => {
      const name = ticket.assigneeName || "Unassigned";
      if (!map[name]) {
        map[name] = { name, assigned: 0, resolved: 0, breached: 0 };
      }
      map[name].assigned += 1;
      if (["Resolved", "Closed"].includes(ticket.status)) map[name].resolved += 1;
      if (ticket.slaStatus === "Breached") map[name].breached += 1;
    });
    return Object.values(map).sort((a, b) => b.assigned - a.assigned);
  }

  function exportTicketsCsv() {
    const headers = ["number", "title", "category", "priority", "status", "slaStatus", "requesterEmail", "assigneeName", "createdAt", "resolutionDueAt"];
    const rows = [headers.join(",")].concat(
      state.tickets.map((ticket) => headers.map((header) => csvCell(ticket[header])).join(","))
    );
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sla-tickets-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function csvCell(value) {
    const text = String(value || "");
    if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  }

  function formatDate(value) {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  }

  function yesNo(value) {
    return value === true || value === "TRUE" ? "Ya" : "Tidak";
  }

  function h(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function nl2br(value) {
    return h(value || "").replace(/\n/g, "<br />");
  }

  function saveSession(sessionToken, user) {
    if (!sessionToken) return;
    localStorage.setItem(SESSION_KEY, JSON.stringify({ sessionToken, user }));
  }

  function readSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    } catch (error) {
      return null;
    }
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  function demoApi(action, payload) {
    return wait(180).then(() => {
      const db = loadDemoDb();
      if (action === "login") return demoLogin(db, payload);
      const user = getDemoUser(db, payload.sessionToken);
      if (!user) throw new Error("Session demo tidak valid");

      if (action === "logout") return { ok: true };
      if (action === "bootstrap") return demoBootstrap(db, user);
      if (action === "createTicket") return demoCreateTicket(db, user, payload);
      if (action === "updateTicket") return demoUpdateTicket(db, user, payload);
      if (action === "addComment") return demoAddComment(db, user, payload);
      if (action === "createUser") return demoCreateUser(db, user, payload);
      if (action === "savePolicy") return demoSavePolicy(db, user, payload);
      throw new Error(`Action ${action} tidak tersedia`);
    });
  }

  function loadDemoDb() {
    const raw = localStorage.getItem(DEMO_DB_KEY);
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (error) {
        localStorage.removeItem(DEMO_DB_KEY);
      }
    }
    const db = seedDemoDb();
    saveDemoDb(db);
    return db;
  }

  function saveDemoDb(db) {
    localStorage.setItem(DEMO_DB_KEY, JSON.stringify(db));
  }

  function seedDemoDb() {
    const now = new Date();
    const plus = (minutes) => new Date(now.getTime() + minutes * 60000).toISOString();
    const minus = (minutes) => new Date(now.getTime() - minutes * 60000).toISOString();
    return {
      users: [
        { id: "u-admin", name: "System Admin", email: "admin@sla.local", role: "Admin", team: "Platform", status: "Active" },
        { id: "u-manager", name: "SLA Manager", email: "manager@sla.local", role: "SLA Manager", team: "ITSM", status: "Active" },
        { id: "u-l1", name: "Agent L1", email: "agent.l1@sla.local", role: "Agent L1", team: "Service Desk", status: "Active" },
        { id: "u-l2", name: "Agent L2", email: "agent.l2@sla.local", role: "Agent L2", team: "Infrastructure", status: "Active" },
        { id: "u-req", name: "Requester Demo", email: "requester@sla.local", role: "Requester", team: "Finance", status: "Active" }
      ],
      policies: [
        { id: "p-critical", name: "Critical", priority: "Critical", firstResponseMinutes: "15", resolutionMinutes: "240", businessHours: "FALSE", active: "TRUE" },
        { id: "p-high", name: "High", priority: "High", firstResponseMinutes: "30", resolutionMinutes: "480", businessHours: "FALSE", active: "TRUE" },
        { id: "p-medium", name: "Medium", priority: "Medium", firstResponseMinutes: "120", resolutionMinutes: "1440", businessHours: "TRUE", active: "TRUE" },
        { id: "p-low", name: "Low", priority: "Low", firstResponseMinutes: "240", resolutionMinutes: "2880", businessHours: "TRUE", active: "TRUE" }
      ],
      tickets: [
        {
          id: "t-1001",
          number: "SLA-20260817-0001",
          title: "VPN tidak bisa terhubung untuk tim Finance",
          description: "User mendapat pesan timeout ketika login VPN. Dampak: akses file server finance terganggu.",
          category: "Network",
          priority: "High",
          impact: "High",
          urgency: "Medium",
          status: "In Progress",
          requesterId: "u-req",
          requesterEmail: "requester@sla.local",
          requesterName: "Requester Demo",
          assigneeId: "u-l1",
          assigneeName: "Agent L1",
          createdAt: minus(95),
          firstResponseDueAt: minus(65),
          resolutionDueAt: plus(260),
          firstRespondedAt: minus(80),
          resolvedAt: "",
          closedAt: "",
          slaStatus: "On Track",
          escalated: "FALSE",
          updatedAt: minus(20)
        },
        {
          id: "t-1002",
          number: "SLA-20260817-0002",
          title: "Email approval purchase order tidak terkirim",
          description: "Beberapa approval email tidak masuk ke mailbox manager.",
          category: "Software",
          priority: "Critical",
          impact: "High",
          urgency: "High",
          status: "Escalated",
          requesterId: "u-req",
          requesterEmail: "requester@sla.local",
          requesterName: "Requester Demo",
          assigneeId: "u-l2",
          assigneeName: "Agent L2",
          createdAt: minus(275),
          firstResponseDueAt: minus(260),
          resolutionDueAt: minus(35),
          firstRespondedAt: minus(260),
          resolvedAt: "",
          closedAt: "",
          slaStatus: "Breached",
          escalated: "TRUE",
          updatedAt: minus(12)
        },
        {
          id: "t-1003",
          number: "SLA-20260817-0003",
          title: "Request akses folder legal",
          description: "Mohon akses read-only ke folder Legal Contract untuk audit internal.",
          category: "Access",
          priority: "Medium",
          impact: "Medium",
          urgency: "Medium",
          status: "Waiting Approval",
          requesterId: "u-req",
          requesterEmail: "requester@sla.local",
          requesterName: "Requester Demo",
          assigneeId: "u-l1",
          assigneeName: "Agent L1",
          createdAt: minus(180),
          firstResponseDueAt: minus(60),
          resolutionDueAt: plus(1020),
          firstRespondedAt: minus(70),
          resolvedAt: "",
          closedAt: "",
          slaStatus: "On Track",
          escalated: "FALSE",
          updatedAt: minus(40)
        }
      ],
      comments: [
        { id: "c-1", ticketId: "t-1001", authorId: "u-l1", authorName: "Agent L1", visibility: "Public", body: "Kami sedang cek tunnel dan policy user.", createdAt: minus(80) },
        { id: "c-2", ticketId: "t-1002", authorId: "u-l2", authorName: "Agent L2", visibility: "Internal", body: "Kemungkinan queue SMTP stuck. Perlu restart service terjadwal.", createdAt: minus(20) },
        { id: "c-3", ticketId: "t-1003", authorId: "u-l1", authorName: "Agent L1", visibility: "Public", body: "Menunggu approval dari manager Legal.", createdAt: minus(70) }
      ]
    };
  }

  function demoLogin(db, payload) {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = db.users.find((item) => item.email.toLowerCase() === email) || db.users[0];
    return {
      ok: true,
      user,
      sessionToken: `demo|${user.id}`
    };
  }

  function getDemoUser(db, token) {
    const id = String(token || "").split("|")[1];
    return db.users.find((user) => user.id === id);
  }

  function demoBootstrap(db, user) {
    return {
      ok: true,
      user,
      tickets: visibleTickets(db.tickets, user).map(enrichTicket),
      comments: visibleComments(db, user),
      users: isStaff(user.role) ? db.users : db.users.filter((item) => item.id === user.id),
      policies: db.policies
    };
  }

  function demoCreateTicket(db, user, payload) {
    const createdAt = new Date().toISOString();
    const priority = payload.priority || inferPriority(payload.impact, payload.urgency);
    const policy = db.policies.find((item) => item.priority === priority) || db.policies[0];
    const ticket = {
      id: `t-${Date.now()}`,
      number: `SLA-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${String(db.tickets.length + 1).padStart(4, "0")}`,
      title: payload.title,
      description: payload.description,
      category: payload.category || "Other",
      priority,
      impact: payload.impact || "Medium",
      urgency: payload.urgency || "Medium",
      status: "Open",
      requesterId: user.id,
      requesterEmail: user.email,
      requesterName: user.name,
      assigneeId: "",
      assigneeName: "",
      createdAt,
      firstResponseDueAt: new Date(Date.now() + Number(policy.firstResponseMinutes) * 60000).toISOString(),
      resolutionDueAt: new Date(Date.now() + Number(policy.resolutionMinutes) * 60000).toISOString(),
      firstRespondedAt: "",
      resolvedAt: "",
      closedAt: "",
      slaStatus: "On Track",
      escalated: "FALSE",
      updatedAt: createdAt
    };
    db.tickets.push(ticket);
    saveDemoDb(db);
    return { ok: true, ticket: enrichTicket(ticket) };
  }

  function demoUpdateTicket(db, user, payload) {
    const ticket = db.tickets.find((item) => item.id === payload.ticketId);
    if (!ticket) throw new Error("Tiket tidak ditemukan");
    if (!isStaff(user.role) && ticket.requesterId !== user.id) throw new Error("Tidak punya akses");
    const fields = payload.fields || {};
    const now = new Date().toISOString();
    if (!isStaff(user.role) && !["Closed", "Reopened"].includes(fields.status)) throw new Error("Requester hanya dapat close atau reopen");
    Object.assign(ticket, fields, { updatedAt: now });
    if (fields.assigneeId) {
      const assignee = db.users.find((item) => item.id === fields.assigneeId);
      ticket.assigneeName = assignee ? assignee.name : "";
    }
    if (isStaff(user.role) && fields.status && !ticket.firstRespondedAt) {
      ticket.firstRespondedAt = now;
    }
    if (fields.status === "Resolved" && !ticket.resolvedAt) ticket.resolvedAt = now;
    if (fields.status === "Closed" && !ticket.closedAt) ticket.closedAt = now;
    if (fields.status === "Reopened") {
      ticket.resolvedAt = "";
      ticket.closedAt = "";
    }
    ticket.slaStatus = deriveSlaStatus(ticket);
    saveDemoDb(db);
    return { ok: true, ticket: enrichTicket(ticket) };
  }

  function demoAddComment(db, user, payload) {
    const ticket = db.tickets.find((item) => item.id === payload.ticketId);
    if (!ticket) throw new Error("Tiket tidak ditemukan");
    if (!isStaff(user.role) && ticket.requesterId !== user.id) throw new Error("Tidak punya akses");
    const now = new Date().toISOString();
    const visibility = isStaff(user.role) ? payload.visibility || "Public" : "Public";
    const comment = {
      id: `c-${Date.now()}`,
      ticketId: ticket.id,
      authorId: user.id,
      authorName: user.name,
      visibility,
      body: payload.body,
      createdAt: now
    };
    db.comments.push(comment);
    if (isStaff(user.role) && visibility === "Public" && !ticket.firstRespondedAt) {
      ticket.firstRespondedAt = now;
      ticket.status = ticket.status === "Open" ? "In Progress" : ticket.status;
    }
    ticket.updatedAt = now;
    ticket.slaStatus = deriveSlaStatus(ticket);
    saveDemoDb(db);
    return { ok: true, comment };
  }

  function demoCreateUser(db, user, payload) {
    if (user.role !== "Admin") throw new Error("Hanya Admin yang dapat membuat user");
    if (db.users.some((item) => item.email.toLowerCase() === String(payload.email).toLowerCase())) {
      throw new Error("Email sudah digunakan");
    }
    const created = {
      id: `u-${Date.now()}`,
      name: payload.name,
      email: String(payload.email).toLowerCase(),
      role: payload.role,
      team: payload.team || "",
      status: "Active"
    };
    db.users.push(created);
    saveDemoDb(db);
    return { ok: true, user: created };
  }

  function demoSavePolicy(db, user, payload) {
    if (!["Admin", "SLA Manager", "Supervisor"].includes(user.role)) throw new Error("Tidak punya akses policy");
    const existing = db.policies.find((item) => item.id === payload.id);
    if (existing) {
      Object.assign(existing, payload);
    } else {
      db.policies.push({ id: `p-${Date.now()}`, ...payload });
    }
    saveDemoDb(db);
    return { ok: true };
  }

  function visibleTickets(tickets, user) {
    if (isStaff(user.role)) return tickets;
    return tickets.filter((ticket) => ticket.requesterId === user.id || ticket.requesterEmail === user.email);
  }

  function visibleComments(db, user) {
    const visibleTicketIds = new Set(visibleTickets(db.tickets, user).map((ticket) => ticket.id));
    return db.comments.filter((comment) => visibleTicketIds.has(comment.ticketId) && (isStaff(user.role) || comment.visibility !== "Internal"));
  }

  function inferPriority(impact, urgency) {
    if (impact === "High" && urgency === "High") return "Critical";
    if (impact === "High" || urgency === "High") return "High";
    if (impact === "Medium" || urgency === "Medium") return "Medium";
    return "Low";
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
})();
