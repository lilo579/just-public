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
  const email = typeof contact.email === 'string' ? contact.email.trim() : '';
  if (email.length <= 200 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email)) {
    links.push({ kind: 'email', label: 'E-mail', href: `mailto:${email}`, external: false });
  }
  return links;
}

export function baChromeView(chrome) {
  return {
    companyName: chrome?.companyName || 'Bons Achados',
    logoUrl: chrome?.logoUrl || '',
    footerLogoUrl: chrome?.footerLogoUrl || chrome?.logoUrl || '',
  };
}
