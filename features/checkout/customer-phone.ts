/** Normalizes common Pakistani mobile formats while preserving other phone numbers. */
export function customerPhoneKey(input: string) {
  const phone = input.trim().replace(/[\s()-]/g, "");
  if (/^03\d{9}$/.test(phone)) return `+92${phone.slice(1)}`;
  if (/^92(?:3\d{9})$/.test(phone)) return `+${phone}`;
  return /^\+?[0-9]{7,16}$/.test(phone) ? phone : null;
}

export function customerPhoneAliases(phone: string) {
  return /^\+923\d{9}$/.test(phone) ? [phone, phone.slice(1), `0${phone.slice(3)}`] : [phone];
}
