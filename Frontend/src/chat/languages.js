export const LANGUAGES = [
  "English",
  "Hindi",
  "Bengali",
  "Marathi",
  "Tamil",
  "Telugu",
  "Gujarati",
  "Punjabi",
  "Urdu",
  "Spanish",
  "French",
  "German",
  "Portuguese",
  "Russian",
  "Arabic",
  "Japanese",
  "Chinese",
];

const BY_CODE = {
  en: "English", hi: "Hindi", bn: "Bengali", mr: "Marathi", ta: "Tamil",
  te: "Telugu", gu: "Gujarati", pa: "Punjabi", ur: "Urdu", es: "Spanish",
  fr: "French", de: "German", pt: "Portuguese", ru: "Russian", ar: "Arabic",
  ja: "Japanese", zh: "Chinese",
};

export const preferredLanguage = () =>
  localStorage.getItem("translateTo") ??
  BY_CODE[navigator.language?.slice(0, 2)] ??
  "English";

export const rememberLanguage = (language) =>
  localStorage.setItem("translateTo", language);
