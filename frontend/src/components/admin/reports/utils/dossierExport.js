/**
 * RoseSparke Law Enforcement Audit Dossier Export Utilities
 */

function sanitizeFilenameSegment(value) {
  const cleaned = String(value || "user")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 64);
  return cleaned || "user";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateSafe(value) {
  if (!value) return "N/A";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "N/A" : d.toLocaleString();
}

export function downloadDossierJson(dossierData) {
  if (!dossierData) return false;
  try {
    const jsonStr = JSON.stringify(dossierData, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeUserId = sanitizeFilenameSegment(
      dossierData.userRegistration?.userCode ||
        dossierData.userRegistration?.userId ||
        "user"
    );
    a.href = url;
    a.download = `rosesparke-audit-dossier-${safeUserId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return true;
  } catch (err) {
    console.error("[Dossier Download Error]:", err);
    return false;
  }
}

export function printDossier(dossierData) {
  if (typeof window === "undefined" || !dossierData) return;

  const reg = dossierData.userRegistration || {};
  const cert = dossierData.complianceCertificate || {};
  const consent = dossierData.legalConsentAndAgeVerification || null;
  const logins = Array.isArray(dossierData.accessAndLoginHistory)
    ? dossierData.accessAndLoginHistory
    : [];
  const incidents = Array.isArray(dossierData.incidentReportsAgainstUser)
    ? dossierData.incidentReportsAgainstUser
    : [];

  const printWin = window.open("", "_blank", "width=900,height=700");
  if (!printWin) {
    window.print();
    return;
  }

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>RoseSparke Audit Dossier - ${escapeHtml(reg.userCode || reg.userId || "N/A")}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #111827; margin: 28px; font-size: 12px; line-height: 1.5; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid #d1d5db; padding-bottom: 4px; margin: 20px 0 10px; }
    .meta { color: #4b5563; font-size: 11px; margin-bottom: 16px; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; }
    .field { border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px; }
    .label { font-size: 10px; color: #6b7280; text-transform: uppercase; display: block; }
    .value { font-weight: 600; word-break: break-all; }
    ul { margin: 6px 0; padding-left: 18px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th, td { border: 1px solid #e5e7eb; padding: 6px 8px; text-align: left; font-size: 11px; }
    th { background: #f3f4f6; }
  </style>
</head>
<body>
  <h1>RoseSparke Section 79 Compliance Audit Dossier</h1>
  <div class="meta">User ID: ${escapeHtml(reg.userCode || reg.userId || "N/A")} • Record Timestamp: ${escapeHtml(formatDateSafe(cert.generatedAt))}</div>

  <h2>1. Record Metadata</h2>
  <div class="grid">
    <div class="field"><span class="label">Statutory Authority</span><span class="value">${escapeHtml(cert.statutoryAuthority || "Not specified in record")}</span></div>
    <div class="field"><span class="label">Data Retention Policy</span><span class="value">${escapeHtml(cert.dataRetentionStandard || "Not specified in record")}</span></div>
    <div class="field"><span class="label">Platform</span><span class="value">${escapeHtml(cert.platformName || "Not specified in record")}</span></div>
    <div class="field"><span class="label">Transmission Mode</span><span class="value">${escapeHtml(cert.transmissionMode || "Not specified in record")}</span></div>
  </div>
  ${cert.serverMediaStorage ? `<div class="field" style="margin-top:8px"><span class="label">Server Media Storage Note</span><span class="value">${escapeHtml(cert.serverMediaStorage)}</span></div>` : ""}

  <h2>2. User Registration Profile</h2>
  <div class="grid">
    <div class="field"><span class="label">User Code</span><span class="value">${escapeHtml(reg.userCode || "N/A")}</span></div>
    <div class="field"><span class="label">Internal Account ID</span><span class="value">${escapeHtml(reg.userId || "N/A")}</span></div>
    <div class="field"><span class="label">Nickname</span><span class="value">${escapeHtml(reg.nickname || "User")}</span></div>
    <div class="field"><span class="label">Registered Email</span><span class="value">${escapeHtml(reg.email || "N/A")}</span></div>
    <div class="field"><span class="label">Role</span><span class="value">${escapeHtml(reg.role || "client")}</span></div>
    <div class="field"><span class="label">Account Status</span><span class="value">${reg.isBanned ? "Banned" : "Active"}</span></div>
  </div>

  ${consent ? `
  <h2>3. Legal Consent &amp; Age Verification</h2>
  <div class="grid">
    <div class="field"><span class="label">18+ Verification</span><span class="value">${consent.is18PlusVerified ? "Verified 18+" : "Unverified"}</span></div>
    <div class="field"><span class="label">Terms Accepted At</span><span class="value">${escapeHtml(formatDateSafe(consent.termsAcceptedAt))}</span></div>
  </div>
  ${Array.isArray(consent.legalDeclarations) && consent.legalDeclarations.length > 0 ? `<ul>${consent.legalDeclarations.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>` : ""}
  ` : ""}

  <h2>4. Access &amp; Login History (${logins.length})</h2>
  ${logins.length === 0 ? `<p>No login records attached.</p>` : `<table><thead><tr><th>IP</th><th>User Agent</th><th>Timestamp</th></tr></thead><tbody>${logins.map((e) => `<tr><td>${escapeHtml(e.ip || "N/A")}</td><td>${escapeHtml(e.userAgent || "N/A")}</td><td>${escapeHtml(formatDateSafe(e.timestamp))}</td></tr>`).join("")}</tbody></table>`}

  <h2>5. Incident Reports (${incidents.length})</h2>
  ${incidents.length === 0 ? `<p>No prior incidents logged.</p>` : `<table><thead><tr><th>#</th><th>Reason</th><th>Notes</th><th>Timestamp</th></tr></thead><tbody>${incidents.map((r, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(r.reasonTag || r.reason || "Incident")}</td><td>${escapeHtml(r.notes || r.reason || "—")}</td><td>${escapeHtml(r.timestamp || "N/A")}</td></tr>`).join("")}</tbody></table>`}
</body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  printWin.focus();
  printWin.print();
}
