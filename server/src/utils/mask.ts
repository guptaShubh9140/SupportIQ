export function mask(text: string) {
  return text
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/\b(?:password|passcode|otp|pin|cvv|api[ _-]?key|token)\b\s*(?:is\b|[=:])\s*\S+/gi, "[secret]")
    .replace(/\b(?:bearer|otp|cvv|pin)\s+\S+/gi, "[secret]")
    .replace(/\bsk-[a-zA-Z0-9_-]{12,}/g, "[secret]")
    .replace(/[^\s@]{1,100}@[^\s@]+/g, "[email]")
    .replace(/\+?(?:\d[ -]?){6,}\d/g, "[number]");
}
