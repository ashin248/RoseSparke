import { useState, useCallback, useRef } from "react";
import adminApi from "../../../../services/adminApi";
import { triggerAdminHaptic } from "../../../../utils/adminAuth";

export function useDossier() {
  const [dossierData, setDossierData] = useState(null);
  const [isLoadingDossier, setIsLoadingDossier] = useState(false);
  const [dossierError, setDossierError] = useState(null);
  const isFetchingRef = useRef(false);

  const handleExportDossier = useCallback(async (userId, e) => {
    if (e) e.stopPropagation();
    if (!userId || isFetchingRef.current) return;

    isFetchingRef.current = true;
    setIsLoadingDossier(true);
    setDossierError(null);
    triggerAdminHaptic("tap");

    try {
      const res = await adminApi.getUserAuditTrail(userId);
      if (res && res.success && res.dossier) {
        setDossierData(res.dossier);
      } else {
        setDossierData(null);
        setDossierError(
          res?.message || "Verified law enforcement dossier is currently unavailable for this user."
        );
      }
    } catch (err) {
      console.error("[Dossier Fetch Error]:", err);
      setDossierData(null);
      setDossierError("Failed to fetch verified audit trail from secure server.");
    } finally {
      isFetchingRef.current = false;
      setIsLoadingDossier(false);
    }
  }, []);

  const closeDossier = useCallback(() => {
    setDossierData(null);
    setDossierError(null);
  }, []);

  return {
    dossierData,
    isLoadingDossier,
    dossierError,
    handleExportDossier,
    closeDossier,
  };
}
