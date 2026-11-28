/**
 * RoseSparke Law Enforcement Audit Dossier Export Utilities
 */

export function downloadDossierJson(dossierData) {
  if (!dossierData) return false;
  try {
    const jsonStr = JSON.stringify(dossierData, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const userId = dossierData.userRegistration?.userId || "user";
    a.href = url;
    a.download = `rosesparke-law-enforcement-dossier-${userId}.json`;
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

export function printDossier() {
  if (typeof window !== "undefined") {
    window.print();
  }
}
