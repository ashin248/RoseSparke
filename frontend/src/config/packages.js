// Language catalog and client-side display sorting helpers.
// Package catalogs, call rates, and revenue splits are fetched from GET /api/config/pricing.

export const languages = [
  { code: "ml", name: "Malayalam", nativeName: "മലയാളം", label: "Malayalam" },
  { code: "en", name: "English", nativeName: "English", label: "English" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी", label: "Hindi" },
  { code: "ta", name: "Tamil", nativeName: "தமிழ்", label: "Tamil" },
  { code: "te", name: "Telugu", nativeName: "తెలుగు", label: "Telugu" },
  { code: "kn", name: "Kannada", nativeName: "ಕನ್ನಡ", label: "Kannada" },
];

export const sortUsersByLanguage = (users = [], currentLanguage) => {
  if (!Array.isArray(users)) return [];
  const targetName = (currentLanguage?.name || currentLanguage?.label || "").toLowerCase();
  return [...users].sort((a, b) => {
    const aOnline = Boolean(a?.isOnline ?? a?.online);
    const bOnline = Boolean(b?.isOnline ?? b?.online);
    if (aOnline !== bOnline) return aOnline ? -1 : 1;
    const aBusy = Boolean(a?.isBusy);
    const bBusy = Boolean(b?.isBusy);
    if (aBusy !== bBusy) return aBusy ? 1 : -1;
    const aMatch =
      Array.isArray(a?.languages) &&
      a.languages.some((l) => String(l).toLowerCase() === targetName);
    const bMatch =
      Array.isArray(b?.languages) &&
      b.languages.some((l) => String(l).toLowerCase() === targetName);
    if (aMatch !== bMatch) return aMatch ? -1 : 1;
    return 0;
  });
};

export const sortHistoryItems = (items = []) => {
  if (!Array.isArray(items)) return [];
  return [...items].sort((a, b) => {
    const aOnline = Boolean(a?.isOnline ?? a?.online);
    const bOnline = Boolean(b?.isOnline ?? b?.online);
    const aBusy = Boolean(a?.isBusy);
    const bBusy = Boolean(b?.isBusy);
    const aAvail = aOnline && !aBusy ? 1 : 0;
    const bAvail = bOnline && !bBusy ? 1 : 0;
    if (aAvail !== bAvail) return bAvail - aAvail;
    const aOnlineBusy = aOnline && aBusy ? 1 : 0;
    const bOnlineBusy = bOnline && bBusy ? 1 : 0;
    if (aOnlineBusy !== bOnlineBusy) return bOnlineBusy - aOnlineBusy;
    return 0;
  });
};

export default {
  languages,
  sortUsersByLanguage,
  sortHistoryItems,
};
