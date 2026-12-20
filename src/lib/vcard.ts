/** Build a .vcf file (vCard 3.0) that phones and Google Contacts can import. */

export type VContact = { phone: string; name?: string | null; label?: string | null; note?: string | null };

function esc(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
}

export function toVCard(contacts: VContact[]): string {
  const cards = contacts.map((c) => {
    const digits = c.phone.replace(/\D/g, "");
    const base = c.name?.trim() || `+${digits}`;
    const full = c.label ? `${base} (${c.label})` : base;
    return [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${esc(full)}`,
      `N:;${esc(full)};;;`,
      `TEL;TYPE=CELL:+${digits}`,
      ...(c.note ? [`NOTE:${esc(c.note)}`] : []),
      "END:VCARD",
    ].join("\r\n");
  });
  return cards.join("\r\n") + (cards.length ? "\r\n" : "");
}
