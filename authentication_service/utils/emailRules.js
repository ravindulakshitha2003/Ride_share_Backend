// Email rules shared by the sign-up, profile and driver registration code.
// Only Gmail addresses are accepted when an email is first added to an account.

export const GMAIL_ONLY_MESSAGE = "Only Gmail addresses (ending in @gmail.com) are allowed";

// Exactly one "@", something before it, and the domain must be gmail.com
// ("x@gmail.com.evil.com" and "x@notgmail.com" are refused).
const GMAIL_PATTERN = /^[^\s@]+@gmail\.com$/;

export function isGmailAddress(email) {
  if (typeof email !== "string") return false;
  const value = email.trim().toLowerCase();
  return value.length <= 254 && GMAIL_PATTERN.test(value);
}