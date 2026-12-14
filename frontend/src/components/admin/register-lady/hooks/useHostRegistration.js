import { useState, useCallback } from "react";
import { useRoseSparkeStore } from "../../../../context/RoseSparkeStore";
import { triggerHaptic } from "../../../../utils/haptics";
import {
  playAdminSuccessSound,
  playAdminErrorSound,
  playAdminStepSound,
  triggerAdminHaptic,
} from "../../../../utils/adminAuth";
import {
  resolveAvatarSrc,
  compressImageFileToDataUrl,
} from "../../../../utils/imageUpload";
import { validateHostRegistration, sanitizeDigits } from "../utils/hostValidation";
import { generateSecurePin } from "../utils/hostFormatters";

export function useHostRegistration(setToast) {
  const { addHostDirectly } = useRoseSparkeStore();

  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [phone, setPhone] = useState("");
  const [serviceType, setServiceType] = useState("both");
  const [selectedLanguages, setSelectedLanguages] = useState([]);
  const [gpayNumber, setGpayNumber] = useState("");
  const [bankAccountName, setBankAccountName] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [hostImage, setHostImage] = useState("");
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [manualError, setManualError] = useState("");
  const [isManualSubmitting, setIsManualSubmitting] = useState(false);
  const [createdHost, setCreatedHost] = useState(null);

  // Toggle language selection
  const handleToggleLanguage = useCallback((lang) => {
    triggerHaptic(10);
    playAdminStepSound();
    setSelectedLanguages((prev) =>
      prev.includes(lang) ? prev.filter((l) => l !== lang) : [...prev, lang]
    );
  }, []);

  // Generate cryptographically secure 6-digit PIN
  const handleGenerateRandomPin = useCallback(() => {
    triggerAdminHaptic("tap");
    playAdminStepSound();
    try {
      const securePin = generateSecurePin();
      setPin(securePin);
      setShowPin(true);
      if (setToast) {
        setToast({
          message: "Generated a secure 6-digit PIN in the form field.",
          type: "success",
        });
      }
    } catch (err) {
      setManualError(err?.message || "Unable to generate secure random PIN.");
    }
  }, [setToast]);

  // Photo upload handler with client-side compression
  const handlePhotoUpload = useCallback(async (e) => {
    const file = e.target?.files?.[0];
    if (e.target) e.target.value = "";
    if (!file) return;

    setIsUploadingPhoto(true);
    setManualError("");
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setHostImage(dataUrl);
      playAdminStepSound();
    } catch (err) {
      setManualError(err?.message || "Failed to load image.");
    } finally {
      setIsUploadingPhoto(false);
    }
  }, []);

  // Reset photo
  const handleResetPhoto = useCallback(() => {
    setHostImage("");
  }, []);

  // Submit Manual Registration Form
  const handleManualSubmit = useCallback(
    async (e) => {
      e.preventDefault();
      if (isManualSubmitting || isUploadingPhoto) return;
      setManualError("");

      const validation = validateHostRegistration({
        name,
        age,
        phone,
        selectedLanguages,
        pin,
        gpayNumber,
        bankAccountName,
        bankAccount,
        ifsc,
      });

      if (!validation.isValid) {
        setManualError(validation.error);
        triggerAdminHaptic("error");
        playAdminErrorSound();
        return;
      }

      const cleanName = name.trim();
      const rawDigits = sanitizeDigits(phone);
      const cleanPhone = `+91 ${rawDigits}`;
      const cleanPin = pin.trim();
      const numAge = Number(age);

      setIsManualSubmitting(true);
      triggerAdminHaptic("tap");

      try {
        const resolvedPhoto = resolveAvatarSrc(hostImage);
        const normalizedServicePref =
          serviceType === "audio"
            ? "Audio Call"
            : serviceType === "video"
            ? "Video Call"
            : "Both";
        const res = await addHostDirectly({
          name: cleanName,
          age: numAge,
          phone: cleanPhone,
          pin: cleanPin,
          image: resolvedPhoto,
          avatar: resolvedPhoto,
          languages: selectedLanguages,
          serviceType,
          servicePreference: normalizedServicePref,
          gpayNumber: gpayNumber.trim(),
          bankAccountName: bankAccountName.trim(),
          bankAccount: bankAccount.trim(),
          ifsc: ifsc.trim().toUpperCase(),
        });

        if (res && res.success) {
          setCreatedHost(res.host);
          playAdminSuccessSound();
          triggerAdminHaptic("success");
          if (setToast) {
            setToast({
              message: `${cleanName} registered & activated successfully!`,
              type: "success",
            });
          }
        } else {
          setManualError(
            res?.message || res?.error || "Failed to register host. Please try again."
          );
          playAdminErrorSound();
          triggerAdminHaptic("error");
        }
      } catch (err) {
        setManualError(err?.message || "Failed to register host. Please try again.");
        playAdminErrorSound();
        triggerAdminHaptic("error");
      } finally {
        setIsManualSubmitting(false);
      }
    },
    [
      isManualSubmitting,
      isUploadingPhoto,
      name,
      age,
      phone,
      serviceType,
      selectedLanguages,
      pin,
      hostImage,
      gpayNumber,
      bankAccountName,
      bankAccount,
      ifsc,
      addHostDirectly,
      setToast,
    ]
  );

  // Reset form to register another lady
  const handleResetRegistration = useCallback(() => {
    setCreatedHost(null);
    setName("");
    setAge("");
    setPhone("");
    setServiceType("both");
    setPin("");
    setHostImage("");
    setGpayNumber("");
    setBankAccountName("");
    setBankAccount("");
    setIfsc("");
    setSelectedLanguages([]);
    setManualError("");
  }, []);

  return {
    name,
    setName,
    age,
    setAge,
    phone,
    setPhone,
    serviceType,
    setServiceType,
    selectedLanguages,
    gpayNumber,
    setGpayNumber,
    bankAccountName,
    setBankAccountName,
    bankAccount,
    setBankAccount,
    ifsc,
    setIfsc,
    pin,
    setPin,
    showPin,
    setShowPin,
    hostImage,
    isUploadingPhoto,
    manualError,
    isManualSubmitting,
    createdHost,
    handleToggleLanguage,
    handleGenerateRandomPin,
    handlePhotoUpload,
    handleResetPhoto,
    handleManualSubmit,
    handleResetRegistration,
  };
}
