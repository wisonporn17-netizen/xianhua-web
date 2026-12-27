export const MEMBERSHIP_PLAN = 'all'
export const MEMBERSHIP_PRICE_BAHT = 79
export const MEMBERSHIP_AMOUNT_SATANG = 7900
export const MEMBERSHIP_PRICE_VERSION = 'video-79-v1'
export const PREVIEW_SECONDS = 240
export const PREVIEW_RESOLUTION = '480p' as const
// Pauses new memberships and renewals. Slips for orders that already exist can
// still be submitted, and active members keep watching until their expiry.
export const SIGNUP_PAUSED = false

export function hasActiveMembership(profile: { is_premium?: boolean; premium_until?: string | null } | null, now = Date.now()): boolean {
  return !!profile?.is_premium && Number.isFinite(Date.parse(profile.premium_until || '')) && Date.parse(profile.premium_until!) > now
}
