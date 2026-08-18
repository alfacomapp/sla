var SHEET_SCHEMA = {
  Users: [
    "id",
    "name",
    "email",
    "role",
    "team",
    "status",
    "passwordSalt",
    "passwordHash",
    "createdAt",
    "updatedAt"
  ],
  Tickets: [
    "id",
    "number",
    "title",
    "description",
    "category",
    "priority",
    "impact",
    "urgency",
    "status",
    "requesterId",
    "requesterEmail",
    "requesterName",
    "assigneeId",
    "assigneeName",
    "createdAt",
    "firstResponseDueAt",
    "resolutionDueAt",
    "firstRespondedAt",
    "resolvedAt",
    "closedAt",
    "slaStatus",
    "escalated",
    "updatedAt"
  ],
  Comments: [
    "id",
    "ticketId",
    "authorId",
    "authorName",
    "visibility",
    "body",
    "createdAt"
  ],
  Attachments: [
    "id",
    "ticketId",
    "name",
    "url",
    "uploadedBy",
    "createdAt"
  ],
  SLAPolicies: [
    "id",
    "name",
    "priority",
    "firstResponseMinutes",
    "resolutionMinutes",
    "businessHours",
    "active",
    "createdAt",
    "updatedAt"
  ],
  Sessions: [
    "tokenHash",
    "userId",
    "email",
    "role",
    "expiresAt",
    "createdAt"
  ],
  AuditLog: [
    "id",
    "actorId",
    "actorEmail",
    "action",
    "entityType",
    "entityId",
    "details",
    "createdAt"
  ]
};

var STAFF_ROLES = ["Admin", "SLA Manager", "Supervisor", "Agent L1", "Agent L2"];
var ALL_ROLES = ["Admin", "SLA Manager", "Supervisor", "Agent L1", "Agent L2", "Requester"];
var PRIORITIES = ["Critical", "High", "Medium", "Low"];
var STATUSES = ["Open", "Assigned", "In Progress", "Waiting User", "Waiting Approval", "Escalated", "Resolved", "Closed", "Reopened"];

function setupDatabase() {
  var ss = getSpreadsheet_();
  Object.keys(SHEET_SCHEMA).forEach(function (sheetName) {
    ensureSheet_(ss, sheetName, SHEET_SCHEMA[sheetName]);
  });
  seedPolicies_();
  seedAdminUser_();
  return {
    ok: true,
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    sheets: Object.keys(SHEET_SCHEMA)
  };
}

function doGet(e) {
  return handleRequest_(e);
}

function doPost(e) {
  return handleRequest_(e);
}

function handleRequest_(e) {
  try {
    assertProxyToken_(e);
    ensureRuntime_();
    var payload = parsePayload_(e);
    var result = route_(payload);
    result.ok = true;
    return json_(result);
  } catch (error) {
    return json_({
      ok: false,
      error: error && error.message ? error.message : String(error)
    });
  }
}

function route_(payload) {
  var action = payload.action || "";
  if (action === "health") return health_();
  if (action === "login") return login_(payload);
  if (action === "logout") return logout_(payload);

  var user = requireUser_(payload.sessionToken);

  if (action === "bootstrap") return bootstrap_(user);
  if (action === "createTicket") return createTicket_(user, payload);
  if (action === "updateTicket") return updateTicket_(user, payload);
  if (action === "addComment") return addComment_(user, payload);
  if (action === "createUser") return createUser_(user, payload);
  if (action === "updateUser") return updateUser_(user, payload);
  if (action === "savePolicy") return savePolicy_(user, payload);

  throw new Error("Unknown action: " + action);
}

function health_() {
  return {
    status: "ok",
    app: "SLA Help Desk",
    time: nowIso_()
  };
}

function bootstrap_(user) {
  var tickets = rows_("Tickets").filter(function (ticket) {
    return canReadTicket_(user, ticket);
  }).map(normalizeTicket_);

  var visibleTicketIds = {};
  tickets.forEach(function (ticket) {
    visibleTicketIds[ticket.id] = true;
  });

  var comments = rows_("Comments").filter(function (comment) {
    return visibleTicketIds[comment.ticketId] && (isStaff_(user.role) || comment.visibility !== "Internal");
  }).map(stripInternalRow_);

  var users = [];
  if (isStaff_(user.role)) {
    users = rows_("Users").map(safeUser_);
  } else {
    users = [safeUser_(user)];
  }

  return {
    user: safeUser_(user),
    tickets: tickets,
    comments: comments,
    users: users,
    policies: rows_("SLAPolicies").map(stripInternalRow_)
  };
}

function login_(payload) {
  var email = String(payload.email || "").trim().toLowerCase();
  var password = String(payload.password || "");
  if (!email || !password) throw new Error("Email dan password wajib diisi");

  cleanExpiredSessions_();

  var user = findBy_("Users", "email", email);
  if (!user || user.status !== "Active") throw new Error("User tidak aktif atau tidak ditemukan");

  var expectedHash = hashPassword_(password, user.passwordSalt);
  if (expectedHash !== user.passwordHash) throw new Error("Email atau password salah");

  var sessionToken = createSession_(user);
  appendAudit_(user, "LOGIN", "User", user.id, "Login berhasil");

  return {
    user: safeUser_(user),
    sessionToken: sessionToken
  };
}

function logout_(payload) {
  if (!payload.sessionToken) return {};
  var hash = hash_(payload.sessionToken);
  deleteRowsWhere_("Sessions", function (session) {
    return session.tokenHash === hash;
  });
  return {};
}

function createTicket_(user, payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var title = String(payload.title || "").trim();
    var description = String(payload.description || "").trim();
    if (!title || !description) throw new Error("Judul dan deskripsi wajib diisi");

    var priority = payload.priority || inferPriority_(payload.impact, payload.urgency);
    if (PRIORITIES.indexOf(priority) === -1) throw new Error("Priority tidak valid");

    var now = new Date();
    var policy = policyForPriority_(priority);
    var firstResponseDueAt = addSlaMinutes_(now, Number(policy.firstResponseMinutes || 60), policy.businessHours === "TRUE");
    var resolutionDueAt = addSlaMinutes_(now, Number(policy.resolutionMinutes || 1440), policy.businessHours === "TRUE");
    var ticket = {
      id: uuid_(),
      number: nextTicketNumber_(),
      title: title,
      description: description,
      category: payload.category || "Other",
      priority: priority,
      impact: payload.impact || "Medium",
      urgency: payload.urgency || "Medium",
      status: "Open",
      requesterId: user.id,
      requesterEmail: user.email,
      requesterName: user.name,
      assigneeId: "",
      assigneeName: "",
      createdAt: now.toISOString(),
      firstResponseDueAt: firstResponseDueAt.toISOString(),
      resolutionDueAt: resolutionDueAt.toISOString(),
      firstRespondedAt: "",
      resolvedAt: "",
      closedAt: "",
      slaStatus: "On Track",
      escalated: "FALSE",
      updatedAt: now.toISOString()
    };
    ticket.slaStatus = deriveSlaStatus_(ticket);
    appendRecord_("Tickets", ticket);
    appendAudit_(user, "CREATE_TICKET", "Ticket", ticket.id, ticket.number + " dibuat");
    return {
      ticket: normalizeTicket_(ticket)
    };
  } finally {
    lock.releaseLock();
  }
}

function updateTicket_(user, payload) {
  var ticketId = payload.ticketId;
  var fields = payload.fields || {};
  var ticket = findBy_("Tickets", "id", ticketId);
  if (!ticket) throw new Error("Tiket tidak ditemukan");
  if (!canReadTicket_(user, ticket)) throw new Error("Tidak punya akses tiket");

  var now = nowIso_();
  var patch = {
    updatedAt: now
  };

  if (isStaff_(user.role)) {
    if (fields.status) {
      if (STATUSES.indexOf(fields.status) === -1) throw new Error("Status tidak valid");
      patch.status = fields.status;
    }
    if (fields.priority) {
      if (PRIORITIES.indexOf(fields.priority) === -1) throw new Error("Priority tidak valid");
      patch.priority = fields.priority;
      var policy = policyForPriority_(fields.priority);
      var created = new Date(ticket.createdAt || now);
      patch.firstResponseDueAt = addSlaMinutes_(created, Number(policy.firstResponseMinutes || 60), policy.businessHours === "TRUE").toISOString();
      patch.resolutionDueAt = addSlaMinutes_(created, Number(policy.resolutionMinutes || 1440), policy.businessHours === "TRUE").toISOString();
    }
    if (fields.assigneeId !== undefined) {
      var assignee = fields.assigneeId ? findBy_("Users", "id", fields.assigneeId) : null;
      if (fields.assigneeId && !assignee) throw new Error("Assignee tidak ditemukan");
      patch.assigneeId = fields.assigneeId || "";
      patch.assigneeName = assignee ? assignee.name : "";
      if (!fields.status && ticket.status === "Open") patch.status = "Assigned";
    }
    if (fields.escalated !== undefined) {
      patch.escalated = fields.escalated === true || fields.escalated === "TRUE" ? "TRUE" : "FALSE";
    }
    if (!ticket.firstRespondedAt && (patch.status || patch.assigneeId)) {
      patch.firstRespondedAt = now;
    }
  } else {
    if (ticket.requesterId !== user.id && ticket.requesterEmail !== user.email) throw new Error("Tidak punya akses tiket");
    if (fields.status !== "Closed" && fields.status !== "Reopened") {
      throw new Error("Requester hanya dapat close atau reopen tiket");
    }
    patch.status = fields.status;
  }

  if (patch.status === "Resolved" && !ticket.resolvedAt) patch.resolvedAt = now;
  if (patch.status === "Closed" && !ticket.closedAt) patch.closedAt = now;
  if (patch.status === "Reopened") {
    patch.resolvedAt = "";
    patch.closedAt = "";
    patch.escalated = ticket.escalated || "FALSE";
  }

  var merged = extend_(extend_({}, ticket), patch);
  patch.slaStatus = deriveSlaStatus_(merged);
  updateRecord_("Tickets", ticketId, patch);
  appendAudit_(user, "UPDATE_TICKET", "Ticket", ticketId, JSON.stringify(patch));

  return {
    ticket: normalizeTicket_(extend_(merged, { slaStatus: patch.slaStatus }))
  };
}

function addComment_(user, payload) {
  var ticket = findBy_("Tickets", "id", payload.ticketId);
  if (!ticket) throw new Error("Tiket tidak ditemukan");
  if (!canReadTicket_(user, ticket)) throw new Error("Tidak punya akses tiket");

  var body = String(payload.body || "").trim();
  if (!body) throw new Error("Komentar wajib diisi");
  var visibility = isStaff_(user.role) ? payload.visibility || "Public" : "Public";
  if (visibility !== "Public" && visibility !== "Internal") throw new Error("Visibility tidak valid");

  var now = nowIso_();
  var comment = {
    id: uuid_(),
    ticketId: ticket.id,
    authorId: user.id,
    authorName: user.name,
    visibility: visibility,
    body: body,
    createdAt: now
  };
  appendRecord_("Comments", comment);

  var patch = {
    updatedAt: now
  };
  if (isStaff_(user.role) && visibility === "Public" && !ticket.firstRespondedAt) {
    patch.firstRespondedAt = now;
    if (ticket.status === "Open") patch.status = "In Progress";
  }
  var merged = extend_(extend_({}, ticket), patch);
  patch.slaStatus = deriveSlaStatus_(merged);
  updateRecord_("Tickets", ticket.id, patch);
  appendAudit_(user, "ADD_COMMENT", "Ticket", ticket.id, visibility + " comment");

  return {
    comment: stripInternalRow_(comment)
  };
}

function createUser_(actor, payload) {
  if (actor.role !== "Admin") throw new Error("Hanya Admin yang dapat membuat user");
  var name = String(payload.name || "").trim();
  var email = String(payload.email || "").trim().toLowerCase();
  var role = payload.role || "Requester";
  var password = String(payload.password || "");
  if (!name || !email || !password) throw new Error("Nama, email, dan password wajib diisi");
  if (ALL_ROLES.indexOf(role) === -1) throw new Error("Role tidak valid");
  if (password.length < 8) throw new Error("Password minimal 8 karakter");
  if (findBy_("Users", "email", email)) throw new Error("Email sudah digunakan");

  var salt = makeSalt_();
  var now = nowIso_();
  var user = {
    id: uuid_(),
    name: name,
    email: email,
    role: role,
    team: payload.team || "",
    status: "Active",
    passwordSalt: salt,
    passwordHash: hashPassword_(password, salt),
    createdAt: now,
    updatedAt: now
  };
  appendRecord_("Users", user);
  appendAudit_(actor, "CREATE_USER", "User", user.id, email);
  return {
    user: safeUser_(user)
  };
}

function updateUser_(actor, payload) {
  if (actor.role !== "Admin") throw new Error("Hanya Admin yang dapat mengubah user");
  var user = findBy_("Users", "id", payload.userId);
  if (!user) throw new Error("User tidak ditemukan");
  var fields = payload.fields || {};
  var patch = {
    updatedAt: nowIso_()
  };
  ["name", "role", "team", "status"].forEach(function (key) {
    if (fields[key] !== undefined) patch[key] = fields[key];
  });
  if (patch.role && ALL_ROLES.indexOf(patch.role) === -1) throw new Error("Role tidak valid");
  if (fields.password) {
    if (String(fields.password).length < 8) throw new Error("Password minimal 8 karakter");
    patch.passwordSalt = makeSalt_();
    patch.passwordHash = hashPassword_(String(fields.password), patch.passwordSalt);
  }
  updateRecord_("Users", user.id, patch);
  appendAudit_(actor, "UPDATE_USER", "User", user.id, JSON.stringify(patch));
  return {
    user: safeUser_(extend_(user, patch))
  };
}

function savePolicy_(actor, payload) {
  if (["Admin", "SLA Manager", "Supervisor"].indexOf(actor.role) === -1) {
    throw new Error("Tidak punya akses SLA policy");
  }

  var priority = payload.priority;
  if (PRIORITIES.indexOf(priority) === -1) throw new Error("Priority tidak valid");
  var now = nowIso_();
  var policy = {
    id: payload.id || uuid_(),
    name: payload.name || priority,
    priority: priority,
    firstResponseMinutes: String(Number(payload.firstResponseMinutes || 60)),
    resolutionMinutes: String(Number(payload.resolutionMinutes || 1440)),
    businessHours: payload.businessHours === "TRUE" || payload.businessHours === true ? "TRUE" : "FALSE",
    active: payload.active === "FALSE" ? "FALSE" : "TRUE",
    updatedAt: now
  };
  if (payload.id && findBy_("SLAPolicies", "id", payload.id)) {
    updateRecord_("SLAPolicies", payload.id, policy);
  } else {
    policy.createdAt = now;
    appendRecord_("SLAPolicies", policy);
  }
  appendAudit_(actor, "SAVE_POLICY", "SLAPolicy", policy.id, JSON.stringify(policy));
  return {
    policy: policy
  };
}

function ensureRuntime_() {
  var ss = getSpreadsheet_();
  Object.keys(SHEET_SCHEMA).forEach(function (sheetName) {
    ensureSheet_(ss, sheetName, SHEET_SCHEMA[sheetName]);
  });
}

function getSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var spreadsheetId = props.getProperty("SHEET_ID");
  if (spreadsheetId) return SpreadsheetApp.openById(spreadsheetId);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error("Set SCRIPT PROPERTY SHEET_ID atau bind script ke Google Sheet");
  return active;
}

function assertProxyToken_(e) {
  var expected = PropertiesService.getScriptProperties().getProperty("PROXY_TOKEN");
  if (!expected) throw new Error("Script property PROXY_TOKEN belum diset");
  var received = e && e.parameter ? e.parameter.token : "";
  if (received !== expected) throw new Error("Proxy token tidak valid");
}

function parsePayload_(e) {
  if (e && e.postData && e.postData.contents) {
    return JSON.parse(e.postData.contents);
  }
  return e && e.parameter ? extend_({}, e.parameter) : {};
}

function json_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  var width = Math.max(sheet.getLastColumn(), headers.length);
  var existing = sheet.getRange(1, 1, 1, width).getValues()[0].map(function (value) {
    return String(value || "");
  });
  if (!existing[0]) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  headers.forEach(function (header) {
    if (existing.indexOf(header) === -1) {
      var col = sheet.getLastColumn() + 1;
      sheet.getRange(1, col).setValue(header);
    }
  });
  sheet.setFrozenRows(1);
  return sheet;
}

function sheet_(name) {
  return getSpreadsheet_().getSheetByName(name);
}

function headers_(sheet) {
  var width = sheet.getLastColumn();
  if (width < 1) return [];
  return sheet.getRange(1, 1, 1, width).getValues()[0].map(function (value) {
    return String(value || "");
  }).filter(function (value) {
    return value;
  });
}

function rows_(name) {
  var sheet = sheet_(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function (value) {
    return String(value || "");
  });
  var records = [];
  for (var r = 1; r < values.length; r += 1) {
    var row = values[r];
    var empty = row.every(function (value) {
      return value === "" || value === null;
    });
    if (empty) continue;
    var record = {
      __row: r + 1
    };
    headers.forEach(function (header, c) {
      if (!header) return;
      record[header] = cellValue_(row[c]);
    });
    records.push(record);
  }
  return records;
}

function cellValue_(value) {
  if (Object.prototype.toString.call(value) === "[object Date]") return value.toISOString();
  if (value === null || value === undefined) return "";
  return String(value);
}

function appendRecord_(name, record) {
  var sheet = sheet_(name);
  var headers = headers_(sheet);
  sheet.appendRow(headers.map(function (header) {
    return record[header] !== undefined ? record[header] : "";
  }));
}

function updateRecord_(name, id, patch) {
  var sheet = sheet_(name);
  var headers = headers_(sheet);
  var records = rows_(name);
  var record = records.find(function (item) {
    return item.id === id || item.tokenHash === id;
  });
  if (!record) throw new Error(name + " record tidak ditemukan");
  headers.forEach(function (header, index) {
    if (patch[header] !== undefined) {
      sheet.getRange(record.__row, index + 1).setValue(patch[header]);
    }
  });
}

function deleteRowsWhere_(name, predicate) {
  var sheet = sheet_(name);
  var records = rows_(name);
  for (var i = records.length - 1; i >= 0; i -= 1) {
    if (predicate(records[i])) {
      sheet.deleteRow(records[i].__row);
    }
  }
}

function findBy_(name, key, value) {
  var wanted = String(value || "").toLowerCase();
  return rows_(name).find(function (record) {
    return String(record[key] || "").toLowerCase() === wanted;
  });
}

function findExactBy_(name, key, value) {
  var wanted = String(value || "");
  return rows_(name).find(function (record) {
    return String(record[key] || "") === wanted;
  });
}

function safeUser_(user) {
  var copy = stripInternalRow_(user);
  delete copy.passwordSalt;
  delete copy.passwordHash;
  return copy;
}

function stripInternalRow_(record) {
  var copy = {};
  Object.keys(record || {}).forEach(function (key) {
    if (key !== "__row") copy[key] = record[key];
  });
  return copy;
}

function createSession_(user) {
  var token = uuid_() + "." + uuid_();
  var now = new Date();
  var hours = Number(PropertiesService.getScriptProperties().getProperty("SESSION_HOURS") || 12);
  var expires = new Date(now.getTime() + hours * 60 * 60 * 1000);
  appendRecord_("Sessions", {
    tokenHash: hash_(token),
    userId: user.id,
    email: user.email,
    role: user.role,
    expiresAt: expires.toISOString(),
    createdAt: now.toISOString()
  });
  return token;
}

function requireUser_(sessionToken) {
  if (!sessionToken) throw new Error("Session token wajib ada");
  cleanExpiredSessions_();
  var session = findExactBy_("Sessions", "tokenHash", hash_(sessionToken));
  if (!session) throw new Error("Session tidak valid atau expired");
  var user = findBy_("Users", "id", session.userId);
  if (!user || user.status !== "Active") throw new Error("User tidak aktif");
  return user;
}

function cleanExpiredSessions_() {
  var now = new Date();
  deleteRowsWhere_("Sessions", function (session) {
    return new Date(session.expiresAt) < now;
  });
}

function seedPolicies_() {
  var existing = rows_("SLAPolicies");
  if (existing.length) return;
  var now = nowIso_();
  [
    ["Critical", "Critical", 15, 240, "FALSE"],
    ["High", "High", 30, 480, "FALSE"],
    ["Medium", "Medium", 120, 1440, "TRUE"],
    ["Low", "Low", 240, 2880, "TRUE"]
  ].forEach(function (item) {
    appendRecord_("SLAPolicies", {
      id: uuid_(),
      name: item[0],
      priority: item[1],
      firstResponseMinutes: String(item[2]),
      resolutionMinutes: String(item[3]),
      businessHours: item[4],
      active: "TRUE",
      createdAt: now,
      updatedAt: now
    });
  });
}

function seedAdminUser_() {
  if (rows_("Users").length) return;
  var salt = makeSalt_();
  var now = nowIso_();
  appendRecord_("Users", {
    id: uuid_(),
    name: "System Admin",
    email: "admin@sla.local",
    role: "Admin",
    team: "Platform",
    status: "Active",
    passwordSalt: salt,
    passwordHash: hashPassword_("Admin#12345", salt),
    createdAt: now,
    updatedAt: now
  });
}

function policyForPriority_(priority) {
  var policy = rows_("SLAPolicies").find(function (item) {
    return item.priority === priority && item.active !== "FALSE";
  });
  if (policy) return policy;
  return {
    firstResponseMinutes: "60",
    resolutionMinutes: "1440",
    businessHours: "FALSE"
  };
}

function nextTicketNumber_() {
  var count = rows_("Tickets").length + 1;
  var date = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd");
  return "SLA-" + date + "-" + String(count).padStart(4, "0");
}

function normalizeTicket_(ticket) {
  var copy = stripInternalRow_(ticket);
  copy.slaStatus = deriveSlaStatus_(copy);
  return copy;
}

function deriveSlaStatus_(ticket) {
  var status = ticket.status || "Open";
  var now = new Date();
  var resolutionDue = ticket.resolutionDueAt ? new Date(ticket.resolutionDueAt) : null;
  var firstResponseDue = ticket.firstResponseDueAt ? new Date(ticket.firstResponseDueAt) : null;

  if (status === "Resolved" || status === "Closed") {
    if (!resolutionDue || !ticket.resolvedAt) return "Met";
    return new Date(ticket.resolvedAt) <= resolutionDue ? "Met" : "Breached";
  }

  if ((resolutionDue && now > resolutionDue) || (!ticket.firstRespondedAt && firstResponseDue && now > firstResponseDue)) {
    return "Breached";
  }

  var created = ticket.createdAt ? new Date(ticket.createdAt) : now;
  var target = !ticket.firstRespondedAt && firstResponseDue ? firstResponseDue : resolutionDue;
  if (!target) return "On Track";
  var total = target.getTime() - created.getTime();
  var elapsed = now.getTime() - created.getTime();
  if (total > 0 && elapsed / total >= 0.8) return "At Risk";
  return "On Track";
}

function canReadTicket_(user, ticket) {
  if (isStaff_(user.role)) return true;
  return ticket.requesterId === user.id || ticket.requesterEmail === user.email;
}

function isStaff_(role) {
  return STAFF_ROLES.indexOf(role) !== -1;
}

function inferPriority_(impact, urgency) {
  if (impact === "High" && urgency === "High") return "Critical";
  if (impact === "High" || urgency === "High") return "High";
  if (impact === "Medium" || urgency === "Medium") return "Medium";
  return "Low";
}

function addSlaMinutes_(startDate, minutes, businessHours) {
  if (!businessHours) {
    return new Date(startDate.getTime() + minutes * 60000);
  }

  var cursor = new Date(startDate.getTime());
  var remaining = minutes;
  while (remaining > 0) {
    cursor = moveToBusinessWindow_(cursor);
    var endOfDay = new Date(cursor.getTime());
    endOfDay.setHours(17, 0, 0, 0);
    var available = Math.max(0, Math.floor((endOfDay.getTime() - cursor.getTime()) / 60000));
    if (remaining <= available) {
      return new Date(cursor.getTime() + remaining * 60000);
    }
    remaining -= available;
    cursor = nextBusinessStart_(cursor);
  }
  return cursor;
}

function moveToBusinessWindow_(date) {
  var cursor = new Date(date.getTime());
  while (cursor.getDay() === 0 || cursor.getDay() === 6) {
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(8, 0, 0, 0);
  }
  if (cursor.getHours() < 8) {
    cursor.setHours(8, 0, 0, 0);
  }
  if (cursor.getHours() >= 17) {
    cursor = nextBusinessStart_(cursor);
  }
  return cursor;
}

function nextBusinessStart_(date) {
  var cursor = new Date(date.getTime());
  cursor.setDate(cursor.getDate() + 1);
  cursor.setHours(8, 0, 0, 0);
  while (cursor.getDay() === 0 || cursor.getDay() === 6) {
    cursor.setDate(cursor.getDate() + 1);
  }
  return cursor;
}

function hashPassword_(password, salt) {
  return hash_(salt + ":" + password);
}

function hash_(value) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(digest);
}

function makeSalt_() {
  return uuid_().replace(/-/g, "");
}

function uuid_() {
  return Utilities.getUuid();
}

function nowIso_() {
  return new Date().toISOString();
}

function extend_(target, source) {
  target = target || {};
  source = source || {};
  Object.keys(source).forEach(function (key) {
    target[key] = source[key];
  });
  return target;
}

function appendAudit_(actor, action, entityType, entityId, details) {
  appendRecord_("AuditLog", {
    id: uuid_(),
    actorId: actor ? actor.id : "",
    actorEmail: actor ? actor.email : "",
    action: action,
    entityType: entityType,
    entityId: entityId,
    details: details || "",
    createdAt: nowIso_()
  });
}
