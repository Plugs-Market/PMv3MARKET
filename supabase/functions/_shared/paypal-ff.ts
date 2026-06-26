// Shared helpers for PayPal Friends & Family payments.
// Port adapted from the Security-Shop remix, simplified for this project.

export const PAYPAL_FF_DUPLICATE_MESSAGE =
  "Cet ID de transaction PayPal a déjà été utilisé pour valider une autre commande. Veuillez utiliser un nouvel ID de transaction provenant d'un paiement récent.";

export const PAYPAL_FF_INVALID_FORMAT_MESSAGE =
  "ID de transaction invalide. Utilisez un ID PayPal complet (au moins 10 caractères alphanumériques).";

export const PAYPAL_FF_AMOUNT_MISMATCH_MESSAGE =
  "Le montant de la transaction ne correspond pas au montant de cette facture.";

// PayPal transaction IDs are typically 17 chars but PPRO/REST can return 12-20.
// Accept 10..30 alphanumerics to be tolerant while still blocking junk inputs.
const PAYPAL_FF_TRANSACTION_ID_REGEX = /^[A-Z0-9]{10,30}$/;

export function normalizePaypalFFTransactionId(value: unknown): string {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function isValidPaypalFFTransactionId(value: string): boolean {
  return PAYPAL_FF_TRANSACTION_ID_REGEX.test(value);
}

function extractErrorText(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error.toUpperCase();
  if (typeof error === "object") {
    const err = error as Record<string, unknown>;
    return [err.message, err.error, err.code, err.details, err.hint]
      .map((v) => String(v ?? ""))
      .join(" ")
      .toUpperCase();
  }
  return "";
}

export function isPaypalFFDuplicateError(error: unknown): boolean {
  const text = extractErrorText(error);
  return (
    text.includes("PAYPAL_FF_TRANSACTION_ALREADY_USED") ||
    text.includes("TRANSACTION_ALREADY_USED") ||
    text.includes("23505")
  );
}

export function isPaypalFFInvalidFormatError(error: unknown): boolean {
  const text = extractErrorText(error);
  return text.includes("PAYPAL_FF_TRANSACTION_INVALID_FORMAT");
}
