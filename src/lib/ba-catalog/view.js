/**
 * View data shared by BA home / catalog / piece chrome.
 * Contacts come only from the tenant's verified public payload (same fields the
 * generic Footer already renders); nothing is invented when they are absent.
 */

function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return '';
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

export function baFooterContacts(payload) {
  const contact = payload?.source?.contact ?? {};
  const links = [];
  const digits = String(contact.whatsappNumber ?? '').replace(/\D/g, '');
  if (contact.whatsappVisible === true && digits.length >= 10 && digits.length <= 15) {
    links.push({ kind: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/${digits}`, external: true });
  }
  const social = payload?.source?.meta?.footer?.socialLinks ?? payload?.footer?.socialLinks ?? [];
  const instagram = Array.isArray(social)
    ? social.map((link) => (link?.type === 'instagram' ? httpsUrl(link.url) : '')).find(Boolean)
    : '';
  if (instagram) links.push({ kind: 'instagram', label: 'Instagram', href: instagram, external: true });
  const email = safeMailtoAddress(contact.email);
  if (email) links.push({ kind: 'email', label: 'E-mail', href: `mailto:${email}`, external: false });
  return links;
}

/**
 * One plain mailbox address for mailto:. Rejects query/header controls (?, &, #, commas,
 * multiple recipients) and any character outside a conservative addr-spec profile.
 * Invalid or absent values are omitted — never rendered.
 */
function safeMailtoAddress(value) {
  if (typeof value !== 'string') return '';
  const email = value.trim();
  if (!email || email.length > 200) return '';
  if (/[\s<>"'\\/?#&,;:]/.test(email)) return '';
  if ((email.match(/@/g) || []).length !== 1) return '';
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) return '';
  return email;
}

export function baChromeView(chrome) {
  return {
    companyName: chrome?.companyName || 'Bons Achados',
    logoUrl: chrome?.logoUrl || '',
    footerLogoUrl: chrome?.footerLogoUrl || chrome?.logoUrl || '',
  };
}
